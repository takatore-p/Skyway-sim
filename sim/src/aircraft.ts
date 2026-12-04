// 機材カタログ。数値は公開仕様(MTOW/OEW/燃料容量/非常口制限)と、燃費・整備・乗員・リース料の概算値。
// 燃費・コスト類は公式値が無いため推定であり、後で調整する前提。
export interface AircraftType {
  code: string;
  name: string;
  years: [number, number | null]; // 生産期間
  exitLimit: number;              // 非常口による最大座席数
  cabinLengthIn: number;          // 座席に使える客室長(インチ)
  abreast: { Y: number; J: number };
  mtowKg: number;
  oewKg: number;
  maxFuelKg: number;
  cruiseKmh: number;
  burnKgPerBlockHour: number;     // 推定
  bellyCargoKg: number;           // 手荷物を除く貨物室の実用搭載量(推定)
  crewUsdPerBlockHour: number;    // 推定
  mxUsdPerBlockHour: number;      // 推定
  mxUsdPerCycle: number;          // 推定
  leaseUsdPerMonth: number;       // 推定
  minTurnMin: number;
}

export const AIRCRAFT: Record<string, AircraftType> = {
  A20N: { code: "A20N", name: "Airbus A320neo", years: [2016, null], exitLimit: 194, cabinLengthIn: 900, abreast: { Y: 6, J: 4 },
    mtowKg: 79000, oewKg: 44300, maxFuelKg: 19000, cruiseKmh: 830, burnKgPerBlockHour: 2100, bellyCargoKg: 3500,
    crewUsdPerBlockHour: 1400, mxUsdPerBlockHour: 700, mxUsdPerCycle: 1000, leaseUsdPerMonth: 380000, minTurnMin: 45 },
  B738: { code: "B738", name: "Boeing 737-800", years: [1998, 2020], exitLimit: 189, cabinLengthIn: 900, abreast: { Y: 6, J: 4 },
    mtowKg: 79016, oewKg: 41413, maxFuelKg: 20894, cruiseKmh: 840, burnKgPerBlockHour: 2500, bellyCargoKg: 3000,
    crewUsdPerBlockHour: 1400, mxUsdPerBlockHour: 800, mxUsdPerCycle: 1100, leaseUsdPerMonth: 220000, minTurnMin: 45 },
  MD82: { code: "MD82", name: "McDonnell Douglas MD-82", years: [1981, 1999], exitLimit: 172, cabinLengthIn: 930, abreast: { Y: 5, J: 4 },
    mtowKg: 67812, oewKg: 35369, maxFuelKg: 17765, cruiseKmh: 810, burnKgPerBlockHour: 3000, bellyCargoKg: 2500,
    crewUsdPerBlockHour: 1300, mxUsdPerBlockHour: 1100, mxUsdPerCycle: 1300, leaseUsdPerMonth: 50000, minTurnMin: 45 },
  E175: { code: "E175", name: "Embraer E175", years: [2005, null], exitLimit: 88, cabinLengthIn: 682, abreast: { Y: 4, J: 3 },
    mtowKg: 38790, oewKg: 21890, maxFuelKg: 9335, cruiseKmh: 830, burnKgPerBlockHour: 1600, bellyCargoKg: 1200,
    crewUsdPerBlockHour: 900, mxUsdPerBlockHour: 450, mxUsdPerCycle: 600, leaseUsdPerMonth: 170000, minTurnMin: 35 },
  DH8D: { code: "DH8D", name: "De Havilland Dash 8-400", years: [2000, null], exitLimit: 90, cabinLengthIn: 620, abreast: { Y: 4, J: 3 },
    mtowKg: 30481, oewKg: 17819, maxFuelKg: 5318, cruiseKmh: 600, burnKgPerBlockHour: 900, bellyCargoKg: 1000,
    crewUsdPerBlockHour: 850, mxUsdPerBlockHour: 400, mxUsdPerCycle: 500, leaseUsdPerMonth: 110000, minTurnMin: 30 },
  B789: { code: "B789", name: "Boeing 787-9", years: [2014, null], exitLimit: 420, cabinLengthIn: 1650, abreast: { Y: 9, J: 4 },
    mtowKg: 254011, oewKg: 128850, maxFuelKg: 101456, cruiseKmh: 903, burnKgPerBlockHour: 5600, bellyCargoKg: 20000,
    crewUsdPerBlockHour: 3000, mxUsdPerBlockHour: 1400, mxUsdPerCycle: 2000, leaseUsdPerMonth: 1150000, minTurnMin: 90 },
  A359: { code: "A359", name: "Airbus A350-900", years: [2014, null], exitLimit: 440, cabinLengthIn: 1750, abreast: { Y: 9, J: 4 },
    mtowKg: 283000, oewKg: 142400, maxFuelKg: 113300, cruiseKmh: 903, burnKgPerBlockHour: 5800, bellyCargoKg: 20000,
    crewUsdPerBlockHour: 3100, mxUsdPerBlockHour: 1500, mxUsdPerCycle: 2000, leaseUsdPerMonth: 1100000, minTurnMin: 90 },
  B77W: { code: "B77W", name: "Boeing 777-300ER", years: [2004, null], exitLimit: 550, cabinLengthIn: 2100, abreast: { Y: 10, J: 4 },
    mtowKg: 351534, oewKg: 167829, maxFuelKg: 145538, cruiseKmh: 905, burnKgPerBlockHour: 7500, bellyCargoKg: 25000,
    crewUsdPerBlockHour: 3600, mxUsdPerBlockHour: 2000, mxUsdPerCycle: 2500, leaseUsdPerMonth: 600000, minTurnMin: 100 },
  B744: { code: "B744", name: "Boeing 747-400", years: [1989, 2009], exitLimit: 660, cabinLengthIn: 2500, abreast: { Y: 10, J: 4 },
    mtowKg: 396890, oewKg: 178756, maxFuelKg: 173000, cruiseKmh: 910, burnKgPerBlockHour: 10500, bellyCargoKg: 22000,
    crewUsdPerBlockHour: 4000, mxUsdPerBlockHour: 2800, mxUsdPerCycle: 3000, leaseUsdPerMonth: 200000, minTurnMin: 110 },
};

