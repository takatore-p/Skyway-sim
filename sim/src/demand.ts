import overrides from "../data/overrides.json" with { type: "json" };
import { Airport, Region, airports, airportsByRegion, coef, greatCircleKm, pairKey, railHours, regions } from "./world";

/** 研究で推定していない仮パラメータ。調整前提 */
export const ASSUMED = {
  borderFactor: 0.2,          // 国際線の需要倍率(国境効果)。米国内データでは推定不能
  railT0: 3.19, railK: 1.28,  // 鉄道シェア = 1/(1+exp(k*(t-t0)))。東京-大阪の航空≈3割, 東京-福岡の航空≈9割に合わせた
  premiumShare: 0.08,         // 基準運賃時の需要に占めるJ客の比率
  premiumFareMult: 3.0,       // J基準運賃 = Y基準運賃 × この倍率
  elasticity: { Y: -1.6, J: -0.7 },  // 1社あたりの自己価格弾力性(市場全体の値より大きい)
  capturableShare: 0.4,       // 自社が取り得る上限比率(既存会社は描かない代わり)
  // 見えない市場全体との便数シェア(S字): 自社シェア = f^a / (f^a + F^a)。F = 市場需要 / 1便あたり平均旅客
  freqShare: { alpha: 1.1, avgPaxPerFlight: 140 },
};

const L1 = coef.layer1, L3 = coef.layer3;
const lk = (km: number) => Math.log(Math.max(km, 30));

/** 層1: 地域ペアの潜在需要(人/日, 往復両方向の合計)。基準運賃・鉄道なしの値 */
export function latentRegionDemand(a: Region, b: Region): number {
  const km = greatCircleKm(a, b), l = lk(km);
  const [ps, pl] = [Math.log(a.pop), Math.log(b.pop)].sort((x, y) => x - y);
  const water = a.landmass !== b.landmass ? 1 : 0;
  const eta = L1.const + L1.logPopSmall * ps + L1.logPopLarge * pl + L1.logIncProd * Math.log(a.income * b.income)
    + L1.logKm * l + L1.logKmMinus7Sq * (l - 7) ** 2 + L1.shortPenalty600 * Math.max(0, Math.log(600) - l)
    + L1.waterShort1500 * water * Math.max(0, Math.log(1500) - l)
    + L1.hotelDensitySum * (a.hotelDensity + b.hotelDensity) + L1.isolationSum * (a.isolation + b.isolation)
    + L1.ringSum * (a.ringLog + b.ringLog);
  const mult = (r: Region) => (overrides.regionDemandMultiplier as Record<string, { mult: number }>)[r.id]?.mult ?? 1;
  return Math.exp(eta) * mult(a) * mult(b) * (a.country === b.country ? 1 : ASSUMED.borderFactor);
}

/** 層2: 飛行機のシェア(鉄道との競合) */
export function airShare(r1: string, r2: string): number {
  const t = railHours(r1, r2);
  if (t === undefined) return 1;
  return 1 - 1 / (1 + Math.exp(ASSUMED.railK * (t - ASSUMED.railT0)));
}

const cache = new Map<string, number>();
/** 地域ペアの航空需要(人/日, 片方向)。基準運賃時 */
export function regionAirDemandOneWay(r1: string, r2: string): number {
  const k = pairKey(r1, r2);
  let v = cache.get(k);
  if (v === undefined) {
    const a = regions.get(r1), b = regions.get(r2);
    v = a && b && r1 !== r2 ? (latentRegionDemand(a, b) * airShare(r1, r2)) / 2 : 0;
    cache.set(k, v);
  }
  return v;
}

