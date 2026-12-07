// 機材カタログと客室(座席構成)。寸法・重量は公開仕様の概数、燃費・整備・乗員費・価格は推定(調整前提)。
// price は新造機相当の市場価格(定価ではなく実勢の概算, USD)。生産終了機は中古のみ。

export interface AircraftType {
  code: string;
  name: string;
  years: [number, number | null];  // 生産期間(null = 生産中)
  exitLimit: number;               // 非常口による最大座席数
  cabinLengthIn: number;           // 座席に使える客室長(ギャレー・化粧室を除く, インチ)
  cabinWidthIn: number;            // 客室の床面幅(インチ)。A380は主客室の値で2階を長さに含めて近似
  mtowKg: number; oewKg: number; maxFuelKg: number;
  cruiseKmh: number;
  burnKgPerBlockHour: number;
  bellyCargoKg: number;
  crewUsdPerBlockHour: number;
  mxUsdPerBlockHour: number; mxUsdPerCycle: number;
  priceUsd: number;
  minTurnMin: number;
}

const T = (code: string, name: string, years: [number, number | null], exitLimit: number, cabinLengthIn: number, cabinWidthIn: number,
  mtowKg: number, oewKg: number, maxFuelKg: number, cruiseKmh: number, burn: number, cargo: number, crew: number, mxBh: number, mxCyc: number,
  priceM: number, minTurnMin: number): AircraftType => ({ code, name, years, exitLimit, cabinLengthIn, cabinWidthIn, mtowKg, oewKg, maxFuelKg, cruiseKmh,
  burnKgPerBlockHour: burn, bellyCargoKg: cargo, crewUsdPerBlockHour: crew, mxUsdPerBlockHour: mxBh, mxUsdPerCycle: mxCyc, priceUsd: priceM * 1e6, minTurnMin });