export type CabinClass = "J" | "Y";
export interface CabinSection { cls: CabinClass; rows: number; pitchIn: number; abreast?: number }
export interface CabinConfig { sections: CabinSection[] }
export type Seats = Record<CabinClass, number>;

/** 座席構成を検証して座席数を返す。客室長・非常口制限を超えると例外 */
export function seatsOf(type: AircraftType, cfg: CabinConfig): Seats {
  let len = 0; const seats: Seats = { J: 0, Y: 0 };
  for (const s of cfg.sections) {
    const ab = s.abreast ?? type.abreast[s.cls];
    if (ab > type.abreast.Y) throw new Error(`${type.code}: ${s.cls}席の横${ab}列は胴体幅を超える`);
    len += s.rows * s.pitchIn; seats[s.cls] += s.rows * ab;
  }
  if (len > type.cabinLengthIn) throw new Error(`${type.code}: 客室長超過 ${len}in > ${type.cabinLengthIn}in`);
  if (seats.J + seats.Y > type.exitLimit) throw new Error(`${type.code}: 非常口制限超過 ${seats.J + seats.Y} > ${type.exitLimit}`);
  return seats;
}

const ROUTING_FACTOR = 1.05;  // 大圏距離に対する実飛行距離
const TAXI_CLIMB_H = 0.5;     // 地上走行・上昇降下による時間増し
export const blockHours = (t: AircraftType, km: number) => (km * ROUTING_FACTOR) / t.cruiseKmh + TAXI_CLIMB_H;
/** 必要燃料(予備10%込み) */
export const tripFuelKg = (t: AircraftType, km: number) => t.burnKgPerBlockHour * blockHours(t, km) * 1.1;

/** 標準的な座席構成。withJ なら客室の約15%をJ席(ピッチ機体規模に応じ38-60in)、残りをY席(31in)。非常口制限内に収める */
export function defaultCabin(t: AircraftType, withJ: boolean): CabinConfig {
  const wide = t.abreast.Y >= 7, jPitch = wide ? 60 : 38, yPitch = 31;
  const jRows = withJ ? Math.max(1, Math.round((t.cabinLengthIn * (wide ? 0.2 : 0.1)) / jPitch)) : 0;
  let yRows = Math.floor((t.cabinLengthIn - jRows * jPitch) / yPitch);
  while (jRows * t.abreast.J + yRows * t.abreast.Y > t.exitLimit) yRows--;
  return { sections: [...(jRows ? [{ cls: "J" as const, rows: jRows, pitchIn: jPitch }] : []), { cls: "Y" as const, rows: yRows, pitchIn: yPitch }] };
}
