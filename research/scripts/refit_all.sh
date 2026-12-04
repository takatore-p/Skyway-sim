#!/bin/sh
# 全再推定: 地域データ → 層1(国内) → 国際線 → ゲームデータ → テスト
set -e
cd "$(dirname "$0")/.."
python3 scripts/build_game_data.py data ../sim/data 120
python3 scripts/joint_fit.py data ../sim/data | grep -v "首都\|陸路"
python3 scripts/build_game_data.py data ../sim/data 120
python3 scripts/intl_calib3.py data ../sim/data 0.3 | grep "国ペア 1"
python3 scripts/build_game_data.py data ../sim/data 120
cd ../sim && npx vitest run 2>&1 | grep -E "Tests|FAIL" && npx tsc --noEmit -p . && npx tsx src/cli.ts | sed -n 1,7p && npx tsx src/fare_sweep.ts | sed -n 2,5p
