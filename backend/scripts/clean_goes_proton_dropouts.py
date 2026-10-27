import psycopg2
from psycopg2.extras import execute_values
import numpy as np
import time

def clean_goes_proton():
    print("Connecting to space_weather database...")
    conn = psycopg2.connect(
        host="127.0.0.1",
        port=5433,
        user="myuser",
        password="mypassword",
        dbname="space_weather"
    )
    cur = conn.cursor()

    print("Fetching P>1 and P>5 records for 2026...")
    t0 = time.time()
    cur.execute("""
        SELECT p1.time_tag, p1.flux, p5.flux
        FROM goes_proton p1
        JOIN goes_proton p5 ON p1.time_tag = p5.time_tag AND p5.energy = '>=5 MeV'
        WHERE p1.energy = '>=1 MeV'
          AND p1.time_tag >= '2026-01-01T00:00:00Z'
          AND p1.time_tag <= '2026-06-01T00:00:00Z'
        ORDER BY p1.time_tag ASC;
    """)
    rows = cur.fetchall()
    print(f"Fetched {len(rows):,} rows in {time.time() - t0:.2f}s")

    times = [r[0] for r in rows]
    p1_vals = np.array([r[1] for r in rows], dtype=float)
    p5_vals = np.array([r[2] for r in rows], dtype=float)

    is_bad = np.zeros(len(p1_vals), dtype=bool)

    # 1. Exact SWPC dropout signature: P>1 == P>5
    for i in range(len(p1_vals)):
        if abs(p1_vals[i] - p5_vals[i]) < 0.005:
            is_bad[i] = True

    # 2. Deep unphysical dropouts during high-flux events
    for i in range(len(p1_vals)):
        if is_bad[i]:
            continue
        i_min = max(0, i - 4)
        i_max = min(len(p1_vals), i + 5)
        local_vals = [p1_vals[k] for k in range(i_min, i_max) if not is_bad[k] and k != i]
        if local_vals:
            med = np.median(local_vals)
            if med > 35 and p1_vals[i] < 20 and p1_vals[i] <= med * 0.15:
                is_bad[i] = True

    bad_indices = np.where(is_bad)[0]
    valid_indices = np.where(~is_bad)[0]
    print(f"Identified {len(bad_indices):,} dropout points to interpolate ({len(bad_indices)/len(p1_vals)*100:.1f}%).")

    cleaned_p1 = np.copy(p1_vals)
    cleaned_p1[bad_indices] = np.interp(bad_indices, valid_indices, p1_vals[valid_indices])

    updates = [
        (float(round(cleaned_p1[idx], 3)), times[idx], '>=1 MeV')
        for idx in bad_indices
    ]

    print(f"Applying updates to goes_proton table in batches...")
    batch_size = 2000
    for i in range(0, len(updates), batch_size):
        chunk = updates[i:i+batch_size]
        execute_values(
            cur,
            """
            UPDATE goes_proton AS p
            SET flux = data.flux
            FROM (VALUES %s) AS data(flux, time_tag, energy)
            WHERE p.time_tag = data.time_tag AND p.energy = data.energy;
            """,
            chunk,
            template="(%s, %s, %s)"
        )
        conn.commit()
        print(f"Updated {min(i+batch_size, len(updates)):,}/{len(updates):,} records...")

    print("Completed goes_proton cleanup successfully!")
    conn.close()

if __name__ == "__main__":
    clean_goes_proton()
