"""DB1B Market(10%サンプル)を都市市場ペア(無向)に集計 → data/db1b_od.csv, data/db1b_mkt_airports.csv"""
import sys, zipfile, glob, pandas as pd
D = sys.argv[1]; cols = ["OriginCityMarketID", "DestCityMarketID", "Origin", "Dest", "Passengers", "MktFare", "BulkFare", "NonStopMiles", "MktCoupons"]
parts, apt, parts_a = [], set(), []
for z in sorted(glob.glob(f"{D}/db1b_2024_*.zip")):
    with zipfile.ZipFile(z) as zf:
        name = [n for n in zf.namelist() if n.endswith(".csv")][0]
        for c in pd.read_csv(zf.open(name), usecols=cols, chunksize=2_000_000):
            apt |= set(zip(c.OriginCityMarketID, c.Origin)) | set(zip(c.DestCityMarketID, c.Dest))
            a, b = c.OriginCityMarketID.values, c.DestCityMarketID.values
            c["m1"], c["m2"] = pd.Series(a).where(a < b, b).values, pd.Series(b).where(a < b, a).values
            c = c[c.m1 != c.m2]
            fok = (c.BulkFare == 0) & (c.MktFare >= 20)
            c = c.assign(pf=(c.Passengers * c.MktFare).where(fok, 0), pfn=c.Passengers.where(fok, 0),
                         pkm=c.Passengers * c.NonStopMiles * 1.609, pns=c.Passengers.where(c.MktCoupons == 1, 0))
            o, d = c.Origin.values, c.Dest.values
            c["a1"], c["a2"] = pd.Series(o).where(o < d, d).values, pd.Series(d).where(o < d, o).values
            parts_a.append(c.groupby(["m1", "m2", "a1", "a2"])[["Passengers", "pns"]].sum())
            parts.append(c.groupby(["m1", "m2"])[["Passengers", "pf", "pfn", "pkm", "pns"]].sum())
        print(z, file=sys.stderr)
g = pd.concat(parts).groupby(level=[0, 1]).sum()
out = pd.DataFrame({"pax_day": g.Passengers * 10 / 366, "fare": g.pf / g.pfn, "km": g.pkm / g.Passengers, "nonstop_share": g.pns / g.Passengers})
out.reset_index().to_csv(f"{D}/db1b_od.csv", index=False)
pd.DataFrame(sorted(apt), columns=["mkt", "iata"]).to_csv(f"{D}/db1b_mkt_airports.csv", index=False)
ga = pd.concat(parts_a).groupby(level=[0, 1, 2, 3]).sum()
pd.DataFrame({"pax_day": ga.Passengers * 10 / 366, "nonstop_share": ga.pns / ga.Passengers}).reset_index().to_csv(f"{D}/db1b_od_apt.csv", index=False)
print(len(out), "ペア, 総旅客/日", round(out.pax_day.sum()), file=sys.stderr)
