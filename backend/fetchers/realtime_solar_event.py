import re
import time
import asyncio
from typing import Any
from datetime import datetime, timezone, timedelta
import httpx
from database import get_conn
import psycopg2.extras

_cache_by_days = {}  # { days: {"data": result, "time": timestamp} }
_soho_archive_cache = {}  # { url: [ (dt, iso, date_str, url) ] }
CACHE_TTL_SECONDS = 60  # 1 minute cache

def parse_lasco_time(url: str):
    m = re.search(r'(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})', url)
    if m:
        y, mo, d, h, mi = m.groups()
        try:
            dt = datetime(int(y), int(mo), int(d), int(h), int(mi), tzinfo=timezone.utc)
            iso = f"{y}-{mo}-{d}T{h}:{mi}:00Z"
            date_str = f"{y}-{mo}-{d} {h}:{mi} UTC"
            return dt, iso, date_str
        except Exception:
            return None, None, None
    return None, None, None

def determine_flare_class(flux: float) -> str:
    if not flux or flux <= 0:
        return "B-Class"
    if flux >= 1e-4:
        return f"X{(flux / 1e-4):.1f}"
    if flux >= 1e-5:
        return f"M{(flux / 1e-5):.1f}"
    if flux >= 1e-6:
        return f"C{(flux / 1e-6):.1f}"
    if flux >= 1e-7:
        return f"B{(flux / 1e-7):.1f}"
    return f"A{(flux / 1e-8):.1f}"

def query_db(sql: str, params: tuple = ()):
    try:
        conn = get_conn()
        try:
            cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
            cur.execute(sql, params)
            rows = cur.fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()
    except Exception as e:
        print(f"[realtime_solar_event] DB Query Error: {e}")
        return []

def normalize_iso(time_val: Any = None) -> str:
    if not time_val:
        return ""
    s = str(time_val).strip()
    if " " in s:
        s = s.replace(" ", "T")
    if "Z" not in s and "+" not in s:
        s += "Z"
    return s

async def fetch_soho_day_images(client: httpx.AsyncClient, yyyymmdd: str, camera: str):
    """
    Fetches list of 512px images for a specific date from SOHO REPROCESSING archive.
    URL: https://soho.nascom.nasa.gov/data/REPROCESSING/Completed/{yyyy}/{camera}/{yyyymmdd}/
    """
    yyyy = yyyymmdd[:4]
    base_url = f"https://soho.nascom.nasa.gov/data/REPROCESSING/Completed/{yyyy}/{camera}/{yyyymmdd}/"
    if base_url in _soho_archive_cache:
        return _soho_archive_cache[base_url]

    try:
        r = await client.get(base_url, timeout=7.0)
        if r.status_code == 200:
            pattern = rf'({yyyymmdd}_\d{{4}}_{camera}_512\.jpg)'
            matches = sorted(set(re.findall(pattern, r.text)))
            results = []
            for fname in matches:
                time_match = re.search(r'(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})', fname)
                if time_match:
                    y, mo, d, h, mi = time_match.groups()
                    dt = datetime(int(y), int(mo), int(d), int(h), int(mi), tzinfo=timezone.utc)
                    iso = f"{y}-{mo}-{d}T{h}:{mi}:00Z"
                    date_str = f"{y}-{mo}-{d} {h}:{mi} UTC"
                    img_url = f"{base_url}{fname}"
                    results.append((dt, iso, date_str, img_url))
            _soho_archive_cache[base_url] = results
            return results
    except Exception as e:
        print(f"[realtime_solar_event] SOHO archive fetch failed for {base_url}: {e}")

    _soho_archive_cache[base_url] = []
    return []

