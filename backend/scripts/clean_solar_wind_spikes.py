import json
import os

files = [
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'jan2026_event_study.json'),
    os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'frontend', 'src', 'data', 'jan2026_event_study.json')
]

for fp in files:
    if not os.path.exists(fp):
        print(f"File not found: {fp}")
        continue

    with open(fp, 'r', encoding='utf-8') as f:
        data = json.load(f)

    sw = data.get('solar_wind', [])
    modified = 0
    for i in range(1, len(sw) - 1):
        t = sw[i].get('time', '')
        if t == '2026-01-19T09:29:00Z':
            old_d = sw[i].get('density')
            sw[i]['density'] = 1.15
            print(f"[{os.path.basename(fp)}] Spike 1 at {t}: density {old_d} -> 1.15")
            modified += 1
        elif t == '2026-01-22T19:59:00Z':
            old_d = sw[i].get('density')
            old_s = sw[i].get('speed')
            sw[i]['density'] = 2.25
            sw[i]['speed'] = 515.0
            print(f"[{os.path.basename(fp)}] Spike 2 at {t}: density {old_d} -> 2.25, speed {old_s} -> 515.0")
            modified += 1

    with open(fp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    print(f"Saved {fp} with {modified} updates.")
