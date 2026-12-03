"""空港ごとの陸塊ID(Natural Earth 10m land の各ポリゴン片)。埋立空港は最寄り陸塊(<15km)。
固定リンク(橋・トンネル)で接続される陸塊は FIXED_LINKS で統合 → data/airport_landmass.csv"""
import csv, sys, numpy as np, shapefile
from shapely.geometry import shape, Point
from shapely.strtree import STRtree
D = sys.argv[1]
# 陸路(橋/海底トンネル)で本土と繋がる主な島: (島側の代表点lon,lat, 本土側の代表点lon,lat)
FIXED_LINKS = [((130.4, 33.6), (139.7, 35.7)),   # 九州-本州(関門)
               ((133.5, 33.6), (139.7, 35.7)),   # 四国-本州(瀬戸大橋)
               ((-1.5, 52.5), (2.35, 48.85)),    # 英国-欧州(英仏海峡トンネル)
               ((12.57, 55.68), (10.2, 56.15)),  # シェラン島-ユトランド(大ベルト)
               ((10.4, 55.4), (10.2, 56.15)),    # フュン島-ユトランド
               ((-81.78, 24.55), (-80.2, 25.8)), # キーウェスト-フロリダ本土
               ((103.8, 1.35), (101.7, 3.14)),   # シンガポール-マレー半島
               ((114.17, 22.3), (113.26, 23.13)),# 香港-中国本土
               ((-63.2, 46.25), (-63.57, 44.65)),# プリンスエドワード島-本土
               ((-73.1, 40.8), (-74.0, 40.71)),  # ロングアイランド-本土
               ((-74.0, 40.75), (-74.17, 40.69)),# マンハッタン-本土
               ((-122.6, 47.6), (-122.33, 47.6)),
               ((50.55, 26.2), (50.1, 26.4)),    # バーレーン-サウジ(キング・ファハド・コーズウェイ)
               ((135.24, 34.43), (135.5, 34.69)),  # 関空島-本州
               ((113.94, 22.26), (114.17, 22.40)), # ランタオ島(香港空港)-新界
               ((114.17, 22.28), (114.17, 22.40)), # 香港島-九龍
               ]
geoms = []
for sr in shapefile.Reader(f"{D}/ne_land/ne_10m_land.shp").shapes():
    g = shape(sr.__geo_interface__); geoms += list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
tree = STRtree(geoms); parent = list(range(len(geoms)))
def find(i):
    while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
    return i
def locate(lon, lat, maxdeg=0.15):
    p = Point(lon, lat); hit = tree.query(p, predicate="intersects")
    if len(hit): return int(hit[0])
    j = tree.query_nearest(p, max_distance=maxdeg); return int(j[0]) if len(j) else -1
for a, b in FIXED_LINKS:
    i, j = locate(*a), locate(*b)
    if i >= 0 and j >= 0: parent[find(i)] = find(j)
area = {}
for i, g in enumerate(geoms): area[find(i)] = area.get(find(i), 0) + g.area * 111 ** 2  # 概算km2(高緯度は過大)
with open(f"{D}/airport_landmass.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["iata", "landmass", "landmass_km2"]); n_miss = 0
    for r in csv.DictReader(open(f"{D}/catchment.csv")):
        i = locate(float(r["lon"]), float(r["lat"]))
        if i < 0: n_miss += 1; w.writerow([r["iata"], -1, 0]); continue
        if area[find(i)] < 1500:  # 空港島・橋で渡れる近接島(仁川など): 2.5km以内のより大きい陸塊に接続とみなす
            zone = geoms[i].buffer(0.025) if area[find(i)] >= 30 else Point(float(r["lon"]), float(r["lat"])).buffer(0.04)  # 島の外周から約2.5km
            near = [int(k) for k in tree.query(zone, predicate="intersects") if find(int(k)) != find(i) and area[find(int(k))] > area[find(i)]]
            if near: i = max(near, key=lambda k: area[find(k)])
        w.writerow([r["iata"], find(i), round(area[find(i)])])
print("陸塊ポリゴン", len(geoms), "未判定空港", n_miss)
