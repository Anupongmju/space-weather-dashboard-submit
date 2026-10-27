import os
import re
import json
import urllib.request
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor, as_completed
import httpx

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON_BACKEND = os.path.join(BASE_DIR, 'data', 'jan2026_event_study.json')
JSON_FRONTEND = os.path.join(BASE_DIR, '..', 'frontend', 'src', 'data', 'jan2026_event_study.json')
TARGET_DIR_SDO171 = os.path.join(BASE_DIR, '..', 'frontend', 'public', 'events', 'jan2026', 'sdo171')

os.makedirs(TARGET_DIR_SDO171, exist_ok=True)

def fetch_day(day_str):
    url = f"https://sdo.gsfc.nasa.gov/assets/img/browse/2026/01/{day_str}/"
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 SpaceWeatherDashboard/1.0'})
            with urllib.request.urlopen(req, timeout=30) as resp:
                html = resp.read().decode('utf-8', errors='ignore')
            matches = sorted(set(re.findall(r'(\d{8}_\d{6}_512_0171\.jpg)', html)))
            items = []
            for m in matches:
                y, mo, day_i = int(m[:4]), int(m[4:6]), int(m[6:8])
                h, mi, s = int(m[9:11]), int(m[11:13]), int(m[13:15])
                dt = datetime(y, mo, day_i, h, mi, s, tzinfo=timezone.utc)
                items.append((dt, m, f"{url}{m}"))
            print(f"[+] Day {day_str}: found {len(items)} SDO 171 images")
            return items
        except Exception as e:
            print(f"[-] Attempt {attempt+1} failed for Day {day_str}: {e}")
    return []

def run():
    print("[*] Fetching catalogs in parallel for days 15 to 25...")
    days = [f"{i:02d}" for i in range(15, 26)]
    all_sdo_171 = []
    
    with ThreadPoolExecutor(max_workers=6) as executor:
        futures = {executor.submit(fetch_day, d): d for d in days}
        for future in as_completed(futures):
            items = future.result()
            all_sdo_171.extend(items)

    all_sdo_171.sort(key=lambda x: x[0])
    print(f"[*] Total SDO 171 catalog count across all days: {len(all_sdo_171):,}")

    with open(JSON_BACKEND, 'r', encoding='utf-8') as f:
        event_data = json.load(f)

    frames = event_data.get('frames', [])
    unique_downloads = {}

    for f in frames:
        ts_str = f['timestamp']
        ts = datetime.fromisoformat(ts_str.replace('Z', '+00:00'))
        best = min(all_sdo_171, key=lambda x: abs((x[0] - ts).total_seconds()))
        best_dt, fname, remote_url = best

        local_path = os.path.join(TARGET_DIR_SDO171, fname)
        unique_downloads[local_path] = (remote_url, local_path, fname)

        f['sdo171_url'] = f"/events/jan2026/sdo171/{fname}"
        f['sdo171_remote_url'] = remote_url

    download_list = list(unique_downloads.values())
    print(f"[*] Total unique SDO 171 images required for frames: {len(download_list)}")

    def download_image(item):
        remote_url, local_path, fname = item
        if os.path.exists(local_path) and os.path.getsize(local_path) > 1000:
            return fname, True, "Already exists"

        headers = {"User-Agent": "Mozilla/5.0 SpaceWeatherDashboard/1.0"}
        for attempt in range(3):
            try:
                with httpx.Client(timeout=20.0) as client:
                    r = client.get(remote_url, headers=headers)
                    if r.status_code == 200 and len(r.content) > 1000:
                        with open(local_path, 'wb') as fp:
                            fp.write(r.content)
                        return fname, True, "Downloaded"
            except Exception as e:
                if attempt == 2:
                    return fname, False, str(e)
        return fname, False, "Failed"

    success = 0
    with ThreadPoolExecutor(max_workers=10) as executor:
        futures = {executor.submit(download_image, item): item for item in download_list}
        for i, future in enumerate(as_completed(futures), 1):
            fname, ok, msg = future.result()
            if ok:
                success += 1
            if i % 30 == 0 or i == len(download_list):
                print(f"[*] Download Progress: {i}/{len(download_list)} (Success: {success})")

    # Save to backend & frontend JSON
    with open(JSON_BACKEND, 'w', encoding='utf-8') as f:
        json.dump(event_data, f, ensure_ascii=False)
    with open(JSON_FRONTEND, 'w', encoding='utf-8') as f:
        json.dump(event_data, f, ensure_ascii=False)
    print(f"[*] Successfully saved updated datasets to backend and frontend!")

if __name__ == '__main__':
    run()
