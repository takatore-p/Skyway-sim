"""国際線の較正: 国内モデル(層1)の予測 × 国境係数 を、米国発着の国際線実績(T-100 International Market 2024, 全社)に合わせる。
ハブ経由の偏りを避けるため、米国側は全地域を合計し「外国の地域ごとの米国全体との旅客数」で比較する"""
import json, sys, zipfile, numpy as np, pandas as pd
D, W = sys.argv[1], sys.argv[2]
w = json.load(open(f"{W}/world.json")); co = json.load(open(f"{W}/coef.json"))["layer1"]
R = pd.DataFrame(w["regions"]).set_index("id"); apt_reg = {a["iata"]: a["region"] for a in w["airports"]}
z = zipfile.ZipFile(f"{D}/t100i_market_2024.zip"); t = pd.read_csv(z.open([n for n in z.namelist() if n.startswith("T_")][0]), keep_default_na=False, na_values=[""])
t = t[t.CLASS.isin(["F", "L"])]  # 定期・チャーターの旅客
t["fo"] = np.where(t.ORIGIN_COUNTRY == "US", t.DEST, t.ORIGIN); t["fr"] = t.fo.map(apt_reg)
obs = t.dropna(subset=["fr"]).groupby("fr").PASSENGERS.sum() / 366
US = R[R.country == "US"]; F = R[(R.country != "US") & ~R.country.isin(["PR", "VI", "GU", "MP", "AS"])]
def hav(la1, lo1, la2, lo2):
    la1, lo1, la2, lo2 = map(np.radians, (la1, lo1, la2, lo2))
    return 6371 * 2 * np.arcsin(np.sqrt(np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2))
rows = []
for fid, f in F.iterrows():
    km = np.maximum(hav(US.lat.values, US.lon.values, f.lat, f.lon), 30); lk = np.log(km)
    ps = np.minimum(np.log(US["pop"].values), np.log(f["pop"])); pl = np.maximum(np.log(US["pop"].values), np.log(f["pop"]))
    water = (US.landmass.values != f.landmass).astype(float)
    eta = (co["const"] + co["logPopSmall"] * ps + co["logPopLarge"] * pl + co["logIncProd"] * np.log(US.income.values * f.income)
           + co["logKm"] * lk + co["logKmMinus7Sq"] * (lk - 7) ** 2 + co["shortPenalty600"] * np.maximum(0, np.log(600) - lk)
           + co["waterShort1500"] * water * np.maximum(0, np.log(1500) - lk) + co["hotelDensitySum"] * (US.hotelDensity.values + f.hotelDensity)
           + co["isolationSum"] * (US.isolation.values + f.isolation) + co["ringSum"] * (US.ringLog.values + f.ringLog))
    p = np.exp(eta); rows.append((fid, f.country, p.sum(), np.average(lk, weights=p), obs.get(fid, 0.0)))
df = pd.DataFrame(rows, columns=["fr", "cc", "pred", "lk", "y"])
neighbor = df.cc.isin(["CA", "MX"]).astype(float)
X = np.c_[np.ones(len(df)), df.lk - 8, neighbor]; off = np.log(df.pred.values); y = df.y.values
b = np.zeros(3)
for _ in range(100):
    eta = off + X @ b; mu = np.exp(eta); bn = np.linalg.solve(X.T @ (X * mu[:, None]), X.T @ (mu * (eta - off + (y - mu) / mu)))
    if np.max(abs(bn - b)) < 1e-9: break
    b = bn
pred = np.exp(off + X @ b); df["fit"] = pred
print(f"外国地域 {len(df)} (実績>0: {(y>0).sum()}), 実績合計 {y.sum():,.0f}人/日")
print(f"国境係数 = exp({b[0]:.3f} + {b[1]:.3f}*(log距離-8) + {b[2]:.3f}*隣国)  → 距離約3000km: {np.exp(b[0]):.3f}, 隣国: {np.exp(b[0]+b[2]):.3f}")
for k in (1000, 3000, 8000, 12000): print(f"  {k}km: {np.exp(b[0] + b[1]*(np.log(k)-8)):.3f}")
m = y >= 100; r = np.exp(np.abs(np.log(pred[m] / y[m])))
print(f"実績100人/日以上の外国地域 {m.sum()}: 誤差中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
top = df.sort_values("y", ascending=False).head(12)
print(top.assign(fr=top.fr, y=top.y.round(), fit=top.fit.round())[["fr", "cc", "y", "fit"]].to_string(index=False))
json.dump(dict(const=round(b[0], 4), logKmMinus8=round(b[1], 4), neighbor=round(b[2], 4), neighborCountries={"US": ["CA", "MX"]},
               note="T-100 International Market 2024(全社)の米国全体×外国地域で推定。乗継旅客を含むため外国側ハブは過大"), open(f"{D}/border_coef.json", "w"), ensure_ascii=False, indent=1)
