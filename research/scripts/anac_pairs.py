"""ANAC(ブラジル)の区間統計から、最新の通年の空港ペア別旅客(往復合計/年)を出す。乗継客込みの区間ベース"""
import json, sys, collections, csv
src, airports_csv, out = sys.argv[1:4]
icao2iata = {}
for r in csv.DictReader(open(airports_csv, encoding="utf-8")):
    if r["iata_code"]:
        for k in (r["ident"], r.get("icao_code", ""), r["gps_code"]):
            if k: icao2iata.setdefault(k, r["iata_code"])
s = open(src, encoding="utf-8-sig").read(); dec = json.JSONDecoder(); i = 0
agg = collections.defaultdict(float); months = collections.defaultdict(set)
while i < len(s):
    while i < len(s) and s[i] in " \n\r\t,": i += 1
    if i >= len(s): break
    arr, i = dec.raw_decode(s, i)
    for r in arr:
        if r["GRUPO_DE_VOO"] != "REGULAR": continue
        y = r["ANO"]; months[y].add(r["MES"])
        a, b = icao2iata.get(r["AEROPORTO_DE_ORIGEM_SIGLA"]), icao2iata.get(r["AEROPORTO_DE_DESTINO_SIGLA"])
        if not a or not b or a == b: continue
        p = float(r["PASSAGEIROS_PAGOS"] or 0) + float(r["PASSAGEIROS_GRATIS"] or 0)
        agg[(y, r["NATUREZA"], *sorted((a, b)))] += p
year = max(y for y, m in months.items() if len(m) == 12)
w = csv.writer(open(out, "w", newline="")); w.writerow(["year", "nature", "a", "b", "pax"])
for (y, n, a, b), p in sorted(agg.items()):
    if y == year and p > 0: w.writerow([y, n, a, b, round(p)])
print("year", year, "pairs", sum(1 for k in agg if k[0] == year))
