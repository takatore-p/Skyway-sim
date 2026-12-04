"""層1の再推定(ゲームの地域単位)。米国DB1B(O&D)に加え、他国の国内区間実績(Eurostat・ANAC・国交省)を国固定効果つきで同時に使う。
 小島項: 海越えペアで、陸塊の人口(=その陸塊上の地域人口の和)が100万未満なら max(0, log(1e6)-log(陸塊人口)) を両端で合計。
 陸路所要時間(OSRM)・首都級ダミーも試したがCV改善なし(比較表示のみ)。鉄道は既存の航空シェアを offset として入れる。
 出力: layer1_coef.json, domestic_coef.json(国内線の国係数 = exp(国FE)/k_US, ペア数で縮小)"""
import json, sys, zipfile, csv, numpy as np, pandas as pd
D, W = sys.argv[1], sys.argv[2]; G0 = float(sys.argv[3]) if len(sys.argv) > 3 else 10; N0 = 8
w = json.load(open(f"{W}/world.json")); R = pd.DataFrame(w["regions"]).set_index("id")
apt_reg = {a["iata"]: a["region"] for a in w["airports"]}
icao2iata = {}
for r in csv.DictReader(open(f"{D}/airports.csv", encoding="utf-8")):
    if r["iata_code"]:
        for k in (r["ident"], r["icao_code"], r["gps_code"]):
            if k: icao2iata.setdefault(k, r["iata_code"])
key = lambda a, b: (a, b) if a < b else (b, a)
rail = {key(*(apt_reg.get(x, x) for x in k.split("-"))): h for k, h in json.load(open(f"{W}/rail.json"))["hours"].items()}
ground = {}
for row in csv.reader(open(f"{D}/ground_hours.csv")):
    if row[1]: ground[key(row[1], row[2])] = float(row[3]) if row[3] else 99.0
def agg(pairs):
    out = {}
    for x, y, p in pairs:
        a, b = apt_reg.get(x), apt_reg.get(y)
        if a and b and a != b: k = key(a, b); out[k] = out.get(k, 0) + p
    return out
obs = {}
od = pd.read_csv(f"{D}/db1b_od_apt.csv"); obs["US"] = agg(od[["a1", "a2", "pax_day"]].itertuples(index=False))
z = zipfile.ZipFile(f"{D}/t100d_2024.zip"); t = pd.read_csv(z.open([n for n in z.namelist() if n.startswith("T_")][0]), keep_default_na=False, na_values=[""])
t = t[t.CLASS.isin(["F", "L"])]; t100 = agg((a, b, p / 366) for a, b, p in t.groupby(["ORIGIN", "DEST"]).PASSENGERS.sum().reset_index().itertuples(index=False))
e = pd.read_csv(f"{D}/eurostat_pairs.csv", keep_default_na=False); e = e[e.cc1 == e.cc2]; FIX = {"EL": "GR", "UK": "GB"}
for c, g in e.groupby("cc1"): obs[FIX.get(c, c)] = agg((icao2iata.get(r.icao1), icao2iata.get(r.icao2), r.pax / 365) for r in g.itertuples())
b = pd.read_csv(f"{D}/anac_pairs.csv"); b = b[b.nature.str.startswith("DOM")]; obs["BR"] = agg((r.a, r.b, r.pax / 365) for r in b.itertuples())
m = pd.read_csv(f"{D}/mlit_pairs.csv"); obs["JP"] = agg((r.a, r.b, r.pax / 366) for r in m.itertuples())  # 国交省 空港間旅客流動表 2024
rows = []
for c, o in obs.items():
    if c == "US": regs = sorted(R.index[R.country == "US"])
    else: regs = sorted({r for k, v in o.items() if v >= 30 for r in k if R.loc[r, "country"] == c})
    if len(regs) < 4: continue
    for i, a in enumerate(regs):
        for bb in regs[i + 1:]:
            k = key(a, bb); rows.append((c, k[0], k[1], o.get(k, 0.0), t100.get(k, 0.0) if c == "US" else 0.0))
df = pd.DataFrame(rows, columns=["c", "a", "b", "y", "seg"]); A, B = R.loc[df.a], R.loc[df.b]
hv = lambda: 6371 * 2 * np.arcsin(np.sqrt(np.sin(np.radians(B.lat.values - A.lat.values) / 2) ** 2 + np.cos(np.radians(A.lat.values)) * np.cos(np.radians(B.lat.values)) * np.sin(np.radians(B.lon.values - A.lon.values) / 2) ** 2))
km = np.maximum(hv(), 30); lk = np.log(km)
P = np.sort(np.c_[np.log(A["pop"].values), np.log(B["pop"].values)], axis=1)
water = (A.landmass.values != B.landmass.values).astype(float)
g = np.array([ground.get(key(a, bb), np.nan) for a, bb in zip(df.a, df.b)]); g = np.where(np.isnan(g), np.maximum(km / 70, 1), g)
groundPen = np.maximum(0, np.log(G0) - np.log(np.maximum(g, 0.3)))
t_r = np.array([rail.get(key(a, bb), np.nan) for a, bb in zip(df.a, df.b)])
off = np.where(np.isnan(t_r), 0, np.log(1 - 1 / (1 + np.exp(1.28 * (t_r - 3.19)))))
names = ["const", "logPopSmall", "logPopLarge", "logIncProd", "logKm", "logKmMinus7Sq", "shortPenalty600", "waterShort1500", "hotelDensitySum", "isolationSum", "ringSum"]
base = np.c_[np.ones(len(df)), P[:, 0], P[:, 1], np.log(A.income.values * B.income.values), lk, (lk - 7) ** 2, np.maximum(0, np.log(600) - lk),
             water * np.maximum(0, np.log(1500) - lk), A.hotelDensity.values + B.hotelDensity.values, A.isolation.values + B.isolation.values, A.ringLog.values + B.ringLog.values]
