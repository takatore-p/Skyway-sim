"""層1+2の検証: 都市市場を「半径Rkm以内の最大市場」に従属させて地域化(空港選択の影響を除去)。
地域間PPML: 人口・所得・距離 + 陸塊が異なる(=地上代替なし)×短距離 項"""
import sys, numpy as np, pandas as pd
D, RJ = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 120
cat = pd.read_csv(f"{D}/catchment_db1b.csv").set_index("iata")
lm = pd.read_csv(f"{D}/airport_landmass.csv").drop_duplicates("iata").set_index("iata").landmass
ma = pd.read_csv(f"{D}/db1b_mkt_airports.csv").join(cat, on="iata").dropna(subset=["lat"])
ma["lm"] = ma.iata.map(lm)
mk = ma.groupby("mkt").agg(pop=("pop50", "sum"), gdp=("gdp50", "sum"), lat=("lat", "mean"), lon=("lon", "mean"), lm=("lm", "first"))
mk = mk[mk["pop"] > 0]
def hav(la1, lo1, la2, lo2):
    la1, lo1, la2, lo2 = map(np.radians, (la1, lo1, la2, lo2))
    return 6371 * 2 * np.arcsin(np.sqrt(np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2))
# 地域化: 同一陸塊で RJ km 以内のより大きい市場があれば、その中で最大のものに従属
order = mk.sort_values("pop", ascending=False); reg = {}
for m, r in order.iterrows():
    d = hav(r.lat, r.lon, order.lat.values, order.lon.values)
    cand = order[(d <= RJ) & (order["pop"].values > r["pop"]) & (order.lm.values == r.lm)]
    reg[m] = reg[cand.index[0]] if len(cand) else m
mk["reg"] = pd.Series(reg)
head = mk.loc[mk.index == mk.reg]
rg = mk.groupby("reg").agg(pop=("pop", "sum"), gdp=("gdp", "sum")).join(head[["lat", "lon", "lm"]])
od = pd.read_csv(f"{D}/db1b_od.csv"); od["r1"], od["r2"] = od.m1.map(mk.reg), od.m2.map(mk.reg); od = od.dropna()
lo_, hi_ = np.minimum(od.r1, od.r2).astype(int), np.maximum(od.r1, od.r2).astype(int); od = od[lo_ != hi_]
Y = od.groupby([lo_[lo_ != hi_], hi_[lo_ != hi_]]).pax_day.sum()
i, j = np.triu_indices(len(rg), 1); a, b = rg.iloc[i], rg.iloc[j]
km = hav(a.lat.values, a.lon.values, b.lat.values, b.lon.values)
y = Y.reindex(list(zip(rg.index[i], rg.index[j]))).fillna(0).values
lk = np.log(np.maximum(km, 30)); water = (a.lm.values != b.lm.values).astype(float)
P = np.sort(np.c_[np.log(a["pop"].values), np.log(b["pop"].values)], axis=1)
base = [np.ones(len(y)), P[:, 0], P[:, 1], np.log(a.gdp.values / a["pop"].values * b.gdp.values / b["pop"].values), lk, (lk - 7) ** 2,
        np.maximum(0, np.log(600) - lk)]
specs = {"層1のみ": base, "+海越え×短距離(層2)": base + [water * np.maximum(0, np.log(1500) - lk)]}
feat = pd.read_csv(f"{D}/airport_features.csv").drop_duplicates("iata").set_index("iata")
ma["iso"] = np.log1p(ma.iata.map(feat.tt1m).fillna(0) / 60); ma["ring"] = np.log1p(ma.iata.map(feat.ring).fillna(0))
rf = ma.groupby("mkt")[["iso", "ring"]].mean().reindex(rg.index)  # 地域の代表(中心市場)の値
fa, fb = rf.iloc[i][ok_ := np.ones(len(i), bool)] if False else rf.iloc[i], rf.iloc[j]
iso_s = fa.iso.values + fb.iso.values; ring_s = fa.ring.values + fb.ring.values
inc_a = np.log(a.gdp.values / a["pop"].values); inc_b = np.log(b.gdp.values / b["pop"].values)
specs["+孤立度+周辺人口"] = specs["+海越え×短距離(層2)"] + [iso_s, ring_s]
import os
if os.path.exists(f"{D}/airport_hotels.csv"):
    ht = pd.read_csv(f"{D}/airport_hotels.csv").dropna().drop_duplicates("iata").set_index("iata").hotels50
    ma["hot"] = ma.iata.map(ht)
    hm = ma.groupby("mkt").hot.max().reindex(rg.index).fillna(0)
    hpc = np.log1p(hm.values) - np.log(rg["pop"].values / 1e6)  # 人口100万あたりホテル件数(対数)
    hot_s = hpc[i] + hpc[j]
    specs["+ホテル密度"] = specs["+海越え×短距離(層2)"] + [hot_s]
    specs["+ホテル密度+孤立度"] = specs["+ホテル密度"] + [iso_s, ring_s]
