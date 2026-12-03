"""Wikidata: 各空港から半径50km内のホテル(Q27686とその下位クラス)件数 → data/airport_hotels.csv (再開可能)"""
import csv, os, sys, time, requests
D, LIST = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
out = f"{D}/airport_hotels.csv"; done = set()
if os.path.exists(out): done = {r["iata"] for r in csv.DictReader(open(out))}
only = set(open(LIST).read().split()) if LIST else None
rows = [r for r in csv.DictReader(open(f"{D}/catchment.csv")) if (not only or r["iata"] in only) and r["iata"] not in done]
rows.sort(key=lambda r: -int(r["pop50"]))  # 人口の大きい空港から
f = open(out, "a", newline=""); w = csv.writer(f)
if not done: w.writerow(["iata", "hotels50"])
Q = 'SELECT (COUNT(DISTINCT ?h) AS ?n) WHERE {{ SERVICE wikibase:around {{ ?h wdt:P625 ?l. bd:serviceParam wikibase:center "Point({lon} {lat})"^^geo:wktLiteral. bd:serviceParam wikibase:radius "50". }} ?h wdt:P31/wdt:P279* wd:Q27686. }}'
for k, r in enumerate(rows):
    for t in range(4):
        try:
            x = requests.get("https://query.wikidata.org/sparql", params={"query": Q.format(lon=r["lon"], lat=r["lat"])},
                             headers={"Accept": "text/csv", "User-Agent": "research-script/0.1"}, timeout=90)
            x.raise_for_status(); n = int(x.text.strip().splitlines()[-1]); break
        except Exception as e: time.sleep(5 * (t + 1)); n = None
    w.writerow([r["iata"], "" if n is None else n]); f.flush(); time.sleep(0.5)
    if k % 50 == 0: print(k, len(rows), file=sys.stderr)
