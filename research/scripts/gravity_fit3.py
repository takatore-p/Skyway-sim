"""重力モデル v3: 所得(1人あたりGDP)と距離の非線形項を追加。5分割交差検証で比較"""
import csv, json, sys, numpy as np
D, CAT, R = sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "50"
cat = {r["iata"]: r for r in csv.DictReader(open(f"{D}/{CAT}"))}
mkt = {}
for r in json.load(open(f"{D}/fares_apt.json")):
    for k in "12": mkt.setdefault(r[f"citymarketid_{k}"], set()).add(r[f"airport_{k}"])
def tot(m, f): return sum(float(cat[a][f"{f}{R}"]) for a in mkt.get(m, ()) if a in cat)
agg = {}
for r in json.load(open(f"{D}/fares.json")):
    a = agg.setdefault((r["citymarketid_1"], r["citymarketid_2"]), [0, 0, float(r["nsmiles"]) * 1.609, 0])
    a[0] += float(r["passengers"]); a[1] += float(r["fare"]); a[3] += 1
F, y = [], []
for (m1, m2), (pax, fare, km, n) in agg.items():
    p1, p2, g1, g2 = tot(m1, "pop"), tot(m2, "pop"), tot(m1, "gdp"), tot(m2, "gdp")
    if not (p1 and p2 and g1 and g2): continue
    lk = np.log(km)
    F.append(dict(c=1, pop=np.log(p1 * p2), inc=np.log(g1 / p1 * g2 / p2), lk=lk, lk2=(lk - 7) ** 2,
                  fare=np.log(fare / n))); y.append(np.log(pax / n))
y = np.array(y); rng = np.random.default_rng(0); fold = rng.integers(0, 5, len(y))
def run(name, cols):
    X = np.array([[f[c] for c in cols] for f in F]); cv = np.empty(len(y))
    for k in range(5):
        tr = fold != k; b, *_ = np.linalg.lstsq(X[tr], y[tr], rcond=None); cv[~tr] = X[~tr] @ b
    b, *_ = np.linalg.lstsq(X, y, rcond=None); e = y - cv
    print(f"{name:22s} CV-R2={1-(e**2).sum()/((y-y.mean())**2).sum():.3f} 誤差中央値x{np.median(np.exp(abs(e))):.2f} 90%x{np.percentile(np.exp(abs(e)),90):.2f} | "
          + " ".join(f"{c}={v:.3f}" for c, v in zip(cols, b)))
print(f"ペア数 {len(y)}, R={R}km")
run("人口+距離+運賃", ["c", "pop", "lk", "fare"])
run("+所得", ["c", "pop", "inc", "lk", "fare"])
run("+所得+距離2次", ["c", "pop", "inc", "lk", "lk2", "fare"])
run("所得+距離2次(運賃なし)", ["c", "pop", "inc", "lk", "lk2"])
