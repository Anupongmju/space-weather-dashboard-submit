import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import json
import numpy as np
from datetime import datetime
from database import get_conn

def merge_mawson():
    print("[*] Fetching Mawson data from cosmic_maw...")
    conn = get_conn()
    cur = conn.cursor()
    cur.execute('''
        SELECT time_tag, nm_corrected 
        FROM cosmic_maw 
        WHERE time_tag >= '2026-01-15 00:00:00' AND time_tag <= '2026-01-26 00:00:00'
        ORDER BY time_tag ASC
    ''')
    rows = cur.fetchall()
    print(f"[*] Total Mawson rows retrieved: {len(rows):,}")

    # Build dictionary of Mawson timestamps -> nm_corrected
    maw_dict = {}
    for t_str, val in rows:
        if val is not None and val > 0:
            # Normalized key: 'YYYY-MM-DD HH:MM'
            key = t_str[:16]
            maw_dict[key] = val

    # Calculate baseline (Jan 15 00:00:00 to Jan 18 23:59:59)
    baseline_vals = [
        val for t_str, val in rows
        if val is not None and val > 0 and t_str < '2026-01-19 00:00:00'
    ]
    baseline_mean = float(np.mean(baseline_vals))
    print(f"[*] Mawson Baseline (Jan 15-18): {baseline_mean:.2f} cph")

    # Load event study data
    data_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "jan2026_event_study.json")
    with open(data_path, 'r', encoding='utf-8') as f:
        event_data = json.load(f)

    # Keep only PSNM from existing neutron_monitor array
    existing_psnm = [
        p for p in event_data.get('neutron_monitor', [])
        if 'PSNM' in p.get('station', '')
    ]
    print(f"[*] Found {len(existing_psnm):,} existing PSNM records")

    # For each PSNM timestamp, match the nearest Mawson point
    all_maw_keys = sorted(maw_dict.keys())
    maw_times = [datetime.strptime(k, '%Y-%m-%d %H:%M').timestamp() for k in all_maw_keys]
    maw_vals = [maw_dict[k] for k in all_maw_keys]

    mawson_records = []
    for p in existing_psnm:
        t_iso = p['time'] # '2026-01-15T00:00:00Z'
        dt = datetime.strptime(t_iso[:19], '%Y-%m-%dT%H:%M:%S')
        ts = dt.timestamp()

        # Find nearest Mawson timestamp
        idx = np.searchsorted(maw_times, ts)
        if idx == 0:
            best_idx = 0
        elif idx >= len(maw_times):
            best_idx = len(maw_times) - 1
        else:
            diff_left = abs(maw_times[idx - 1] - ts)
            diff_right = abs(maw_times[idx] - ts)
            best_idx = idx - 1 if diff_left <= diff_right else idx

        # Allow within 15 minutes tolerance
        if abs(maw_times[best_idx] - ts) <= 900:
            rate = float(maw_vals[best_idx])
            rel_pct = (rate / baseline_mean) * 100.0
            mawson_records.append({
                "time": t_iso,
                "station": "Mawson (Antarctica, 0.2 GV)",
                "rate": round(rate, 2),
                "relative_percent": round(rel_pct, 2)
            })

    print(f"[+] Prepared {len(mawson_records):,} Mawson records aligned with PSNM timestamps")

    # Interleave or combine records: PSNM first, then Mawson, or combined
    combined_nm = existing_psnm + mawson_records
    event_data['neutron_monitor'] = combined_nm

    # Save to backend
    with open(data_path, 'w', encoding='utf-8') as f:
        json.dump(event_data, f, ensure_ascii=False)
    print(f"[+] Successfully wrote {len(combined_nm):,} total NM records to backend: {data_path}")

    # Also save to frontend
    frontend_path = os.path.join(
        os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
        "frontend", "src", "data", "jan2026_event_study.json"
    )
    if os.path.exists(frontend_path):
        with open(frontend_path, 'w', encoding='utf-8') as f:
            json.dump(event_data, f, ensure_ascii=False)
        print(f"[+] Successfully synced to frontend: {frontend_path}")

if __name__ == '__main__':
    merge_mawson()