export const AIRCRAFT: Record<string, AircraftType> = Object.fromEntries([
  //  code    name                         生産期間        非常口 長さ  幅   MTOW    OEW     燃料    巡航 燃費  貨物  乗員  整備/h 整備/回 価格M 折返
  T("AT76", "ATR 72-600",                 [2011, null],   78,  600, 100,  23000,  13500,   5000, 510,  650,  800,  750,  350,  400,  27, 25),
  T("DH8D", "De Havilland Dash 8-400",    [2000, 2022],   90,  620,  99,  30481,  17819,   5318, 600,  900, 1000,  850,  400,  500,  32, 30),
  T("CRJ9", "Bombardier CRJ900",          [2001, 2020],   90,  640, 101,  38330,  21845,   8823, 830, 1500, 1000,  900,  450,  600,  25, 35),
  T("E175", "Embraer E175",               [2005, null],   88,  682, 108,  38790,  21890,   9335, 830, 1600, 1200,  900,  450,  600,  32, 35),
  T("E290", "Embraer E190-E2",            [2018, null],  114,  760, 108,  56400,  33000,  13000, 830, 1700, 1600, 1000,  500,  700,  38, 35),
  T("BCS3", "Airbus A220-300",            [2016, null],  160,  840, 129,  70900,  37100,  17300, 830, 1750, 2500, 1200,  600,  800,  45, 40),
  T("MD82", "McDonnell Douglas MD-82",    [1981, 1999],  172,  930, 123,  67812,  35369,  17765, 810, 3000, 2500, 1300, 1100, 1300,  20, 45),
  T("B712", "Boeing 717-200",             [1999, 2006],  134,  780, 123,  54900,  31000,  11000, 810, 2100, 1800, 1200,  900, 1000,  22, 40),
  T("B737", "Boeing 737-700",             [1997, 2019],  149,  760, 139,  70080,  38150,  20900, 840, 2300, 2500, 1300,  750, 1000,  40, 45),
  T("B738", "Boeing 737-800",             [1998, 2020],  189,  900, 139,  79016,  41413,  20894, 840, 2500, 3000, 1400,  800, 1100,  48, 45),
  T("B38M", "Boeing 737 MAX 8",           [2017, null],  210,  900, 139,  82190,  45070,  20730, 840, 2050, 3200, 1400,  700, 1000,  55, 45),
  T("A319", "Airbus A319ceo",             [1996, 2020],  160,  750, 145,  75500,  40800,  18700, 830, 2300, 2500, 1300,  750, 1000,  38, 45),
  T("A320", "Airbus A320ceo",             [1988, 2020],  180,  900, 145,  78000,  42600,  18700, 830, 2450, 3000, 1400,  800, 1100,  45, 45),
  T("A20N", "Airbus A320neo",             [2016, null],  194,  900, 145,  79000,  44300,  19000, 830, 2100, 3500, 1400,  700, 1000,  55, 45),
  T("A21N", "Airbus A321neo",             [2017, null],  244, 1130, 145,  97000,  50300,  26000, 830, 2500, 4000, 1500,  800, 1100,  65, 50),
  T("B752", "Boeing 757-200",             [1982, 2004],  239, 1140, 139, 115680,  58440,  33800, 850, 3300, 4500, 1600, 1200, 1300,  55, 55),
  T("B763", "Boeing 767-300ER",           [1988, 2014],  375, 1340, 186, 186880,  90010,  73400, 850, 4800,12000, 2600, 1500, 1800,  90, 75),
  T("A333", "Airbus A330-300",            [1993, 2022],  440, 1600, 208, 242000, 124500, 109000, 870, 5700,18000, 2900, 1600, 1900, 100, 85),
  T("A339", "Airbus A330-900",            [2018, null],  460, 1600, 208, 251000, 135000, 111000, 870, 5200,18000, 2900, 1500, 1900, 115, 85),
  T("A343", "Airbus A340-300",            [1993, 2008],  440, 1600, 208, 276500, 129800, 113000, 870, 6600,18000, 3000, 2000, 2200, 100, 90),
  T("MD11", "McDonnell Douglas MD-11",    [1990, 2000],  410, 1700, 224, 286000, 128800, 117000, 880, 7800,20000, 3300, 2400, 2600, 110, 95),
  T("B788", "Boeing 787-8",               [2011, null],  381, 1450, 216, 227930, 119950, 101300, 903, 5000,16000, 2900, 1300, 1900, 110, 85),
  T("B789", "Boeing 787-9",               [2014, null],  420, 1650, 216, 254011, 128850, 101456, 903, 5600,20000, 3000, 1400, 2000, 145, 90),
  T("B78X", "Boeing 787-10",              [2018, null],  440, 1800, 216, 254011, 135500, 101300, 903, 6000,22000, 3100, 1500, 2000, 160, 90),
  T("A359", "Airbus A350-900",            [2014, null],  440, 1750, 219, 283000, 142400, 113300, 903, 5800,20000, 3100, 1500, 2000, 150, 90),
  T("A35K", "Airbus A350-1000",           [2018, null],  480, 2000, 219, 319000, 155000, 124000, 903, 6800,26000, 3400, 1700, 2200, 180, 95),
  T("B772", "Boeing 777-200ER",           [1997, 2013],  440, 1850, 231, 297550, 138100, 137000, 900, 7000,20000, 3300, 1900, 2300, 150, 95),
  T("B77W", "Boeing 777-300ER",           [2004, 2024],  550, 2100, 231, 351534, 167829, 145538, 905, 7500,25000, 3600, 2000, 2500, 170, 100),
  T("B744", "Boeing 747-400",             [1989, 2009],  660, 2500, 240, 396890, 178756, 173000, 910,10500,22000, 4000, 2800, 3000, 180, 110),
  T("B748", "Boeing 747-8I",              [2012, 2017],  605, 2700, 240, 447700, 220100, 193000, 910, 9600,25000, 4200, 2700, 3000, 200, 110),
  T("A388", "Airbus A380-800",            [2007, 2021],  853, 3900, 259, 575000, 277000, 254000, 903,12500,18000, 5000, 3500, 4000, 230, 120),
].map((t) => [t.code, t]));

