"""3層通し検証: 空港ペア予測 = 層1の地域ペア予測(交差検証) × 層3の配分シェア(交差検証)"""
import sys, numpy as np, pandas as pd
D = sys.argv[1]
l1 = pd.read_csv(f"{D}/layer1_pred.csv")
l1["g"] = np.minimum(l1.r1, l1.r2).astype(int).astype(str) + "-" + np.maximum(l1.r1, l1.r2).astype(int).astype(str)
l1 = l1.set_index("g")
l3 = pd.read_csv(f"{D}/layer3_pred.csv")
tot = l3.groupby("g").y.transform("sum"); l3["share"] = l3.pred / tot
l3["l1"] = l3.g.map(l1.pred); l3 = l3.dropna(subset=["l1"])
l3["e2e"] = l3.share * l3.l1; l3["l3only"] = l3.pred
print(f"空港ペア {len(l3)} (地域ペア {l3.g.nunique()})")
for lo, hi in ((10, 100), (100, 1e9)):
    m = (l3.y >= lo) & (l3.y < hi)
    for col, nm in (("l3only", "層3のみ(地域総量は実績)"), ("e2e", "3層通し")):
        r = np.exp(np.abs(np.log(l3[col][m] / l3.y[m])))
        print(f" 実績{lo}-{hi:.0g}人/日 {m.sum()}ペア {nm}: 誤差中央値x{np.median(r):.2f} 90%x{np.percentile(r,90):.2f}")
