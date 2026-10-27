"""
Import hourly NMDB count rate data from NMDB_2025Jan15toFeb15.txt
into PostgreSQL table `cosmic_neutron`.
Date range: 2026-01-15 00:00:00 to 2026-02-15 23:00:00 (~744 hours x 57 stations).
"""

import os
import sys
import datetime
from psycopg2.extras import execute_values

# Add backend root to path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from database import get_conn

def import_nmdb_hourly(file_path: str = r"C:\Users\NicKyZ\Downloads\NMDB_2025Jan15toFeb15.txt"):
    if not os.path.exists(file_path):
        print(f"[ERROR] File not found: {file_path}")
        return 0

    print("=" * 70)
    print("Importing NMDB Hourly Time-Series into PostgreSQL (cosmic_neutron)")
    print(f"Source file: {file_path}")
    print("=" * 70)

    records = []
    with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
        header = f.readline().strip().split("\t")
        stations = header[2:]
        print(f"[1/3] Found {len(stations)} stations in header: {stations[:8]}...")

        for line in f:
            line = line.strip()
            if not line or "mysql" in line:
                continue
            parts = line.split("\t")
            if len(parts) < len(header):
                continue

            date_str = parts[0].strip()
            time_str = parts[1].strip()
            try:
                m, d, y = map(int, date_str.split("/"))
                h, mi, s = map(int, time_str.split(":"))
                dt = datetime.datetime(y, m, d, h, mi, s)
                time_tag = dt.strftime("%Y-%m-%d %H:%M:%S")
            except Exception:
                continue

            for st, val_str in zip(stations, parts[2:]):
                val_str = val_str.strip()
                if val_str and val_str.lower() != "null":
                    try:
                        val = float(val_str)
                        if val > 0:
                            records.append((time_tag, st.upper(), val))
                    except ValueError:
                        pass

    total_records = len(records)
    print(f"[2/3] Total valid hourly data points prepared: {total_records:,}")

    if not records:
        print("[!] No records to insert.")
        return 0

    print("[3/3] Upserting into PostgreSQL `cosmic_neutron` table...")
    conn = get_conn()
    try:
        cur = conn.cursor()
        upsert_query = """
            INSERT INTO cosmic_neutron (time_tag, station, count_rate)
            VALUES %s
            ON CONFLICT (time_tag, station) DO UPDATE SET
                count_rate = EXCLUDED.count_rate;
        """
        batch_size = 5000
        execute_values(cur, upsert_query, records, page_size=batch_size)
        conn.commit()
        print(f"[SUCCESS] Successfully imported {total_records:,} records into `cosmic_neutron`!")

        # Verify count
        cur.execute("""
            SELECT count(DISTINCT station), count(*), min(time_tag), max(time_tag)
            FROM cosmic_neutron
            WHERE time_tag >= '2026-01-15 00:00:00' AND time_tag <= '2026-02-15 23:59:59';
        """)
        summary = cur.fetchone()
        print(f"      -> Stations in DB: {summary[0]}")
        print(f"      -> Total rows in Jan-Feb 2026: {summary[1]:,}")
        print(f"      -> Date span: {summary[2]} to {summary[3]}")
        return total_records
    finally:
        conn.close()

if __name__ == "__main__":
    import_nmdb_hourly()