export const CURRENT_YEAR = 2026;
export const inProduction = (t: AircraftType) => t.years[1] === null || t.years[1] >= CURRENT_YEAR;
/** 中古市場に出ている機体の機齢(年)。生産中の機種は8年落ち、生産終了機は最終生産年から6年経過相当(最大30年) */
export const usedAge = (t: AircraftType) => inProduction(t) ? 8 : Math.min(30, CURRENT_YEAR - t.years[1]! + 6);
/** 機齢 age 年の機体の価値(年7%の減価, 下限は新造の5%) */
const valueShape = (age: number) => Math.max(0.05, 0.93 ** age);
export const valueAtAge = (t: AircraftType, age: number) => t.priceUsd * valueShape(age);
/**
 * 市場価値の基準点: [機齢, 百万USD]。カタログ価格ではなく実勢の取引価値(2024-25年頃の鑑定会社の公表水準をもとにした概算・丸め値)。
 * priceUsd(機齢0の価値)はこれを年7%減価の形で逆算して置き換える。生産終了機は中古市場の代表的な機齢で置く
 */
export const VALUE_REF: Record<string, [number, number]> = {
  AT76: [0, 20], DH8D: [10, 13], CRJ9: [12, 9], E175: [0, 27], E290: [0, 31], BCS3: [0, 39],
  MD82: [30, 1], B712: [22, 3], B737: [15, 12], B738: [12, 24], B38M: [0, 54], A319: [15, 11], A320: [12, 24],
  A20N: [0, 53], A21N: [0, 63], B752: [28, 4], B763: [18, 13], A333: [12, 36], A339: [0, 110], A343: [20, 5],
  MD11: [30, 4], B788: [0, 120], B789: [0, 150], B78X: [0, 162], A359: [0, 155], A35K: [0, 180],
  B772: [20, 13], B77W: [10, 65], B744: [25, 4], B748: [10, 60], A388: [12, 75],
};
for (const [code, [age, m]] of Object.entries(VALUE_REF)) if (AIRCRAFT[code]) AIRCRAFT[code].priceUsd = m * 1e6 / valueShape(age);
/**
 * 市場リース料の基準点: [機齢, 月額 千USD]。2024-25年頃の業界紙・鑑定会社の公表水準をもとにした概算(丸め値)。
 * 新造機は新造時、生産終了機は中古市場の代表的な機齢で置く。旅客需要の乏しい機種(A340/747-400/MD-11/A380 等)は価値以上に安い
 */
export const LEASE_REF: Record<string, [number, number]> = {
  AT76: [0, 190], DH8D: [10, 110], CRJ9: [12, 85], E175: [0, 175], E290: [0, 260], BCS3: [0, 320],
  MD82: [30, 25], B712: [22, 70], B737: [15, 130], B738: [12, 240], B38M: [0, 390], A319: [15, 140], A320: [12, 250],
  A20N: [0, 390], A21N: [0, 470], B752: [28, 100], B763: [18, 200], A333: [12, 400], A339: [0, 830], A343: [20, 120],
  MD11: [30, 80], B788: [0, 950], B789: [0, 1150], B78X: [0, 1250], A359: [0, 1150], A35K: [0, 1350],
  B772: [20, 300], B77W: [10, 700], B744: [25, 100], B748: [10, 800], A388: [12, 650],
};
/** 機齢による形: 価値(年7%減) × リースレートファクター(新造0.72%/月、機齢1年ごとに+0.025%) */
const leaseShape = (t: AircraftType, age: number) => valueAtAge(t, age) * (0.0072 + 0.00025 * age);
/** 月額リース料(USD)。基準点に合わせ、機齢による変化は leaseShape で外挿 */
export function leaseMonthly(t: AircraftType, age: number) {
  const ref = LEASE_REF[t.code]; if (!ref) return leaseShape(t, age);
  return ref[1] * 1000 * leaseShape(t, age) / leaseShape(t, ref[0]);
}
/** 機齢による整備費の倍率。12年目までは年2%ずつ、それ以降は経年機の点検・部品交換で加速(20年≈1.6倍, 25年≈2.0倍, 30年≈2.6倍) */
export const mxAgeFactor = (age: number) => 1 + 0.02 * age + 0.003 * Math.max(0, age - 12) ** 2;

