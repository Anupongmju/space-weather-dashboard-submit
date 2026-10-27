"""
Script: import_2020_2024_reconstructed.py
Description:
  High-speed importer for 2020–2024 Reconstructed and Pressure-Corrected
  Cosmic Ray Station datasets for:
    1. Princess Sirindhorn Neutron Monitor (PSNM, Doi Inthanon) -> cosmic_psnm
    2. Mawson Station (Antarctica)                              -> cosmic_maw
  Uses memory streaming + PostgreSQL temporary unlogged staging tables
  and native COPY expert commands for maximum throughput (>100,000 rows/sec).
"""

import os
import sys
import io
import time
from datetime import datetime, timedelta
from pathlib import Path
import psycopg2
from dotenv import load_dotenv

# Ensure stdout handles UTF-8
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DB_URL = os.getenv("DATABASE_URL", "postgresql://myuser:mypassword@127.0.0.1:5433/space_weather")
if "localhost:5433" in DB_URL:
    DB_URL = DB_URL.replace("localhost:5433", "127.0.0.1:5433")

PSNM_DIR = Path(r"C:\Users\NicKyZ\Documents\mawson_con_code\PSNM\output_yearly\05_pressure_corrected")
MAW_DIR = Path(r"C:\Users\NicKyZ\Documents\mawson_con_code\Mawson\output_yearly\05_pressure_corrected")

def get_connection():
    return psycopg2.connect(DB_URL)

def clean_val(v):
    if v in ("NaN", "nan", "NAN", "null", "None", ""):
        return ""
    return v

def import_psnm_year(cur, year: int):
    fpath = PSNM_DIR / f"PRS_{year}_MOP_MCT_reconstructed.txt"
    if not fpath.exists():
        print(f"[-] File not found: {fpath}")
        return 0

    print(f"\n[*] Processing PSNM {year} from: {fpath.name} ({fpath.stat().st_size / 1e6:.1f} MB)...")
    t0 = time.time()

    buffer = io.StringIO()
    row_count = 0
    valid_count = 0

    with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
        f.readline() # header
        f.readline() # sep
        for line in f:
            parts = line.split()
            if len(parts) < 31:
                continue
            row_count += 1

            p_mbar = clean_val(parts[3])
            nm_unc = clean_val(parts[4])
            nm_cor = clean_val(parts[5])

            # Skip rows where all key values are NaN
            if not p_mbar and not nm_unc and not nm_cor:
                continue

            # Parse datetime and convert from Thailand Time (UTC+7) to UTC (-7 hours)
            date_str = parts[0] # YY/MM/DD
            time_str = parts[1] # HH:MM:SS
            try:
                y = 2000 + int(date_str[:2])
                mo = int(date_str[3:5])
                d = int(date_str[6:8])
                h = int(time_str[:2])
                mi = int(time_str[3:5])
                s = int(time_str[6:8])
                dt_utc = datetime(y, mo, d, h, mi, s) - timedelta(hours=7)
            except Exception:
                continue

            time_tag = dt_utc.strftime("%Y-%m-%d %H:%M:%S")
            u_year = dt_utc.year
            u_doy = dt_utc.timetuple().tm_yday
            u_hour = dt_utc.hour
            u_minute = dt_utc.minute

            bare_unc = clean_val(parts[6])
            bare_cor = clean_val(parts[7])
            r_factor = clean_val(parts[8])

            # Tubes 1-18: parts[10] to parts[27]
            tubes = [clean_val(parts[i]) for i in range(10, 28)]
            # Bare 1-3: parts[28] to parts[30]
            bares = [clean_val(parts[i]) for i in range(28, 31)]

            # Construct CSV row
            row = [
                time_tag, str(u_year), str(u_doy), str(u_hour), str(u_minute),
                nm_cor, nm_unc, p_mbar, bare_cor, bare_unc, r_factor
            ] + tubes + bares
            buffer.write(",".join(row) + "\n")
            valid_count += 1

    buffer.seek(0)
    print(f"    -> Parsed {valid_count:,} valid records ({row_count:,} total) in {time.time() - t0:.2f}s")

    # Staging table
    t_stage = time.time()
    staging_tbl = "staging_psnm_recon"
    cur.execute(f"DROP TABLE IF EXISTS {staging_tbl};")
    tube_cols = ", ".join([f"tube_{i} REAL" for i in range(1, 19)])
    bare_cols = ", ".join([f"bare_{i} REAL" for i in range(1, 4)])

    cur.execute(f"""
        CREATE UNLOGGED TABLE {staging_tbl} (
            time_tag TEXT PRIMARY KEY,
            year INTEGER,
            doy INTEGER,
            hour INTEGER,
            minute INTEGER,
            nm_corrected REAL,
            nm_uncorrected REAL,
            pressure REAL,
            bare_corrected REAL,
            bare_uncorrected REAL,
            corr_factor REAL,
            {tube_cols},
            {bare_cols}
        );
    """)

    cur.copy_expert(f"""
        COPY {staging_tbl} FROM STDIN WITH (FORMAT CSV);
    """, buffer)

    # Upsert into cosmic_psnm
    tube_set = ", ".join([f"tube_{i} = COALESCE(EXCLUDED.tube_{i}, cosmic_psnm.tube_{i})" for i in range(1, 19)])
    bare_set = ", ".join([f"bare_{i} = COALESCE(EXCLUDED.bare_{i}, cosmic_psnm.bare_{i})" for i in range(1, 4)])

    cur.execute(f"""
        INSERT INTO cosmic_psnm (
            time_tag, year, doy, hour, minute,
            nm_corrected, nm_uncorrected, pressure, bare_corrected, bare_uncorrected, corr_factor,
            {", ".join([f'tube_{i}' for i in range(1, 19)])},
            {", ".join([f'bare_{i}' for i in range(1, 4)])}
        )
        SELECT * FROM {staging_tbl}
        ON CONFLICT (time_tag) DO UPDATE SET
            year = EXCLUDED.year,
            doy = EXCLUDED.doy,
            hour = EXCLUDED.hour,
            minute = EXCLUDED.minute,
            nm_corrected = COALESCE(EXCLUDED.nm_corrected, cosmic_psnm.nm_corrected),
            nm_uncorrected = COALESCE(EXCLUDED.nm_uncorrected, cosmic_psnm.nm_uncorrected),
            pressure = COALESCE(EXCLUDED.pressure, cosmic_psnm.pressure),
            bare_corrected = COALESCE(EXCLUDED.bare_corrected, cosmic_psnm.bare_corrected),
            bare_uncorrected = COALESCE(EXCLUDED.bare_uncorrected, cosmic_psnm.bare_uncorrected),
            corr_factor = COALESCE(EXCLUDED.corr_factor, cosmic_psnm.corr_factor),
            {tube_set},
            {bare_set};
        
        DROP TABLE {staging_tbl};
    """)

    print(f"    -> Successfully loaded into cosmic_psnm in {time.time() - t_stage:.2f}s (Total: {time.time() - t0:.2f}s)")
    return valid_count

