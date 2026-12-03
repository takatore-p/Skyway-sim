"""重力モデル v2: 人口をGHSL後背地人口(都市市場内の空港の合計)に置換。半径別に比較"""
import csv, json, sys, numpy as np
D = sys.argv[1]
cat = {r["iata"]: r for r in csv.DictReader(open(f"{D}/"+(sys.argv[2] if len(sys.argv)>2 else "catchment.csv")+""))}
mkt = {}
for r in json.load(open(f"{D}/fares_apt.json")):
    for k in "12": mkt.setdefault(r[f"citymarketid_{k}"], set()).add(r[f"airport_{k}"])
agg = {}
for r in json.load(open(f"{D}/fares.json")):
    k = (r["citymarketid_1"], r["citymarketid_2"]); a = agg.setdefault(k, [0, 0, float(r["nsmiles"]) * 1.609, 0])
    a[0] += float(r["passengers"]); a[1] += float(r["fare"]); a[3] += 1
def fit(R):
    pop = lambda m: sum(int(cat[a][f"pop{R}"]) for a in mkt.get(m, ()) if a in cat)
    X, y = [], []
    for (m1, m2), (pax, fare, km, n) in agg.items():
        p1, p2 = pop(m1), pop(m2)
        if p1 and p2: X.append([1, np.log(p1 * p2), np.log(km), np.log(fare / n)]); y.append(np.log(pax / n))
    X, y = np.array(X), np.array(y); b, *_ = np.linalg.lstsq(X, y, rcond=None); e = y - X @ b
    print(f"R={R:3d}km ペア{len(y)} 人口積={b[1]:.3f} 距離={b[2]:.3f} 運賃={b[3]:.3f} "
          f"R2={1-(e**2).sum()/((y-y.mean())**2).sum():.3f} 誤差中央値x{np.median(np.exp(abs(e))):.2f} 90%x{np.percentile(np.exp(abs(e)),90):.2f}")
for R in (50, 100, 150, 200): fit(R)
