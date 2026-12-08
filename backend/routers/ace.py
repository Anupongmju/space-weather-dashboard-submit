import threading
from fastapi import APIRouter
from typing import Optional
from database import get_conn, compute_cutoff_tag
from fetchers.ace_fetcher import fetch_all_ace, fetch_swepam, fetch_mag, fetch_epam, fetch_sis
import psycopg2.extras

router = APIRouter(prefix="/ace", tags=["ACE"])
_backfill_lock = threading.Lock()

def query(sql, params=()):
    conn = get_conn()
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(sql, params)
        rows = cur.fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()

@router.post("/fetch")
def fetch_all(): return fetch_all_ace()

@router.post("/fetch/swepam")
def fetch_sw(): return {"rows": fetch_swepam()}

@router.post("/fetch/mag")
def fetch_mg(): return {"rows": fetch_mag()}

@router.post("/fetch/epam")
def fetch_ep(): return {"rows": fetch_epam()}

@router.post("/fetch/sis")
def fetch_si(): return {"rows": fetch_sis()}

@router.post("/backfill")
def backfill_ace_data(start_date: str, end_date: str):
    from datetime import datetime
    from backfill_ace_soho import backfill_date_range
    s = datetime.strptime(start_date, "%Y-%m-%d")
    e = datetime.strptime(end_date, "%Y-%m-%d")
    backfill_date_range(s, e)
    return {"status": "success", "start": start_date, "end": end_date}

def format_date_boundary(date_str: str, is_end: bool = False) -> str:
    if not date_str:
        return ""
    date_str = date_str.strip().replace('T', ' ')
    if len(date_str) == 10:
        return f"{date_str} 23:59:59" if is_end else f"{date_str} 00:00:00"
    return date_str

def get_time_filtered_query(table_name: str, limit: int = 1440, start_date: Optional[str] = None, end_date: Optional[str] = None):
    if start_date and end_date:
        s = format_date_boundary(start_date, is_end=False)
        e = format_date_boundary(end_date, is_end=True)
        rows = query(
            f"""SELECT * FROM {table_name} 
               WHERE time_tag >= %s 
                 AND time_tag <= %s
               ORDER BY time_tag ASC""",
            (s, e)
        )
        if not rows:
            try:
                from datetime import datetime
                from backfill_ace_soho import backfill_date_range
                s_dt = datetime.strptime(start_date[:10], "%Y-%m-%d")
                e_dt = datetime.strptime(end_date[:10], "%Y-%m-%d")
                if 0 <= (e_dt - s_dt).days <= 31:
                    with _backfill_lock:
                        # Double-check if previous thread completed the backfill
                        rows = query(
                            f"""SELECT * FROM {table_name} 
                               WHERE time_tag >= %s 
                                 AND time_tag <= %s
                               ORDER BY time_tag ASC""",
                            (s, e)
                        )
                        if not rows:
                            backfill_date_range(s_dt, e_dt)
                            rows = query(
                                f"""SELECT * FROM {table_name} 
                                   WHERE time_tag >= %s 
                                     AND time_tag <= %s
                                   ORDER BY time_tag ASC""",
                                (s, e)
                            )
            except Exception as err:
                print(f"[Auto-Fetch ACE Error]: {err}")
        return rows
    max_rows = query(f"SELECT MAX(time_tag) as max_t FROM {table_name}")
    if not max_rows or not max_rows[0].get("max_t"):
        return []
    cutoff_t = compute_cutoff_tag(max_rows[0]["max_t"], limit)
    return query(
        f"""SELECT * FROM {table_name}
        WHERE time_tag >= %s
        ORDER BY time_tag ASC""",
        (cutoff_t,)
    )

@router.get("/swepam")
def get_swepam(limit: int = 1440, start_date: Optional[str] = None, end_date: Optional[str] = None):
    return get_time_filtered_query("ace_swepam", limit, start_date, end_date)

@router.get("/mag")
def get_mag(limit: int = 1440, start_date: Optional[str] = None, end_date: Optional[str] = None):
    return get_time_filtered_query("ace_mag", limit, start_date, end_date)

@router.get("/epam")
def get_epam(limit: int = 1440, start_date: Optional[str] = None, end_date: Optional[str] = None):
    return get_time_filtered_query("ace_epam", limit, start_date, end_date)

@router.get("/sis")
def get_sis(limit: int = 1440, start_date: Optional[str] = None, end_date: Optional[str] = None):
    return get_time_filtered_query("ace_sis", limit, start_date, end_date)