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
TARGET_DIR_SDO171 = os.path.join(BASE_DIR, '..', 'frontend', 'public', 'events', 'jan2026', 'sdo171')

os.makedirs(TARGET_DIR_SDO171, exist_ok=True)

# 1. Fetch listing of SDO 171 images from NASA SDO browse
async def fetch_sdo_171_directory(client, day_str):
    url = f"https://sdo.gsfc.nasa.gov/assets/img/browse/2026/01/{day_str}/"
    try:
        r = await client.get(url, timeout=10.0)
        matches = sorted(set(re.findall(r'(\d{8}_\d{6}_512_0171\.jpg)', r.text)))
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

async def get_all_sdo_171():
    days = [f"{i:02d}" for i in range(15, 26)]
    async with httpx.AsyncClient() as client:
        results = await asyncio.gather(*[fetch_sdo_171_directory(client, d) for d in days])
        all_imgs = []
        for res in results:
            all_imgs.extend(res)
        all_imgs.sort(key=lambda x: x[0])
        return all_imgs

def run():
    print("[*] Fetching SDO 171 catalog from NASA...")
    all_sdo_171 = asyncio.run(get_all_sdo_171())
    print(f"[*] Total SDO 171 images found across Jan 15-25: {len(all_sdo_171)}")
    if not all_sdo_171:
        print("[!] No images found! Exiting.")
        return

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
    print(f"[*] Total unique SDO 171 images to download: {len(download_list)}")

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
    with ThreadPoolExecutor(max_workers=10) as executor:
        futures = {executor.submit(download_image, item): item for item in download_list}
        for i, future in enumerate(as_completed(futures), 1):
            fname, ok, msg = future.result()
            if ok:
                success += 1
            else:
                failed += 1
            if i % 30 == 0 or i == len(download_list):
                print(f"[*] SDO 171 Progress: {i}/{len(download_list)} (Success: {success}, Failed: {failed})")

    # Save to JSON backend and frontend
    with open(JSON_BACKEND, 'w', encoding='utf-8') as f:
        json.dump(event_data, f, ensure_ascii=False)
    print(f"[*] Saved {JSON_BACKEND}")

    with open(JSON_FRONTEND, 'w', encoding='utf-8') as f:
        json.dump(event_data, f, ensure_ascii=False)
    print(f"[*] Saved {JSON_FRONTEND}")

if __name__ == '__main__':
    run()
