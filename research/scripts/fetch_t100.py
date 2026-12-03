"""TranStats T-100 Domestic Segment (All Carriers) を年単位でフォーム経由ダウンロード"""
import re, sys, requests
year, out = sys.argv[1], sys.argv[2]
TABLE = sys.argv[3] if len(sys.argv) > 3 else "GEE"  # GEE=国内Segment(全社), FJD=国際Market(全社), FJE=国際Segment(全社)
URL = f"https://www.transtats.bts.gov/DL_SelectFields.aspx?gnoyr_VQ={TABLE}&QO_fu146_anzr=Nv4%20Pn44vr45"
COLS = ["ORIGIN_COUNTRY", "DEST_COUNTRY"] + ["DEPARTURES_SCHEDULED", "DEPARTURES_PERFORMED", "SEATS", "PASSENGERS", "FREIGHT", "MAIL", "DISTANCE", "CLASS",
        "AIRCRAFT_TYPE", "AIRCRAFT_CONFIG", "UNIQUE_CARRIER", "ORIGIN", "ORIGIN_CITY_MARKET_ID", "DEST", "DEST_CITY_MARKET_ID", "MONTH", "YEAR"]
s = requests.Session(); h = s.get(URL, timeout=60).text
hid = dict(re.findall(r'name="(__\w+)"[^>]*value="([^"]*)"', h))
data = {**hid, "cboGeography": "All", "cboYear": year, "cboPeriod": "All", "chkDownloadZip": "on", "btnDownload": "Download",
        **{c: "on" for c in COLS}}
r = s.post(URL, data=data, timeout=600, stream=True); r.raise_for_status()
with open(out, "wb") as f:
    for ch in r.iter_content(1 << 20): f.write(ch)
print(r.headers.get("content-type"), r.headers.get("content-disposition"))
