import threading
import time
import httpx
import os
from datetime import datetime, timezone

def ping_self():
    url = os.getenv("RENDER_EXTERNAL_URL", "")
    if not url: return
    try:
        httpx.get(f"{url}/", timeout=10)
        print("[Ping] Self-ping successful")
    except Exception as e:
        print(f"[Ping] Failed: {e}")

def fetch_realtime():
    """ดึงข้อมูล ACE/GOES/Cosmic/Radiation ทุก 5 นาที"""
    try:
        from fetchers.ace_fetcher import fetch_all_ace
        from fetchers.goes_fetcher import fetch_all_goes
        from fetchers.cosmic_fetcher import fetch_all_cosmic
        from fetchers.stereo_fetcher import fetch_stereo_particles
        from fetchers.solar1_fetcher import fetch_solar1_rtsw
        from fetchers.crater_fetcher import fetch_crater_doserates
        from fetchers.kp_fetcher import fetch_kp_index
        fetch_all_ace()
        fetch_all_goes()
        fetch_all_cosmic()
        fetch_stereo_particles()
        fetch_solar1_rtsw()
        fetch_crater_doserates()
        fetch_kp_index()
        print(f"[Scheduler] Realtime data updated: {datetime.now(timezone.utc)}")
    except Exception as e:
        print(f"[Scheduler] Realtime Error: {e}")

def start_scheduler():

    # ── Thread 1: ACE/GOES/Cosmic ทุก 5 นาที + ping ────────────────────────
    def realtime_job():
        while True:
            try:
                fetch_realtime()
                ping_self()
            except Exception as e:
                print(f"[Scheduler] Critical Realtime Job Error: {e}")
            time.sleep(5 * 60)  # ทุก 5 นาที

    # ── Thread 2: MAW & ENLIL ทุก 1 ชั่วโมง / 6 ชั่วโมง ─────────────
    def maw_job():
        # Stagger startup by 45s to avoid RAM/CPU spike alongside ACE backfill on low-memory instances
        time.sleep(45)
        enlil_counter = 0
        while True:
            try:
                try:
                    from fetchers.maw_fetcher import fetch_maw_range
                    result = fetch_maw_range(days=3)
                    print(f"[Scheduler] MAW auto-fetch (3 days): {len(result)} days processed")
                except Exception as e:
                    print(f"[Scheduler] MAW Error: {e}")

                if enlil_counter % 6 == 0:
                    try:
                        from fetchers.enlil_fetcher import fetch_latest_enlil_video
                        enlil_res = fetch_latest_enlil_video()
                        print(f"[Scheduler] ENLIL video fetch: {enlil_res.get('status')}")
                    except Exception as e:
                        print(f"[Scheduler] ENLIL Error: {e}")
                enlil_counter += 1
            except Exception as e:
                print(f"[Scheduler] Critical MAW Job Error: {e}")

            time.sleep(3600)

    # ── Startup Job: Check and backfill gaps from shutdown/offline ──────────
    def startup_gap_check():
        try:
            print("[Scheduler] Running startup gap check for ACE & telemetry...")
            from fetchers.ace_fetcher import backfill_ace_gap
            backfill_ace_gap(max_days=7, force=True)
        except Exception as e:
            print(f"[Scheduler] Startup gap check error: {e}")

    # ── Thread 3 (Opt-in): Daily Downsampling for Cloud / Supabase Free Tier ──
    from downsampler import is_downsampling_enabled, run_downsampling

    def downsampling_job():
        # Wait 5 minutes after boot so startup backfill & initial fetches finish first
        time.sleep(5 * 60)
        while True:
            try:
                run_downsampling(dry_run=False)
            except Exception as e:
                print(f"[Scheduler] Downsampling Error: {e}")
            time.sleep(24 * 3600)  # รันวันละ 1 ครั้ง

    # รัน threads พร้อมกัน
    t_startup = threading.Thread(target=startup_gap_check, daemon=True)
    t1 = threading.Thread(target=realtime_job, daemon=True)
    t2 = threading.Thread(target=maw_job,      daemon=True)
    t_startup.start()
    t1.start()
    t2.start()

    if is_downsampling_enabled():
        t3 = threading.Thread(target=downsampling_job, daemon=True)
        t3.start()
        print("[Scheduler] Started — Realtime every 5min + MAW hourly + ENLIL every 6h + Startup Gap Fill + Daily Downsampling [ENABLED]")
    else:
        print("[Scheduler] Started — Realtime every 5min + MAW hourly + ENLIL every 6h + Startup Gap Fill (Downsampling DISABLED; set ENABLE_DOWNSAMPLING=true to enable)")