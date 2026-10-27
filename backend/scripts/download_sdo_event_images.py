import os
import re
import json
import asyncio
import httpx
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor, as_completed

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON_BACKEND = os.path.join(BASE_DIR, 'data', 'jan2026_event_study.json')
JSON_FRONTEND = os.path.join(BASE_DIR, '..', 'frontend', 'src', 'data', 'jan2026_event_study.json')
TARGET_DIR_SDO = os.path.join(BASE_DIR, '..', 'frontend', 'public', 'events', 'jan2026', 'sdo')

os.makedirs(TARGET_DIR_SDO, exist_ok=True)

# 1. Fetch listing of SDO 131 images from NASA SDO browse
async def fetch_sdo_directory(client, day_str):
    url = f"https://sdo.gsfc.nasa.gov/assets/img/browse/2026/01/{day_str}/"
    try:
        r = await client.get(url, timeout=8.0)
        matches = sorted(set(re.findall(r'(\d{8}_\d{6}_512_0131\.jpg)', r.text)))
        items = []
        for m in matches:
            y, mo, day_i = int(m[:4]), int(m[4:6]), int(m[6:8])
            h, mi, s = int(m[9:11]), int(m[11:13]), int(m[13:15])
            dt = datetime(y, mo, day_i, h, mi, s, tzinfo=timezone.utc)
            items.append((dt, m, f"{url}{m}"))
        return items
    except Exception as e:
        print(f"Error fetching day {day_str}: {e}")
        return []

async def get_all_sdo():
    days = [f"{i:02d}" for i in range(15, 26)]
    async with httpx.AsyncClient() as client:
        results = await asyncio.gather(*[fetch_sdo_directory(client, d) for d in days])
        all_imgs = []
        for res in results:
            all_imgs.extend(res)
        all_imgs.sort(key=lambda x: x[0])
        return all_imgs

print("Fetching SDO 131 image catalog from NASA...")
all_sdo = asyncio.run(get_all_sdo())
print(f"Total SDO images found: {len(all_sdo)}")

# 2. Match with frames in dataset
with open(JSON_BACKEND, 'r', encoding='utf-8') as f:
    event_data = json.load(f)

frames = event_data.get('frames', [])
unique_downloads = {}

for f in frames:
    ts_str = f['timestamp']
    ts = datetime.fromisoformat(ts_str.replace('Z', '+00:00'))
    best = min(all_sdo, key=lambda x: abs((x[0] - ts).total_seconds()))
    best_dt, fname, remote_url = best
    
    local_path = os.path.join(TARGET_DIR_SDO, fname)
    unique_downloads[local_path] = (remote_url, local_path, fname)
    
    f['sdo_url'] = f"/events/jan2026/sdo/{fname}"
    f['sdo_remote_url'] = remote_url

download_list = list(unique_downloads.values())
print(f"Total unique SDO images to download: {len(download_list)}")

# 3. Parallel download
def download_image(item):
    remote_url, local_path, fname = item
    if os.path.exists(local_path) and os.path.getsize(local_path) > 1000:
        return fname, True, "Already exists"
    
    headers = {"User-Agent": "SpaceWeatherDashboard/1.0"}
    for attempt in range(3):
        try:
            with httpx.Client(timeout=15.0) as client:
                r = client.get(remote_url, headers=headers)
                if r.status_code == 200 and len(r.content) > 1000:
                    with open(local_path, 'wb') as fp:
                        fp.write(r.content)
                    return fname, True, "Downloaded"
        except Exception as e:
            if attempt == 2:
                return fname, False, str(e)
    return fname, False, "Failed after 3 retries"

success = 0
failed = 0
with ThreadPoolExecutor(max_workers=12) as executor:
    futures = {executor.submit(download_image, item): item for item in download_list}
    for i, future in enumerate(as_completed(futures), 1):
        fname, ok, msg = future.result()
        if ok:
            success += 1
        else:
            failed += 1
        if i % 40 == 0 or i == len(download_list):
            print(f"SDO Download Progress: {i}/{len(download_list)} (Success: {success}, Failed: {failed})")

print(f"SDO Download complete! Success: {success}, Failed: {failed}")

# 4. Save updated JSON files
with open(JSON_BACKEND, 'w', encoding='utf-8') as f:
    json.dump(event_data, f)
print(f"Updated {JSON_BACKEND}")

with open(JSON_FRONTEND, 'w', encoding='utf-8') as f:
    json.dump(event_data, f)
print(f"Updated {JSON_FRONTEND}")
