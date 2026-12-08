import datetime
import math
import os
import re
import sqlite3
import time
from typing import Any, Iterable, List, Optional, Sequence, Tuple

import httpx
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")

try:
    import psycopg2
    import psycopg2.extras
    import psycopg2.pool
    from psycopg2.extensions import connection as PsyConnection
except ImportError:  # Allow running D1-only environments without psycopg2 installed
    psycopg2 = None  # type: ignore
    PsyConnection = object  # type: ignore

# Cloudflare D1 limits each prepared SQL statement to at most 100 bound parameters
D1_MAX_BIND_PARAMS = 90

_PCT_TOKEN_RE = re.compile(r"%%|%s")


def get_db_backend() -> str:
    """
    Determine active database backend:
      - 'd1'       when DB_BACKEND=d1 OR all 3 Cloudflare D1 env vars are configured
      - 'sqlite'   when DB_BACKEND=sqlite (local SQLite simulation/testing)
      - 'postgres' default (local Docker / Supabase / standard PostgreSQL)
    """
    explicit = os.getenv("DB_BACKEND", "").strip().lower()
    if explicit in ("d1", "sqlite", "postgres"):
        return explicit

    if (
        os.getenv("CLOUDFLARE_ACCOUNT_ID")
        and os.getenv("CLOUDFLARE_D1_DATABASE_ID")
        and os.getenv("CLOUDFLARE_API_TOKEN")
    ):
        return "d1"
    return "postgres"


def is_sqlite_backend() -> bool:
    return get_db_backend() in ("d1", "sqlite")


def compute_cutoff_tag(max_t: str, minutes: int) -> str:
    """Subtract `minutes` from an ISO/space time_tag string while preserving its exact format."""
    raw = str(max_t).strip()
    has_t = "T" in raw
    has_z = raw.endswith("Z")
    clean = raw.replace("T", " ").rstrip("Z").split(".")[0]
    dt = datetime.datetime.strptime(clean, "%Y-%m-%d %H:%M:%S")
    cutoff = dt - datetime.timedelta(minutes=minutes)
    fmt = "%Y-%m-%dT%H:%M:%S" if has_t else "%Y-%m-%d %H:%M:%S"
    out = cutoff.strftime(fmt)
    return out + "Z" if has_z else out


def _convert_pg_placeholders(sql: str) -> str:
    """Convert psycopg2-style %s -> ? and unescape %% -> % for SQLite / D1."""
    return _PCT_TOKEN_RE.sub(lambda m: "%" if m.group(0) == "%%" else "?", sql)


def _normalize_param(val: Any) -> Any:
    """Normalize Python/NumPy/datetime values into JSON- & SQLite-safe primitives."""
    if val is None:
        return None
    if isinstance(val, bool):
        return 1 if val else 0
    if isinstance(val, float):
        if math.isnan(val) or math.isinf(val):
            return None
        return val
    if isinstance(val, (int, str)):
        return val
    if isinstance(val, (datetime.datetime, datetime.date)):
        return val.isoformat()
    # Handle numpy scalars (np.float64, np.int64, etc.) without importing numpy
    if hasattr(val, "item") and callable(val.item):
        return _normalize_param(val.item())
    return str(val)


def _normalize_params(params: Optional[Sequence[Any]]) -> List[Any]:
    if not params:
        return []
    return [_normalize_param(v) for v in params]


# =====================================================================
# 1. PostgreSQL Connection Pool (default local / Supabase)
# =====================================================================
if psycopg2 is not None:
    class PooledConnection(PsyConnection):
        def close(self):
            if hasattr(self, "_pool") and self._pool:
                pool = self._pool
                self._pool = None
                pool.putconn(self)
            else:
                super().close()
else:
    PooledConnection = object  # type: ignore

_pg_pool = None


