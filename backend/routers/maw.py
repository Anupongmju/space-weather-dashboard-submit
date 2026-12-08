from fastapi import APIRouter
from database import get_conn, compute_cutoff_tag
from fetchers.maw_fetcher import fetch_maw_today, fetch_maw_range, fetch_maw_day
import psycopg2.extras

router = APIRouter(prefix="/maw", tags=["MAW"])

def query(sql, params=()):
    conn = get_conn()
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(sql, params)
        rows = cur.fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()

from typing import Optional

def format_date_boundary(date_str: str, is_end: bool = False) -> str:
    if not date_str:
        return ""
    date_str = date_str.strip().replace('T', ' ')
    if len(date_str) == 10:
        return f"{date_str} 23:59:59" if is_end else f"{date_str} 00:00:00"
    return date_str

@router.post("/fetch/today")
def fetch_today(): return fetch_maw_today()

@router.post("/fetch/range")
def fetch_range(days: int = 7): return fetch_maw_range(days)

@router.post("/fetch/{year}/{doy}")
def fetch_specific(year: int, doy: int):
    count, err = fetch_maw_day(year, doy)
    return {"year": year, "doy": doy, "rows": count, "error": err}

import datetime

def sanitize_row(r):
    year = r.get('year')
    if not year and r.get('time_tag'):
        try:
            year = int(r['time_tag'][:4])
        except Exception:
            pass

    max_cutoff = 24000 if (year and year <= 2024) else 18000
    min_cutoff = 9000

    if r.get('nm_corrected') is not None and (r['nm_corrected'] > max_cutoff or r['nm_corrected'] < min_cutoff):
        r['nm_corrected'] = None

    if r.get('nm_uncorrected') is not None and (r['nm_uncorrected'] > (max_cutoff + 3000) or r['nm_uncorrected'] < min_cutoff):
        r['nm_uncorrected'] = None

    if r.get('time_tag'):
        t = str(r['time_tag']).strip()
        if not t.endswith('Z') and 'T' not in t:
            r['time_tag'] = t.replace(' ', 'T') + 'Z'
        elif not t.endswith('Z'):
            r['time_tag'] = t + 'Z'

    return r

def decimate(rows, max_points=2200):
    n = len(rows)
    if n <= max_points:
        return [sanitize_row(r) for r in rows]
    step = (n + max_points - 1) // max_points
    return [sanitize_row(r) for r in rows[::step]]

@router.get("/data")
def get_data(limit: int = 1440, start_date: Optional[str] = None, end_date: Optional[str] = None, full_resolution: bool = False):
    if start_date and end_date:
        s = format_date_boundary(start_date, is_end=False)
        e = format_date_boundary(end_date, is_end=True)
        use_hourly = False
        if not full_resolution:
            try:
                d0 = datetime.date.fromisoformat(s[:10])
                d1 = datetime.date.fromisoformat(e[:10])
                if (d1 - d0).days > 14:
                    use_hourly = True
            except Exception:
                pass

        if use_hourly:
            sql = """
                SELECT * FROM cosmic_maw 
                WHERE time_tag >= %s AND time_tag <= %s AND minute = 0 AND nm_corrected > 0
                ORDER BY time_tag ASC
            """
        else:
            sql = """
                SELECT * FROM cosmic_maw 
                WHERE time_tag >= %s AND time_tag <= %s AND nm_corrected > 0
                ORDER BY time_tag ASC
            """
        rows = query(sql, (s, e))
        return [sanitize_row(r) for r in rows] if full_resolution else decimate(rows)

    if limit <= 0:
        sql = "SELECT * FROM cosmic_maw WHERE minute = 0 AND nm_corrected > 0 ORDER BY time_tag ASC"
        return decimate(query(sql))

    max_row = query("SELECT MAX(time_tag) as max_t FROM cosmic_maw WHERE nm_corrected > 0")
    if not max_row or not max_row[0]['max_t']:
        return []
    max_t_str = max_row[0]['max_t']
    max_dt = datetime.datetime.fromisoformat(max_t_str.replace(' ', 'T'))
    cutoff_str = (max_dt - datetime.timedelta(minutes=limit)).strftime("%Y-%m-%d %H:%M:%S")

    if limit > 14400:
        sql = """
            SELECT * FROM cosmic_maw 
            WHERE time_tag >= %s AND time_tag <= %s
              AND minute = 0 AND nm_corrected > 0
            ORDER BY time_tag ASC
        """
    else:
        sql = """
            SELECT * FROM cosmic_maw 
            WHERE time_tag >= %s AND time_tag <= %s
              AND nm_corrected > 0
            ORDER BY time_tag ASC
        """
    rows = query(sql, (cutoff_str, max_t_str))
    return [sanitize_row(r) for r in rows] if full_resolution else decimate(rows)

@router.get("/data/range")
def get_data_range(start: str, end: str):
    return get_data(limit=0, start_date=start, end_date=end)

@router.get("/dates")
def get_dates():
    return query(
        """SELECT substr(time_tag,1,10) as date, COUNT(*) as records,
           MAX(nm_corrected) as max_count, MIN(nm_corrected) as min_count,
           AVG(pressure) as avg_pressure
           FROM cosmic_maw
           WHERE nm_corrected > 0
           GROUP BY substr(time_tag,1,10)
           ORDER BY date DESC"""
    )

@router.get("/scatter")
def get_scatter(limit: int = 1440, start_date: Optional[str] = None, end_date: Optional[str] = None):
    if start_date and end_date:
        s = format_date_boundary(start_date, is_end=False)
        e = format_date_boundary(end_date, is_end=True)
        sql = """
            SELECT time_tag, pressure, nm_uncorrected, nm_corrected, bare_uncorrected, bare_corrected, leader_cor
            FROM cosmic_maw 
            WHERE pressure > 0 AND nm_uncorrected > 0
              AND time_tag >= %s AND time_tag <= %s
            ORDER BY time_tag ASC
        """
        return query(sql, (s, e))

    max_rows = query("SELECT MAX(time_tag) as max_t FROM cosmic_maw WHERE nm_uncorrected > 0")
    if not max_rows or not max_rows[0].get("max_t"):
        return []
    max_t = max_rows[0]["max_t"]
    cutoff_t = compute_cutoff_tag(max_t, limit)
    sql = """
        SELECT time_tag, pressure, nm_uncorrected, nm_corrected, bare_uncorrected, bare_corrected, leader_cor
        FROM cosmic_maw
        WHERE pressure > 0 AND nm_uncorrected > 0
          AND time_tag >= %s
          AND time_tag <= %s
        ORDER BY time_tag ASC
    """
    return query(sql, (cutoff_t, max_t))

import json
from pathlib import Path
REGRESSION_FILE = Path(__file__).resolve().parent.parent / "data" / "maw_regression.json"

@router.get("/regression")
def get_regression():
    if REGRESSION_FILE.exists():
        with open(REGRESSION_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"error": "Regression file not found", "channels": {}}