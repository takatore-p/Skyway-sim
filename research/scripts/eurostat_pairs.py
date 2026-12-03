"""Eurostat avia_par_xx(空港ペア別旅客, 区間ベース)から年間旅客数を抽出 → data/eurostat_pairs.csv
年は2024を優先、無ければ報告国ごとの最新年(英国はBrexitで2019まで等)"""
import glob, gzip, csv, os, sys
D = sys.argv[1]; best = {}
for path in sorted(glob.glob(f"{D}/eurostat/*.tsv.gz")):
    try: f = gzip.open(path, "rt")
    except Exception: continue
    try: head = f.readline().rstrip("\n").split("\t")
    except Exception: print("skip", path); continue
    years = [h.strip() for h in head[1:]]
    ann = [k for k, y in enumerate(years) if y.isdigit()]
    for line in f:
        p = line.rstrip("\n").split("\t"); key = p[0].split(",")
        if len(key) < 4 or key[0] != "A" or key[1] != "PAS" or key[2] != "PAS_CRD": continue
        val, yr = None, None
        for k in sorted(ann, key=lambda k: -int(years[k])):
            if int(years[k]) > 2024: continue
            v = p[k + 1].strip().split(" ")[0]
            if v not in (":", ""):
                val, yr = float(v), int(years[k]); break
        if val is None or yr < 2018: continue
        a = key[3].split("_")
        if len(a) != 4: continue
        k2 = tuple(sorted(((a[0], a[1]), (a[2], a[3]))))
        if val > best.get(k2, (0, 0))[0]: best[k2] = (val, yr)  # 双方の報告国に出る路線は大きい方
with open(f"{D}/eurostat_pairs.csv", "w", newline="") as o:
    w = csv.writer(o); w.writerow(["cc1", "icao1", "cc2", "icao2", "pax", "year"])
    for ((c1, i1), (c2, i2)), (v, y) in best.items(): w.writerow([c1, i1, c2, i2, int(v), y])
print(len(best), "空港ペア")
