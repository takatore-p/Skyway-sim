"""国際線の較正 v3: 国ペア単位。
 実績: 米国-各国 = T-100 International Market 2024(両方向/日), 日本-各国 = JNTO 2024訪日客数×2(往復)×1.35(日本人出国分の全体比 1300万/3687万)/366
 一般式: 国内モデル需要 × exp(c0 + c1*(log距離-8)) を国ペア合計でPPML推定 → 実績のある国ペアは残差を補正倍率として保持"""
import json, sys, zipfile, numpy as np, pandas as pd
D, W = sys.argv[1], sys.argv[2]
w = json.load(open(f"{W}/world.json")); co = json.load(open(f"{W}/coef.json"))["layer1"]
R = pd.DataFrame(w["regions"]).set_index("id"); apt_reg = {a["iata"]: a["region"] for a in w["airports"]}
apt_cc = {a["iata"]: a["country"] for a in w["airports"]}
LP = R.groupby("landmass")["pop"].sum()
def hav(la1, lo1, la2, lo2):
    la1, lo1, la2, lo2 = map(np.radians, (la1, lo1, la2, lo2))
    return 6371 * 2 * np.arcsin(np.sqrt(np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2))
def latent(A, f):
    km = np.maximum(hav(A.lat.values, A.lon.values, f.lat, f.lon), 30); lk = np.log(km)
    ps = np.minimum(np.log(A["pop"].values), np.log(f["pop"])); pl = np.maximum(np.log(A["pop"].values), np.log(f["pop"]))
    water = (A.landmass.values != f.landmass).astype(float)
    eta = (co["const"] + co["logPopSmall"] * ps + co["logPopLarge"] * pl + co["logIncProd"] * np.log(A.income.values * f.income)
           + co["logKm"] * lk + co["logKmMinus7Sq"] * (lk - 7) ** 2 + co["shortPenalty600"] * np.maximum(0, np.log(600) - lk)
           + co["waterShort1500"] * water * np.maximum(0, np.log(1500) - lk) + co["hotelDensitySum"] * (A.hotelDensity.values + f.hotelDensity)
           + co["isolationSum"] * (A.isolation.values + f.isolation) + co["ringSum"] * (A.ringLog.values + f.ringLog))
    if "islandSmall" in co:
        isl = lambda lm: np.maximum(0, np.log(1e6) - np.log(np.asarray(pd.Series(lm).map(LP), float)))
        eta = eta + co["islandSmall"] * water * (isl(A.landmass.values) + isl([f.landmass]))
    return np.exp(eta), lk
# 実績(国ペア, 両方向/日)
z = zipfile.ZipFile(f"{D}/t100i_market_2024.zip"); t = pd.read_csv(z.open([n for n in z.namelist() if n.startswith("T_")][0]), keep_default_na=False, na_values=[""])
t = t[t.CLASS.isin(["F", "L"])]
t["fc"] = np.where(t.ORIGIN_COUNTRY == "US", t.DEST_COUNTRY, t.ORIGIN_COUNTRY)
obs = {("US", c): v / 366 for c, v in t[~t.fc.isin(["US", "PR", "VI", "GU", "MP", "AS"])].groupby("fc").PASSENGERS.sum().items()}
jnto = {"KR": 8817765, "CN": 6981342, "TW": 6044316, "HK": 2683391, "TH": 1148848}
for c, v in jnto.items(): obs[("JP", c)] = v * 2 * 1.35 / 366
# Eurostat(区間ベース、乗継含む)。米国・日本の実績がある国ペアはそちらを優先
FIX = {"EL": "GR", "UK": "GB"}
e = pd.read_csv(f"{D}/eurostat_pairs.csv", keep_default_na=False)
e["c1"] = e.cc1.map(lambda c: FIX.get(c, c)); e["c2"] = e.cc2.map(lambda c: FIX.get(c, c)); e = e[e.c1 != e.c2]
e["k"] = [tuple(sorted(x)) for x in zip(e.c1, e.c2)]
have = {tuple(sorted(k)) for k in obs}
n_eu = 0
for k, v in e.groupby("k").pax.sum().items():
    if k in have or v < 30 * 366: continue
    obs[k] = v / 366; n_eu += 1
