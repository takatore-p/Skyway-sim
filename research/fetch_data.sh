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
