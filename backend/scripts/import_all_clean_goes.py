import os
import math
import time
from pathlib import Path
import psycopg2
from psycopg2.extras import execute_values

FILES_TO_IMPORT = [
    (Path(r"C:\Users\NicKyZ\Documents\Space_data\GOES\2022\GOES16_2022_5m_clean.txt"), 16),
    (Path(r"C:\Users\NicKyZ\Documents\Space_data\GOES\2023\GOES18_2023_5m_clean.txt"), 18),
    (Path(r"C:\Users\NicKyZ\Documents\Space_data\GOES\2024\GOES18_2024_5m_clean.txt"), 18),
    (Path(r"C:\Users\NicKyZ\Documents\Space_data\GOES\2025\GOES18_2025_5m_clean.txt"), 18),
    (Path(r"C:\Users\NicKyZ\Documents\Space_data\GOES\2026\GOES18_2026_5m_clean.txt"), 18),
]

channel_map = [
    (6, ">=1 MeV"),
    (7, ">=5 MeV"),
    (8, ">=10 MeV"),
    (9, ">=30 MeV"),
    (10, ">=50 MeV"),
    (11, ">=100 MeV")
]

conn = psycopg2.connect(
    host="127.0.0.1",
    port=5433,
    user="myuser",
    password="mypassword",
    dbname="space_weather"
)
cur = conn.cursor()

BATCH_SIZE = 15000

for file_path, sat_id in FILES_TO_IMPORT:
    if not file_path.exists():
        print(f"Skipping {file_path} (not found)")
        continue

    print(f"\n=======================================================")
    print(f"Importing {file_path.name} (Sat: GOES-{sat_id})...")
    start_time = time.time()
    batch = []
    file_inserted = 0

    with open(file_path, 'r', encoding='utf-8', errors='ignore') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#') or line.startswith(':'):
                continue

            parts = line.split()
            if len(parts) < 12:
                continue

            yr, mo, da, hhmm = parts[0], parts[1], parts[2], parts[3]
            if len(hhmm) == 4:
                hh, mm = hhmm[:2], hhmm[2:]
            elif len(hhmm) == 3:
                hh, mm = '0' + hhmm[0], hhmm[1:]
            elif len(hhmm) <= 2:
                hh, mm = '00', hhmm.zfill(2)
            else:
                continue

            time_tag = f"{yr}-{mo.zfill(2)}-{da.zfill(2)}T{hh}:{mm}:00Z"

            for col_idx, energy_label in channel_map:
                val_str = parts[col_idx]
                try:
                    val = float(val_str)
                    if not math.isnan(val) and not math.isinf(val):
                        batch.append((time_tag, energy_label, val, sat_id))
                except ValueError:
                    continue

            if len(batch) >= BATCH_SIZE:
                execute_values(
                    cur,
                    """INSERT INTO goes_proton (time_tag, energy, flux, satellite)
                       VALUES %s
                       ON CONFLICT (time_tag, energy) DO UPDATE SET flux = EXCLUDED.flux, satellite = EXCLUDED.satellite""",
                    batch
                )
                conn.commit()
                file_inserted += len(batch)
                batch.clear()

    if batch:
        execute_values(
            cur,
            """INSERT INTO goes_proton (time_tag, energy, flux, satellite)
               VALUES %s
               ON CONFLICT (time_tag, energy) DO UPDATE SET flux = EXCLUDED.flux, satellite = EXCLUDED.satellite""",
            batch
        )
        conn.commit()
        file_inserted += len(batch)

    print(f"Finished {file_path.name}: {file_inserted:,} records in {time.time() - start_time:.1f}s")

conn.close()
print("\n[ALL DONE] All clean GOES proton datasets imported successfully!")
