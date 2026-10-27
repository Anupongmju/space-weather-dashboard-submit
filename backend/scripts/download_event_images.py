import os
import sys
import json
import httpx
from concurrent.futures import ThreadPoolExecutor, as_completed

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JSON_BACKEND = os.path.join(BASE_DIR, 'data', 'jan2026_event_study.json')
JSON_FRONTEND = os.path.join(BASE_DIR, '..', 'frontend', 'src', 'data', 'jan2026_event_study.json')

TARGET_DIR_C2 = os.path.join(BASE_DIR, '..', 'frontend', 'public', 'events', 'jan2026', 'c2')
TARGET_DIR_C3 = os.path.join(BASE_DIR, '..', 'frontend', 'public', 'events', 'jan2026', 'c3')

os.makedirs(TARGET_DIR_C2, exist_ok=True)
os.makedirs(TARGET_DIR_C3, exist_ok=True)

with open(JSON_BACKEND, 'r', encoding='utf-8') as f:
    event_data = json.load(f)

frames = event_data.get('frames', [])
print(f"Total frames: {len(frames)}")

tasks = []
for f in frames:
    c2 = f.get('c2_url') or f.get('c2_remote_url')
    if c2 and c2.startswith('http'):
        fname = c2.split('/')[-1]
        dest = os.path.join(TARGET_DIR_C2, fname)
        tasks.append((c2, dest, 'c2', fname))
        
    c3 = f.get('c3_url') or f.get('c3_remote_url')
    if c3 and c3.startswith('http'):
        fname = c3.split('/')[-1]
        dest = os.path.join(TARGET_DIR_C3, fname)
        tasks.append((c3, dest, 'c3', fname))

# Deduplicate by destination
unique_tasks = {}
for url, dest, cam, fname in tasks:
    if dest not in unique_tasks:
        unique_tasks[dest] = (url, dest, cam, fname)

download_list = list(unique_tasks.values())
print(f"Total unique images to download: {len(download_list)}")

def download_file(item):
    url, dest, cam, fname = item
    if os.path.exists(dest) and os.path.getsize(dest) > 1000:
        return (cam, fname, True, "Already exists")
    
    headers = {"User-Agent": "Mozilla/5.0 SpaceWeatherDashboard/1.0"}
    for attempt in range(3):
        try:
            with httpx.Client(timeout=15.0) as client:
                r = client.get(url, headers=headers)
                if r.status_code == 200 and len(r.content) > 1000:
                    with open(dest, 'wb') as fp:
                        fp.write(r.content)
                    return (cam, fname, True, "Downloaded")
        except Exception as e:
            if attempt == 2:
                return (cam, fname, False, str(e))
    return (cam, fname, False, "Failed after 3 retries")

success_count = 0
fail_count = 0

with ThreadPoolExecutor(max_workers=16) as executor:
    futures = {executor.submit(download_file, item): item for item in download_list}
    for i, future in enumerate(as_completed(futures), 1):
        cam, fname, ok, msg = future.result()
        if ok:
            success_count += 1
        else:
            fail_count += 1
        if i % 50 == 0 or i == len(download_list):
            print(f"Progress: {i}/{len(download_list)} (Success: {success_count}, Failed: {fail_count})")

print(f"\nDownload finished! Success: {success_count}, Failed: {fail_count}")

# Now update JSON files to point to local fast URLs: /events/jan2026/c2/... and /events/jan2026/c3/...
for f in frames:
    c2 = f.get('c2_url') or ''
    if c2:
        fname = c2.split('/')[-1]
        local_path = os.path.join(TARGET_DIR_C2, fname)
        if os.path.exists(local_path) and os.path.getsize(local_path) > 1000:
            if not f.get('c2_remote_url'):
                f['c2_remote_url'] = c2
            f['c2_url'] = f"/events/jan2026/c2/{fname}"
            
    c3 = f.get('c3_url') or ''
    if c3:
        fname = c3.split('/')[-1]
        local_path = os.path.join(TARGET_DIR_C3, fname)
        if os.path.exists(local_path) and os.path.getsize(local_path) > 1000:
            if not f.get('c3_remote_url'):
                f['c3_remote_url'] = c3
            f['c3_url'] = f"/events/jan2026/c3/{fname}"

event_data['frames'] = frames

with open(JSON_BACKEND, 'w', encoding='utf-8') as fp:
    json.dump(event_data, fp, ensure_ascii=False)

with open(JSON_FRONTEND, 'w', encoding='utf-8') as fp:
    json.dump(event_data, fp, ensure_ascii=False)

print(f"Updated both backend & frontend JSON files to point to local assets!")