specs["+孤立度×短距離"] = specs["+孤立度+周辺人口"] + [iso_s * np.maximum(0, np.log(1500) - lk)]
def ppml(X, y):
    b = np.zeros(X.shape[1]); b[0] = np.log(y.mean())
    for _ in range(200):
        eta = X @ b; mu = np.exp(eta); bn = np.linalg.solve(X.T @ (X * mu[:, None]) + 1e-9 * np.eye(X.shape[1]), X.T @ (mu * (eta + (y - mu) / mu)))
        if np.max(abs(bn - b)) < 1e-8: return bn
        b = bn
    return b
fold = np.random.default_rng(0).integers(0, 5, len(y))
print(f"地域化半径{RJ:.0f}km: 市場{len(mk)}→地域{len(rg)}, ペア{len(y)}")
for name, cols in specs.items():
    X = np.c_[tuple(cols)]; pred = np.empty(len(y))
    for k in range(5): tr = fold != k; pred[~tr] = np.exp(X[~tr] @ ppml(X[tr], y[tr]))
    print(f" {name}: 係数", np.round(ppml(X, y), 2))
    for lo, hi in ((10, 100), (100, 1e9)):
        m = (y >= lo) & (y < hi); r = np.exp(abs(np.log(pred[m] / y[m])))
        print(f"   実績{lo}-{hi:.0g}人/日 {m.sum()}ペア: 誤差中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
    if name == "+ホテル密度+孤立度":
        pd.DataFrame(dict(r1=rg.index[i], r2=rg.index[j], y=y, pred=pred)).to_csv(f"{D}/layer1_pred.csv", index=False)
        import json; json.dump(dict(zip(["const", "logPopSmall", "logPopLarge", "logIncProd", "logKm", "logKmMinus7Sq", "shortPenalty600", "waterShort1500", "hotelDensitySum", "isolationSum", "ringSum"],
                                       [round(float(v), 4) for v in ppml(X, y)])), open(f"{D}/layer1_coef.json", "w"), indent=1)
    if name == "+海越え×短距離(層2)":
        res = pd.DataFrame(dict(a=a.index, b=b.index, km=km.round(), y=y.round(1), pred=pred.round(1))); res["ratio"] = (res.y / res.pred).round(2)
        res.to_csv(f"{D}/layer12_resid.csv", index=False)
# 都市魅力度(地域固定効果)を加えた場合の上限精度。i<j の両側に同じ地域ダミー(無向なので和)
if len(sys.argv) > 3:
    R = len(rg); FE = np.zeros((len(y), R)); FE[np.arange(len(y)), i] += 1; FE[np.arange(len(y)), j] += 1
    X = np.c_[tuple(specs["+海越え×短距離(層2)"])][:, [0, 3, 4, 5, 6, 7]]  # 人口は固定効果に吸収されるため除外
    X = np.c_[X, FE[:, 1:]]; pred = np.empty(len(y))
    for k in range(5): tr = fold != k; pred[~tr] = np.exp(X[~tr] @ ppml(X[tr], y[tr]))
    print(" +都市固定効果:")
    for lo, hi in ((10, 100), (100, 1e9)):
        m = (y >= lo) & (y < hi); r = np.exp(abs(np.log(pred[m] / y[m])))
        print(f"   実績{lo}-{hi:.0g}人/日 {m.sum()}ペア: 誤差中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
    bf = ppml(X, y); fe = pd.Series(np.r_[0, bf[6:]], index=rg.index)
    resid_pop = fe - np.polyfit(np.log(rg["pop"]), fe, 1)[0] * np.log(rg["pop"])
    ma2 = ma.groupby("mkt").iata.first()
    big = pd.DataFrame(dict(fe=resid_pop, pop=rg["pop"], apt=[ma2.get(k) for k in rg.index]))
    big.to_csv(f"{D}/region_fe.csv"); b2 = big[big["pop"] > 1.5e6].sort_values("fe")
    print("   大都市圏(150万人超)の魅力度:", " ".join(f"{r.apt}:{r.fe:+.2f}" for r in b2.itertuples()))
    s = resid_pop.sort_values(); print("   魅力度(人口で説明できない分) 上位:", [ma2.get(k) for k in s.index[-10:]][::-1]); print("   下位:", [ma2.get(k) for k in s.index[:10]])