def import_maw_year(cur, year: int):
    fpath = MAW_DIR / f"MAW_{year}_MOP_MCT_reconstructed.txt"
    if not fpath.exists():
        print(f"[-] File not found: {fpath}")
        return 0

    print(f"\n[*] Processing Mawson {year} from: {fpath.name} ({fpath.stat().st_size / 1e6:.1f} MB)...")
    t0 = time.time()

    buffer = io.StringIO()
    row_count = 0
    valid_count = 0

    with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
        f.readline() # header
        f.readline() # sep
        for line in f:
            parts = line.split()
            if len(parts) < 26:
                continue
            row_count += 1

            p_mmhg = clean_val(parts[2])
            p_mbar = clean_val(parts[3])
            # Use mmHg if present, else convert mbar to mmHg to preserve cosmic_maw mmHg scale (~738 mmHg)
            if p_mmhg:
                p_val = p_mmhg
            elif p_mbar:
                try:
                    p_val = f"{float(p_mbar) / 1.33322:.2f}"
                except ValueError:
                    p_val = ""
            else:
                p_val = ""

            nm_unc = clean_val(parts[4])
            nm_cor = clean_val(parts[5])

            if not p_val and not nm_unc and not nm_cor:
                continue

            date_str = parts[0] # YY/MM/DD
            time_str = parts[1] # HH:MM:SS
            try:
                y = 2000 + int(date_str[:2])
                mo = int(date_str[3:5])
                d = int(date_str[6:8])
                h = int(time_str[:2])
                mi = int(time_str[3:5])
                s = int(time_str[6:8])
                dt_utc = datetime(y, mo, d, h, mi, s) # Already UTC
            except Exception:
                continue

            time_tag = dt_utc.strftime("%Y-%m-%d %H:%M:%S")
            u_year = dt_utc.year
            u_doy = dt_utc.timetuple().tm_yday
            u_hour = dt_utc.hour
            u_minute = dt_utc.minute

            r_factor = clean_val(parts[6])

            # Tubes 1-18: parts[8] to parts[25]
            tubes = [clean_val(parts[i]) for i in range(8, 26)]

            row = [
                time_tag, str(u_year), str(u_doy), str(u_hour), str(u_minute),
                nm_cor, nm_unc, p_val, r_factor
            ] + tubes
            buffer.write(",".join(row) + "\n")
            valid_count += 1

    buffer.seek(0)
    print(f"    -> Parsed {valid_count:,} valid records ({row_count:,} total) in {time.time() - t0:.2f}s")

    # Staging table
    t_stage = time.time()
    staging_tbl = "staging_maw_recon"
    cur.execute(f"DROP TABLE IF EXISTS {staging_tbl};")
    tube_cols = ", ".join([f"tube_{i} REAL" for i in range(1, 19)])

    cur.execute(f"""
        CREATE UNLOGGED TABLE {staging_tbl} (
            time_tag TEXT PRIMARY KEY,
            year INTEGER,
            doy INTEGER,
            hour INTEGER,
            minute INTEGER,
            nm_corrected REAL,
            nm_uncorrected REAL,
            pressure REAL,
            corr_factor REAL,
            {tube_cols}
        );
    """)

    cur.copy_expert(f"""
        COPY {staging_tbl} FROM STDIN WITH (FORMAT CSV);
    """, buffer)

    tube_set = ", ".join([f"tube_{i} = COALESCE(EXCLUDED.tube_{i}, cosmic_maw.tube_{i})" for i in range(1, 19)])

    cur.execute(f"""
        INSERT INTO cosmic_maw (
            time_tag, year, doy, hour, minute,
            nm_corrected, nm_uncorrected, pressure, corr_factor,
            {", ".join([f'tube_{i}' for i in range(1, 19)])}
        )
        SELECT * FROM {staging_tbl}
        ON CONFLICT (time_tag) DO UPDATE SET
            year = EXCLUDED.year,
            doy = EXCLUDED.doy,
            hour = EXCLUDED.hour,
            minute = EXCLUDED.minute,
            nm_corrected = COALESCE(EXCLUDED.nm_corrected, cosmic_maw.nm_corrected),
            nm_uncorrected = COALESCE(EXCLUDED.nm_uncorrected, cosmic_maw.nm_uncorrected),
            pressure = COALESCE(EXCLUDED.pressure, cosmic_maw.pressure),
            corr_factor = COALESCE(EXCLUDED.corr_factor, cosmic_maw.corr_factor),
            {tube_set};
        
        DROP TABLE {staging_tbl};
    """)

    print(f"    -> Successfully loaded into cosmic_maw in {time.time() - t_stage:.2f}s (Total: {time.time() - t0:.2f}s)")
    return valid_count

