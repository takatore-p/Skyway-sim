"""空港ごとの到達圏人口: 半径50km以内の人口(他空港と重複を許す)。空港選択(どの空港を使うか)用。
ボロノイ割当だと市街地に近い小空港に人口が集中するため → data/access_pop.csv"""
import csv, sys, numpy as np, rasterio
from rasterio.windows import from_bounds
D = sys.argv[1]; R = 50.0
apts = {}
for f in ("catchment.csv", "catchment_db1b.csv"):
    for r in csv.DictReader(open(f"{D}/{f}", encoding="utf-8")): apts[r["iata"]] = (float(r["lat"]), float(r["lon"]))
out = open(f"{D}/access_pop.csv", "w", newline=""); w = csv.writer(out); w.writerow(["iata", "access50"])
with rasterio.open(f"{D}/GHS_POP_E2025_GLOBE_R2023A_4326_30ss_V1_0.tif") as src:
    for k, (iata, (lat, lon)) in enumerate(apts.items()):
        dlat = R / 111.0; dlon = R / (111.0 * max(np.cos(np.radians(lat)), 0.05))
        win = from_bounds(lon - dlon, lat - dlat, lon + dlon, lat + dlat, src.transform).round_offsets().round_lengths()
        a = src.read(1, window=win, boundless=True, fill_value=0).astype(float); a[a < 0] = 0
        T = src.window_transform(win); rows, cols = np.indices(a.shape)
        la = T.f + (rows + .5) * T.e; lo = T.c + (cols + .5) * T.a
        d = 6371 * 2 * np.arcsin(np.sqrt(np.sin(np.radians(la - lat) / 2) ** 2 + np.cos(np.radians(lat)) * np.cos(np.radians(la)) * np.sin(np.radians(lo - lon) / 2) ** 2))
        w.writerow([iata, int(a[d <= R].sum())])
print(len(apts), "空港")
