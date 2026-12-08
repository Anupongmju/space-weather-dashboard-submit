"""
Automatic Time-Series Downsampling & Optional Retention for PostgreSQL (Supabase Free Tier).

How it works:
- Keeps full high-resolution raw data (1-min / 5-min) for the most recent `DOWNSAMPLE_RAW_DAYS` days (default: 365).
- Aggregates older rows into averaged buckets of `DOWNSAMPLE_BUCKET_MINUTES` minutes (default: 60 = 1 hour)
  directly in-place within the same tables, preserving exact `time_tag` string formats so all existing
  routers and frontend charts continue working with zero changes.
- Optionally deletes data older than `DOWNSAMPLE_RETENTION_DAYS` days (default: 0 = disabled, keep forever).
- Gated behind `ENABLE_DOWNSAMPLING=true` (default: false) in `scheduler.py` so local/development databases
  are NEVER modified automatically unless explicitly opted in.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from database import get_conn, bulk_upsert, is_sqlite_backend

ALLOWED_BUCKET_MINUTES = (5, 10, 15, 20, 30, 60)

# Exact PostgreSQL to_char formats matching each table's existing time_tag convention
FMT_ISO_Z = 'YYYY-MM-DD"T"HH24:MI:SS"Z"'
FMT_SPACE_Z = 'YYYY-MM-DD HH24:MI:SS"Z"'
FMT_SPACE = 'YYYY-MM-DD HH24:MI:SS'

ISO_PY_FORMATS = {
    FMT_ISO_Z: "%Y-%m-%dT%H:%M:%SZ",
    FMT_SPACE_Z: "%Y-%m-%d %H:%M:%SZ",
    FMT_SPACE: "%Y-%m-%d %H:%M:%S",
}


@dataclass(frozen=True)
class TableDownsampleSpec:
    table: str
    time_format: str
    avg_cols: List[str]
    group_cols: List[str] = field(default_factory=list)
    max_cols: List[str] = field(default_factory=list)
    bool_or_cols: List[str] = field(default_factory=list)
    has_ydhm_cols: bool = False  # cosmic_maw: year, doy, hour, minute


DOWNSAMPLE_SPECS: List[TableDownsampleSpec] = [
    TableDownsampleSpec(
        table="cosmic_neutron",
        time_format=FMT_SPACE,
        group_cols=["station"],
        avg_cols=["count_rate"],
    ),
    TableDownsampleSpec(
        table="goes_proton",
        time_format=FMT_ISO_Z,
        group_cols=["energy"],
        avg_cols=["flux"],
        max_cols=["satellite"],
    ),
    TableDownsampleSpec(
        table="goes_electron",
        time_format=FMT_ISO_Z,
        group_cols=["energy"],
        avg_cols=["flux"],
        max_cols=["satellite"],
    ),
    TableDownsampleSpec(
        table="goes_xray",
        time_format=FMT_ISO_Z,
        avg_cols=["flux_long", "flux_short"],
        max_cols=["satellite"],
    ),
    TableDownsampleSpec(
        table="goes_mag",
        time_format=FMT_ISO_Z,
        avg_cols=["hp", "he", "hn", "ht"],
        max_cols=["satellite"],
    ),
    TableDownsampleSpec(
        table="goes_wind",
        time_format=FMT_ISO_Z,
        avg_cols=["density", "speed", "temperature"],
        max_cols=["satellite"],
    ),
    TableDownsampleSpec(
        table="ace_mag",
        time_format=FMT_SPACE_Z,
        avg_cols=["bx", "by", "bz", "bt", "lat", "lon"],
        max_cols=["status"],
    ),
    TableDownsampleSpec(
        table="ace_swepam",
        time_format=FMT_SPACE_Z,
        avg_cols=["proton_density", "bulk_speed", "ion_temp"],
        max_cols=["status"],
    ),
    TableDownsampleSpec(
        table="ace_epam",
        time_format=FMT_SPACE_Z,
        avg_cols=["e38_53", "e175_315", "p47_65", "p112_187", "p310_580", "p761_1220"],
        max_cols=["status"],
    ),
    TableDownsampleSpec(
        table="ace_sis",
        time_format=FMT_SPACE_Z,
        avg_cols=["p10", "p30"],
        max_cols=["status"],
    ),
    TableDownsampleSpec(
        table="solar1_rtsw",
        time_format=FMT_ISO_Z,
        avg_cols=["proton_density", "proton_speed", "proton_temperature"],
        bool_or_cols=["active"],
    ),
    TableDownsampleSpec(
        table="solar1_mag",
        time_format=FMT_ISO_Z,
        avg_cols=["bt", "bx_gse", "by_gse", "bz_gse"],
        bool_or_cols=["active"],
    ),
    TableDownsampleSpec(
        table="solar1_stis_particles",
        time_format=FMT_ISO_Z,
        avg_cols=[
            "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8",
            "de1", "de2", "de3", "de4",
        ],
        bool_or_cols=["active"],
    ),
    TableDownsampleSpec(
        table="stereo_particles",
        time_format=FMT_ISO_Z,
        avg_cols=[
            "ele_b02", "ele_b05", "ele_b10", "ele_b15",
            "pro_b02", "pro_b05", "pro_b10", "pro_b15",
        ],
    ),
    TableDownsampleSpec(
        table="crater_doserates",
        time_format=FMT_ISO_Z,
        avg_cols=[
            "julian_date", "d12", "d34", "d56",
            "d1", "d2", "d3", "d4", "d5", "d6",
        ],
    ),
    TableDownsampleSpec(
        table="cosmic_maw",
        time_format=FMT_SPACE,
        avg_cols=[
            "nm_corrected", "nm_uncorrected", "pressure",
            "bare_corrected", "bare_uncorrected",
            *[f"tube_{i}" for i in range(1, 19)],
            *[f"bare_{i}" for i in range(1, 7)],
            "corr_factor", "stat_error",
        ],
        max_cols=["status_flag"],
        has_ydhm_cols=True,
    ),
]


def is_downsampling_enabled() -> bool:
    return os.getenv("ENABLE_DOWNSAMPLING", "false").strip().lower() in ("1", "true", "yes", "on")


def _parse_int_env(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


def _align_to_bucket(dt: datetime, bucket_minutes: int) -> datetime:
    floored_min = (dt.minute // bucket_minutes) * bucket_minutes
    return dt.replace(minute=floored_min, second=0, microsecond=0)


def _bucket_ts_sql(bucket_minutes: int, col_ref: str = "time_tag") -> str:
    ts_expr = f"(LEFT(REPLACE({col_ref}, 'T', ' '), 19))::timestamp"
    if bucket_minutes == 60:
        return f"date_trunc('hour', {ts_expr})"
    return (
        f"date_trunc('hour', {ts_expr}) + "
        f"(FLOOR(EXTRACT(MINUTE FROM {ts_expr}) / {bucket_minutes})::int * {bucket_minutes}) "
        f"* INTERVAL '1 minute'"
    )


def _valid_ts_filter(col_ref: str = "time_tag") -> str:
    return rf"{col_ref} ~ '^\d{{4}}-\d{{2}}-\d{{2}}[T ]\d{{2}}:\d{{2}}:\d{{2}}'"


def _sqlite_bucket_tag_sql(time_format: str, bucket_minutes: int) -> str:
    sep = "T" if time_format == FMT_ISO_Z else " "
    suffix = "Z" if time_format in (FMT_ISO_Z, FMT_SPACE_Z) else ""
    if bucket_minutes == 60:
        return f"substr(time_tag, 1, 10) || '{sep}' || substr(time_tag, 12, 2) || ':00:00{suffix}'"
    return (
        f"substr(time_tag, 1, 10) || '{sep}' || substr(time_tag, 12, 2) || ':' || "
        f"printf('%02d', (CAST(substr(time_tag, 15, 2) AS INTEGER) / {bucket_minutes}) * {bucket_minutes}) "
        f"|| ':00{suffix}'"
    )


def _sqlite_valid_ts_filter() -> str:
    return "length(time_tag) >= 19 AND substr(time_tag, 5, 1) = '-' AND substr(time_tag, 8, 1) = '-'"


def _downsample_single_table_sqlite(
    spec: TableDownsampleSpec,
    cutoff_dt: datetime,
    bucket_minutes: int,
    retention_dt: Optional[datetime],
    dry_run: bool,
) -> Dict[str, Any]:
    """
    Stateless-safe downsampling for Cloudflare D1 and SQLite:
    1) Compute averaged bucket rows for buckets older than cutoff_dt that need compaction.
    2) Upsert the averaged boundary rows (HH:00:00 / bucket start).
    3) Delete all non-boundary raw rows older than cutoff_dt in one query.
    """
    cutoff_tag = cutoff_dt.strftime(ISO_PY_FORMATS[spec.time_format])
    retention_tag = retention_dt.strftime(ISO_PY_FORMATS[spec.time_format]) if retention_dt else None

    bucket_tag_expr = _sqlite_bucket_tag_sql(spec.time_format, bucket_minutes)
    valid_ts = _sqlite_valid_ts_filter()
    pk_cols = ["time_tag", *spec.group_cols]
    group_by_cols = ["bucket_tag", *spec.group_cols]

    agg_select_parts: List[str] = ["bucket_tag AS time_tag"]
    target_cols: List[str] = ["time_tag"]

    for col in spec.group_cols:
        agg_select_parts.append(col)
        target_cols.append(col)

    if spec.has_ydhm_cols:
        bucket_iso_expr = "replace(substr(bucket_tag, 1, 19), 'T', ' ')"
        agg_select_parts.extend([
            f"CAST(strftime('%Y', {bucket_iso_expr}) AS INTEGER) AS year",
            f"CAST(strftime('%j', {bucket_iso_expr}) AS INTEGER) AS doy",
            f"CAST(strftime('%H', {bucket_iso_expr}) AS INTEGER) AS hour",
            f"CAST(strftime('%M', {bucket_iso_expr}) AS INTEGER) AS minute",
        ])
        target_cols.extend(["year", "doy", "hour", "minute"])

    for col in spec.avg_cols:
        agg_select_parts.append(f"AVG({col}) AS {col}")
        target_cols.append(col)

    for col in spec.max_cols:
        agg_select_parts.append(f"MAX({col}) AS {col}")
        target_cols.append(col)

    for col in spec.bool_or_cols:
        agg_select_parts.append(f"MAX({col}) AS {col}")
        target_cols.append(col)

    non_pk_cols = [c for c in target_cols if c not in pk_cols]
    update_set = ", ".join(f"{c} = EXCLUDED.{c}" for c in non_pk_cols)
    pk_list = ", ".join(pk_cols)
    col_list = ", ".join(target_cols)
    needs_compaction_having = "HAVING COUNT(*) > 1 OR MIN(time_tag) <> bucket_tag"

    conn = get_conn()
    try:
        cur = conn.cursor()
        cur.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = %s",
            (spec.table,),
        )
        if cur.fetchone() is None:
            return {"table": spec.table, "status": "skipped_missing"}

        retention_deleted = 0
        if retention_tag:
            if dry_run:
                cur.execute(
                    f"SELECT COUNT(*) FROM {spec.table} WHERE time_tag < %s",
                    (retention_tag,),
                )
                retention_deleted = cur.fetchone()[0]
            else:
                cur.execute(
                    f"DELETE FROM {spec.table} WHERE time_tag < %s",
                    (retention_tag,),
                )
                retention_deleted = cur.rowcount

        extra_lower_bound = " AND time_tag >= %s" if (dry_run and retention_tag) else ""
        params = [cutoff_tag]
        if dry_run and retention_tag:
            params.append(retention_tag)

        if dry_run:
            cur.execute(
                f"""
                WITH base AS (
                    SELECT
                        time_tag,
                        {", ".join(spec.group_cols) + "," if spec.group_cols else ""}
                        {bucket_tag_expr} AS bucket_tag
                    FROM {spec.table}
                    WHERE time_tag < %s{extra_lower_bound}
                      AND {valid_ts}
                ),
                grouped AS (
                    SELECT {", ".join(group_by_cols)}, COUNT(*) AS raw_cnt
                    FROM base
                    GROUP BY {", ".join(group_by_cols)}
                    {needs_compaction_having}
                )
                SELECT COALESCE(SUM(raw_cnt), 0), COUNT(*)
                FROM grouped
                """,
                tuple(params),
            )
            raw_rows, bucket_rows = cur.fetchone()
            return {
                "table": spec.table,
                "status": "dry_run",
                "cutoff_tag": cutoff_tag,
                "raw_rows_to_compact": int(raw_rows or 0),
                "resulting_buckets": int(bucket_rows or 0),
                "net_rows_saved": int((raw_rows or 0) - (bucket_rows or 0)),
                "retention_rows_to_delete": int(retention_deleted),
            }

        cur.execute(
            f"""
            WITH base AS (
                SELECT *, {bucket_tag_expr} AS bucket_tag
                FROM {spec.table}
                WHERE time_tag < %s
                  AND {valid_ts}
            )
            SELECT {", ".join(agg_select_parts)}, COUNT(*) AS _raw_cnt
            FROM base
            GROUP BY {", ".join(group_by_cols)}
            {needs_compaction_having}
            """,
            (cutoff_tag,),
        )
        rows = cur.fetchall()
        if not rows:
            conn.commit()
            return {
                "table": spec.table,
                "status": "up_to_date",
                "cutoff_tag": cutoff_tag,
                "raw_rows_compacted": 0,
                "bucket_rows_written": 0,
                "net_rows_saved": 0,
                "retention_rows_deleted": int(retention_deleted),
            }

        raw_rows_compacted = sum(int(r[-1]) for r in rows)
        upsert_rows = [tuple(r[:-1]) for r in rows]

        bulk_upsert(
            cur,
            f"""
            INSERT INTO {spec.table} ({col_list})
            VALUES %s
            ON CONFLICT ({pk_list}) DO UPDATE SET {update_set}
            """,
            upsert_rows,
        )

        cur.execute(
            f"""
            DELETE FROM {spec.table}
            WHERE time_tag < %s
              AND {valid_ts}
              AND time_tag <> {bucket_tag_expr}
            """,
            (cutoff_tag,),
        )
        deleted_sub_rows = max(cur.rowcount, 0)
        conn.commit()

        return {
            "table": spec.table,
            "status": "compacted",
            "cutoff_tag": cutoff_tag,
            "raw_rows_compacted": int(raw_rows_compacted),
            "bucket_rows_written": len(upsert_rows),
            "net_rows_saved": int(deleted_sub_rows),
            "retention_rows_deleted": int(retention_deleted),
        }
    except Exception as e:
        conn.rollback()
        return {"table": spec.table, "status": "error", "error": str(e)}
    finally:
        conn.close()


def _downsample_single_table(
    spec: TableDownsampleSpec,
    cutoff_dt: datetime,
    bucket_minutes: int,
    retention_dt: Optional[datetime],
    dry_run: bool,
) -> Dict[str, Any]:
    cutoff_tag = cutoff_dt.strftime(ISO_PY_FORMATS[spec.time_format])
    retention_tag = retention_dt.strftime(ISO_PY_FORMATS[spec.time_format]) if retention_dt else None

    bucket_ts = _bucket_ts_sql(bucket_minutes)
    bucket_tag_expr = f"to_char({bucket_ts}, '{spec.time_format}')"
    bucket_ts_t = _bucket_ts_sql(bucket_minutes, col_ref="t.time_tag")
    bucket_tag_expr_t = f"to_char({bucket_ts_t}, '{spec.time_format}')"
    valid_ts_filter = _valid_ts_filter()
    valid_ts_filter_t = _valid_ts_filter("t.time_tag")

    pk_cols = ["time_tag", *spec.group_cols]
    group_by_cols = ["bucket_ts", "bucket_tag", *spec.group_cols]

    agg_select_parts: List[str] = ["bucket_tag AS time_tag"]
    target_cols: List[str] = ["time_tag"]

    for col in spec.group_cols:
        agg_select_parts.append(col)
        target_cols.append(col)

    if spec.has_ydhm_cols:
        agg_select_parts.extend([
            "EXTRACT(YEAR FROM bucket_ts)::int AS year",
            "EXTRACT(DOY FROM bucket_ts)::int AS doy",
            "EXTRACT(HOUR FROM bucket_ts)::int AS hour",
            "EXTRACT(MINUTE FROM bucket_ts)::int AS minute",
        ])
        target_cols.extend(["year", "doy", "hour", "minute"])

    for col in spec.avg_cols:
        agg_select_parts.append(f"AVG({col})::real AS {col}")
        target_cols.append(col)

    for col in spec.max_cols:
        agg_select_parts.append(f"MAX({col}) AS {col}")
        target_cols.append(col)

    for col in spec.bool_or_cols:
        agg_select_parts.append(f"BOOL_OR({col}) AS {col}")
        target_cols.append(col)

    non_pk_cols = [c for c in target_cols if c not in pk_cols]
    update_set = ", ".join(f"{c} = EXCLUDED.{c}" for c in non_pk_cols)
    pk_list = ", ".join(pk_cols)
    col_list = ", ".join(target_cols)

    # Filter out buckets already compacted to a single row sitting on the exact bucket timestamp
    needs_compaction_having = "HAVING COUNT(*) > 1 OR MIN(time_tag) <> bucket_tag"

    conn = get_conn()
    try:
        cur = conn.cursor()

        # Verify table exists before querying
        cur.execute("SELECT to_regclass(%s)", (f"public.{spec.table}",))
        if cur.fetchone()[0] is None:
            return {"table": spec.table, "status": "skipped_missing"}

        retention_deleted = 0
        if retention_tag:
            if dry_run:
                cur.execute(
                    f"SELECT COUNT(*) FROM {spec.table} WHERE time_tag < %s",
                    (retention_tag,),
                )
                retention_deleted = cur.fetchone()[0]
            else:
                cur.execute(
                    f"DELETE FROM {spec.table} WHERE time_tag < %s",
                    (retention_tag,),
                )
                retention_deleted = cur.rowcount

        extra_lower_bound = " AND time_tag >= %s" if (dry_run and retention_tag) else ""
        params = [cutoff_tag]
        if dry_run and retention_tag:
            params.append(retention_tag)

        if dry_run:
            cur.execute(
                f"""
                WITH base AS (
                    SELECT
                        time_tag,
                        {", ".join(spec.group_cols) + "," if spec.group_cols else ""}
                        {bucket_ts} AS bucket_ts,
                        {bucket_tag_expr} AS bucket_tag
                    FROM {spec.table}
                    WHERE time_tag < %s{extra_lower_bound}
                      AND {valid_ts_filter}
                ),
                grouped AS (
                    SELECT {", ".join(group_by_cols)}, COUNT(*) AS raw_cnt
                    FROM base
                    GROUP BY {", ".join(group_by_cols)}
                    {needs_compaction_having}
                )
                SELECT COALESCE(SUM(raw_cnt), 0), COUNT(*)
                FROM grouped
                """,
                tuple(params),
            )
            raw_rows, bucket_rows = cur.fetchone()
            return {
                "table": spec.table,
                "status": "dry_run",
                "cutoff_tag": cutoff_tag,
                "raw_rows_to_compact": int(raw_rows or 0),
                "resulting_buckets": int(bucket_rows or 0),
                "net_rows_saved": int((raw_rows or 0) - (bucket_rows or 0)),
                "retention_rows_to_delete": int(retention_deleted),
            }

        # Live atomic downsampling for this table inside a single transaction
        tmp_name = f"tmp_ds_{spec.table}"
        cur.execute(f"DROP TABLE IF EXISTS {tmp_name}")
        cur.execute(
            f"""
            CREATE TEMP TABLE {tmp_name} ON COMMIT DROP AS
            WITH base AS (
                SELECT
                    *,
                    {bucket_ts} AS bucket_ts,
                    {bucket_tag_expr} AS bucket_tag
                FROM {spec.table}
                WHERE time_tag < %s
                  AND {valid_ts_filter}
            )
            SELECT {", ".join(agg_select_parts)}, COUNT(*) AS _raw_cnt
            FROM base
            GROUP BY {", ".join(group_by_cols)}
            {needs_compaction_having}
            """,
            (cutoff_tag,),
        )

        cur.execute(f"SELECT COALESCE(SUM(_raw_cnt), 0), COUNT(*) FROM {tmp_name}")
        raw_rows_compacted, bucket_rows_written = cur.fetchone()

        if not bucket_rows_written:
            conn.commit()
            return {
                "table": spec.table,
                "status": "up_to_date",
                "cutoff_tag": cutoff_tag,
                "raw_rows_compacted": 0,
                "bucket_rows_written": 0,
                "net_rows_saved": 0,
                "retention_rows_deleted": int(retention_deleted),
            }

        # Build join predicate matching only buckets present in tmp_name
        join_conds = [f"{bucket_tag_expr_t} = tmp.time_tag"]
        for col in spec.group_cols:
            join_conds.append(f"t.{col} = tmp.{col}")

        cur.execute(
            f"""
            DELETE FROM {spec.table} t
            USING {tmp_name} tmp
            WHERE t.time_tag < %s
              AND {valid_ts_filter_t}
              AND {" AND ".join(join_conds)}
            """,
            (cutoff_tag,),
        )
        deleted_raw = cur.rowcount

        cur.execute(
            f"""
            INSERT INTO {spec.table} ({col_list})
            SELECT {col_list} FROM {tmp_name}
            ON CONFLICT ({pk_list}) DO UPDATE SET {update_set}
            """
        )
        inserted_buckets = cur.rowcount
        conn.commit()

        return {
            "table": spec.table,
            "status": "compacted",
            "cutoff_tag": cutoff_tag,
            "raw_rows_compacted": int(deleted_raw),
            "bucket_rows_written": int(inserted_buckets),
            "net_rows_saved": int(deleted_raw - inserted_buckets),
            "retention_rows_deleted": int(retention_deleted),
        }
    except Exception as e:
        conn.rollback()
        return {"table": spec.table, "status": "error", "error": str(e)}
    finally:
        conn.close()


def _vacuum_tables(tables: List[str]) -> None:
    """Run non-blocking VACUUM ANALYZE so Postgres can immediately reuse freed space."""
    if not tables:
        return
    conn = get_conn()
    old_autocommit = conn.autocommit
    try:
        conn.autocommit = True
        cur = conn.cursor()
        for tbl in tables:
            cur.execute(f"VACUUM ANALYZE {tbl}")
    except Exception as e:
        print(f"[Downsampler] VACUUM warning: {e}")
    finally:
        try:
            conn.autocommit = old_autocommit
        except Exception:
            pass
        conn.close()


def run_downsampling(
    raw_days: Optional[int] = None,
    bucket_minutes: Optional[int] = None,
    retention_days: Optional[int] = None,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """
    Compact time-series rows older than `raw_days` into `bucket_minutes`-minute averages.

    Env defaults:
      - DOWNSAMPLE_RAW_DAYS=365       (keep full 1m/5m resolution for last 365 days / 1 year)
      - DOWNSAMPLE_BUCKET_MINUTES=60  (aggregate older rows into 60-minute / 1-hour averages)
      - DOWNSAMPLE_RETENTION_DAYS=0   (0 = keep downsampled history indefinitely)
    """
    eff_raw_days = raw_days if raw_days is not None else _parse_int_env("DOWNSAMPLE_RAW_DAYS", 365)
    eff_bucket = bucket_minutes if bucket_minutes is not None else _parse_int_env("DOWNSAMPLE_BUCKET_MINUTES", 60)
    eff_retention = retention_days if retention_days is not None else _parse_int_env("DOWNSAMPLE_RETENTION_DAYS", 0)

    if eff_raw_days < 1:
        raise ValueError("raw_days must be >= 1")
    if eff_bucket not in ALLOWED_BUCKET_MINUTES:
        raise ValueError(f"bucket_minutes must be one of {ALLOWED_BUCKET_MINUTES}")
    if eff_retention < 0:
        raise ValueError("retention_days must be >= 0")

    now_utc = datetime.now(timezone.utc)
    cutoff_dt = _align_to_bucket(now_utc - timedelta(days=eff_raw_days), eff_bucket)
    retention_dt = (
        _align_to_bucket(now_utc - timedelta(days=eff_retention), eff_bucket)
        if eff_retention > 0
        else None
    )

    results: List[Dict[str, Any]] = []
    modified_tables: List[str] = []
    total_saved = 0
    total_retention_deleted = 0

    sqlite_mode = is_sqlite_backend()
    for spec in DOWNSAMPLE_SPECS:
        fn = _downsample_single_table_sqlite if sqlite_mode else _downsample_single_table
        res = fn(
            spec=spec,
            cutoff_dt=cutoff_dt,
            bucket_minutes=eff_bucket,
            retention_dt=retention_dt,
            dry_run=dry_run,
        )
        results.append(res)
        if res.get("status") == "compacted" or res.get("retention_rows_deleted", 0) > 0:
            modified_tables.append(spec.table)
        total_saved += int(res.get("net_rows_saved", 0))
        total_retention_deleted += int(
            res.get("retention_rows_deleted", res.get("retention_rows_to_delete", 0))
        )

    if not dry_run and modified_tables and not sqlite_mode:
        _vacuum_tables(modified_tables)

    summary = {
        "dry_run": dry_run,
        "ran_at_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "config": {
            "raw_days": eff_raw_days,
            "bucket_minutes": eff_bucket,
            "retention_days": eff_retention,
            "cutoff_utc": cutoff_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
        },
        "total_net_rows_saved": total_saved,
        "total_retention_rows_deleted": total_retention_deleted,
        "tables": results,
    }
    print(
        f"[Downsampler] {'DRY-RUN' if dry_run else 'DONE'} "
        f"(raw={eff_raw_days}d, bucket={eff_bucket}m, retention={eff_retention}d): "
        f"net_rows_saved={total_saved}, retention_deleted={total_retention_deleted}"
    )
    return summary
