import os
import sys
import csv
import json
from datetime import datetime
from dotenv import load_dotenv
import psycopg2.extras

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(BACKEND_DIR, '.env'))
sys.path.append(BACKEND_DIR)

from database import get_conn

CSV_PATH = r"C:\Users\NicKyZ\Downloads\goes-x-ray-flux.csv"
BACKEND_JSON = os.path.join(BACKEND_DIR, "data", "jan2026_event_study.json")
FRONTEND_JSON = os.path.abspath(
    os.path.join(BACKEND_DIR, "..", "frontend", "src", "data", "jan2026_event_study.json")
)

def import_xray_to_db():
    print(f"[1/3] Reading real GOES X-ray data from: {CSV_PATH}")
    records = []
    study_xray = []
    
    study_start = "2026-01-15T00:00:00Z"
    study_end = "2026-01-25T23:59:59Z"

    with open(CSV_PATH, "r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for row in reader:
            raw_time = row["Universal Time"].strip()
            # Convert "2026-01-14 00:00:00" -> "2026-01-14T00:00:00Z"
            time_tag = raw_time.replace(" ", "T")
            if not time_tag.endswith("Z"):
                time_tag += "Z"

            try:
                fl = float(row["GOES primary  Longwave"])
                fs = float(row["GOES primary  Shortwave"])
            except (ValueError, TypeError):
                continue

            records.append((time_tag, fl, fs, 18))

            # Also collect for jan2026_event_study.json if within event range
            if study_start <= time_tag <= study_end:
                study_xray.append({
                    "time": time_tag,
                    "xrs_long": fl if fl > 0 else 1e-9,
                    "xrs_short": fs if fs > 0 else 1e-10
                })

    print(f"Total parsed records from CSV: {len(records):,}")
    print(f"Records falling within event study range ({study_start} - {study_end}): {len(study_xray):,}")

    # Connect to DB and update goes_xray
    print("[2/3] Updating 'goes_xray' table in PostgreSQL...")
    conn = get_conn()
    try:
        cur = conn.cursor()
        
        # Check current count in range
        cur.execute("""
            SELECT COUNT(*) FROM goes_xray 
            WHERE time_tag >= '2026-01-14T00:00:00Z' AND time_tag <= '2026-01-27T23:59:59Z'
        """)
        old_count = cur.fetchone()[0]
        print(f"Old record count in range 2026-01-14 to 2026-01-27: {old_count:,}")

        # Delete old synthesized / outdated range
        cur.execute("""
            DELETE FROM goes_xray 
            WHERE time_tag >= '2026-01-14T00:00:00Z' AND time_tag <= '2026-01-27T23:59:59Z'
        """)
        print(f"Deleted {cur.rowcount:,} old records in date range.")

        # Batch insert real records
        insert_sql = """
            INSERT INTO goes_xray (time_tag, flux_long, flux_short, satellite)
            VALUES %s
        """
        psycopg2.extras.execute_values(cur, insert_sql, records, page_size=2000)
        conn.commit()
        print(f"Successfully inserted {len(records):,} real GOES-18 X-ray records into PostgreSQL [OK]")

        # Verification
        cur.execute("""
            SELECT COUNT(*), MIN(time_tag), MAX(time_tag), MIN(flux_long), MAX(flux_long) 
            FROM goes_xray 
            WHERE time_tag >= '2026-01-14T00:00:00Z' AND time_tag <= '2026-01-27T23:59:59Z'
        """)
        stats = cur.fetchone()
        print(f"Verification: Count={stats[0]:,}, MinTime={stats[1]}, MaxTime={stats[2]}, MinLong={stats[3]:.2e}, MaxLong={stats[4]:.2e}")

    finally:
        conn.close()

    # [3/3] Update jan2026_event_study.json in backend & frontend
    print("[3/3] Updating jan2026_event_study.json in backend & frontend...")
    for json_file in [BACKEND_JSON, FRONTEND_JSON]:
        if os.path.exists(json_file):
            with open(json_file, "r", encoding="utf-8") as f:
                event_data = json.load(f)

            old_xray_len = len(event_data.get("xray", []))
            event_data["xray"] = study_xray
            if "event_meta" in event_data and "data_points" in event_data["event_meta"]:
                event_data["event_meta"]["data_points"]["xray"] = len(study_xray)

            with open(json_file, "w", encoding="utf-8") as f:
                json.dump(event_data, f, indent=2)
            print(f"Updated {json_file}: replaced {old_xray_len} points with {len(study_xray)} real points.")
        else:
            print(f"Warning: File not found: {json_file}")

    print("\n[COMPLETE] Real GOES X-ray data successfully imported into database and event datasets!")

if __name__ == "__main__":
    import_xray_to_db()

