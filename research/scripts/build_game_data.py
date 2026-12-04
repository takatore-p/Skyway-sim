"""研究データ → ゲーム用JSON (sim/data/world.json, sim/data/coef.json)
地域化: 人口の大きい空港から順に、同一陸塊・同一国でRJkm以内のより大きい地域中心空港に従属させる(連鎖なし)"""
import json, sys, numpy as np, pandas as pd
D, OUT = sys.argv[1], sys.argv[2]; RJ = float(sys.argv[3]) if len(sys.argv) > 3 else 120
c = pd.read_csv(f"{D}/catchment.csv", keep_default_na=False, na_values=[""]).drop_duplicates("iata").set_index("iata")
c = c.join(pd.read_csv(f"{D}/airport_landmass.csv").drop_duplicates("iata").set_index("iata").landmass)
c = c.join(pd.read_csv(f"{D}/airport_features.csv").drop_duplicates("iata").set_index("iata"))
h = pd.read_csv(f"{D}/airport_hotels.csv").dropna().drop_duplicates("iata").set_index("iata").hotels50
c["hotels"] = h.reindex(c.index)
def hav(la1, lo1, la2, lo2):
    la1, lo1, la2, lo2 = map(np.radians, (la1, lo1, la2, lo2))
    return 6371 * 2 * np.arcsin(np.sqrt(np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin((lo2 - lo1) / 2) ** 2))
o = c.sort_values("pop50", ascending=False); reg = {}
for a, r in o.iterrows():
    d = hav(r.lat, r.lon, o.lat.values, o.lon.values)
    head = np.array([reg.get(x) == x for x in o.index])  # 連鎖を防ぐ: 地域の中心空港にだけ従属できる(中心から RJ km 以内)
    m = head & (d <= RJ) & (o.pop50.values > r.pop50) & (o.landmass.values == r.landmass) & (o.country.values == r.country)
    cand = o.index[m]; reg[a] = cand[0] if len(cand) else a
c["region"] = pd.Series(reg)
g = c.groupby("region")
R = pd.DataFrame(dict(pop=g.pop50.sum(), gdp=g.gdp50.sum(), hotels=g.hotels.max())).join(c[["lat", "lon", "country", "landmass", "tt1m", "ring", "name"]])
R = R[R["pop"] > 1e4]
rank = c.assign(k=(c.type == "large_airport") * 1e12 + c.pop50).sort_values("k", ascending=False)
R["hub"] = rank.groupby("region").head(1).reset_index().set_index("region")["iata"].reindex(R.index)  # 表示用の代表空港
hpc = np.log1p(R.hotels) - np.log(R["pop"] / 1e6); R["hotelsImputed"] = R.hotels.isna()
R["hotelDensity"] = hpc.fillna(hpc.median())  # 欠損は取得済みの中央値で仮置き
R["isolation"] = np.log1p(R.tt1m.fillna(0) / 60); R["ringLog"] = np.log1p(R.ring.fillna(0))
R["income"] = R.gdp / R["pop"]
bad = ~(R.income > 0)  # GDP格子が欠ける小島など: 同じ国の中央値、なければ全体中央値
R.loc[bad, "income"] = R.loc[bad, "country"].map(R[~bad].groupby("country").income.median()).fillna(R.income[~bad].median())
regions = [dict(id=k, hub=r.hub, name=c.name.get(r.hub, r["name"]), country=r.country, lat=round(r.lat, 4), lon=round(r.lon, 4), landmass=int(r.landmass), pop=int(r["pop"]),
                income=round(r.income), hotelDensity=round(r.hotelDensity, 3), hotelsImputed=bool(r.hotelsImputed),
                isolation=round(r.isolation, 3), ringLog=round(r.ringLog, 3)) for k, r in R.iterrows()]
acc = pd.read_csv(f"{D}/access_pop.csv").drop_duplicates("iata").set_index("iata").access50
airports = [dict(iata=k, name=r["name"], country=r.country, type=r.type, lat=round(r.lat, 4), lon=round(r.lon, 4), pop=int(r.pop50),
                 access=int(acc.get(k, r.pop50)), region=r.region)
            for k, r in c.iterrows() if r.region in R.index]
json.dump(dict(source="GHSL2025, Kummu GDP2024, OurAirports, Nelson2019, Wikidata, NaturalEarth", regions=regions, airports=airports),
          open(f"{OUT}/world.json", "w"), ensure_ascii=False, separators=(",", ":"))
# 実路線(直行便がある空港ペア): OpenFlights routes.dat (2014年時点で更新停止。古いことに注意)
known = {a["iata"] for a in airports}; real = set()
for line in open(f"{D}/openflights_routes.dat", encoding="utf-8", errors="ignore"):
    f = line.rstrip("\n").split(",")
    if len(f) >= 8 and f[7] == "0" and f[2] in known and f[4] in known and f[2] != f[4]:
        real.add("-".join(sorted((f[2], f[4]))))
json.dump(dict(source="OpenFlights routes.dat (2014年時点)", pairs=sorted(real)), open(f"{OUT}/real_routes.json", "w"), separators=(",", ":"))
print("実路線ペア", len(real))
coef = dict(layer1=json.load(open(f"{D}/layer1_coef.json")), layer3=dict(logFreq=1.462, logPopSum=0.954),
            layer3Market=dict(logAccessSum=1.176, largeAirport=1.992, note="layer3_test.py 列4,3(到達圏50km人口+大規模空港): 交差検証 中央値x1.59"),
            border=json.load(open(f"{D}/border_coef.json")) if __import__("os").path.exists(f"{D}/border_coef.json") else None,
            fare=dict(a=11.44, b=0.398, note="USD片道, DB1B 2024 米国内(旅客加重), fare=a*km^b",
                      usIncome=91131, incomeGamma=0.656, min=0.35, max=1.2,
                      calib="地域係数=(所得/米国平均)^gamma。gammaはANA 2024年度国内線(22.3円/人キロ, 平均約760km, 152円/USD)が米国曲線の0.69倍になるよう決定"))
json.dump(coef, open(f"{OUT}/coef.json", "w"), ensure_ascii=False, indent=1)
print(f"地域 {len(regions)} / 空港 {len(airports)} / ホテル実測の地域 {int((~R.hotelsImputed).sum())}")

# 国内線の国別補正
import os as _os
dc = json.load(open(f"{D}/domestic_coef.json")) if _os.path.exists(f"{D}/domestic_coef.json") else dict(country={})
json.dump(dc, open(f"{OUT}/domestic.json", "w"), ensure_ascii=False, indent=1)
pmj = json.load(open(f"{D}/pair_mult.json")) if _os.path.exists(f"{D}/pair_mult.json") else dict(pairs={})
json.dump(pmj, open(f"{OUT}/pair_mult.json", "w"), ensure_ascii=False, separators=(",", ":"))
print("国内係数", len(dc["country"]), "ペア補正", len(pmj["pairs"]))
