"""仮説検証: 空港市場を半径Lkm以内で地域に統合すると(=空港選択の影響を除くと)重力モデルは当たるか。
離島・遠隔(HI/AK/準州)は別扱いの指標を付ける"""
import sys, numpy as np, pandas as pd
D, L = sys.argv[1], float(sys.argv[2])
cat = pd.read_csv(f"{D}/catchment_db1b.csv").set_index("iata")
ma = pd.read_csv(f"{D}/db1b_mkt_airports.csv").join(cat, on="iata").dropna(subset=["lat"])
mk = ma.groupby("mkt").agg(pop=("pop50", "sum"), gdp=("gdp50", "sum"), lat=("lat", "mean"), lon=("lon", "mean"), cc=("country", "first"),
                           st=("iata", "first"))
# 地域統合(単連結: L km以内を同一地域)
xyz = lambda la, lo: np.c_[np.cos(np.radians(la)) * np.cos(np.radians(lo)), np.cos(np.radians(la)) * np.sin(np.radians(lo)), np.sin(np.radians(la))]
from scipy.spatial import cKDTree
from scipy.sparse.csgraph import connected_components
from scipy.sparse import coo_matrix
P = xyz(mk.lat.values, mk.lon.values); pairs = cKDTree(P).query_pairs(2 * np.sin(L / 6371 / 2), output_type="ndarray")
n, lab = connected_components(coo_matrix((np.ones(len(pairs)), (pairs[:, 0], pairs[:, 1])), shape=(len(mk), len(mk))))
mk["reg"] = lab
_ap = pd.read_csv(f"{D}/airports.csv", usecols=["iata_code", "iso_region", "iso_country"])
remote = set(_ap[_ap.iso_region.isin(["US-HI", "US-AK"]) | _ap.iso_country.isin(["PR", "VI", "GU", "MP", "AS"])].iata_code.dropna())
mk["remote"] = ma.groupby("mkt").iata.apply(lambda s: any(x in remote for x in s))
rg = mk.groupby("reg").agg(pop=("pop", "sum"), gdp=("gdp", "sum"), lat=("lat", "mean"), lon=("lon", "mean"), remote=("remote", "max"))
od = pd.read_csv(f"{D}/db1b_od.csv"); od["r1"] = od.m1.map(mk.reg); od["r2"] = od.m2.map(mk.reg); od = od.dropna()
a_, b_ = np.minimum(od.r1, od.r2), np.maximum(od.r1, od.r2); od = od[a_ != b_]
y_ = od.groupby([a_[a_ != b_].astype(int), b_[a_ != b_].astype(int)]).pax_day.sum()
i, j = np.triu_indices(len(rg), 1); a, b = rg.iloc[i], rg.iloc[j]
la1, lo1, la2, lo2 = (np.radians(x.values) for x in (a.lat, a.lon, b.lat, b.lon))
km = 6371 * 2 * np.arcsin(np.sqrt(np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2))
y = y_.reindex(list(zip(rg.index[i], rg.index[j]))).fillna(0).values
ok = (a["pop"].values > 1e4) & (b["pop"].values > 1e4); km, y, a, b = km[ok], y[ok], a[ok], b[ok]
lk = np.log(km); both_remote = (a.remote.values & b.remote.values).astype(float)
X = np.c_[np.ones(len(y)), np.log(a["pop"].values), np.log(b["pop"].values), np.log(a.gdp.values / a["pop"].values * b.gdp.values / b["pop"].values),
          lk, (lk - 7) ** 2, np.maximum(0, np.log(500) - lk), both_remote * np.maximum(0, np.log(1000) - lk)]
X[:, 1:3] = np.sort(X[:, 1:3], axis=1)  # 小さい側/大きい側
names = ["定数", "人口(小)", "人口(大)", "所得積", "log距離", "(log距離-7)^2", "短距離ペナルティ", "離島短距離ボーナス"]
def ppml(X, y):
    b = np.zeros(X.shape[1]); b[0] = np.log(y.mean())
    for _ in range(100):
        eta = X @ b; mu = np.exp(eta); bn = np.linalg.solve(X.T @ (X * mu[:, None]), X.T @ (mu * (eta + (y - mu) / mu)))
        if np.max(abs(bn - b)) < 1e-8: return bn
        b = bn
    return b
fold = np.random.default_rng(0).integers(0, 5, len(y)); pred = np.empty(len(y))
for k in range(5): tr = fold != k; pred[~tr] = np.exp(X[~tr] @ ppml(X[tr], y[tr]))
print(f"統合半径{L:.0f}km: 地域数 {len(rg)}, ペア {len(y)}")
print("係数:", " ".join(f"{n}={v:.2f}" for n, v in zip(names, ppml(X, y))))
for lo, hi in ((1, 10), (10, 100), (100, 1e9)):
    m = (y >= lo) & (y < hi); r = np.exp(abs(np.log(pred[m] / y[m])))
    print(f"  実績{lo:>4}-{hi:<4.0g}人/日 {m.sum():5d}ペア: 誤差中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
