"""国際線の較正 v3: 国ペア単位。
 実績: 米国-各国 = T-100 International Market 2024(両方向/日), 日本-各国 = JNTO 2024訪日客数×2(往復)×1.35(日本人出国分の全体比 1300万/3687万)/366
 一般式: 国内モデル需要 × exp(c0 + c1*(log距離-8)) を国ペア合計でPPML推定 → 実績のある国ペアは残差を補正倍率として保持"""
import json, sys, zipfile, numpy as np, pandas as pd
D, W = sys.argv[1], sys.argv[2]
w = json.load(open(f"{W}/world.json")); co = json.load(open(f"{W}/coef.json"))["layer1"]
R = pd.DataFrame(w["regions"]).set_index("id"); apt_reg = {a["iata"]: a["region"] for a in w["airports"]}
apt_cc = {a["iata"]: a["country"] for a in w["airports"]}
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
    return np.exp(eta), lk
# 実績(国ペア, 両方向/日)
z = zipfile.ZipFile(f"{D}/t100i_market_2024.zip"); t = pd.read_csv(z.open([n for n in z.namelist() if n.startswith("T_")][0]), keep_default_na=False, na_values=[""])
t = t[t.CLASS.isin(["F", "L"])]
t["fc"] = np.where(t.ORIGIN_COUNTRY == "US", t.DEST_COUNTRY, t.ORIGIN_COUNTRY)
obs = {("US", c): v / 366 for c, v in t[~t.fc.isin(["US", "PR", "VI", "GU", "MP", "AS"])].groupby("fc").PASSENGERS.sum().items()}
jnto = {"KR": 8817765, "CN": 6981342, "TW": 6044316, "HK": 2683391, "TH": 1148848}
for c, v in jnto.items(): obs[("JP", c)] = v * 2 * 1.35 / 366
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
X = np.c_[np.ones(len(df)), df.lk - 8]; off = np.log(df.base.values); y = df.y.values
def fit(idx):
    b = np.zeros(2)
    for _ in range(200):
        mu = np.exp(off[idx] + X[idx] @ b); step = np.linalg.solve(X[idx].T @ (X[idx] * mu[:, None]), X[idx].T @ (y[idx] - mu)); b += step
        if np.max(abs(step)) < 1e-9: break
    return b
b = fit(np.arange(len(y))); df["fit"] = np.exp(off + X @ b); df["mult"] = (df.y / df.fit).clip(0.1, 10)
cv = np.array([np.exp(off[i] + X[i] @ fit(np.array([k for k in range(len(y)) if k != i]))) for i in range(len(y))])
m = y >= 100; r = np.exp(np.abs(np.log(cv[m] / y[m])))
print(f"国ペア {len(df)}: 一般式 exp({b[0]:.3f} + {b[1]:.3f}*(log距離-8)) | 1つ抜き検証(実績100人/日以上 {m.sum()}ペア) 誤差中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
for k in (1000, 3000, 8000, 12000): print(f"  一般式 {k}km: {np.exp(b[0] + b[1]*(np.log(k)-8)):.3f}")
show = df.sort_values("y", ascending=False).head(15)
print(show.assign(y=show.y.round(), fit=show.fit.round(), mult=show.mult.round(2))[["a", "c", "y", "fit", "mult"]].to_string(index=False))
pairs = {"-".join(sorted((r.a, r.c))): round(float(r.mult), 3) for r in df.itertuples() if r.y >= 30}
json.dump(dict(const=round(b[0], 4), logKmMinus8=round(b[1], 4), pairMult=pairs,
               note="一般式は米国・日本発着の国ペア実績で推定。pairMultは実績のある国ペアの補正倍率(0.1-10に制限)。日本人出国の行先別は不明のため一律1.35倍で近似"),
          open(f"{D}/border_coef.json", "w"), ensure_ascii=False, indent=1)