// ---- 客室 ----
export type CabinClass = "F" | "C" | "W" | "Y";
export const CLASSES: CabinClass[] = ["F", "C", "W", "Y"];
export const CLASS_NAME: Record<CabinClass, string> = { F: "ファースト", C: "ビジネス", W: "プレミアムエコノミー", Y: "エコノミー" };
export type SeatType = "slim" | "standard" | "recliner" | "angled" | "flatbed" | "suite";
/** 座席の種類ごとの物理条件(ピッチ・幅の範囲[in]、座席1つが横に占める付帯幅[in])、格(品質点)、1席の装備費[USD] */
export const SEAT_TYPES: Record<SeatType, { name: string; pitch: [number, number]; width: [number, number]; extra: number; grade: number; costUsd: number }> = {
  slim:     { name: "スリムライン",       pitch: [28, 31], width: [16, 18.5], extra: 2,  grade: 0, costUsd: 2500 },
  standard: { name: "標準シート",         pitch: [29, 34], width: [16.5, 19], extra: 2,  grade: 1, costUsd: 3500 },
  recliner: { name: "リクライナー",       pitch: [35, 42], width: [18, 22],   extra: 4,  grade: 2, costUsd: 15000 },
  angled:   { name: "アングルドフラット", pitch: [55, 65], width: [19, 22],   extra: 8,  grade: 3, costUsd: 60000 },
  flatbed:  { name: "フルフラット",       pitch: [60, 82], width: [20, 24],   extra: 10, grade: 4, costUsd: 250000 },
  suite:    { name: "個室(スイート)",     pitch: [70, 95], width: [21, 32],   extra: 14, grade: 5, costUsd: 500000 },
};
export const AISLE_IN = 19;
/** 1区画: クラス・座席の種類・横の並び("3-4-3"など)・座席幅・ピッチ・列数 */
export interface CabinSection { cls: CabinClass; seat: SeatType; layout: string; widthIn: number; pitchIn: number; rows: number }
export interface CabinConfig { sections: CabinSection[] }
export type Seats = Record<CabinClass, number>;
export const emptySeats = (): Seats => ({ F: 0, C: 0, W: 0, Y: 0 });

export const parseLayout = (s: string) => s.trim().split(/[-\s]+/).map(Number);
const isWide = (t: AircraftType) => t.cabinWidthIn >= 170;

/** 区画の検証。問題があればその理由(日本語)の配列、なければ空 */
export function sectionProblems(t: AircraftType, s: CabinSection): string[] {
  const p: string[] = [], st = SEAT_TYPES[s.seat], g = parseLayout(s.layout);
  if (!st) return ["座席の種類が不明"];
  if (!g.length || g.some((x) => !Number.isInteger(x) || x < 1 || x > 5)) p.push(`並び「${s.layout}」が不正(例: 3-3, 2-4-2)`);
  else {
    const aisles = g.length - 1;
    if (aisles < 1) p.push("通路が必要(例: 2-2)");
    if (aisles > (isWide(t) ? 2 : 1)) p.push(isWide(t) ? "通路は2本まで" : "単通路機なので通路は1本");
    const used = g.reduce((a, x) => a + x, 0) * (s.widthIn + st.extra) + aisles * AISLE_IN;
    if (used > t.cabinWidthIn) p.push(`横幅超過 ${Math.round(used)}in > 客室幅${t.cabinWidthIn}in`);
  }
  if (s.widthIn < st.width[0] || s.widthIn > st.width[1]) p.push(`${st.name}の座席幅は${st.width[0]}-${st.width[1]}in`);
  if (s.pitchIn < st.pitch[0] || s.pitchIn > st.pitch[1]) p.push(`${st.name}のピッチは${st.pitch[0]}-${st.pitch[1]}in`);
  if (!Number.isInteger(s.rows) || s.rows < 1) p.push("列数は1以上");
  return p;
}
export const sectionSeats = (s: CabinSection) => parseLayout(s.layout).reduce((a, x) => a + x, 0) * s.rows;
export const cabinLengthUsed = (c: CabinConfig) => c.sections.reduce((a, s) => a + s.rows * s.pitchIn, 0);