def get_pool():
    """
    Create PostgreSQL connection pool with exponential backoff retry.
    """
    global _pg_pool
    if psycopg2 is None:
        raise RuntimeError("psycopg2 is not installed. Set DB_BACKEND=d1 or install psycopg2-binary.")

    if _pg_pool is None:
        max_retries = 10
        delay = 1
        last_error = None
        db_url = os.getenv("DATABASE_URL") or DATABASE_URL

        for attempt in range(1, max_retries + 1):
            try:
                print(f"[DB] Connecting to PostgreSQL... (Attempt {attempt}/{max_retries})")
                _pg_pool = psycopg2.pool.ThreadedConnectionPool(
                    2, 15, db_url, connection_factory=PooledConnection
                )
                print("[DB] PostgreSQL connected successfully [OK]")
                return _pg_pool
            except psycopg2.OperationalError as e:
                last_error = e
                if attempt < max_retries:
                    print(f"[DB] Database not ready, retrying in {delay}s... ({e})")
                    time.sleep(delay)
                    delay = min(delay * 2, 30)

        raise RuntimeError(
            f"[DB] Unable to connect to PostgreSQL after {max_retries} attempts: {last_error}"
        )
    return _pg_pool


# =====================================================================
# 2. Cloudflare D1 HTTP REST API Adapter (DB-API 2.0 compatible)
# =====================================================================
_d1_http_client: Optional[httpx.Client] = None


def _get_d1_http_client() -> httpx.Client:
    global _d1_http_client
    if _d1_http_client is None:
        token = os.getenv("CLOUDFLARE_API_TOKEN", "").strip()
        if not token:
            raise RuntimeError("Missing CLOUDFLARE_API_TOKEN for Cloudflare D1 backend")
        _d1_http_client = httpx.Client(
            timeout=30.0,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
        )
    return _d1_http_client


def _get_d1_query_url() -> str:
    account_id = os.getenv("CLOUDFLARE_ACCOUNT_ID", "").strip()
    database_id = os.getenv("CLOUDFLARE_D1_DATABASE_ID", "").strip()
    if not account_id or not database_id:
        raise RuntimeError(
            "Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_D1_DATABASE_ID for Cloudflare D1 backend"
        )
    return f"https://api.cloudflare.com/client/v4/accounts/{account_id}/d1/database/{database_id}/query"


class D1Cursor:
    def __init__(self, as_dict: bool = False):
        self._as_dict = as_dict
        self._rows: List[Any] = []
        self._idx: int = 0
        self.rowcount: int = -1
        self.description: Optional[List[Tuple[str, None, None, None, None, None, None]]] = None

    def _execute_raw(self, sqlite_sql: str, params: List[Any]) -> None:
        url = _get_d1_query_url()
        client = _get_d1_http_client()
        payload: dict[str, Any] = {"sql": sqlite_sql}
        if params:
            payload["params"] = params

        last_err: Optional[Exception] = None
        for attempt in range(3):
            try:
                resp = client.post(url, json=payload)
                if resp.status_code >= 500 and attempt < 2:
                    time.sleep(0.5 * (attempt + 1))
                    continue
                data = resp.json()
                if not resp.is_success or not data.get("success", False):
                    errors = data.get("errors") or [resp.text]
                    raise RuntimeError(f"Cloudflare D1 query error ({resp.status_code}): {errors}")

                result_list = data.get("result") or []
                first = result_list[-1] if result_list else {}
                raw_results = first.get("results") or []
                meta = first.get("meta") or {}

                if raw_results:
                    cols = list(raw_results[0].keys())
                    self.description = [(c, None, None, None, None, None, None) for c in cols]
                    if self._as_dict:
                        self._rows = [dict(r) for r in raw_results]
                    else:
                        self._rows = [tuple(r[c] for c in cols) for r in raw_results]
                    self.rowcount = len(self._rows)
                else:
                    self.description = None
                    self._rows = []
                    self.rowcount = int(meta.get("changes", 0))
                self._idx = 0
                return
            except httpx.HTTPError as e:
                last_err = e
                if attempt < 2:
                    time.sleep(0.5 * (attempt + 1))
                    continue
                raise RuntimeError(f"Cloudflare D1 HTTP error: {e}") from e
        if last_err:
            raise RuntimeError(f"Cloudflare D1 request failed: {last_err}") from last_err

    def execute(self, sql: str, params: Optional[Sequence[Any]] = None) -> "D1Cursor":
        sqlite_sql = _convert_pg_placeholders(sql)
        norm_params = _normalize_params(params)
        self._execute_raw(sqlite_sql, norm_params)
        return self

    def executemany(self, sql: str, seq_of_params: Iterable[Sequence[Any]]) -> "D1Cursor":
        sqlite_sql = _convert_pg_placeholders(sql)
        total = 0
        for p in seq_of_params:
            self._execute_raw(sqlite_sql, _normalize_params(p))
            total += max(self.rowcount, 0)
        self.rowcount = total
        return self

    def fetchone(self) -> Any:
        if self._idx >= len(self._rows):
            return None
        row = self._rows[self._idx]
        self._idx += 1
        return row

    def fetchall(self) -> List[Any]:
        if self._idx >= len(self._rows):
            return []
        rows = self._rows[self._idx :]
        self._idx = len(self._rows)
        return rows

    def close(self) -> None:
        self._rows = []


