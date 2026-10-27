import os
import sys
import time
import pandas as pd
from psycopg2.extras import execute_values

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.append(BASE_DIR)

from database import get_conn

FILE_PATH = r"C:\Users\NicKyZ\Documents\mawson_con_code\PSNM\output_yearly\05_pressure_corrected\PRS_2026_MOP_MLN_corrected.txt"

def safe_float(v):
    if pd.isna(v):
        return None
    try:
        f = float(v)
        return f if f > -9000 else None
    except (ValueError, TypeError):
        return None

def main():
    print("="*75)
    print(" IMPORT PSNM RECONSTRUCTED JAN 2026 DATA INTO PostgreSQL cosmic_psnm")
    print("="*75)
    t0 = time.time()

    if not os.path.exists(FILE_PATH):
        print(f"[-] Error: File not found: {FILE_PATH}")
        return

    print(f"[*] Reading {FILE_PATH}...")
    df = pd.read_csv(FILE_PATH, sep=r"\s+", skiprows=[1], dtype={"Date": str, "Time": str})
    print(f"[+] Loaded {len(df):,} total rows from file in {time.time()-t0:.2f}s.")

    print("[*] Converting timestamps from Thailand Local Time (UTC+7) to UTC (-7 hours)...")
    dt_str = "20" + df["Date"].astype(str).str.strip() + " " + df["Time"].astype(str).str.strip()
    df["dt"] = pd.to_datetime(dt_str, format="%Y/%m/%d %H:%M:%S", errors="coerce") - pd.Timedelta(hours=7)
    df = df.dropna(subset=["dt"])

    # Filter strictly for January 2026 in UTC
    start_utc = pd.Timestamp("2026-01-01 00:00:00")
    end_utc = pd.Timestamp("2026-01-31 23:59:59")
    jan_df = df[(df["dt"] >= start_utc) & (df["dt"] <= end_utc)].sort_values("dt").reset_index(drop=True)

    print(f"[+] Extracted {len(jan_df):,} 1-minute measurements for Jan 2026 in UTC.")
    if len(jan_df) == 0:
        print("[-] No rows in range!")
        return

    print("[*] Preparing record tuples for PostgreSQL...")
    records = []
    for _, row in jan_df.iterrows():
        dt = row["dt"]
        time_tag = dt.strftime("%Y-%m-%d %H:%M:%S")
        year = dt.year
        doy = dt.dayofyear
        hour = dt.hour
        minute = dt.minute

        nm_cor = safe_float(row.get("MLN_clean_sum_cor"))
        nm_uncor = safe_float(row.get("MLN_nm18_sum_uncor"))
        pres = safe_float(row.get("Pressure"))
        bare_cor = safe_float(row.get("MLN_bare_sum_cor"))
        bare_uncor = safe_float(row.get("MLN_bare_sum_uncor"))

        tubes = [safe_float(row.get(f"MLN_{i:02d}_uncor")) for i in range(1, 19)]
        bares = [safe_float(row.get(f"MLN_{18+i:02d}_uncor")) for i in range(1, 4)]

        record = (
            time_tag, year, doy, hour, minute,
            nm_cor, nm_uncor, pres,
            bare_cor, bare_uncor,
            *tubes,
            *bares
        )
        records.append(record)

    print(f"[+] Prepared {len(records):,} records. Connecting to database...")
    conn = get_conn()
    cur = conn.cursor()

    # Step 1: Upsert into cosmic_psnm
    print("[*] Upserting into cosmic_psnm table (batch size 10,000)...")
    BATCH_SIZE = 10000
    total_upserted = 0
    t_db = time.time()

    sql_upsert = """
        INSERT INTO cosmic_psnm (
            time_tag, year, doy, hour, minute,
            nm_corrected, nm_uncorrected, pressure,
            bare_corrected, bare_uncorrected,
            tube_1, tube_2, tube_3, tube_4, tube_5, tube_6,
            tube_7, tube_8, tube_9, tube_10, tube_11, tube_12,
            tube_13, tube_14, tube_15, tube_16, tube_17, tube_18,
            bare_1, bare_2, bare_3
        ) VALUES %s
        ON CONFLICT (time_tag) DO UPDATE SET
            year = EXCLUDED.year,
            doy = EXCLUDED.doy,
            hour = EXCLUDED.hour,
            minute = EXCLUDED.minute,
            nm_corrected = EXCLUDED.nm_corrected,
            nm_uncorrected = EXCLUDED.nm_uncorrected,
            pressure = EXCLUDED.pressure,
            bare_corrected = EXCLUDED.bare_corrected,
            bare_uncorrected = EXCLUDED.bare_uncorrected,
            tube_1 = EXCLUDED.tube_1, tube_2 = EXCLUDED.tube_2, tube_3 = EXCLUDED.tube_3,
            tube_4 = EXCLUDED.tube_4, tube_5 = EXCLUDED.tube_5, tube_6 = EXCLUDED.tube_6,
            tube_7 = EXCLUDED.tube_7, tube_8 = EXCLUDED.tube_8, tube_9 = EXCLUDED.tube_9,
            tube_10 = EXCLUDED.tube_10, tube_11 = EXCLUDED.tube_11, tube_12 = EXCLUDED.tube_12,
            tube_13 = EXCLUDED.tube_13, tube_14 = EXCLUDED.tube_14, tube_15 = EXCLUDED.tube_15,
            tube_16 = EXCLUDED.tube_16, tube_17 = EXCLUDED.tube_17, tube_18 = EXCLUDED.tube_18,
            bare_1 = EXCLUDED.bare_1, bare_2 = EXCLUDED.bare_2, bare_3 = EXCLUDED.bare_3;
    """

    for i in range(0, len(records), BATCH_SIZE):
        batch = records[i:i+BATCH_SIZE]
        execute_values(cur, sql_upsert, batch)
        conn.commit()
        total_upserted += len(batch)
        print(f"    Upserted {total_upserted:,} / {len(records):,} records...")

    print(f"[+] Successfully upserted {total_upserted:,} rows into cosmic_psnm in {time.time()-t_db:.2f}s.")

    # Step 2: Sync to cosmic_neutron table for station PSNM
    print("[*] Synchronizing to cosmic_neutron table for station 'PSNM'...")
    cur.execute("""
        INSERT INTO cosmic_neutron (time_tag, station, count_rate)
        SELECT time_tag, 'PSNM', nm_corrected
        FROM cosmic_psnm
        WHERE time_tag >= '2026-01-01 00:00:00' AND time_tag <= '2026-01-31 23:59:59'
          AND nm_corrected IS NOT NULL
        ON CONFLICT (time_tag, station) DO UPDATE SET
        count_rate = EXCLUDED.count_rate;
    """)
    synced_neutron = cur.rowcount
    conn.commit()
    print(f"[+] Synced {synced_neutron:,} rows to cosmic_neutron.")

    # Step 3: Verification
    print("\n" + "="*75)
    print(" VERIFICATION: Daily Averages in cosmic_psnm (Jan 22 to Jan 29, 2026)")
    print("="*75)
    cur.execute("""
        SELECT SUBSTRING(time_tag, 1, 10) as day, 
               count(*), 
               round(avg(nm_corrected)::numeric, 1) as avg_c, 
               round(min(nm_corrected)::numeric, 1) as min_c, 
               round(max(nm_corrected)::numeric, 1) as max_c,
               count(tube_1) as t1_count,
               count(tube_5) as t5_count
        FROM cosmic_psnm 
        WHERE time_tag >= '2026-01-22 00:00:00' AND time_tag <= '2026-01-29 23:59:59'
          AND nm_corrected IS NOT NULL
        GROUP BY day 
        ORDER BY day;
    """)
    rows = cur.fetchall()
    print(f"{'Day':<12} | {'Count':<6} | {'Avg NM Cor':<11} | {'Min':<8} | {'Max':<8} | {'Tube1 Rows':<10} | {'Tube5 Rows':<10}")
    print("-"*75)
    for r in rows:
        print(f"{r[0]:<12} | {r[1]:<6} | {r[2]:<11} | {r[3]:<8} | {r[4]:<8} | {r[5]:<10} | {r[6]:<10}")
    print("="*75)

    conn.close()
    print(f"[DONE] Entire import completed successfully in {time.time()-t0:.2f}s!")

if __name__ == '__main__':
    main()