/** 座席構成を検証して座席数を返す。不正なら例外 */
export function seatsOf(t: AircraftType, cfg: CabinConfig): Seats {
  const seats = emptySeats();
  if (!cfg.sections.length) throw new Error("座席がありません");
  for (const s of cfg.sections) {
    const p = sectionProblems(t, s); if (p.length) throw new Error(`${t.code} ${s.cls}席: ${p.join("、")}`);
    seats[s.cls] += sectionSeats(s);
  }
  const len = cabinLengthUsed(cfg);
  if (len > t.cabinLengthIn) throw new Error(`${t.code}: 客室長超過 ${len}in > ${t.cabinLengthIn}in`);
  const total = CLASSES.reduce((a, c) => a + seats[c], 0);
  if (total > t.exitLimit) throw new Error(`${t.code}: 非常口制限超過 ${total}席 > ${t.exitLimit}席`);
  return seats;
}
/** 客室の装備費(座席の種類ごとの単価 × 席数) */
export const cabinCostUsd = (c: CabinConfig) => c.sections.reduce((a, s) => a + sectionSeats(s) * SEAT_TYPES[s.seat].costUsd, 0);

/** クラスごとの座席の格: 席数加重の (種類の格, ピッチ, 幅)。その席が無ければ undefined */
export function classProduct(c: CabinConfig, cls: CabinClass) {
  const ss = c.sections.filter((s) => s.cls === cls); const n = ss.reduce((a, s) => a + sectionSeats(s), 0);
  if (!n) return undefined;
  const avg = (f: (s: CabinSection) => number) => ss.reduce((a, s) => a + f(s) * sectionSeats(s), 0) / n;
  return { grade: avg((s) => SEAT_TYPES[s.seat].grade), pitch: avg((s) => s.pitchIn), width: avg((s) => s.widthIn) };
}

/** 標準的な座席構成。kind: "Y"=全席エコノミー, "CY"=2クラス, "FCWY"=4クラス(大型機) */
export function defaultCabin(t: AircraftType, kind: "Y" | "CY" | "CWY" | "FCWY" = "Y"): CabinConfig {
  const w = t.cabinWidthIn, wide = isWide(t);
  const yLayout = w >= 255 ? "3-4-3" : w >= 228 ? "3-4-3" : w >= 214 ? "3-3-3" : w >= 200 ? "2-4-2" : w >= 180 ? "2-3-2" : w >= 132 ? "3-3" : w >= 115 ? "2-3" : "2-2";
  const yWidth = yLayout === "3-4-3" && w < 240 ? 17 : yLayout === "3-3-3" && w < 218 ? 17.2 : 17.5;
  const sec: CabinSection[] = [];
  const add = (cls: CabinClass, seat: SeatType, layout: string, widthIn: number, pitchIn: number, rows: number) => rows > 0 && sec.push({ cls, seat, layout, widthIn, pitchIn, rows });
  let len = t.cabinLengthIn;
  if (kind === "FCWY" && wide) { add("F", "suite", "1-1-1", 24, 80, 2); len -= 160; }
  if (kind !== "Y") {
    if (wide) { const r = Math.round(t.cabinLengthIn * 0.18 / 75); add("C", "flatbed", "1-2-1", 21, 75, r); len -= r * 75; }
    else { const r = Math.max(2, Math.round(t.cabinLengthIn * 0.1 / 38)); add("C", "recliner", w >= 132 ? "2-2" : "1-2", 20, 38, r); len -= r * 38; }
  }
  if ((kind === "CWY" || kind === "FCWY") && wide) { const r = Math.round(t.cabinLengthIn * 0.08 / 38); const wl = w >= 228 ? "2-4-2" : w >= 214 ? "2-3-2" : "2-2-2"; add("W", "recliner", wl, 18.5, 38, r); len -= r * 38; }
  const perRow = parseLayout(yLayout).reduce((a, x) => a + x, 0);
  let yRows = Math.floor(len / 31);
  const others = sec.reduce((a, s) => a + sectionSeats(s), 0);
  while (others + yRows * perRow > t.exitLimit) yRows--;
  add("Y", "standard", yLayout, yWidth, 31, yRows);
  return { sections: sec };
}

const ROUTING_FACTOR = 1.05;  // 大圏距離に対する実飛行距離
const TAXI_CLIMB_H = 0.5;     // 地上走行・上昇降下による時間増し
export const blockHours = (t: AircraftType, km: number) => (km * ROUTING_FACTOR) / t.cruiseKmh + TAXI_CLIMB_H;
export const tripFuelKg = (t: AircraftType, km: number) => t.burnKgPerBlockHour * blockHours(t, km) * 1.1;