class D1Connection:
    """Stateless HTTP-backed DB-API 2.0 compatible connection for Cloudflare D1."""

    autocommit: bool = True

    def cursor(self, cursor_factory: Any = None) -> D1Cursor:
        return D1Cursor(as_dict=cursor_factory is not None)

    def commit(self) -> None:
        # Each D1 HTTP /query call executes atomically on Cloudflare
        pass

    def rollback(self) -> None:
        pass

    def close(self) -> None:
        pass


# =====================================================================
# 3. Local SQLite Compatibility Adapter (for local testing of D1 SQL)
# =====================================================================
class SQLiteCompatCursor:
    def __init__(self, raw_cursor: sqlite3.Cursor, as_dict: bool = False):
        self._cur = raw_cursor
        self._as_dict = as_dict

    @property
    def rowcount(self) -> int:
        return self._cur.rowcount

    @property
    def description(self):
        return self._cur.description

    def execute(self, sql: str, params: Optional[Sequence[Any]] = None) -> "SQLiteCompatCursor":
        sqlite_sql = _convert_pg_placeholders(sql)
        norm_params = _normalize_params(params)
        self._cur.execute(sqlite_sql, norm_params)
        return self

    def executemany(self, sql: str, seq_of_params: Iterable[Sequence[Any]]) -> "SQLiteCompatCursor":
        sqlite_sql = _convert_pg_placeholders(sql)
        norm_seq = [_normalize_params(p) for p in seq_of_params]
        self._cur.executemany(sqlite_sql, norm_seq)
        return self

    def _wrap_row(self, row: Any) -> Any:
        if row is None:
            return None
        if self._as_dict and self._cur.description:
            cols = [d[0] for d in self._cur.description]
            return dict(zip(cols, row))
        return tuple(row)

    def fetchone(self) -> Any:
        return self._wrap_row(self._cur.fetchone())

    def fetchall(self) -> List[Any]:
        rows = self._cur.fetchall()
        if not self._as_dict or not self._cur.description:
            return [tuple(r) for r in rows]
        cols = [d[0] for d in self._cur.description]
        return [dict(zip(cols, r)) for r in rows]

    def close(self) -> None:
        self._cur.close()


class SQLiteCompatConnection:
    def __init__(self, db_path: str):
        self._conn = sqlite3.connect(db_path, timeout=30.0)
        self._conn.execute("PRAGMA journal_mode=WAL")

    @property
    def autocommit(self) -> bool:
        return self._conn.isolation_level is None

    @autocommit.setter
    def autocommit(self, val: bool) -> None:
        self._conn.isolation_level = None if val else ""

    def cursor(self, cursor_factory: Any = None) -> SQLiteCompatCursor:
        return SQLiteCompatCursor(self._conn.cursor(), as_dict=cursor_factory is not None)

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()

    def close(self) -> None:
        self._conn.close()


