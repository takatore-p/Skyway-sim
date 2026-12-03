"""層3の検証: 地域ペア内で旅客がどの空港ペアに配分されるか(条件付きロジット)。
効用 V_ab = b1*log(1+直行便/日) + b2*(log座席_a+log座席_b) + b3*(log後背人口_a+log後背人口_b)
地域化は layer12_test と同じ(同一陸塊でRJkm以内の最大市場に従属)。交差検証は地域ペア単位"""
import sys, zipfile, numpy as np, pandas as pd
from scipy.optimize import minimize
D, RJ = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 120
cat = pd.read_csv(f"{D}/catchment_db1b.csv").drop_duplicates("iata").set_index("iata")
lm = pd.read_csv(f"{D}/airport_landmass.csv").drop_duplicates("iata").set_index("iata").landmass
ma = pd.read_csv(f"{D}/db1b_mkt_airports.csv").join(cat, on="iata").dropna(subset=["lat"]); ma["lm"] = ma.iata.map(lm)
mk = ma.groupby("mkt").agg(pop=("pop50", "sum"), lat=("lat", "mean"), lon=("lon", "mean"), lm=("lm", "first")); mk = mk[mk["pop"] > 0]
def hav(la1, lo1, la2, lo2):
    la1, lo1, la2, lo2 = map(np.radians, (la1, lo1, la2, lo2))
    return 6371 * 2 * np.arcsin(np.sqrt(np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2))
order = mk.sort_values("pop", ascending=False); reg = {}
for m, r in order.iterrows():
    d = hav(r.lat, r.lon, order.lat.values, order.lon.values)
    cand = order[(d <= RJ) & (order["pop"].values > r["pop"]) & (order.lm.values == r.lm)]
    reg[m] = reg[cand.index[0]] if len(cand) else m
apt_reg = ma.assign(reg=ma.mkt.map(reg)).dropna(subset=["reg"]).groupby("iata").reg.first()
# T-100: 定期旅客便(F)の年間 → 1日あたり
t = pd.read_csv(zipfile.ZipFile(f"{D}/t100d_2024.zip").open("T_T100D_SEGMENT_ALL_CARRIER.csv"))
t = t[(t.CLASS == "F") & (t.DEPARTURES_PERFORMED > 0)]
seats = t.groupby("ORIGIN").SEATS.sum() / 366
a1, a2 = np.minimum(t.ORIGIN, t.DEST), np.maximum(t.ORIGIN, t.DEST)
freq = t.groupby([a1, a2]).DEPARTURES_PERFORMED.sum() / 366 / 2  # 片方向あたり
od = pd.read_csv(f"{D}/db1b_od_apt.csv")
od["r1"], od["r2"] = od.a1.map(apt_reg), od.a2.map(apt_reg); od = od.dropna(subset=["r1", "r2"]); od = od[od.r1 != od.r2]
od["g"] = np.minimum(od.r1, od.r2).astype(int).astype(str) + "-" + np.maximum(od.r1, od.r2).astype(int).astype(str)
# 選択肢集合: 各地域の「定期便がある空港」の全組合せ(実績ゼロも含む)
served = seats[seats > 50].index
reg_apts = apt_reg[apt_reg.index.isin(served)].groupby(apt_reg[apt_reg.index.isin(served)]).apply(lambda s: list(s.index))
G = od.groupby("g").pax_day.sum(); G = G[G >= 20]  # 総量20人/日以上の地域ペア
acc = pd.read_csv(f"{D}/access_pop.csv").drop_duplicates("iata").set_index("iata").access50
rows = []
for g, tot in G.items():
    r1, r2 = map(int, g.split("-")); A, B = reg_apts.get(r1, []), reg_apts.get(r2, [])
    if len(A) * len(B) < 2: continue
    obs = od[od.g == g].set_index(["a1", "a2"]).pax_day
    for x in A:
        for y_ in B:
            k = (min(x, y_), max(x, y_))
            rows.append((g, x, y_, obs.get(k, 0.0), freq.get(k, 0.0), seats.get(x, 0), seats.get(y_, 0), cat.pop50.get(x, 1), cat.pop50.get(y_, 1),
                         (cat.type.get(x) == "large_airport") + (cat.type.get(y_) == "large_airport"), acc.get(x, 1), acc.get(y_, 1)))
df = pd.DataFrame(rows, columns=["g", "a", "b", "y", "freq", "sa", "sb", "pa", "pb", "large", "qa", "qb"])
X = np.c_[np.log1p(df.freq), np.log(df.sa) + np.log(df.sb), np.log1p(df.pa) + np.log1p(df.pb), df.large, np.log1p(df.qa) + np.log1p(df.qb)]
names = ["log(1+直行便/日)", "log座席(両端和)", "log後背人口(両端和)", "大規模空港数", "log到達圏人口(両端和)"]
COLS = [int(c) for c in sys.argv[3].split(",")] if len(sys.argv) > 3 else [0, 1, 2]
X = X[:, COLS]; names = [names[c] for c in COLS]
gi = pd.factorize(df.g)[0]; ng = gi.max() + 1; y = df.y.values
def shares(b, idx):
    v = X[idx] @ b; v -= np.bincount(gi[idx], weights=None, minlength=ng)[gi[idx]] * 0  # 安定化は下で
    e = np.exp(v - pd.Series(v).groupby(gi[idx]).transform("max").values)
    return e / np.bincount(gi[idx], e, minlength=ng)[gi[idx]]
def nll(b, idx): return -(y[idx] * np.log(shares(b, idx) + 1e-300)).sum()
fold = np.random.default_rng(0).integers(0, 5, ng)[gi]; pred = np.empty(len(y))
for k in range(5):
    tr = np.where(fold != k)[0]; te = np.where(fold == k)[0]
    b = minimize(nll, np.zeros(X.shape[1]), args=(tr,), method="BFGS").x
    pred[te] = shares(b, te) * np.bincount(gi, y, minlength=ng)[gi[te]]
bf = minimize(nll, np.zeros(X.shape[1]), args=(np.arange(len(y)),), method="BFGS").x
print(f"地域ペア {ng}, 空港ペア選択肢 {len(y)}"); print("係数:", " ".join(f"{n}={v:.3f}" for n, v in zip(names, bf)))
tot = np.bincount(gi, y, minlength=ng)[gi]
naive = tot * (1 / np.bincount(gi, minlength=ng)[gi])  # 均等配分
for nm, p in (("均等配分(比較用)", naive), ("ロジット(交差検証)", pred)):
    share_err = np.abs(p / tot - y / tot); m = y >= 10; r = np.exp(np.abs(np.log(p[m] / y[m])))
    print(f" {nm}: シェア絶対誤差 平均{np.average(share_err, weights=tot)*100:.1f}pt | 実績10人/日以上の空港ペア{m.sum()}: 誤差中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
df["pred"] = pred; df.to_csv(f"{D}/layer3_pred.csv", index=False)
