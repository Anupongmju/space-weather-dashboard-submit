"""
Import historical/recent high-resolution cosmic ray neutron monitor data
for South Pole stations (SOPB and SOPO) from NMDB NEST into PostgreSQL.
"""

import sys
import os
import time
import httpx
from datetime import datetime
from psycopg2.extras import execute_values

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from database import get_conn

NMDB_URL = (
    "https://www.nmdb.eu/nest/draw_graph.php?formchk=1"
    "&stations[]=SOPB&stations[]=SOPO"
    "&tabchoice=revori&dtype=corr_for_efficiency&tresolution=0&yunits=1"
    "&date_choice=bydate&start_day=12&start_month=10&start_year=2026"
    "&start_hour=0&start_min=0&end_day=19&end_month=10&end_year=2026"
    "&end_hour=23&end_min=59&output=ascii"
)

def fetch_and_import(url: str = NMDB_URL):
    print("=" * 70)
    print("NMDB NEST Importer: South Pole Stations (SOPB & SOPO)")
    print("=" * 70)
    print(f"Target URL: {url}\n")
    
    headers = {
        "User-Agent": "SpaceWeatherDashboard/1.0 (DataSync; +https://github.com/Anupongmju/space-weather-monitoring)"
    }
    
    t0 = time.time()
    print("[1/4] Fetching data from NMDB NEST...")
    with httpx.Client(timeout=90.0) as client:
        resp = client.get(url, headers=headers)
    
    if resp.status_code != 200:
        raise RuntimeError(f"HTTP Error {resp.status_code} while fetching from NMDB NEST")
    
    print(f"      -> Received {len(resp.text):,} bytes in {time.time() - t0:.2f}s")
    
    print("[2/4] Parsing NMDB ASCII response...")
    text = resp.text
    if "<pre>" not in text or "</pre>" not in text:
        raise ValueError("Could not find <pre>...</pre> data block in NMDB response")
    
    pre_content = text[text.find("<pre>") : text.find("</pre>")]
    lines = pre_content.splitlines()
    
    station_names = []
    records = []  # List of (time_tag, station, count_rate)
    
    for line in lines:
        raw_line = line.strip()
        if not raw_line or raw_line.startswith("<") or raw_line.startswith("#"):
            continue
        
        # Check for station column headers (e.g., 'SOPB    SOPO')
        if ("SOPB" in raw_line or "SOPO" in raw_line) and ";" not in raw_line:
            station_names = raw_line.split()
            print(f"      -> Detected station column mapping: {station_names}")
            continue
        
        if ";" in raw_line:
            parts = [p.strip() for p in raw_line.split(";")]
            time_tag = parts[0]
            val_parts = parts[1:]
            
            # Map values to detected station names (defaulting to ['SOPB', 'SOPO'])
            st_list = station_names if station_names else ["SOPB", "SOPO"]
            for idx, st in enumerate(st_list):
                if idx < len(val_parts):
                    v_str = val_parts[idx]
                    try:
                        val = float(v_str)
                        if val > 0:
                            records.append((time_tag, st, val))
                    except (ValueError, TypeError):
                        pass
    
    print(f"      -> Total valid data records parsed: {len(records):,}")
    sopb_count = sum(1 for r in records if r[1] == "SOPB")
    sopo_count = sum(1 for r in records if r[1] == "SOPO")
    print(f"         - SOPB: {sopb_count:,} records")
    print(f"         - SOPO: {sopo_count:,} records")
    
    if not records:
        print("[!] No valid records found to import.")
        return 0
    
    print("[3/4] Connecting to PostgreSQL database...")
    conn = get_conn()
    try:
        cur = conn.cursor()
        
        # Check current stats before upsert
        cur.execute("""
            SELECT station, count(*), min(time_tag), max(time_tag)
            FROM cosmic_neutron
            WHERE station IN ('SOPB', 'SOPO')
              AND time_tag >= '2026-10-12 00:00:00'
            GROUP BY station;
        """)
        before_stats = cur.fetchall()
        print("      Existing records in target date range (>= 2026-10-12):")
        for s in before_stats:
            print(f"        * {s[0]}: {s[1]:,} rows ({s[2]} -> {s[3]})")
        
        print("\n[4/4] Executing batch upsert into `cosmic_neutron`...")
        upsert_query = """
            INSERT INTO cosmic_neutron (time_tag, station, count_rate)
            VALUES %s
            ON CONFLICT (time_tag, station) DO UPDATE SET
                count_rate = EXCLUDED.count_rate;
        """
        execute_values(cur, upsert_query, records, page_size=5000)
        conn.commit()
        
        # Check new stats after upsert
        cur.execute("""
            SELECT station, count(*), min(time_tag), max(time_tag)
            FROM cosmic_neutron
            WHERE station IN ('SOPB', 'SOPO')
              AND time_tag >= '2026-10-12 00:00:00'
            GROUP BY station;
        """)
        after_stats = cur.fetchall()
        print("\n[SUCCESS] Updated database state (>= 2026-10-12):")
        for s in after_stats:
            print(f"        * {s[0]}: {s[1]:,} rows ({s[2]} -> {s[3]})")
        
        # Overall totals
        cur.execute("""
            SELECT station, count(*), min(time_tag), max(time_tag)
            FROM cosmic_neutron
            WHERE station IN ('SOPB', 'SOPO')
            GROUP BY station;
        """)
        total_stats = cur.fetchall()
        print("\n[INFO] Total records in DB across all dates:")
        for s in total_stats:
            print(f"        * {s[0]}: {s[1]:,} rows ({s[2]} -> {s[3]})")
            
        return len(records)
    finally:
        conn.close()

if __name__ == "__main__":
    fetch_and_import()
