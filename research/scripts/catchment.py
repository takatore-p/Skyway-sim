"""空港ごとの後背地人口 (GHSL 2025, 30秒格子)。各セルを最寄りの定期便空港に割り当て(ボロノイ)、
距離上限 R km 以内を集計。出力: data/catchment.csv (iata, 各Rの人口)"""
import csv, sys, numpy as np, rasterio
from rasterio.windows import Window
from scipy.spatial import cKDTree
D = sys.argv[1]; ONLY = set(open(sys.argv[2]).read().split()) if len(sys.argv) > 2 else None; OUT = sys.argv[3] if len(sys.argv) > 3 else "catchment.csv"; RADII = [50, 100, 150, 200]; EARTH = 6371.0
ALIAS = {"DJT": "PBI"}  # OurAirports側でKPBIのIATAがDJTになっている(2026-12時点)
def rows():
    for r in csv.DictReader(open(f"{D}/airports.csv", encoding="utf-8")):
        r["iata_code"] = ALIAS.get(r["iata_code"], r["iata_code"]); yield r
apts = [r for r in rows()
        if (r["iata_code"] in ONLY if ONLY else r["scheduled_service"] == "yes") and (ONLY or r["type"] in ("large_airport", "medium_airport")) and r["iata_code"]]
def xyz(lat, lon):
    lat, lon = np.radians(lat), np.radians(lon)
    return np.c_[np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)]
tree = cKDTree(xyz(np.array([float(a["latitude_deg"]) for a in apts]), np.array([float(a["longitude_deg"]) for a in apts])))
chord = lambda km: 2 * np.sin(km / EARTH / 2)
import shapefile
from rasterio.features import rasterize
from shapely.geometry import shape as _shape
_sr = shapefile.Reader(f"{D}/ne_adm0/ne_10m_admin_0_countries.shp")
_fi = [f[0] for f in _sr.fields[1:]].index("ISO_A2_EH")
CODES = sorted({rec[_fi] for rec in _sr.records()}); CID = {c: k + 1 for k, c in enumerate(CODES)}
SHAPES = [(_shape(s_.__geo_interface__), CID[rec[_fi]]) for s_, rec in zip(_sr.shapes(), _sr.records())]
apt_cc = np.array([CID.get(a["iso_country"], 0) for a in apts])
def accumulate(path, band, step):  # 国境マスク: 割当先空港と同じ国のセルのみ数える(国名不明セルは許容)
    tot = np.zeros((len(apts), len(RADII)))
    with rasterio.open(path) as src:
        T, H, W = src.transform, src.height, src.width
        for r0 in range(0, H, step):
            a = src.read(band, window=Window(0, r0, W, min(step, H - r0)))
            cmask = rasterize(SHAPES, out_shape=a.shape, transform=src.window_transform(Window(0, r0, W, a.shape[0])), fill=0, dtype="int32")
            rr, cc = np.nonzero(np.isfinite(a) & (a > 0))
            if not len(rr): continue
            v = a[rr, cc].astype(float)
            lat = T.f + (r0 + rr + .5) * T.e; lon = T.c + (cc + .5) * T.a
            d, i = tree.query(xyz(lat, lon), distance_upper_bound=chord(max(RADII)))
            ok = np.isfinite(d)
            cell_cc = cmask[rr, cc]; ok &= (cell_cc == 0) | (cell_cc == apt_cc[np.minimum(i, len(apts) - 1)])
            for k, R in enumerate(RADII):
                m = ok & (d <= chord(R)); np.add.at(tot[:, k], i[m], v[m])
    return tot
tot = accumulate(f"{D}/GHS_POP_E2025_GLOBE_R2023A_4326_30ss_V1_0.tif", 1, 400)
gdp = accumulate(f"{D}/gdp_5arcmin.tif", 35, 200)  # 2024年 GDP(PPP)。5分格子なので粗い
with open(f"{D}/{OUT}", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["iata", "name", "country", "type", "lat", "lon"] + [f"pop{R}" for R in RADII] + [f"gdp{R}" for R in RADII])
    for a, t, g in zip(apts, tot, gdp):
        w.writerow([a["iata_code"], a["name"], a["iso_country"], a["type"], a["latitude_deg"], a["longitude_deg"]] + [int(x) for x in t] + [int(x) for x in g])
print(f"\n空港数 {len(apts)}, 総人口(200km内) {tot[:,-1].sum()/1e9:.2f}十億", file=sys.stderr)
