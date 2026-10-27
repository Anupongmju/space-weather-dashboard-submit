import os
import sys
import shutil
from dotenv import load_dotenv

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.append(BASE_DIR)
load_dotenv(os.path.join(BASE_DIR, '.env'))

from database import get_conn
from psycopg2.extras import execute_values

def clean_val(v_str):
    try:
        v = float(v_str)
        if v == -99999:
            return None
        if 0 <= v < 1e8:
            return v
    except (ValueError, TypeError):
        pass
    return None

def import_ions_file(file_path):
    if not os.path.exists(file_path):
        print(f"Error: {file_path} not found!")
        return 0

    dest_path = os.path.join(BASE_DIR, 'data', os.path.basename(file_path))
    if os.path.abspath(file_path) != os.path.abspath(dest_path):
        shutil.copy2(file_path, dest_path)
        print(f"Archived {file_path} -> {dest_path}")

    records = {}
    with open(dest_path, 'r', encoding='utf-8', errors='ignore') as f:
        for line in f:
            parts = line.split()
            if len(parts) >= 37 and parts[0].startswith('2026-') and parts[2] == 'SOLAR-1':
                time_str = parts[1][:-1] if parts[1].endswith('Z') else parts[1]
                if len(time_str) == 5:
                    time_tag = f"{parts[0]}T{time_str}:00Z"
                else:
                    time_tag = f"{parts[0]}T{time_str}Z"

                # Ion channels: p1..p8 (step 3 starting at index 3)
                p1 = clean_val(parts[3])
                p2 = clean_val(parts[6])
                p3 = clean_val(parts[9])
                p4 = clean_val(parts[12])
                p5 = clean_val(parts[15])
                p6 = clean_val(parts[18])
                p7 = clean_val(parts[21])
                p8 = clean_val(parts[24])

                # Electron channels: de1..de4 (step 3 starting at index 27)
                de1 = clean_val(parts[27])
                de2 = clean_val(parts[30])
                de3 = clean_val(parts[33])
                de4 = clean_val(parts[36])

                if any(x is not None for x in [p1, p2, p3, p4, p5, p6, p7, p8, de1, de2, de3, de4]):
                    records[time_tag] = (time_tag, p1, p2, p3, p4, p5, p6, p7, p8, de1, de2, de3, de4, True)

    records_list = list(records.values())
    print(f"Parsed {len(records_list)} valid records from {dest_path}")

    if not records_list:
        print("No valid records found.")
        return 0

    conn = get_conn()
    cur = conn.cursor()
    execute_values(cur, """
        INSERT INTO solar1_stis_particles
        (time_tag, p1, p2, p3, p4, p5, p6, p7, p8, de1, de2, de3, de4, active)
        VALUES %s
        ON CONFLICT (time_tag) DO UPDATE SET
        p1=EXCLUDED.p1, p2=EXCLUDED.p2, p3=EXCLUDED.p3, p4=EXCLUDED.p4,
        p5=EXCLUDED.p5, p6=EXCLUDED.p6, p7=EXCLUDED.p7, p8=EXCLUDED.p8,
        de1=EXCLUDED.de1, de2=EXCLUDED.de2, de3=EXCLUDED.de3, de4=EXCLUDED.de4,
        active=EXCLUDED.active
    """, records_list)
    conn.commit()
    print(f"[OK] Successfully upserted {len(records_list)} records into solar1_stis_particles.")
    conn.close()
    return len(records_list)

def main():
    target = sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\NicKyZ\Downloads\ions_data_20261020_042424.txt"
    import_ions_file(target)

    conn = get_conn()
    cur = conn.cursor()
    cur.execute("""
        SELECT count(*), min(time_tag), max(time_tag)
        FROM solar1_stis_particles
        WHERE time_tag >= '2026-01-01T00:00:00Z' AND time_tag <= '2026-03-01T00:00:00Z'
    """)
    row = cur.fetchone()
    print(f"2026 Q1 DB Verification: count={row[0]}, min={row[1]}, max={row[2]}")
    conn.close()

if __name__ == '__main__':
    main()