def main():
    print("=" * 80)
    print("HIGH-SPEED IMPORTER: 2020-2024 RECONSTRUCTED STATION DATA")
    print("=" * 80)
    t_global = time.time()

    conn = get_connection()
    try:
        with conn.cursor() as cur:
            # 1. PSNM (2020 - 2024)
            print("\n" + "=" * 50)
            print("[PHASE 1] Importing PSNM (2020-2024)...")
            print("=" * 50)
            total_psnm = 0
            for yr in range(2020, 2025):
                n = import_psnm_year(cur, yr)
                total_psnm += n
                conn.commit()

            # 2. Mawson (2020 - 2024)
            print("\n" + "=" * 50)
            print("[PHASE 2] Importing Mawson (2020-2024)...")
            print("=" * 50)
            total_maw = 0
            for yr in range(2020, 2025):
                n = import_maw_year(cur, yr)
                total_maw += n
                conn.commit()

            print("\n" + "=" * 80)
            print(f"[SUCCESS] ALL DATA IMPORTED in {time.time() - t_global:.2f} seconds!")
            print(f"  - Total PSNM rows imported:   {total_psnm:,}")
            print(f"  - Total Mawson rows imported: {total_maw:,}")
            print("=" * 80)

    finally:
        conn.close()

if __name__ == "__main__":
    main()
