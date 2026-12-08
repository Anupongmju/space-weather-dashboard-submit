from fastapi import APIRouter
from typing import Optional
from database import get_conn, compute_cutoff_tag
from fetchers.cosmic_fetcher import fetch_neutron, fetch_all_cosmic
import psycopg2.extras

router = APIRouter(prefix="/cosmic", tags=["Cosmic"])

def query(sql, params=()):
    conn = get_conn()
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        cur.execute(sql, params)
        rows = cur.fetchall()
        result = []
        for r in rows:
            d = dict(r)
            tt = d.get('time_tag')
            if tt and isinstance(tt, str) and not tt.endswith('Z'):
                d['time_tag'] = tt.replace(' ', 'T') + 'Z' if 'T' not in tt else tt + 'Z'
            result.append(d)
        return result
    finally:
        conn.close()

@router.post("/fetch")
def fetch_all(): return fetch_all_cosmic()

@router.post("/fetch/{station}")
def fetch_station(station: str, hours: int = 24):
    return {"rows": fetch_neutron(station, hours)}

def format_date_boundary(date_str: str, is_end: bool = False) -> str:
    if not date_str:
        return ""
    date_str = date_str.strip().replace('T', ' ')
    if len(date_str) == 10:
        return f"{date_str} 23:59:59" if is_end else f"{date_str} 00:00:00"
    return date_str

@router.get("/neutron")
def get_neutron(station: str = "OULU", limit: int = 1440, start_date: Optional[str] = None, end_date: Optional[str] = None):
    st_upper = station.upper()

    if st_upper == "PSNM":
        if start_date and end_date:
            s = format_date_boundary(start_date, is_end=False)
            e = format_date_boundary(end_date, is_end=True)
            sql = """
                SELECT time_tag, 'PSNM' as station, nm_corrected as count_rate
                FROM cosmic_psnm 
                WHERE nm_corrected IS NOT NULL
                  AND nm_corrected >= 25000 AND nm_corrected <= 45000
                  AND time_tag >= %s 
                  AND time_tag <= %s
                ORDER BY time_tag ASC
            """
            return query(sql, (s, e))

        if limit <= 0:
            sql = """
                SELECT time_tag, 'PSNM' as station, nm_corrected as count_rate
                FROM cosmic_psnm 
                WHERE nm_corrected IS NOT NULL
                  AND nm_corrected >= 25000 AND nm_corrected <= 45000
                ORDER BY time_tag ASC
            """
            return query(sql)

        max_rows = query(
            "SELECT MAX(time_tag) as max_t FROM cosmic_psnm WHERE nm_corrected IS NOT NULL AND nm_corrected >= 25000 AND nm_corrected <= 45000"
        )
        if not max_rows or not max_rows[0].get("max_t"):
            return []
        cutoff_t = compute_cutoff_tag(max_rows[0]["max_t"], limit)
        sql = """
            SELECT time_tag, 'PSNM' as station, nm_corrected as count_rate
            FROM cosmic_psnm
            WHERE nm_corrected IS NOT NULL
              AND nm_corrected >= 25000 AND nm_corrected <= 45000
              AND time_tag >= %s
            ORDER BY time_tag ASC
        """
        return query(sql, (cutoff_t,))

    elif st_upper in ("MAWSON", "MWSN", "MAW"):
        # Match requested station identifier for frontend compatibility
        st_out = station
        if start_date and end_date:
            s = format_date_boundary(start_date, is_end=False)
            e = format_date_boundary(end_date, is_end=True)
            sql = f"""
                SELECT time_tag, '{st_out}' as station, nm_corrected as count_rate
                FROM cosmic_maw 
                WHERE nm_corrected IS NOT NULL
                  AND nm_corrected >= 9000 AND nm_corrected <= 24000
                  AND time_tag >= %s 
                  AND time_tag <= %s
                ORDER BY time_tag ASC
            """
            return query(sql, (s, e))

        if limit <= 0:
            sql = f"""
                SELECT time_tag, '{st_out}' as station, nm_corrected as count_rate
                FROM cosmic_maw 
                WHERE nm_corrected IS NOT NULL
                  AND nm_corrected >= 9000 AND nm_corrected <= 24000
                ORDER BY time_tag ASC
            """
            return query(sql)

        max_rows = query(
            "SELECT MAX(time_tag) as max_t FROM cosmic_maw WHERE nm_corrected IS NOT NULL AND nm_corrected >= 9000 AND nm_corrected <= 24000"
        )
        if not max_rows or not max_rows[0].get("max_t"):
            return []
        cutoff_t = compute_cutoff_tag(max_rows[0]["max_t"], limit)
        sql = f"""
            SELECT time_tag, '{st_out}' as station, nm_corrected as count_rate
            FROM cosmic_maw
            WHERE nm_corrected IS NOT NULL
              AND nm_corrected >= 9000 AND nm_corrected <= 24000
              AND time_tag >= %s
            ORDER BY time_tag ASC
        """
        return query(sql, (cutoff_t,))

    if start_date and end_date:
        s = format_date_boundary(start_date, is_end=False)
        e = format_date_boundary(end_date, is_end=True)
        sql = """
            SELECT * FROM cosmic_neutron 
            WHERE station=%s 
              AND time_tag >= %s 
              AND time_tag <= %s
            ORDER BY time_tag ASC
        """
        return query(sql, (station, s, e))

    if limit <= 0:
        sql = """
            SELECT * FROM cosmic_neutron 
            WHERE station=%s 
            ORDER BY time_tag ASC
        """
        return query(sql, (station,))

    max_rows = query("SELECT MAX(time_tag) as max_t FROM cosmic_neutron WHERE station = %s", (station,))
    if not max_rows or not max_rows[0].get("max_t"):
        return []
    cutoff_t = compute_cutoff_tag(max_rows[0]["max_t"], limit)
    sql = """
        SELECT * FROM cosmic_neutron
        WHERE station = %s
          AND time_tag >= %s
        ORDER BY time_tag ASC
    """
    return query(sql, (station, cutoff_t))

@router.get("/monthly")
def get_neutron_monthly(station: str = "THUL"):
    st_upper = station.upper()
    if st_upper in ("MAWSON", "MWSN", "MAW"):
        table = "cosmic_maw"
        val_col = "nm_corrected"
        extra_filter = "AND nm_corrected >= 9000 AND nm_corrected <= 24000"
        params = ()
    elif st_upper == "PSNM":
        table = "cosmic_psnm"
        val_col = "nm_corrected"
        extra_filter = "AND nm_corrected >= 25000 AND nm_corrected <= 45000"
        params = ()
    else:
        table = "cosmic_neutron"
        val_col = "count_rate"
        extra_filter = "AND station = %s AND count_rate > 0"
        params = (st_upper,)

    sql = f"""
        SELECT SUBSTR(time_tag, 1, 7) as ym, 
               ROUND(CAST(AVG({val_col}) AS NUMERIC), 1) as count_rate
        FROM {table}
        WHERE {val_col} IS NOT NULL {extra_filter}
        GROUP BY ym
        ORDER BY ym ASC
    """
    return query(sql, params)

@router.get("/gle77/timeline")
def get_gle77_timeline(window: int = 10):
    from routers.gle77_processor import load_and_process_gle77
    valid_window = window if window in (10, 20, 30) else 10
    return load_and_process_gle77(valid_window)