# =====================================================================
# 4. Unified Public API: get_conn(), bulk_upsert(), init_db()
# =====================================================================
def get_conn():
    backend = get_db_backend()
    if backend == "d1":
        return D1Connection()
    if backend == "sqlite":
        sqlite_path = os.getenv("SQLITE_DB_PATH", "space_weather_local_d1_test.db")
        return SQLiteCompatConnection(sqlite_path)

    pool = get_pool()
    conn = pool.getconn()
    conn._pool = pool
    return conn


def bulk_upsert(
    cur: Any,
    sql: str,
    values: Sequence[Sequence[Any]],
    page_size: int = 1000,
) -> int:
    """
    Cross-database replacement for psycopg2.extras.execute_values().
    Accepts SQL containing `VALUES %s` (just like execute_values).
    - On PostgreSQL: delegates directly to psycopg2.extras.execute_values().
    - On Cloudflare D1 / SQLite: splits into multi-row INSERT batches respecting
      Cloudflare D1's 100 bound-parameter limit per query.
    """
    rows = list(values)
    if not rows:
        return 0

    if not isinstance(cur, (D1Cursor, SQLiteCompatCursor)):
        if psycopg2 is None:
            raise RuntimeError("psycopg2 is required for PostgreSQL cursors")
        psycopg2.extras.execute_values(cur, sql, rows, page_size=page_size)
        return len(rows)

    if "%s" not in sql:
        raise ValueError("bulk_upsert SQL template must contain a `%s` placeholder for VALUES")

    num_cols = len(rows[0])
    if num_cols <= 0:
        return 0

    # Keep total bound parameters per statement safely below Cloudflare D1's 100-param ceiling
    max_rows_per_batch = max(1, min(page_size, D1_MAX_BIND_PARAMS // num_cols))
    row_placeholder = "(" + ", ".join(["?"] * num_cols) + ")"
    prefix, suffix = sql.split("%s", 1)
    prefix = prefix.replace("%%", "%")
    suffix = suffix.replace("%%", "%")

    total = 0
    for start in range(0, len(rows), max_rows_per_batch):
        chunk = rows[start : start + max_rows_per_batch]
        placeholders = ", ".join([row_placeholder] * len(chunk))
        batch_sql = f"{prefix}{placeholders}{suffix}"
        flat_params: List[Any] = []
        for row in chunk:
            flat_params.extend(_normalize_param(v) for v in row)
        if isinstance(cur, D1Cursor):
            cur._execute_raw(batch_sql, flat_params)
        else:
            cur._cur.execute(batch_sql, flat_params)
        total += len(chunk)
    return total


def init_db():
    backend = get_db_backend()
    sqlite_mode = backend in ("d1", "sqlite")
    conn = get_conn()
    c = conn.cursor()

    c.execute("""CREATE TABLE IF NOT EXISTS ace_swepam (
        time_tag TEXT PRIMARY KEY,
        proton_density REAL, bulk_speed REAL,
        ion_temp REAL, status INTEGER
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS ace_mag (
        time_tag TEXT PRIMARY KEY,
        bx REAL, by REAL, bz REAL, bt REAL,
        lat REAL, lon REAL, status INTEGER
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS ace_epam (
        time_tag TEXT PRIMARY KEY,
        e38_53 REAL, e175_315 REAL,
        p47_65 REAL, p112_187 REAL,
        p310_580 REAL, p761_1220 REAL,
        status INTEGER
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS ace_sis (
        time_tag TEXT PRIMARY KEY,
        p10 REAL, p30 REAL, status INTEGER
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS goes_xray (
        time_tag TEXT PRIMARY KEY,
        flux_long REAL, flux_short REAL, satellite INTEGER
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS goes_proton (
        time_tag TEXT, energy TEXT, flux REAL, satellite INTEGER,
        PRIMARY KEY (time_tag, energy)
    )""")
    c.execute("CREATE INDEX IF NOT EXISTS idx_goes_proton_time_tag ON goes_proton (time_tag)")

    c.execute("""CREATE TABLE IF NOT EXISTS goes_electron (
        time_tag TEXT, energy TEXT, flux REAL, satellite INTEGER,
        PRIMARY KEY (time_tag, energy)
    )""")
    c.execute("CREATE INDEX IF NOT EXISTS idx_goes_electron_time_tag ON goes_electron (time_tag)")

    c.execute("""CREATE TABLE IF NOT EXISTS goes_mag (
        time_tag TEXT PRIMARY KEY,
        hp REAL, he REAL, hn REAL, ht REAL, satellite INTEGER
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS goes_wind (
        time_tag TEXT PRIMARY KEY,
        density REAL, speed REAL, temperature REAL, satellite INTEGER
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS cosmic_neutron (
        time_tag TEXT, station TEXT, count_rate REAL,
        PRIMARY KEY (time_tag, station)
    )""")
    c.execute("CREATE INDEX IF NOT EXISTS idx_cosmic_neutron_station_time ON cosmic_neutron (station, time_tag)")

    c.execute("""CREATE TABLE IF NOT EXISTS cosmic_maw (
        time_tag TEXT PRIMARY KEY,
        year INTEGER, doy INTEGER, hour INTEGER, minute INTEGER,
        nm_corrected REAL, nm_uncorrected REAL, pressure REAL,
        bare_corrected REAL, bare_uncorrected REAL,
        leader_cor REAL,
        tube_1 REAL, tube_2 REAL, tube_3 REAL, tube_4 REAL, tube_5 REAL, tube_6 REAL,
        tube_7 REAL, tube_8 REAL, tube_9 REAL, tube_10 REAL, tube_11 REAL, tube_12 REAL,
        tube_13 REAL, tube_14 REAL, tube_15 REAL, tube_16 REAL, tube_17 REAL, tube_18 REAL,
        bare_1 REAL, bare_2 REAL, bare_3 REAL, bare_4 REAL, bare_5 REAL, bare_6 REAL,
        corr_factor REAL, stat_error REAL, status_flag INTEGER
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS cosmic_psnm (
        time_tag TEXT PRIMARY KEY,
        year INTEGER, doy INTEGER, hour INTEGER, minute INTEGER,
        nm_corrected REAL, nm_uncorrected REAL, pressure REAL,
        bare_corrected REAL, bare_uncorrected REAL,
        leader_cor REAL,
        corr_factor REAL, stat_error REAL, status_flag INTEGER DEFAULT 0,
        tube_1 REAL, tube_2 REAL, tube_3 REAL, tube_4 REAL, tube_5 REAL, tube_6 REAL,
        tube_7 REAL, tube_8 REAL, tube_9 REAL, tube_10 REAL, tube_11 REAL, tube_12 REAL,
        tube_13 REAL, tube_14 REAL, tube_15 REAL, tube_16 REAL, tube_17 REAL, tube_18 REAL,
        bare_1 REAL, bare_2 REAL, bare_3 REAL
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS stereo_particles (
        time_tag TEXT PRIMARY KEY,
        ele_b02 REAL, ele_b05 REAL, ele_b10 REAL, ele_b15 REAL,
        pro_b02 REAL, pro_b05 REAL, pro_b10 REAL, pro_b15 REAL
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS solar1_rtsw (
        time_tag TEXT PRIMARY KEY,
        proton_density REAL, proton_speed REAL, proton_temperature REAL,
        active BOOLEAN DEFAULT TRUE
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS solar1_mag (
        time_tag TEXT PRIMARY KEY,
        bt REAL, bx_gse REAL, by_gse REAL, bz_gse REAL,
        active BOOLEAN DEFAULT TRUE
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS crater_doserates (
        time_tag TEXT PRIMARY KEY,
        julian_date REAL,
        d12 REAL, d34 REAL, d56 REAL,
        d1 REAL, d2 REAL, d3 REAL, d4 REAL, d5 REAL, d6 REAL
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS solar1_stis_particles (
        time_tag TEXT PRIMARY KEY,
        p1 REAL, p2 REAL, p3 REAL, p4 REAL, p5 REAL, p6 REAL, p7 REAL, p8 REAL,
        de1 REAL, de2 REAL, de3 REAL, de4 REAL,
        active BOOLEAN DEFAULT TRUE
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS sunspot_monthly (
        time_tag TEXT PRIMARY KEY,
        year INTEGER,
        month INTEGER,
        fractional_year REAL,
        sunspot_number REAL,
        std_dev REAL,
        obs_count INTEGER,
        is_definitive BOOLEAN DEFAULT TRUE
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS mars_rad_doserates (
        time_tag TEXT PRIMARY KEY,
        sol INTEGER,
        dose_rate_silicon REAL,
        dose_rate_plastic REAL,
        dose_a1 REAL,
        dose_a2 REAL,
        dose_b REAL,
        dose_c REAL,
        dose_d REAL,
        dose_e REAL,
        dose_f REAL,
        flux_charged REAL,
        flux_neutral REAL,
        l1_cnt_fast REAL,
        l1_cnt_slow REAL,
        l2_coinc_ab REAL,
        l2_coinc_ade REAL,
        pressure_mbar REAL
    )""")

    c.execute("""CREATE TABLE IF NOT EXISTS mars_maven_particles (
        time_tag TEXT PRIMARY KEY,
        year INTEGER,
        doy INTEGER,
        hour INTEGER,
        ion_1 REAL, ion_2 REAL, ion_3 REAL, ion_4 REAL, ion_5 REAL, ion_6 REAL, ion_7 REAL,
        ion_8 REAL, ion_9 REAL, ion_10 REAL, ion_11 REAL, ion_12 REAL, ion_13 REAL, ion_14 REAL,
        ion_15 REAL, ion_16 REAL, ion_17 REAL, ion_18 REAL, ion_19 REAL, ion_20 REAL, ion_21 REAL,
        ion_22 REAL, ion_23 REAL, ion_24 REAL, ion_25 REAL, ion_26 REAL, ion_27 REAL, ion_28 REAL,
        ele_1 REAL, ele_2 REAL, ele_3 REAL, ele_4 REAL, ele_5 REAL, ele_6 REAL, ele_7 REAL,
        ele_8 REAL, ele_9 REAL, ele_10 REAL, ele_11 REAL, ele_12 REAL, ele_13 REAL, ele_14 REAL, ele_15 REAL
    )""")
    c.execute("CREATE INDEX IF NOT EXISTS idx_mars_maven_time_tag ON mars_maven_particles (time_tag)")

    c.execute("""CREATE TABLE IF NOT EXISTS noaa_kp_index (
        time_tag TEXT PRIMARY KEY,
        kp REAL,
        a_running REAL,
        station_count INTEGER
    )""")
    c.execute("CREATE INDEX IF NOT EXISTS idx_noaa_kp_time_tag ON noaa_kp_index (time_tag)")

    if sqlite_mode:
        c.execute("""CREATE TABLE IF NOT EXISTS news (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            image_url TEXT,
            author TEXT DEFAULT 'Admin',
            published_at TEXT DEFAULT CURRENT_TIMESTAMP,
            canva_url TEXT
        )""")
    else:
        c.execute("""CREATE TABLE IF NOT EXISTS news (
            id SERIAL PRIMARY KEY,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            image_url TEXT,
            author TEXT DEFAULT 'Admin',
            published_at TIMESTAMPTZ DEFAULT NOW(),
            canva_url TEXT
        )""")

    conn.commit()
    conn.close()
    print(f"[OK] Database initialized (backend={backend})")
