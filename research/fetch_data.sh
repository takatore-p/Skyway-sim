#!/bin/bash
# 研究用データ取得 (data/ はgit管理外)
set -e; cd "$(dirname "$0")"; mkdir -p data; cd data
curl -s -o airports.csv https://davidmegginson.github.io/ourairports-data/airports.csv
curl -s -o fares.json "https://data.transportation.gov/resource/4f3n-jbg2.json?\$limit=50000&\$where=year=2025"
curl -s -o fares_apt.json "https://data.transportation.gov/resource/tfrh-tu9e.json?\$limit=200000&\$where=year=2025&\$select=citymarketid_1,citymarketid_2,city1,city2,airport_1,airport_2,passengers,fare,nsmiles,quarter"
curl -s -o cbsa.csv https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/metro/totals/cbsa-est2024-alldata.csv
curl -s -o ghs.zip https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_POP_GLOBE_R2023A/GHS_POP_E2025_GLOBE_R2023A_4326_30ss/V1-0/GHS_POP_E2025_GLOBE_R2023A_4326_30ss_V1_0.zip && unzip -oq ghs.zip && rm ghs.zip
curl -sL -o gdp_5arcmin.tif "https://zenodo.org/records/18429133/files/rast_gdpTot_1990_2024_5arcmin.tif?download=1"
for q in 1 2 3 4; do curl -s -o db1b_2024_$q.zip "https://transtats.bts.gov/PREZIP/Origin_and_Destination_Survey_DB1BMarket_2024_$q.zip"; done
# ブラジル ANAC 区間統計(2021年以降, 約220MB) → scripts/anac_pairs.py で集計
mkdir -p data/anac && curl -s -C - -o data/anac/de21.json "https://sistemas.anac.gov.br/dadosabertos/Voos%20e%20opera%C3%A7%C3%B5es%20a%C3%A9reas/Dados%20Estat%C3%ADsticos%20do%20Transporte%20A%C3%A9reo/Dados_Estatisticos_2021_a_2030.json"
# 国交省 航空輸送統計 第9表 国内定期航空 空港間旅客流動表(暦年, 2024年) → scripts/mlit_pairs.py
mkdir -p data/mlit && curl -s -L -o data/mlit/000040290555.bin "https://www.e-stat.go.jp/stat-search/file-download?statInfId=000040290555&fileKind=0"