/** 基準運賃(USD片道, Yクラス)。米国内2024年の距離-運賃関係 */
export const referenceFare = (km: number) => coef.fare.a * Math.max(km, 100) ** coef.fare.b;
/** 地域の運賃水準係数(米国=1)。所得比のべき乗、日本の実績で較正 */
export function fareLevel(regionId: string): number {
  const r = regions.get(regionId); if (!r) return 1;
  const F = coef.fare;
  return Math.min(F.max, Math.max(F.min, (r.income / F.usIncome) ** F.incomeGamma));
}
/** 空港ペアの基準運賃(両端の係数の幾何平均を掛ける) */
export function referenceFareFor(o: string, d: string): number {
  const a = airports.get(o), b = airports.get(d); if (!a || !b) throw new Error(`未知の空港 ${o} ${d}`);
  return referenceFare(greatCircleKm(a, b)) * Math.sqrt(fareLevel(a.region) * fareLevel(b.region));
}

/** 層3: 地域ペア内で、空港ペア(o,d)が選ばれる割合。freq(o,d) はその空港ペアの1日あたり直行便数 */
export function airportPairShare(o: Airport, d: Airport, freq: (o: string, d: string) => number): number {
  const A = airportsByRegion.get(o.region) ?? [], B = airportsByRegion.get(d.region) ?? [];
  const u = (x: Airport, y: Airport) => Math.exp(L3.logFreq * Math.log1p(freq(x.iata, y.iata)) + L3.logPopSum * (Math.log1p(x.pop) + Math.log1p(y.pop)));
  let sum = 0;
  for (const x of A) for (const y of B) sum += u(x, y);
  return sum > 0 ? u(o, d) / sum : 0;
}

/** 空港ペアの市場全体の需要(人/日, 片方向, 基準運賃)。空港選択は後背地人口と大規模空港かどうかで配分(自社便数で市場が膨らまないように) */
export function marketPairDemand(o: Airport, d: Airport): number {
  const M = coef.layer3Market;
  const A = airportsByRegion.get(o.region) ?? [], B = airportsByRegion.get(d.region) ?? [];
  const u = (x: Airport, y: Airport) => Math.exp(M.logPopSum * (Math.log1p(x.pop) + Math.log1p(y.pop))
    + M.largeAirport * (Number(x.type === "large_airport") + Number(y.type === "large_airport")));
  let sum = 0;
  for (const x of A) for (const y of B) sum += u(x, y);
  return sum > 0 ? regionAirDemandOneWay(o.region, d.region) * u(o, d) / sum : 0;
}
/** 見えない市場の便数(片方向/日) */
export const marketFreq = (o: Airport, d: Airport) => Math.max(1, marketPairDemand(o, d) / ASSUMED.freqShare.avgPaxPerFlight);
/** 自社の取り分 = min(上限比率, 便数シェアのS字) */
export function playerShare(o: Airport, d: Airport, f: number): number {
  if (f <= 0) return 0;
  const a = ASSUMED.freqShare.alpha, F = marketFreq(o, d);
  return Math.min(ASSUMED.capturableShare, f ** a / (f ** a + F ** a));
}

/** 運賃弾力性による需要倍率 */
export const fareMultiplier = (fare: number, ref: number, e: number) => (Math.max(fare, 1) / ref) ** e;

export interface ClassDemand { Y: number; J: number }
/** 空港ペアの片方向・1日あたりのクラス別需要 */
export function airportPairDemand(o: string, d: string, fares: ClassDemand, freq: (o: string, d: string) => number): ClassDemand {
  const ao = airports.get(o), ad = airports.get(d);
  if (!ao || !ad) throw new Error(`未知の空港 ${o} ${d}`);
  const base = marketPairDemand(ao, ad) * playerShare(ao, ad, freq(o, d));
  const ref = referenceFareFor(o, d);
  return {
    Y: base * (1 - ASSUMED.premiumShare) * fareMultiplier(fares.Y, ref, ASSUMED.elasticity.Y),
    J: base * ASSUMED.premiumShare * fareMultiplier(fares.J, ref * ASSUMED.premiumFareMult, ASSUMED.elasticity.J),
  };
}
