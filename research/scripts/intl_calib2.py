"""国際線の較正 v2: 国境効果 + 国ごとの係数(リッジで0に縮小)。米国発着実績で推定し、日本発着(JNTO訪日客数)で検証"""
import json, sys, zipfile, numpy as np, pandas as pd
D, W = sys.argv[1], sys.argv[2]; LAM = float(sys.argv[3]) if len(sys.argv) > 3 else 2.0
w = json.load(open(f"{W}/world.json")); co = json.load(open(f"{W}/coef.json"))["layer1"]
R = pd.DataFrame(w["regions"]).set_index("id"); apt_reg = {a["iata"]: a["region"] for a in w["airports"]}
def hav(la1, lo1, la2, lo2):
    la1, lo1, la2, lo2 = map(np.radians, (la1, lo1, la2, lo2))
    return 6371 * 2 * np.arcsin(np.sqrt(np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2))
def latent(A, f):  # A: 地域群(DataFrame), f: 1地域(Series) → 各ペアの国内モデル需要(両方向/日), log距離
    km = np.maximum(hav(A.lat.values, A.lon.values, f.lat, f.lon), 30); lk = np.log(km)
    ps = np.minimum(np.log(A["pop"].values), np.log(f["pop"])); pl = np.maximum(np.log(A["pop"].values), np.log(f["pop"]))
    water = (A.landmass.values != f.landmass).astype(float)
    eta = (co["const"] + co["logPopSmall"] * ps + co["logPopLarge"] * pl + co["logIncProd"] * np.log(A.income.values * f.income)
           + co["logKm"] * lk + co["logKmMinus7Sq"] * (lk - 7) ** 2 + co["shortPenalty600"] * np.maximum(0, np.log(600) - lk)
           + co["waterShort1500"] * water * np.maximum(0, np.log(1500) - lk) + co["hotelDensitySum"] * (A.hotelDensity.values + f.hotelDensity)
           + co["isolationSum"] * (A.isolation.values + f.isolation) + co["ringSum"] * (A.ringLog.values + f.ringLog))
    return np.exp(eta), lk, (A.landmass.values == f.landmass) & (km < 1500)
z = zipfile.ZipFile(f"{D}/t100i_market_2024.zip"); t = pd.read_csv(z.open([n for n in z.namelist() if n.startswith("T_")][0]), keep_default_na=False, na_values=[""])
t = t[t.CLASS.isin(["F", "L"])]; t["fo"] = np.where(t.ORIGIN_COUNTRY == "US", t.DEST, t.ORIGIN); t["fr"] = t.fo.map(apt_reg)
obs = t.dropna(subset=["fr"]).groupby("fr").PASSENGERS.sum() / 366
US = R[R.country == "US"]; F = R[(R.country != "US") & ~R.country.isin(["PR", "VI", "GU", "MP", "AS"])]
rows = []
for fid, f in F.iterrows():
    p, lk, nb = latent(US, f); rows.append((fid, f.country, p.sum(), np.average(lk, weights=p), float(np.average(nb, weights=p)), obs.get(fid, 0.0)))
df = pd.DataFrame(rows, columns=["fr", "cc", "pred", "lk", "nb", "y"])
cc = sorted(df.cc.unique()); ci = {c: k for k, c in enumerate(cc)}
X = np.c_[np.ones(len(df)), df.lk - 8, df.nb, np.eye(len(cc))[df.cc.map(ci)]]; off = np.log(df.pred.values); y = df.y.values
pen = np.r_[0, 0, 0, np.full(len(cc), LAM * y.sum() / len(df))]  # 国係数だけリッジ
fold = np.random.default_rng(0).integers(0, 5, len(df))
def fit(idx):
    b = np.zeros(X.shape[1])
    for _ in range(200):
        eta = off[idx] + X[idx] @ b; mu = np.exp(eta)
        H = X[idx].T @ (X[idx] * mu[:, None]) + np.diag(pen); g = X[idx].T @ (y[idx] - mu) - pen * b
        step = np.linalg.solve(H, g); b += step
        if np.max(abs(step)) < 1e-8: break
    return b
cv = np.empty(len(y))
for k in range(5): tr = fold != k; b = fit(np.where(tr)[0]); cv[~tr] = np.exp(off[~tr] + X[~tr] @ b)
b = fit(np.arange(len(y))); g = dict(zip(cc, b[3:]))
m = y >= 100; r = np.exp(np.abs(np.log(cv[m] / y[m])))
print(f"λ={LAM}: 国境 const={b[0]:.3f} 距離={b[1]:.3f} 隣国={b[2]:.3f} | 交差検証(実績100人/日以上 {m.sum()}地域) 誤差中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
top = sorted(g.items(), key=lambda kv: -abs(kv[1]))[:14]; print("国係数(大きい順):", " ".join(f"{c}:{v:+.2f}" for c, v in top))
# 日本発着の検証: JNTO 2024 訪日客数(片方向の外国人のみ)との比較
jnto = {"KR": 8817765, "CN": 6981342, "TW": 6044316, "US": 2724594, "HK": 2683391, "TH": 1148848}
JP = R[R.country == "JP"]; res = {}
for c in jnto:
    tot = 0.0
    for _, f in R[R.country == c].iterrows():
        p, lk, nb = latent(JP, f)
        tot += (p * np.exp(b[0] + b[1] * (lk - 8) + b[2] * nb + g.get(c, 0) + g.get("JP", 0))).sum()
    res[c] = tot / 2  # 片方向
print("日本発着 予測(片方向/日) / 訪日客数(/日) = 比:")
for c in jnto: print(f"  {c}: {res[c]:,.0f} / {jnto[c]/366:,.0f} = {res[c]/(jnto[c]/366):.2f}")
json.dump(dict(const=round(b[0], 4), logKmMinus8=round(b[1], 4), neighbor=round(b[2], 4), country={c: round(v, 3) for c, v in g.items()}, ridge=LAM,
               note="T-100 International Market 2024(全社)、米国全体×外国地域で推定。国係数は米国との関係で推定したもので、第三国間に流用している"),
          open(f"{D}/border_coef.json", "w"), ensure_ascii=False, indent=1)
