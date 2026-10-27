import os
import sys
import glob
import math
import datetime
import netCDF4
import numpy as np
import psycopg2
from psycopg2.extras import execute_values

# SGPS Differential Channel Energy Bandwidths in keV
W = {
    0: 840.0,       # P1:   1020 - 1860 keV
    1: 400.0,       # P2A:  1900 - 2300 keV
    2: 1030.0,      # P2B:  2310 - 3340 keV
    3: 3080.0,      # P3:   3400 - 6480 keV
    4: 5160.0,      # P4:   5840 - 11000 keV
    5: 11630.0,     # P5:   11640 - 23270 keV
    6: 12900.0,     # P6:   25500 - 38400 keV
    7: 36000.0,     # P7:   40300 - 73400 keV
    8: 16700.0,     # P8A:  80900 - 97600 keV
    9: 22100.0,     # P8B:  96300 - 118400 keV
    10: 23520.0,    # P8C:  114880 - 138400 keV
    11: 76000.0,    # P9:   153300 - 229300 keV
    12: 123000.0    # P10:  267000 - 390000 keV
}

DIFF_LABELS = [
    'P1', 'P2A', 'P2B', 'P3', 'P4', 'P5',
    'P6', 'P7', 'P8A', 'P8B', 'P8C', 'P9', 'P10'
]

EVENT_WINDOWS = [
    ('2024-05-08', '2024-05-15', 'May 2024 Superstorm (GLE#77)'),
    ('2024-06-06', '2024-06-11', 'June 2024 Event'),
    ('2024-11-19', '2024-11-24', 'Nov 2024 Event'),
    ('2025-11-09', '2025-11-16', 'Nov 2025 S3 Proton Storm'),
    ('2026-01-15', '2026-01-26', 'Jan 2026 Major SEP Event'),
    ('2024-10-07', '2024-10-14', 'Oct 2024 Severe Storm'),
    ('2025-05-30', '2025-06-05', 'June 2025 Particle Storm'),
    ('2024-03-22', '2024-03-27', 'March 2024 CME Event'),
    ('2025-08-30', '2025-09-05', 'Sept 2025 Particle Event'),
    ('2024-10-26', '2024-10-31', 'Late Oct 2024 Event')
]

EPOCH = datetime.datetime(2000, 1, 1, 12, 0, 0, tzinfo=datetime.timezone.utc)

def safe_val(v):
    if v is None:
        return None
    try:
        f = float(v)
        if math.isnan(f) or math.isinf(f) or f < 0 or f > 1e10:
            return None
        return f
    except (ValueError, TypeError):
        return None