print("Eurostat由来の国ペア", n_eu)
# ANAC(ブラジル発着の国際区間, 2025年)。既存の実績が無い国ペアのみ
icc = pd.read_csv(f"{D}/airports.csv", keep_default_na=False, usecols=["iata_code", "iso_country"]).drop_duplicates("iata_code").set_index("iata_code").iso_country
an = pd.read_csv(f"{D}/anac_pairs.csv", keep_default_na=False); an = an[an.nature == "INTERNACIONAL"]
an["c1"], an["c2"] = an.a.map(icc), an.b.map(icc); an = an[(an.c1 != an.c2) & an.c1.ne("") & an.c2.ne("")]
have = {tuple(sorted(k)) for k in obs}; n_br = 0
an["k"] = [tuple(sorted(x)) for x in zip(an.c1, an.c2)]
for k, v in an.groupby("k").pax.sum().items():
    if k in have or v < 30 * 365: continue
    obs[k] = v / 365; n_br += 1
print("ANAC由来の国ペア", n_br)
# 予測の材料: 国ペアごとに Σ 国内モデル需要 と 需要加重の平均log距離
groups = {c: g for c, g in R.groupby("country")}
rows = []
for (a, c), y in obs.items():
    if a not in groups or c not in groups: continue
    s = 0.0; slk = 0.0
    for _, f in groups[c].iterrows():
        p, lk = latent(groups[a], f); s += p.sum(); slk += (p * lk).sum()
    rows.append((a, c, s, slk / s, y))
df = pd.DataFrame(rows, columns=["a", "c", "base", "lk", "y"])
EU = set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS NO CH LI".split())
cc = sorted(set(df.a) | set(df.c)); ci = {c: k for k, c in enumerate(cc)}
CE = np.zeros((len(df), len(cc)))
for i, r in enumerate(df.itertuples()): CE[i, ci[r.a]] += 1; CE[i, ci[r.c]] += 1
eu = np.array([float(r.a in EU and r.c in EU) for r in df.itertuples()])
X = np.c_[np.ones(len(df)), df.lk - 8, eu, CE]; off = np.log(df.base.values); y = df.y.values
LAM = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
pen = np.r_[0, 0, 0, np.full(len(cc), LAM)]
def fit(idx):
    b = np.zeros(X.shape[1])
    for _ in range(300):
        mu = np.exp(np.clip(off[idx] + X[idx] @ b, -50, 50))
        H = X[idx].T @ (X[idx] * (mu / mu.mean())[:, None]) + np.diag(pen); g = X[idx].T @ ((y[idx] - mu) / mu.mean()) - pen * b
        step = np.linalg.solve(H, g); b += step
        if np.max(abs(step)) < 1e-7: break
    return b
fold = np.random.default_rng(0).integers(0, 5, len(df)); cv = np.empty(len(y))
for k in range(5): tr = np.where(fold != k)[0]; te = fold == k; cv[te] = np.exp(off[te] + X[te] @ fit(tr))
b = fit(np.arange(len(y))); df["fit"] = np.exp(off + X @ b); df["mult"] = (df.y / df.fit).clip(0.1, 10)
m = y >= 100; r = np.exp(np.abs(np.log(cv[m] / y[m])))
print(f"国ペア {len(df)}, 国 {len(cc)}, λ={LAM}: 一般式 exp({b[0]:.3f} + {b[1]:.3f}*(log距離-8) + {b[2]:.3f}*EU域内 + 国係数) | 5分割交差検証(実績100人/日以上 {m.sum()}ペア) 誤差中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
g = dict(zip(cc, b[3:])); top = sorted(g.items(), key=lambda kv: kv[1])
print("国係数 低:", " ".join(f"{c}{v:+.2f}" for c, v in top[:8]), "| 高:", " ".join(f"{c}{v:+.2f}" for c, v in top[-8:]))
show = df.sort_values("y", ascending=False).head(15)
print(show.assign(y=show.y.round(), fit=show.fit.round(), mult=show.mult.round(2))[["a", "c", "y", "fit", "mult"]].to_string(index=False))
pairs = {"-".join(sorted((r.a, r.c))): round(float(r.mult), 3) for r in df.itertuples() if r.y >= 30}
json.dump(dict(const=round(b[0], 4), logKmMinus8=round(b[1], 4), eu=round(b[2], 4), euCountries=sorted(EU),
               country={c: round(float(v), 3) for c, v in g.items()}, pairMult=pairs,
               note="一般式は米国(T-100)・日本(JNTO)・欧州(Eurostat, 区間ベースで乗継を含む, 英国は2019年値)・ブラジル(ANAC 2025, 区間ベース)の国ペア実績で推定。pairMultは実績のある国ペアの補正倍率(0.1-10に制限)。日本人出国の行先別は不明のため一律1.35倍で近似"),
          open(f"{D}/border_coef.json", "w"), ensure_ascii=False, indent=1)
