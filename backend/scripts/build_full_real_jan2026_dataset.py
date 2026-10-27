import os
import json
import urllib.request
from datetime import datetime

BASE_URL = "http://localhost:8000"
START_DATE = "2026-01-15"
END_DATE = "2026-01-25"

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
OUT_FILE_BACKEND = os.path.join(DATA_DIR, "jan2026_event_study.json")
OUT_FILE_FRONTEND = os.path.abspath(
    os.path.join(BASE_DIR, "..", "frontend", "src", "data", "jan2026_event_study.json")
)

def fetch_api(path):
    url = f"{BASE_URL}{path}"
    print(f"Fetching {url}...")
    req = urllib.request.urlopen(url)
    return json.loads(req.read().decode("utf-8"))

# 1. Load existing frames
frames = []
if os.path.exists(OUT_FILE_BACKEND):
    with open(OUT_FILE_BACKEND, "r", encoding="utf-8") as f:
        old_data = json.load(f)
        frames = old_data.get("frames", [])
print(f"Retained {len(frames)} LASCO image frames.")

# 2. Fetch real X-Ray (15,840 points)
xray_raw = fetch_api(f"/goes/xray?start_date={START_DATE}&end_date={END_DATE}")
print(f"Loaded {len(xray_raw)} real GOES X-ray records.")
# Filter valid and normalize ISO timestamp
xray_data = []
for r in xray_raw:
    t = r.get("time_tag")
    fl = r.get("flux_long")
    fs = r.get("flux_short")
    if t and fl is not None:
        t_clean = t.replace(" ", "T")
        if not t_clean.endswith("Z"):
            t_clean += "Z"
        xray_data.append({
            "time": t_clean,
            "xrs_long": float(fl) if fl > 0 else 1e-9,
            "xrs_short": float(fs) if fs and fs > 0 else 1e-10,
        })

# 3. Fetch real Proton Flux (66,528 points) and pivot all 8 integral channels
proton_raw = fetch_api(f"/goes/proton?start_date={START_DATE}&end_date={END_DATE}")
print(f"Loaded {len(proton_raw)} real GOES proton records.")

# Pivot by time_tag
proton_by_time = {}
for r in proton_raw:
    t = r.get("time_tag")
    energy = r.get("energy", "")
    flux = r.get("flux")
    if t and energy and energy.startswith(">="):
        t_clean = t.replace(" ", "T")
        if not t_clean.endswith("Z"):
            t_clean += "Z"
        if t_clean not in proton_by_time:
            proton_by_time[t_clean] = {
                "time": t_clean,
                "p1": None,
                "p5": None,
                "p10": None,
                "p30": None,
                "p50": None,
                "p60": None,
                "p100": None,
                "p500": None,
            }
        fl_val = float(flux) if flux is not None and float(flux) > 0 else None
        if energy == ">=1 MeV": proton_by_time[t_clean]["p1"] = fl_val
        elif energy == ">=5 MeV": proton_by_time[t_clean]["p5"] = fl_val
        elif energy == ">=10 MeV": proton_by_time[t_clean]["p10"] = fl_val
        elif energy == ">=30 MeV": proton_by_time[t_clean]["p30"] = fl_val
        elif energy == ">=50 MeV": proton_by_time[t_clean]["p50"] = fl_val
        elif energy == ">=60 MeV": proton_by_time[t_clean]["p60"] = fl_val
        elif energy == ">=100 MeV": proton_by_time[t_clean]["p100"] = fl_val
        elif energy == ">=500 MeV": proton_by_time[t_clean]["p500"] = fl_val

proton_data = sorted(proton_by_time.values(), key=lambda x: x["time"])
print(f"Pivoted into {len(proton_data)} synchronized 8-channel proton records.")

# 4. Fetch real ACE SWEPAM (15,268 points)
sw_raw = fetch_api(f"/ace/swepam?start_date={START_DATE}&end_date={END_DATE}")
print(f"Loaded {len(sw_raw)} real ACE SWEPAM records.")
sw_data = []
for r in sw_raw:
    t = r.get("time_tag")
    spd = r.get("bulk_speed")
    dens = r.get("proton_density")
    temp = r.get("ion_temp")
    if t and spd is not None and spd > 0:
        t_clean = t.replace(" ", "T")
        if not t_clean.endswith("Z"):
            t_clean += "Z"
        sw_data.append({
            "time": t_clean,
            "speed": float(spd),
            "density": float(dens) if dens is not None and dens >= 0 else 0.0,
            "temperature": float(temp) if temp is not None else 0.0,
        })