def main():
    print("Connecting to space_weather database...")
    conn = psycopg2.connect('postgresql://myuser:mypassword@localhost:5433/space_weather')
    cur = conn.cursor()

    # Build date to file mapping
    nc_base = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'goes18')
    nc_files = glob.glob(os.path.join(nc_base, '*', '*', '*.nc'))
    print(f"Found {len(nc_files)} total NetCDF files in {nc_base}")

    file_map = {}
    for f in nc_files:
        try:
            d_str = os.path.basename(f).split('_d')[1][:8]
            date_key = f"{d_str[:4]}-{d_str[4:6]}-{d_str[6:8]}"
            file_map[date_key] = f
        except Exception:
            continue

    total_rows = 0
    batch = []
    BATCH_SIZE = 10000

    for start_str, end_str, event_name in EVENT_WINDOWS:
        s_date = datetime.date.fromisoformat(start_str)
        e_date = datetime.date.fromisoformat(end_str)
        print(f"\nProcessing {event_name} ({start_str} to {end_str})...")

        cur_date = s_date
        event_files = []
        while cur_date <= e_date:
            d_key = cur_date.isoformat()
            if d_key in file_map:
                event_files.append((d_key, file_map[d_key]))
            cur_date += datetime.timedelta(days=1)

        print(f"  Found {len(event_files)} days of NetCDF data")

        for d_key, fpath in event_files:
            try:
                with netCDF4.Dataset(fpath) as ds:
                    time_vals = ds.variables['time'][:]
                    diff_var = ds.variables['AvgDiffProtonFlux'][:] # (time, 2, 13)
                    int_var = ds.variables['AvgIntProtonFlux'][:]   # (time, 2)

                    if hasattr(diff_var, 'mask'):
                        diff_var = np.where(diff_var.mask, np.nan, diff_var)
                    if hasattr(int_var, 'mask'):
                        int_var = np.where(int_var.mask, np.nan, int_var)

                    n_times = len(time_vals)
                    for t_idx in range(n_times):
                        t_sec = float(time_vals[t_idx])
                        if math.isnan(t_sec):
                            continue
                        dt = EPOCH + datetime.timedelta(seconds=t_sec)
                        time_tag = dt.strftime('%Y-%m-%dT%H:%M:%SZ')

                        # Unit 0 = West, Unit 1 = East
                        for unit_idx, unit_name in [(0, 'West'), (1, 'East')]:
                            # 1. Differential channels P1 to P10
                            diff_fluxes = {}
                            for ch_idx, label in enumerate(DIFF_LABELS):
                                val = safe_val(diff_var[t_idx, unit_idx, ch_idx])
                                if val is not None:
                                    diff_fluxes[ch_idx] = val
                                    ch_name = f"{label} {unit_name}"
                                    batch.append((time_tag, ch_name, val, 18))

                            # 2. Integral channel P11 (>500 MeV)
                            j500 = safe_val(int_var[t_idx, unit_idx])
                            if j500 is not None:
                                batch.append((time_tag, f">=500 MeV {unit_name}", j500, 18))
                            else:
                                j500 = 0.0

                            # 3. Calculated integral channels for each direction
                            # P100 = P8C (115) + P9 (153) + P10 (267) + >500 MeV
                            f_115 = diff_fluxes.get(10, 0.0) * W[10]
                            f_153 = diff_fluxes.get(11, 0.0) * W[11]
                            f_267 = diff_fluxes.get(12, 0.0) * W[12]
                            p100 = f_115 + f_153 + f_267 + j500

                            # P60 = P8A (81) + P8B (96) + P100
                            f_81 = diff_fluxes.get(8, 0.0) * W[8]
                            f_96 = diff_fluxes.get(9, 0.0) * W[9]
                            p60 = f_81 + f_96 + p100

                            # P50 = (P7 * 0.6) + P60
                            f_41 = diff_fluxes.get(7, 0.0) * W[7]
                            p50 = (f_41 * 0.6) + p60

                            # P30 = P6 (26) + P7 (41) + P60
                            f_26 = diff_fluxes.get(6, 0.0) * W[6]
                            p30 = f_26 + f_41 + p60

                            # P10 = P5 (12) + P30
                            f_12 = diff_fluxes.get(5, 0.0) * W[5]
                            p10 = f_12 + p30

                            # P1 = P1..P4 + P5
                            f_6 = diff_fluxes.get(4, 0.0) * W[4]
                            f_1 = diff_fluxes.get(0, 0.0) * W[0]
                            f_2a = diff_fluxes.get(1, 0.0) * W[1]
                            f_2b = diff_fluxes.get(2, 0.0) * W[2]
                            f_4 = diff_fluxes.get(3, 0.0) * W[3]
                            p5 = f_6 + p10
                            p1 = f_1 + f_2a + f_2b + f_4 + p5

                            integrals = [
                                (f">=1 MeV {unit_name}", p1),
                                (f">=5 MeV {unit_name}", p5),
                                (f">=10 MeV {unit_name}", p10),
                                (f">=30 MeV {unit_name}", p30),
                                (f">=50 MeV {unit_name}", p50),
                                (f">=60 MeV {unit_name}", p60),
                                (f">=100 MeV {unit_name}", p100),
                            ]
                            for int_name, int_val in integrals:
                                if int_val > 0:
                                    batch.append((time_tag, int_name, int_val, 18))

                        if len(batch) >= BATCH_SIZE:
                            execute_values(
                                cur,
                                """INSERT INTO goes_proton (time_tag, energy, flux, satellite)
                                   VALUES %s
                                   ON CONFLICT (time_tag, energy) DO UPDATE SET flux = EXCLUDED.flux, satellite = EXCLUDED.satellite""",
                                batch
                            )
                            conn.commit()
                            total_rows += len(batch)
                            batch.clear()

            except Exception as e:
                print(f"  Error reading {fpath}: {e}")

    if batch:
        execute_values(
            cur,
            """INSERT INTO goes_proton (time_tag, energy, flux, satellite)
               VALUES %s
               ON CONFLICT (time_tag, energy) DO UPDATE SET flux = EXCLUDED.flux, satellite = EXCLUDED.satellite""",
            batch
        )
        conn.commit()
        total_rows += len(batch)
        batch.clear()

    print(f"\n=======================================================")
    print(f"SUCCESS! Imported total of {total_rows:,} East/West proton records.")
    cur.close()
    conn.close()

if __name__ == '__main__':
    main()