cs = sorted(c for c in df.c.unique() if c != "US"); FE = np.c_[[(df.c == c).values.astype(float) for c in cs]].T
y = df.y.values
def ppml(X, y, off):
    b = np.zeros(X.shape[1]); b[0] = np.log(y.mean())
    for _ in range(300):
        eta = off + X @ b; mu = np.exp(np.clip(eta, -40, 40))
        bn = np.linalg.solve(X.T @ (X * mu[:, None]) + 1e-6 * np.eye(X.shape[1]), X.T @ (mu * (eta - off + (y - mu) / mu)))
        if np.max(abs(bn - b)) < 1e-7: return bn
        b = 0.5 * b + 0.5 * bn if _ > 50 else bn
    return b
fold = np.random.default_rng(0).integers(0, 5, len(y)); us = (df.c == "US").values
LP = R.groupby("landmass")["pop"].sum(); isl = lambda X: np.maximum(0, np.log(1e6) - np.log(X.landmass.map(LP).values))
island = water * (isl(A) + isl(B))
big = R.groupby("country")["pop"].idxmax(); prim = np.array([float(big[R.loc[a, "country"]] in (a, bb)) for a, bb in zip(df.a, df.b)])
specs = {"+小島": np.c_[base, island], "+小島(短距離項なし)": np.c_[base, island * np.maximum(0, np.log(1500) - lk)], "+首都級(国内最大地域)": np.c_[base, prim, prim * P[:, 0]], "+首都級+陸路": np.c_[base, prim, prim * P[:, 0], groundPen], "従来(距離のみ)": base, "+陸路時間": np.c_[base, groundPen], "陸路時間で短距離項を置換": np.c_[np.delete(base, [6, 7], 1), groundPen]}
best = None
for name, Xb in specs.items():
    X = np.c_[Xb, FE]; pred = np.empty(len(y))
    for k in range(5): tr = fold != k; pred[~tr] = np.exp(off[~tr] + X[~tr] @ ppml(X[tr], y[tr], off[tr]))
    out = [name]
    for lab, m in (("米国 実績≥10", us & (y >= 10)), ("米国 実績≥100", us & (y >= 100)), ("他国 実績≥10", ~us & (y >= 10))):
        r = np.exp(abs(np.log(pred[m] / y[m]))); out.append(f"{lab}({m.sum()}): ×{np.median(r):.2f} 90%×{np.percentile(r, 90):.2f}")
    print(" | ".join(out))
    if name == "+小島": best = (Xb, ppml(X, y, off), pred)
Xb, bf, pred = best; nb = Xb.shape[1]
coef = dict(zip(names + ["islandSmall"], [round(float(v), 4) for v in bf[:nb]]))
print("係数", coef)
mu = np.exp(off + Xb @ bf[:nb]); kUS = t100 and sum(df.seg[us]) / mu[us].sum(); print(f"k_US(T-100区間/モデル) = {kUS:.2f}")
fac = {}
for c, f in zip(cs, bf[nb:]):
    n = int(((df.c == c) & (df.y >= 30)).sum()); v = float(np.exp((f - np.log(kUS)) * n / (n + N0))); fac[c] = round(v, 3)
print("国内係数", fac)
json.dump(coef, open(f"{D}/layer1_coef.json", "w"), indent=1)
json.dump({"note": "国内線の国別補正(米国=1)。Eurostat国内・ANAC国内の区間実績の国固定効果を米国の区間/O&D比(k_US)で割り、ペア数で1へ縮小", "country": fac},
          open(f"{D}/domestic_coef.json", "w"), ensure_ascii=False, indent=1)
df["pred"] = pred; df.to_csv(f"{D}/joint_pred.csv", index=False)
# 実績のある地域ペアの補正倍率: 目標 = 米国はO&D実績, 他国は区間実績/k_US。ゲームの予測 = モデル(国FEの代わりに国内係数)。
# 少量ペアは 倍率^(y/(y+S)) で1へ縮小、0.1-10に制限
S = 20; fe = dict(zip(cs, bf[nb:])); pm = {}
for r, m_ in zip(df.itertuples(), mu):
    if r.y < 10: continue
    game = m_ * (fac.get(r.c, 1.0) if r.c != "US" else 1.0)
    target = r.y if r.c == "US" else r.y / kUS
    v = float(np.clip((target / game) ** (r.y / (r.y + S)), 0.1, 10)); pm[f"{r.a}-{r.b}"] = round(v, 3)
json.dump({"note": "実績のある国内地域ペアの補正倍率(米国DB1B, 国交省, Eurostat, ANAC)。区間実績は k_US で割ってO&D相当に換算", "kUS": round(float(kUS), 3), "pairs": pm},
          open(f"{D}/pair_mult.json", "w"), separators=(",", ":"))
print("補正ペア", len(pm), "倍率の中央値", np.median(list(pm.values())))
