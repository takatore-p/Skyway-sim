import { AircraftType, blockHours, mxAgeFactor, tripFuelKg } from "./aircraft";

/** 単価(概算・調整前提)。USD */
export const PRICES = {
  fuelUsdPerKg: 0.75,
  landingUsdPerTonneMtow: 9,
  navUsdPer100km: 60,          // Eurocontrol型: 単価×(距離/100)×sqrt(MTOW/50t)
  paxChargeUsd: 10,            // 出発旅客1人あたり空港使用料
  paxKg: 95,                   // 旅客+手荷物
  cargoUsdPerKg: (km: number) => 0.15 + 0.0004 * km,
  cargoKgPerPax: 12,           // 旅客需要1人あたりの貨物需要(kg)。仮置き
};

export interface FlightCost { fuel: number; crew: number; maintenance: number; landing: number; navigation: number; paxCharges: number }
export const totalCost = (c: FlightCost) => Object.values(c).reduce((s, x) => s + x, 0);

/** age: 機齢(年)。整備費は機齢とともに増える */
export function flightCost(t: AircraftType, km: number, pax: number, age = 0): FlightCost {
  const bh = blockHours(t, km);
  return {
    fuel: tripFuelKg(t, km) / 1.1 * PRICES.fuelUsdPerKg,  // 予備燃料は消費しない
    crew: t.crewUsdPerBlockHour * bh,
    maintenance: (t.mxUsdPerBlockHour * bh + t.mxUsdPerCycle) * mxAgeFactor(age),
    landing: PRICES.landingUsdPerTonneMtow * t.mtowKg / 1000,
    navigation: PRICES.navUsdPer100km * (km / 100) * Math.sqrt(t.mtowKg / 50000),
    paxCharges: PRICES.paxChargeUsd * pax,
  };
}

/** 重量制限: 搭載可能ペイロード(kg)。MTOWとOEW+燃料の差。燃料が容量を超える距離は運航不可(-1) */
export function payloadLimitKg(t: AircraftType, km: number): number {
  const fuel = tripFuelKg(t, km);
  if (fuel > t.maxFuelKg) return -1;
  return t.mtowKg - t.oewKg - fuel;
}

// ---- 発着枠 ----
/** 保有できる枠数: 10,20,30,40,50,60,80,100, 以降50刻み */
export function isSlotTier(n: number): boolean {
  return [0, 10, 20, 30, 40, 50, 60, 80, 100].includes(n) || (n > 100 && n % 50 === 0);
}
export const slotTiersUpTo = (max: number) => {
  const out = [0, 10, 20, 30, 40, 50, 60, 80, 100];
  for (let n = 150; n <= max; n += 50) out.push(n);
  return out.filter((n) => n <= max);
};
/** 空港規模(後背地人口)別の単価(概算・調整前提)。1枠=1日1回の発着 */
/** 混雑空港ほど急に高くなる: 1枠1日 = 150 + 450*(人口/1000万)^0.8 ドル。変更手数料 = その100日分 */
export function slotPricing(airportPop: number) {
  const usdPerSlotDay = Math.round(150 + 450 * (airportPop / 10_000_000) ** 0.8);
  return { usdPerSlotDay, changeFeeUsd: usdPerSlotDay * 100 };
}
