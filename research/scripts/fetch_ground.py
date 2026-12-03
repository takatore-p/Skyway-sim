"""地域ペア(1000km以内)の自動車所要時間をOSRMデモサーバのtable APIで取得。再開可能。フェリー込み、道路で結べなければ空欄"""
import json, sys, os, time, csv, urllib.request, numpy as np
W, out = sys.argv[1], sys.argv[2]; K = 1000; B = 50
R = json.load(open(f"{W}/world.json"))["regions"]
R.sort(key=lambda r: (int((r["lon"] + 180) // 4), r["lat"] if int((r["lon"] + 180) // 4) % 2 else -r["lat"]))
la = np.radians([r["lat"] for r in R]); lo = np.radians([r["lon"] for r in R])
d = 6371 * 2 * np.arcsin(np.sqrt(np.sin((la[:, None] - la) / 2) ** 2 + np.cos(la[:, None]) * np.cos(la) * np.sin((lo[:, None] - lo) / 2) ** 2))
blocks = [list(range(i, min(i + B, len(R)))) for i in range(0, len(R), B)]
done = set()
if os.path.exists(out):
    for row in csv.reader(open(out)): done.add(row[0])
f = open(out, "a", newline=""); w = csv.writer(f)
jobs = [(i, j) for i in range(len(blocks)) for j in range(i, len(blocks)) if (d[np.ix_(blocks[i], blocks[j])] < K).any()]
print("requests", len(jobs), "done", len(done), flush=True)
for i, j in jobs:
    tag = f"b{i}-{j}"
    if tag in done: continue
    src, dst = blocks[i], blocks[j] if i != j else []
    idx = src + dst; coords = ";".join(f"{R[k]['lon']:.5f},{R[k]['lat']:.5f}" for k in idx)
    q = f"?sources={';'.join(map(str, range(len(src))))}&annotations=duration"
    if dst: q += f"&destinations={';'.join(map(str, range(len(src), len(idx))))}"
    for t in range(5):
        try:
            js = json.load(urllib.request.urlopen(f"https://router.project-osrm.org/table/v1/driving/{coords}{q}", timeout=60)); break
        except Exception as e:
            print(tag, "retry", e, flush=True); time.sleep(5 * (t + 1))
    else: continue
    targets = dst if dst else src
    for a, rowd in zip(src, js["durations"]):
        for b, s in zip(targets, rowd):
            if a < b or (dst and a != b):
                if d[a, b] < K and a != b: w.writerow([tag, R[a]["id"], R[b]["id"], "" if s is None else round(s / 3600, 2)])
    w.writerow([tag, "", "", ""]); f.flush(); time.sleep(1.1)
print("finished", flush=True)
