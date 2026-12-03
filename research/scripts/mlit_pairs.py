"""国交省 航空輸送統計 第9表 国内定期航空 空港間旅客流動表(暦年) → 空港ペア別旅客(往復合計/年)。区間ベース"""
import sys, csv, pandas as pd, numpy as np
src, out = sys.argv[1:3]
N2I = dict(稚内="WKJ", 釧路="KUH", 函館="HKD", 旭川="AKJ", 利尻="RIS", 帯広="OBO", 中標津="SHB", 紋別="MBE", 女満別="MMB", 奥尻="OIR", 新千歳="CTS", 丘珠="OKD",
    青森="AOJ", 三沢="MSJ", 花巻="HNA", 仙台="SDJ", 秋田="AXT", 大館="ONJ", 山形="GAJ", 庄内="SYO", 福島="FKS", 百里="IBR", 成田="NRT", 羽田="HND", 大島="OIM",
    三宅島="MYE", 八丈島="HAC", 調布="", 新島="", 神津島="", 青ヶ島="", 御蔵島="", 利島="", 新潟="KIJ", 富山="TOY", 小松="KMQ", 能登="NTQ", 松本="MMJ", 静岡="FSZ",
    名古屋="NKM", 中部="NGO", 大阪="ITM", 関西="KIX", 神戸="UKB", 但馬="TJH", 南紀白浜="SHM", 鳥取="TTJ", 美保="YGJ", 隠岐="OKI", 出雲="IZO", 石見="IWJ", 岡山="OKJ",
    広島="HIJ", 山口宇部="UBJ", 岩国="IWK", 徳島="TKS", 高松="TAK", 松山="MYJ", 高知="KCZ", 福岡="FUK", 北九州="KKJ", 佐賀="HSG", 長崎="NGS", 福江="FUJ", 壱岐="IKI",
    対馬="TSJ", 熊本="KMJ", 天草="AXJ", 大分="OIT", 宮崎="KMI", 鹿児島="KOJ", 種子島="TNE", 屋久島="KUM", 奄美="ASJ", 喜界島="KKX", 沖永良部="OKE", 与論="RNJ",
    徳之島="TKN", 那覇="OKA", 南大東島="MMD", 久米島="UEO", 宮古島="MMY", 石垣="ISG", 与那国="OGN", 多良間="TRA", 北大東島="KTD", 下地島="SHI")
v = pd.read_excel(src, header=None)
clean = lambda x: str(x).replace("　", "").replace(" ", "")
cols = {j: clean(v.iat[2, j]) for j in range(1, v.shape[1])}
agg = {}
for i in range(3, v.shape[0]):
    o = clean(v.iat[i, 0])
    if o not in N2I: continue
    for j, d in cols.items():
        if d not in N2I or d == o: continue
        x = pd.to_numeric(v.iat[i, j], errors="coerce")
        if np.isnan(x) or x <= 0 or not N2I[o] or not N2I[d]: continue
        k = tuple(sorted((N2I[o], N2I[d]))); agg[k] = agg.get(k, 0) + x
w = csv.writer(open(out, "w", newline="")); w.writerow(["a", "b", "pax"])
for (a, b), p in sorted(agg.items(), key=lambda t: -t[1]): w.writerow([a, b, int(p)])
missing = {c for c in cols.values() if c not in N2I and "空港" not in c and c != "合計"}
print("ペア", len(agg), "合計", int(sum(agg.values())), "未対応", missing)
