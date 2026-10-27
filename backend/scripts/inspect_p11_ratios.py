import psycopg2
import numpy as np

conn = psycopg2.connect('postgresql://myuser:mypassword@localhost:5433/space_weather')
cur = conn.cursor()
cur.execute("SELECT time_tag, flux, satellite FROM goes_proton WHERE energy = '>=500 MeV' ORDER BY time_tag")
rows = cur.fetchall()
print(f"Total rows: {len(rows)}")

east = {r[0]: r[1] for r in rows if r[2] == 'East' and r[1] is not None}
west = {r[0]: r[1] for r in rows if r[2] == 'West' and r[1] is not None}

common_times = sorted(set(east.keys()).intersection(set(west.keys())))
print(f"Common timestamps: {len(common_times)}")

ratios = []
for t in common_times:
    e_val = east[t]
    w_val = west[t]
    if w_val > 0 and e_val > 0:
        ratios.append(e_val / w_val)

ratios = np.array(ratios)
print(f"P11 Ratio Min: {np.min(ratios):.4f}")
print(f"P11 Ratio Max: {np.max(ratios):.4f}")
print(f"P11 Ratio 1st percentile: {np.percentile(ratios, 1):.4f}")
print(f"P11 Ratio 99th percentile: {np.percentile(ratios, 99):.4f}")
print(f"P11 Ratio Mean: {np.mean(ratios):.4f}")
print(f"P11 Ratio Median: {np.median(ratios):.4f}")
print(f"P11 Ratio Std: {np.std(ratios):.4f}")
