"""重力モデル試作: log(旅客/日) = a + b*log(P1*P2) + c*log(距離) + d*log(運賃)
データ: 米DOT Consumer Airfare Report Table1 (2025, 上位1000都市ペア/四半期), Census CBSA人口2024"""
import csv, json, re, sys, numpy as np
D = sys.argv[1]
pop = {}
for r in csv.DictReader(open(f"{D}/cbsa.csv", encoding="latin-1")):
    if r["LSAD"] == "Metropolitan Statistical Area":
        cities, states = r["NAME"].rsplit(", ", 1)
        pop[(tuple(c.strip() for c in cities.split("-")), tuple(states.split("-")))] = int(r["POPESTIMATE2024"])
def lookup(name):
    m = re.match(r"(.+?), ([A-Z]{2})", name); city, st = m.group(1).split("/")[0], m.group(2)
    city = {"New York City": "New York"}.get(city, city)
    hits = [p for (cs, ss), p in pop.items() if st in ss and any(city == c or city in c for c in cs)]
    return max(hits) if hits else None
agg, miss = {}, set()
for r in json.load(open(f"{D}/fares.json")):
    k = (r["city1"], r["city2"]); a = agg.setdefault(k, [0, 0, float(r["nsmiles"]), 0])
    a[0] += float(r["passengers"]); a[1] += float(r["fare"]); a[3] += 1
X, y, rows = [], [], []
for (c1, c2), (pax, fare, mi, n) in agg.items():
    p1, p2 = lookup(c1), lookup(c2)
    if not p1 or not p2: miss.update(c for c, p in ((c1, p1), (c2, p2)) if not p); continue
    X.append([1, np.log(p1 * p2), np.log(mi * 1.609), np.log(fare / n)]); y.append(np.log(pax / n)); rows.append((c1, c2, pax / n))
X, y = np.array(X), np.array(y)
b, *_ = np.linalg.lstsq(X, y, rcond=None); pred = X @ b
r2 = 1 - ((y - pred) ** 2).sum() / ((y - y.mean()) ** 2).sum()
print(f"ペア数 {len(y)} / 未マッチ都市 {len(miss)}: {sorted(miss)[:8]}")
print(f"係数 定数={b[0]:.2f} 人口積={b[1]:.3f} 距離={b[2]:.3f} 運賃={b[3]:.3f}  R2={r2:.3f}")
err = np.exp(np.abs(y - pred)); print(f"予測誤差 中央値 x{np.median(err):.2f} / 90%点 x{np.percentile(err,90):.2f}")
X2 = X[:, :3]; b2, *_ = np.linalg.lstsq(X2, y, rcond=None); p2_ = X2 @ b2
print(f"運賃なし: 人口積={b2[1]:.3f} 距離={b2[2]:.3f} R2={1-((y-p2_)**2).sum()/((y-y.mean())**2).sum():.3f}")
res = sorted(zip(y - pred, rows), key=lambda t: t[0])
print("過大予測(実績<予測):", [(r[0][:18], r[1][:18], round(np.exp(e), 2)) for e, r in res[:4]])
print("過小予測(実績>予測):", [(r[0][:18], r[1][:18], round(np.exp(e), 2)) for e, r in res[-4:]])
