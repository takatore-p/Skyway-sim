"""国内線の国別補正。米国DB1Bで推定した層1モデルを、他国の区間実績(Eurostat国内・ANACブラジル国内)と比べる。
 区間実績は乗継客を含むため、米国でも同じ比較(T-100区間 ÷ モデル)をして k_US とし、国係数 = (Σ実績/Σ予測) / k_US。
 ペア数が少ない国は対数で1へ縮小(擬似ペア数 N0)"""
import json, sys, zipfile, csv, numpy as np, pandas as pd
D, W = sys.argv[1], sys.argv[2]; N0 = 8
w = json.load(open(f"{W}/world.json")); co = json.load(open(f"{W}/coef.json"))["layer1"]
R = pd.DataFrame(w["regions"]).set_index("id"); apt_reg = {a["iata"]: a["region"] for a in w["airports"]}
icao2iata = {}
for r in csv.DictReader(open(f"{D}/airports.csv", encoding="utf-8")):
    if r["iata_code"]:
        for k in (r["ident"], r["icao_code"], r["gps_code"]):
            if k: icao2iata.setdefault(k, r["iata_code"])
rail = {}
for k, h in json.load(open(f"{W}/rail.json"))["hours"].items():
    a, b = (apt_reg.get(x, x) for x in k.split("-")); rail[tuple(sorted((a, b)))] = h
def air_share(a, b):
    t = rail.get(tuple(sorted((a, b)))); return 1.0 if t is None else 1 - 1 / (1 + np.exp(1.28 * (t - 3.19)))
def latent(a, b):
    A, B = R.loc[a], R.loc[b]
    la1, lo1, la2, lo2 = map(np.radians, (A.lat, A.lon, B.lat, B.lon))
    km = max(6371 * 2 * np.arcsin(np.sqrt(np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2)), 30); lk = np.log(km)
    ps, pl = sorted((np.log(A["pop"]), np.log(B["pop"])))
    eta = (co["const"] + co["logPopSmall"] * ps + co["logPopLarge"] * pl + co["logIncProd"] * np.log(A.income * B.income)
           + co["logKm"] * lk + co["logKmMinus7Sq"] * (lk - 7) ** 2 + co["shortPenalty600"] * max(0, np.log(600) - lk)
           + co["waterShort1500"] * (A.landmass != B.landmass) * max(0, np.log(1500) - lk) + co["hotelDensitySum"] * (A.hotelDensity + B.hotelDensity)
           + co["isolationSum"] * (A.isolation + B.isolation) + co["ringSum"] * (A.ringLog + B.ringLog))
    return np.exp(eta) * air_share(a, b), km
def to_region_pairs(pairs):  # [(iata,iata,pax/年)] → {(r1,r2): 人/日}
    out = {}
    for x, y, p in pairs:
        a, b = apt_reg.get(x), apt_reg.get(y)
        if a and b and a != b: k = tuple(sorted((a, b))); out[k] = out.get(k, 0) + p / 365
    return out
src = {}
z = zipfile.ZipFile(f"{D}/t100d_2024.zip"); t = pd.read_csv(z.open([n for n in z.namelist() if n.startswith("T_")][0]), keep_default_na=False, na_values=[""])
t = t[t.CLASS.isin(["F", "L"])]
src["US"] = to_region_pairs(t.groupby(["ORIGIN", "DEST"]).PASSENGERS.sum().reset_index().itertuples(index=False))
e = pd.read_csv(f"{D}/eurostat_pairs.csv", keep_default_na=False); e = e[e.cc1 == e.cc2]
FIX = {"EL": "GR", "UK": "GB"}
for c, g in e.groupby("cc1"):
    src[FIX.get(c, c)] = to_region_pairs((icao2iata.get(r.icao1), icao2iata.get(r.icao2), r.pax) for r in g.itertuples())
b = pd.read_csv(f"{D}/anac_pairs.csv"); b = b[b.nature.str.startswith("DOM")]
src["BR"] = to_region_pairs(b[["a", "b", "pax"]].itertuples(index=False))
res = {}; rows = []
for c, obs in src.items():
    o = []; 
    for (a, bb), y in obs.items():
        if y < 30: continue  # 年1万人未満は除外
        p, km = latent(a, bb); o.append((a, bb, y, p, km))
    if len(o) < 3: continue
    d = pd.DataFrame(o, columns=["a", "b", "y", "p", "km"]); d["c"] = c; rows.append(d)
    res[c] = (len(d), d.y.sum() / d.p.sum())
kUS = res["US"][1]; print(f"k_US(区間/モデル) = {kUS:.2f}")
fac = {}
for c, (n, r) in sorted(res.items(), key=lambda x: -x[1][0]):
    if c == "US": continue
    f = float(np.exp(np.log(r / kUS) * n / (n + N0))); fac[c] = round(f, 3)
    print(f"{c}: ペア{n:4d} 生の比{r / kUS:5.2f} → 係数{f:5.2f}")
all_ = pd.concat(rows); all_["f"] = all_.c.map(lambda c: fac.get(c, 1.0))
for lab, col in (("補正前", all_.p * kUS), ("補正後", all_.p * kUS * all_.f)):
    m = all_.c != "US"; err = np.exp(np.abs(np.log(all_.y[m] / col[m])))
    print(f"{lab}: 米国外ペア{m.sum()} 誤差倍率 中央値×{err.median():.2f} 90%×{err.quantile(.9):.2f}")
json.dump({"note": "国内線の国別補正(米国=1)。Eurostat国内・ANAC国内の区間実績を米国T-100区間とモデルの比で割って算出、ペア数で1へ縮小", "country": fac},
          open(f"{D}/domestic_coef.json", "w"), ensure_ascii=False, indent=1)
all_.to_csv(f"{D}/domestic_resid.csv", index=False)
