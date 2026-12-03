"""全空港の地域特性(世界共通で取れる指標) → data/airport_features.csv
 tt1m: 人口100万以上の都市までの陸路移動時間[分] (Nelson 2019, cities_1=5-50M, cities_2=1-5M)
 ring: 100-300km圏の後背地人口(他空港のpop50合計, 近隣代替の大きさ)"""
import sys, numpy as np, pandas as pd, rasterio
from scipy.spatial import cKDTree
D = sys.argv[1]
c = pd.read_csv(f"{D}/catchment.csv")
c.loc[c.iata == "DJT", "iata"] = "PBI"
pts = list(zip(c.lon, c.lat)); tt = []
for f in ("tt1.tif", "tt2.tif"):
    with rasterio.open(f"{D}/{f}") as s:
        v = np.array([x[0] for x in s.sample(pts)], float); v[v < 0] = np.nan; tt.append(v)
c["tt1m"] = np.fmin(*tt)
xyz = np.c_[np.cos(np.radians(c.lat)) * np.cos(np.radians(c.lon)), np.cos(np.radians(c.lat)) * np.sin(np.radians(c.lon)), np.sin(np.radians(c.lat))]
t = cKDTree(xyz); ch = lambda km: 2 * np.sin(km / 6371 / 2)
outer = t.query_ball_point(xyz, ch(300)); inner = t.query_ball_point(xyz, ch(100))
p = c.pop50.values; c["ring"] = [p[o].sum() - p[i].sum() for o, i in zip(outer, inner)]
c[["iata", "tt1m", "ring"]].to_csv(f"{D}/airport_features.csv", index=False)
print(c.set_index("iata").reindex(["ANC", "BET", "HNL", "OGG", "LAS", "SCK", "TOL", "CID", "JFK", "HND", "OKA"])[["tt1m", "ring"]].round(0).to_string())