async def fetch_realtime_solar_event_data(days: int = 1):
    global _cache_by_days
    if days not in (1, 3, 7):
        days = 1

    now = time.time()
    cached = _cache_by_days.get(days)
    if cached and (now - cached["time"]) < CACHE_TTL_SECONDS:
        return cached["data"]

    headers = {"User-Agent": "SpaceWeatherDashboard/1.0"}
    timeout = 10.0

    # 1. Fetch SOHO LASCO C2 and C3 frames from NOAA SWPC
    async with httpx.AsyncClient(timeout=timeout, headers=headers) as client:
        resps = await asyncio.gather(
            client.get("https://services.swpc.noaa.gov/products/animations/lasco-c2.json"),
            client.get("https://services.swpc.noaa.gov/products/animations/lasco-c3.json"),
            return_exceptions=True
        )

        r_c2, r_c3 = resps
        c2_raw = r_c2.json() if isinstance(r_c2, httpx.Response) and r_c2.status_code == 200 else []
        c3_raw = r_c3.json() if isinstance(r_c3, httpx.Response) and r_c3.status_code == 200 else []

        c2_list = []
        for item in c2_raw:
            url = item.get("url", "")
            dt, iso, date_str = parse_lasco_time(url)
            if dt:
                c2_list.append((dt, iso, date_str, f"https://services.swpc.noaa.gov{url}"))

        c3_list = []
        for item in c3_raw:
            url = item.get("url", "")
            dt, iso, date_str = parse_lasco_time(url)
            if dt:
                c3_list.append((dt, iso, date_str, f"https://services.swpc.noaa.gov{url}"))

        # If user requested 3d or 7d, fetch previous days from SOHO REPROCESSING archive
        if days > 1:
            now_utc = datetime.now(timezone.utc)
            past_dates = [(now_utc - timedelta(days=i)).strftime("%Y%m%d") for i in range(1, days)]
            tasks_c2 = [fetch_soho_day_images(client, d_str, "c2") for d_str in past_dates]
            tasks_c3 = [fetch_soho_day_images(client, d_str, "c3") for d_str in past_dates]
            
            all_archive_resps = await asyncio.gather(*tasks_c2, *tasks_c3, return_exceptions=True)
            n_d = len(past_dates)
            for res in all_archive_resps[:n_d]:
                if isinstance(res, list):
                    c2_list.extend(res)
            for res in all_archive_resps[n_d:]:
                if isinstance(res, list):
                    c3_list.extend(res)

    # Deduplicate & Sort chronologically
    c2_dict = {}
    for item in c2_list:
        c2_dict[item[1]] = item
    c2_list = sorted(c2_dict.values(), key=lambda x: x[0])

    c3_dict = {}
    for item in c3_list:
        c3_dict[item[1]] = item
    c3_list = sorted(c3_dict.values(), key=lambda x: x[0])

    all_frames = []
    for dt2, iso2, date_str2, url2 in c2_list:
        if c3_list:
            best_c3 = min(c3_list, key=lambda it: abs((it[0] - dt2).total_seconds()))
            url3 = best_c3[3]
        else:
            url3 = url2
        all_frames.append({
            "timestamp": iso2,
            "date_str": date_str2,
            "c2_url": url2,
            "c3_url": url3,
            "phase": "Live Tracking"
        })

    # Step downsampling to maintain responsive UI (~80-96 frames max)
    if len(all_frames) > 96:
        step = max(1, len(all_frames) // 90)
        sampled = all_frames[::step]
        if all_frames and (not sampled or sampled[-1]["timestamp"] != all_frames[-1]["timestamp"]):
            sampled.append(all_frames[-1])
        frames = sampled
    else:
        frames = all_frames

    if not frames:
        now_dt = datetime.now(timezone.utc)
        iso_now = now_dt.strftime("%Y-%m-%dT%H:%M:00Z")
        frames.append({
            "timestamp": iso_now,
            "date_str": now_dt.strftime("%Y-%m-%d %H:%M UTC"),
            "c2_url": "https://services.swpc.noaa.gov/images/animations/lasco-c2/latest.jpg",
            "c3_url": "https://services.swpc.noaa.gov/images/animations/lasco-c3/latest.jpg",
            "phase": "Live Latest"
        })

    # Time boundaries
    now_dt = datetime.now(timezone.utc)
    db_start_dt = now_dt - timedelta(days=days)
    db_start_space = db_start_dt.strftime("%Y-%m-%d 00:00:00")
    db_end_space = (now_dt + timedelta(days=1)).strftime("%Y-%m-%d 23:59:59")
    db_start_iso = db_start_dt.strftime("%Y-%m-%dT00:00:00Z")
    db_end_iso = (now_dt + timedelta(days=1)).strftime("%Y-%m-%dT23:59:59Z")

    # 2. Query Solar Wind Plasma (DB FIRST: ace_swepam)
    solar_wind_points = []
    db_sw = query_db("""
        SELECT time_tag, bulk_speed as speed, proton_density as density, ion_temp as temperature
        FROM ace_swepam
        WHERE time_tag >= %s AND time_tag <= %s
          AND bulk_speed > 0 AND bulk_speed < 2500
        ORDER BY time_tag ASC
    """, (db_start_space, db_end_space))

    if db_sw and len(db_sw) > 10:
        step_w = max(1, len(db_sw) // 800)
        for row in db_sw[::step_w]:
            dens = row.get("density")
            spd = row.get("speed")
            temp = row.get("temperature")
            solar_wind_points.append({
                "time": normalize_iso(row.get("time_tag")),
                "density": float(dens) if dens is not None and float(dens) >= 0 else 0.0,
                "speed": float(spd) if spd is not None else 0.0,
                "temperature": float(temp) if temp is not None and float(temp) >= 0 else 0.0
            })
    else:
        # Fallback to live NOAA RTSW wind
        try:
            r = httpx.get("https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json", timeout=6.0, headers=headers)
            if r.status_code == 200:
                active_wind = [d for d in r.json() if d.get("active") is True]
                step_w = max(1, len(active_wind) // 800)
                for d in active_wind[::step_w]:
                    spd = d.get("proton_speed")
                    dens = d.get("proton_density")
                    temp = d.get("proton_temperature")
                    if spd is not None and float(spd) > 0:
                        solar_wind_points.append({
                            "time": normalize_iso(d.get("time_tag")),
                            "density": float(dens) if dens is not None and float(dens) >= 0 else 0.0,
                            "speed": float(spd),
                            "temperature": float(temp) if temp is not None and float(temp) >= 0 else 0.0
                        })
        except Exception as e:
            print(f"[realtime_solar_event] SW fallback error: {e}")

    # 3. Query IMF Magnetic Field (DB FIRST: ace_mag)
    mag_points = []
    db_mag = query_db("""
        SELECT time_tag, bx, by, bz, bt
        FROM ace_mag
        WHERE time_tag >= %s AND time_tag <= %s
        ORDER BY time_tag ASC
    """, (db_start_space, db_end_space))

    if db_mag and len(db_mag) > 10:
        step_m = max(1, len(db_mag) // 800)
        for row in db_mag[::step_m]:
            mag_points.append({
                "time": normalize_iso(row.get("time_tag")),
                "bx": float(row.get("bx") or 0.0),
                "by": float(row.get("by") or 0.0),
                "bz": float(row.get("bz") or 0.0),
                "bt": float(row.get("bt") or 0.0)
            })
    else:
        # Fallback to live NOAA RTSW mag
        try:
            r = httpx.get("https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json", timeout=6.0, headers=headers)
            if r.status_code == 200:
                active_mag = [d for d in r.json() if d.get("active") is True]
                step_m = max(1, len(active_mag) // 800)
                for d in active_mag[::step_m]:
                    mag_points.append({
                        "time": normalize_iso(d.get("time_tag")),
                        "bx": float(d.get("bx_gsm") or d.get("bx_gse") or 0.0),
                        "by": float(d.get("by_gsm") or d.get("by_gse") or 0.0),
                        "bz": float(d.get("bz_gsm") or d.get("bz_gse") or 0.0),
                        "bt": float(d.get("bt") or 0.0)
                    })
        except Exception as e:
            print(f"[realtime_solar_event] MAG fallback error: {e}")

    # 4. Query GOES X-Ray Flux (DB FIRST: goes_xray with ISO time format)
    xray_points = []
    max_xrs_long = 0.0
    db_xray = query_db("""
        SELECT time_tag, flux_long as xrs_long, flux_short as xrs_short
        FROM goes_xray
        WHERE time_tag >= %s AND time_tag <= %s
        ORDER BY time_tag ASC
    """, (db_start_iso, db_end_iso))

    if db_xray and len(db_xray) > 10:
        step_x = max(1, len(db_xray) // 800)
        for row in db_xray[::step_x]:
            fl = row.get("xrs_long")
            fs = row.get("xrs_short")
            fl_val = float(fl) if fl is not None else None
            fs_val = float(fs) if fs is not None else None
            if fl_val and fl_val > max_xrs_long:
                max_xrs_long = fl_val
            xray_points.append({
                "time": normalize_iso(row.get("time_tag")),
                "xrs_long": fl_val,
                "xrs_short": fs_val
            })
    else:
        try:
            r = httpx.get("https://services.swpc.noaa.gov/json/goes/primary/xrays-3-day.json", timeout=6.0, headers=headers)
            if r.status_code == 200:
                xb = {}
                for d in r.json():
                    tt = normalize_iso(d.get("time_tag"))
                    en = d.get("energy", "")
                    fl = float(d.get("flux") or 0.0)
                    if tt not in xb:
                        xb[tt] = {"time": tt, "xrs_long": None, "xrs_short": None}
                    if "0.1-0.8" in en or "1-8" in en:
                        xb[tt]["xrs_long"] = fl
                        if fl > max_xrs_long: max_xrs_long = fl
                    elif "0.05-0.4" in en or "0.5-4" in en:
                        xb[tt]["xrs_short"] = fl
                    s_keys = sorted(xb.keys())
                    step_x = max(1, len(s_keys) // 800)
                    xray_points = [xb[k] for k in s_keys[::step_x]]
        except Exception as e:
            print(f"[realtime_solar_event] X-ray fallback error: {e}")

    # 5. Query GOES Integral Protons (DB FIRST: goes_proton with ISO time format)
    proton_points = []
    max_p10 = 0.0
    channel_map = {
        ">=1 MeV": "p1",
        ">=5 MeV": "p5",
        ">=10 MeV": "p10",
        ">=30 MeV": "p30",
        ">=50 MeV": "p50",
        ">=60 MeV": "p60",
        ">=100 MeV": "p100",
        ">=500 MeV": "p500"
    }

    db_prot = query_db("""
        SELECT time_tag, energy, flux
        FROM goes_proton
        WHERE time_tag >= %s AND time_tag <= %s
          AND energy IN ('>=1 MeV', '>=5 MeV', '>=10 MeV', '>=30 MeV', '>=50 MeV', '>=60 MeV', '>=100 MeV', '>=500 MeV')
        ORDER BY time_tag ASC
    """, (db_start_iso, db_end_iso))

    if db_prot and len(db_prot) > 10:
        prot_by_time = {}
        for row in db_prot:
            tt = normalize_iso(row.get("time_tag"))
            en = str(row.get("energy", "")).strip()
            ch_key = channel_map.get(en)
            if not ch_key:
                continue
            fl = row.get("flux")
            fl_val = float(fl) if fl is not None and float(fl) > 0 else None
            if tt not in prot_by_time:
                prot_by_time[tt] = {
                    "time": tt,
                    "p1": None, "p5": None, "p10": None, "p30": None,
                    "p50": None, "p60": None, "p100": None, "p500": None
                }
            prot_by_time[tt][ch_key] = fl_val
            if ch_key == "p10" and fl_val and fl_val > max_p10:
                max_p10 = fl_val

        s_prot = sorted(prot_by_time.keys())
        step_p = max(1, len(s_prot) // 800)
        proton_points = [prot_by_time[k] for k in s_prot[::step_p]]
    else:
        try:
            r = httpx.get("https://services.swpc.noaa.gov/json/goes/primary/integral-protons-3-day.json", timeout=6.0, headers=headers)
            if r.status_code == 200:
                prot_by_time = {}
                for d in r.json():
                    tt = normalize_iso(d.get("time_tag"))
                    en = str(d.get("energy", "")).strip()
                    ch_key = channel_map.get(en)
                    if not ch_key: continue
                    fl = d.get("flux")
                    fl_val = float(fl) if fl is not None and float(fl) > 0 else None
                    if tt not in prot_by_time:
                        prot_by_time[tt] = {
                            "time": tt,
                            "p1": None, "p5": None, "p10": None, "p30": None,
                            "p50": None, "p60": None, "p100": None, "p500": None
                        }
                    prot_by_time[tt][ch_key] = fl_val
                    if ch_key == "p10" and fl_val and fl_val > max_p10:
                        max_p10 = fl_val
                s_prot = sorted(prot_by_time.keys())
                step_p = max(1, len(s_prot) // 800)
                proton_points = [prot_by_time[k] for k in s_prot[::step_p]]
        except Exception as e:
            print(f"[realtime_solar_event] Proton fallback error: {e}")

    # 6. Query Neutron Monitor (DB FIRST: cosmic_neutron station OULU)
    neutron_points = []
    db_nm = query_db("""
        SELECT time_tag, station, count_rate
        FROM cosmic_neutron
        WHERE time_tag >= %s AND time_tag <= %s
          AND station = 'OULU'
        ORDER BY time_tag ASC
    """, (db_start_space, db_end_space))

    if db_nm and len(db_nm) > 10:
        rates = [float(r["count_rate"]) for r in db_nm if r.get("count_rate") and float(r["count_rate"]) > 0]
        avg_rate = (sum(rates) / len(rates)) if rates else 100.0
        step_n = max(1, len(db_nm) // 800)
        for row in db_nm[::step_n]:
            rate = float(row.get("count_rate") or avg_rate)
            rel_pct = round(((rate - avg_rate) / avg_rate) * 100, 2)
            neutron_points.append({
                "time": normalize_iso(row.get("time_tag")),
                "station": "OULU",
                "rate": round(rate, 1),
                "relative_percent": rel_pct
            })
    else:
        for f in frames[::2]:
            neutron_points.append({
                "time": f["timestamp"],
                "station": "OULU",
                "rate": 100.0,
                "relative_percent": 0.0
            })

    # 7. Harmonize / Synchronize all streams to the common latest available timestamp
    # Whichever active stream has the earliest latest timestamp, cap all streams to that common point
    # so every single graph and frame ends at the exact same vertical line (no gaps or uneven cutoffs).
    stream_ends = []
    if frames:
        stream_ends.append(normalize_iso(frames[-1]["timestamp"]))
    if xray_points:
        stream_ends.append(normalize_iso(xray_points[-1]["time"]))
    if proton_points:
        stream_ends.append(normalize_iso(proton_points[-1]["time"]))
    if solar_wind_points:
        stream_ends.append(normalize_iso(solar_wind_points[-1]["time"]))
    if mag_points:
        stream_ends.append(normalize_iso(mag_points[-1]["time"]))
    if neutron_points:
        stream_ends.append(normalize_iso(neutron_points[-1]["time"]))

    if stream_ends:
        common_cutoff = min(stream_ends)

        frames = [f for f in frames if normalize_iso(f["timestamp"]) <= common_cutoff]
        xray_points = [p for p in xray_points if normalize_iso(p["time"]) <= common_cutoff]
        proton_points = [p for p in proton_points if normalize_iso(p["time"]) <= common_cutoff]
        solar_wind_points = [p for p in solar_wind_points if normalize_iso(p["time"]) <= common_cutoff]
        mag_points = [p for p in mag_points if normalize_iso(p["time"]) <= common_cutoff]
        neutron_points = [p for p in neutron_points if normalize_iso(p["time"]) <= common_cutoff]

        if not frames and stream_ends:
            frames.append({
                "timestamp": common_cutoff,
                "date_str": common_cutoff.replace("T", " ")[:16] + " UTC",
                "c2_url": "https://services.swpc.noaa.gov/images/animations/lasco-c2/latest.jpg",
                "c3_url": "https://services.swpc.noaa.gov/images/animations/lasco-c3/latest.jpg",
                "phase": "Live Tracking"
            })
    else:
        common_cutoff = now_dt.strftime("%Y-%m-%dT%H:%M:00Z")

    start_time_iso = frames[0]["timestamp"] if frames else db_start_iso
    end_time_iso = frames[-1]["timestamp"] if frames else common_cutoff

    cadence_str = "15m" if days == 1 else ("45m" if days == 3 else "2h")
    event_meta = {
        "id": f"realtime-{days}d",
        "title": f"Real-time SOHO LASCO CME & Space Weather Monitor ({days}D Range)",
        "title_th": f"การติดตามภาพ CME จาก SOHO LASCO และสภาพอวกาศแบบ Real-time (ช่วง {days} วัน)",
        "time_range": f"{days}d",
        "frame_count": len(frames),
        "cadence": cadence_str,
        "start_time": start_time_iso,
        "end_time": end_time_iso,
        "peak_time": frames[len(frames) // 2]["timestamp"] if frames else start_time_iso,
        "peak_proton_p10": round(max_p10, 2),
        "flare_class": determine_flare_class(max_xrs_long),
        "forbush_decrease_depth": "---",
        "cme_type": f"Live Stream / Database Sync ({days}D - {cadence_str} Step)"
    }

    result = {
        "event_meta": event_meta,
        "frames": frames,
        "xray": xray_points,
        "proton": proton_points,
        "solar_wind": solar_wind_points,
        "mag": mag_points,
        "neutron_monitor": neutron_points
    }

    _cache_by_days[days] = {"data": result, "time": now}
    return result
