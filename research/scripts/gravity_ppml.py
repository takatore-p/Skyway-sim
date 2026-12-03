"""重力モデル v4: DB1B全都市市場ペア(実績ゼロのペアも含む)にポアソン疑似最尤法(PPML)で当てはめ。
運賃は内生性があるため説明変数から外し、「需要ポテンシャル」として推定する"""
import csv, sys, numpy as np, pandas as pd
D, R = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "50"
cat = pd.read_csv(f"{D}/catchment_db1b.csv").set_index("iata")
ma = pd.read_csv(f"{D}/db1b_mkt_airports.csv").join(cat, on="iata").dropna(subset=["lat"])
ma["w"] = ma[f"pop{R}"]
mk = ma.groupby("mkt").apply(lambda g: pd.Series(dict(pop=g[f"pop{R}"].sum(), gdp=g[f"gdp{R}"].sum(),
      lat=np.average(g.lat, weights=g.w + 1), lon=np.average(g.lon, weights=g.w + 1))), include_groups=False)
mk = mk[(mk["pop"] > 1e4) & (mk.gdp > 0)]
od = pd.read_csv(f"{D}/db1b_od.csv").set_index(["m1", "m2"]).pax_day
ids = mk.index.values; i, j = np.triu_indices(len(ids), 1)
a, b = mk.iloc[i], mk.iloc[j]
la1, lo1, la2, lo2 = (np.radians(x.values) for x in (a.lat, a.lon, b.lat, b.lon))
km = 6371 * 2 * np.arcsin(np.sqrt(np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2))
y = od.reindex(list(zip(ids[i], ids[j]))).fillna(0).values
keep = km > 50; km, y = km[keep], y[keep]; a, b = a[keep.tolist()], b[keep.tolist()]
lk = np.log(km)
X = np.c_[np.ones(len(y)), np.log(a["pop"].values * b["pop"].values), np.log(a.gdp.values / a["pop"].values * b.gdp.values / b["pop"].values),
          lk, (lk - 7) ** 2, np.maximum(0, np.log(500) - lk)]
names = ["定数", "人口積", "所得積", "log距離", "(log距離-7)^2", "短距離ペナルティ(<500km)"]
def ppml(X, y, it=50):
    b = np.zeros(X.shape[1]); b[0] = np.log(y.mean() + 1e-9)
    for _ in range(it):
        mu = np.exp(np.clip(X @ b, -30, 30)); z = X @ b + (y - mu) / mu
        W = mu; b_new = np.linalg.solve(X.T @ (X * W[:, None]), X.T @ (W * z))
        if np.max(abs(b_new - b)) < 1e-8: break
        b = b_new
    return b_new
fold = np.random.default_rng(0).integers(0, 5, len(y)); pred = np.empty(len(y))
for k in range(5):
    tr = fold != k; pred[~tr] = np.exp(X[~tr] @ ppml(X[tr], y[tr]))
bf = ppml(X, y)
print(f"市場数 {len(mk)}, ペア数 {len(y)} (実績>0: {(y>0).sum()}), R={R}km")
print("係数:", " ".join(f"{n}={v:.3f}" for n, v in zip(names, bf)))
for lo, hi in ((1, 10), (10, 100), (100, 1e9)):
    m = (y >= lo) & (y < hi); r = np.exp(abs(np.log(pred[m] / y[m])))
    print(f"実績 {lo:>3}-{hi:<4.0f}人/日 {m.sum():5d}ペア: 交差検証誤差 中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
m = y >= 10; e = np.log(y[m]) - np.log(pred[m]); print(f"10人/日以上でのR2(対数) {1-(e**2).sum()/((np.log(y[m])-np.log(y[m]).mean())**2).sum():.3f}")
print(f"総量 予測/実績 = {pred.sum()/y.sum():.3f}")
pd.DataFrame([dict(zip(names, bf))]).to_csv(f"{D}/gravity_coef_R{R}.csv", index=False)
res = pd.DataFrame(dict(m1=a.index, m2=b.index, km=km, y=y, pred=pred)); res["ratio"] = res.y / res.pred
res.to_csv(f"{D}/gravity_resid_R{R}.csv", index=False)
