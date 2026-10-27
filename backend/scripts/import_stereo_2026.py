import os
import sys
import re
import time
from datetime import datetime, timedelta, timezone
import concurrent.futures
import httpx
from psycopg2.extras import execute_values

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.append(BASE_DIR)

from database import get_conn

BASE_URL = "http://www2.physik.uni-kiel.de/stereo/data/sept/level2/ahead/1min/2026/"

def fetch_file_content(client, fname):
    url = BASE_URL + fname
    for attempt in range(3):
        try:
            r = client.get(url, timeout=30)
            if r.status_code == 200:
                return fname, r.text
        except Exception:
            time.sleep(1)
    return fname, None

def parse_file(text, is_ion=False):
    # Returns dict: time_tag -> (b02, b05, b10, b15)
    data = {}
    if not text:
        return data
    min_parts = 36 if is_ion else 21
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        parts = line.split()
        if len(parts) >= min_parts:
            try:
                year, doy, h, m, s = int(parts[1]), float(parts[2]), int(parts[3]), int(parts[4]), int(parts[5])
                dt = datetime(year, 1, 1, tzinfo=timezone.utc) + timedelta(days=doy-1, hours=h, minutes=m, seconds=s)
                time_tag = dt.strftime('%Y-%m-%dT%H:%M:%SZ')
                b02 = float(parts[6]) if float(parts[6]) > -9000 else 0.0
                b05 = float(parts[9]) if float(parts[9]) > -9000 else 0.0
                b10 = float(parts[14]) if float(parts[14]) > -9000 else 0.0
                b15 = float(parts[19]) if float(parts[19]) > -9000 else 0.0
                data[time_tag] = (b02, b05, b10, b15)
            except Exception:
                continue
    return data

def main():
    print("="*75)
    print(" STEREO-A 2026 FULL YEAR DATA IMPORTER (Univ. of Kiel SEPT Level-2)")
    print("="*75)
    t0 = time.time()

    client = httpx.Client(headers={'User-Agent': 'Mozilla/5.0'})
    print(f"[*] Fetching file list from {BASE_URL}...")
    r = client.get(BASE_URL, timeout=30)
    r.raise_for_status()

    files = sorted(list(set(re.findall(r'href=["\'](.*?\.(?:dat|txt))["\']', r.text))))
    ele_files = sorted([f for f in files if 'ele_sun' in f])
    ion_files = sorted([f for f in files if 'ion_sun' in f])

    print(f"[+] Found {len(ele_files)} electron files and {len(ion_files)} ion files for year 2026.")
    all_files_to_download = ele_files + ion_files
    print(f"[*] Downloading {len(all_files_to_download)} files in parallel (10 threads)...")

    file_contents = {}
    completed = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
        futures = {executor.submit(fetch_file_content, client, f): f for f in all_files_to_download}
        for future in concurrent.futures.as_completed(futures):
            fname, content = future.result()
            if content:
                file_contents[fname] = content
            completed += 1
            if completed % 25 == 0 or completed == len(all_files_to_download):
                print(f"    Progress: {completed}/{len(all_files_to_download)} files downloaded ({completed*100//len(all_files_to_download)}%)")

    print(f"[+] Download complete in {time.time() - t0:.2f}s. Parsing data...")

    # Group by DOY
    doy_set = set()
    for f in ele_files + ion_files:
        m = re.search(r'2026_(\d{3})_', f)
        if m:
            doy_set.add(m.group(1))

    all_records = []
    for doy in sorted(doy_set):
        ef = f"sept_ahead_ele_sun_2026_{doy}_1min_l2_v03.dat"
        inf = f"sept_ahead_ion_sun_2026_{doy}_1min_l2_v03.dat"

        ele_dict = parse_file(file_contents.get(ef), is_ion=False)
        ion_dict = parse_file(file_contents.get(inf), is_ion=True)

        day_times = sorted(list(set(ele_dict.keys()) | set(ion_dict.keys())))
        for idx, t in enumerate(day_times):
            if idx % 5 != 0:
                continue  # 5-min intervals
            ele = ele_dict.get(t, (0.0, 0.0, 0.0, 0.0))
            pro = ion_dict.get(t, (0.0, 0.0, 0.0, 0.0))
            all_records.append((t, ele[0], ele[1], ele[2], ele[3], pro[0], pro[1], pro[2], pro[3]))

    print(f"[+] Total 5-minute records to upsert: {len(all_records):,}")

    if not all_records:
        print("[-] No records found to import.")
        return

    print("[*] Connecting to PostgreSQL database...")
    conn = get_conn()
    cur = conn.cursor()

    BATCH_SIZE = 10000
    total_upserted = 0
    t_db = time.time()

    for i in range(0, len(all_records), BATCH_SIZE):
        batch = all_records[i:i+BATCH_SIZE]
        execute_values(cur, """
            INSERT INTO stereo_particles 
            (time_tag, ele_b02, ele_b05, ele_b10, ele_b15, pro_b02, pro_b05, pro_b10, pro_b15)
            VALUES %s
            ON CONFLICT (time_tag) DO UPDATE SET
            ele_b02=EXCLUDED.ele_b02, ele_b05=EXCLUDED.ele_b05, ele_b10=EXCLUDED.ele_b10, ele_b15=EXCLUDED.ele_b15,
            pro_b02=EXCLUDED.pro_b02, pro_b05=EXCLUDED.pro_b05, pro_b10=EXCLUDED.pro_b10, pro_b15=EXCLUDED.pro_b15
        """, batch)
        conn.commit()
        total_upserted += len(batch)
        print(f"    Upserted {total_upserted:,} / {len(all_records):,} records...")

    # Verification query
    cur.execute("SELECT count(*), min(time_tag), max(time_tag) FROM stereo_particles WHERE time_tag LIKE '2026%'")
    res = cur.fetchone()
    print("="*75)
    print(f" [SUCCESS] Database updated! Total 2026 STEREO records: {res[0]:,}")
    print(f" Date range: {res[1]} -> {res[2]}")
    print(f" Total execution time: {time.time() - t0:.2f}s")
    print("="*75)
    conn.close()

if __name__ == '__main__':
    main()