# 5. Fetch real ACE MAG (15,425 points)
mag_raw = fetch_api(f"/ace/mag?start_date={START_DATE}&end_date={END_DATE}")
print(f"Loaded {len(mag_raw)} real ACE MAG records.")
mag_data = []
for r in mag_raw:
    t = r.get("time_tag")
    bx = r.get("bx")
    by = r.get("by")
    bz = r.get("bz")
    bt = r.get("bt")
    if t and bt is not None and bt > -900:
        t_clean = t.replace(" ", "T")
        if not t_clean.endswith("Z"):
            t_clean += "Z"
        mag_data.append({
            "time": t_clean,
            "bx": float(bx) if bx is not None else 0.0,
            "by": float(by) if by is not None else 0.0,
            "bz": float(bz) if bz is not None else 0.0,
            "bt": float(bt),
        })

# 6. Fetch real Neutron Monitor (PSNM, 11,778 points)
psnm_raw = fetch_api(f"/cosmic/neutron?station=PSNM&start_date={START_DATE}&end_date={END_DATE}")
print(f"Loaded {len(psnm_raw)} real PSNM records.")
# Compute baseline from early quiet period (Jan 15 - 17)
early_rates = [r["count_rate"] for r in psnm_raw[:1000] if r.get("count_rate") and r["count_rate"] > 0]
baseline = sum(early_rates) / len(early_rates) if early_rates else 36200.0
print(f"PSNM Baseline: {baseline:.2f} cts/min")

nm_data = []
for r in psnm_raw:
    t = r.get("time_tag")
    rate = r.get("count_rate")
    if t and rate is not None and rate > 0:
        t_clean = t.replace(" ", "T")
        if not t_clean.endswith("Z"):
            t_clean += "Z"
        pct = round((float(rate) / baseline) * 100.0, 2)
        nm_data.append({
            "time": t_clean,
            "station": "PSNM (Doi Inthanon, Thailand)",
            "rate": round(float(rate), 2),
            "relative_percent": pct,
        })

# Downsample slightly if needed for ultra-snappy web payload (e.g. 5-min intervals)
# 15,840 is ~1 min. Every 3 mins -> 5,000 points.
def downsample(data_list, step=3):
    if len(data_list) <= 6000:
        return data_list
    return [data_list[i] for i in range(0, len(data_list), step)]

final_xray = downsample(xray_data, step=2)  # ~7,900 points
final_proton = proton_data                  # ~8,300 points (5-min GOES cadence)
final_sw = downsample(sw_data, step=2)      # ~7,600 points
final_mag = downsample(mag_data, step=2)    # ~7,700 points
final_nm = downsample(nm_data, step=3)      # ~3,900 points

payload = {
    "event_meta": {
        "event_name": "Major Solar Flare, CME & Solar Energetic Particle Storm (January 2026)",
        "start_date": "2026-01-15T00:00:00Z",
        "end_date": "2026-01-25T23:59:59Z",
        "peak_time": "2026-01-19T08:00:00Z",
        "description": "Full real space weather event data matching the Analysis standard overview.",
        "data_points": {
            "frames": len(frames),
            "xray": len(final_xray),
            "proton": len(final_proton),
            "solar_wind": len(final_sw),
            "mag": len(final_mag),
            "neutron_monitor": len(final_nm),
        }
    },
    "frames": frames,
    "xray": final_xray,
    "proton": final_proton,
    "solar_wind": final_sw,
    "mag": final_mag,
    "neutron_monitor": final_nm,
}

print(f"Writing payload to {OUT_FILE_BACKEND}...")
with open(OUT_FILE_BACKEND, "w", encoding="utf-8") as f:
    json.dump(payload, f)

if os.path.exists(os.path.dirname(OUT_FILE_FRONTEND)):
    print(f"Writing payload to {OUT_FILE_FRONTEND}...")
    with open(OUT_FILE_FRONTEND, "w", encoding="utf-8") as f:
        json.dump(payload, f)

size_mb = os.path.getsize(OUT_FILE_BACKEND) / (1024 * 1024)
print(f"Done! File size: {size_mb:.2f} MB")
