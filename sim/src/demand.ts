import overrides from "../data/overrides.json" with { type: "json" };
import domesticJson from "../data/domestic.json" with { type: "json" };
import pairMultJson from "../data/pair_mult.json" with { type: "json" };
import realRoutesJson from "../data/real_routes.json" with { type: "json" };
import { CabinClass, CabinConfig, CLASSES, classProduct } from "./aircraft";
import { Airport, Region, airports, airportsByRegion, coef, greatCircleKm, pairKey, railHours, regions } from "./world";

/** 研究で推定していない仮パラメータ。調整前提 */
export const ASSUMED = {
  railT0: 3.19, railK: 1.28,  // 鉄道シェア = 1/(1+exp(k*(t-t0)))。東京-大阪の航空≈3割, 東京-福岡の航空≈9割に合わせた
  elasticity: { F: -0.5, C: -0.7, W: -1.2, Y: -1.6 },  // クラス別・1社あたりの自己価格弾力性(市場全体の値より大きい)
  spillDown: 0.7,             // 上位クラスが無いとき、その客のうち下位クラスへ流れる比率
  qualityPerGrade: 0.1,       // 期待より座席の格が1段高い/低いときの需要倍率の増減
  marketElasticity: -1.0,     // 市場全体の運賃水準が下がったときの市場拡大
  capturableShare: 0.4,       // 自社が取り得る上限比率(既存会社は描かない代わり)
  // 見えない市場全体との便数シェア(S字): 自社シェア = f^a / (f^a + F^a)。F = 市場需要 / 1便あたり平均旅客
  freqShare: { alpha: 1.1, avgPaxPerFlight: 140 },
  noRealRouteFactor: 0.25,    // 実路線(直行便)が無い空港ペアでは、競合は乗継便のみ → 見えない便数をこの倍率に
  connection: { freqFactor: 0.5, maxDetour: 1.5, detourPower: 3 }, // 乗継便の実効便数 = min(f1,f2)×0.5×(1/迂回率)^3
};

const L1 = coef.layer1, L3 = coef.layer3, BORDER = coef.border!;
const lk = (km: number) => Math.log(Math.max(km, 30));

const EU = new Set<string>(BORDER.euCountries);
/**
 * 国境効果(国内=1)。一般式 = exp(定数 + 距離項 + EU域内 + 両国の国係数)、米国T-100・JNTO・Eurostatの国ペア実績(1,234組)で推定。
 * 実績のある国ペアはさらに補正倍率を掛けて実績に合わせる
 */
export function borderFactor(a: Region, b: Region, km: number): number {
  if (a.country === b.country) return 1;
  const g = BORDER.country as Record<string, number>;
  const eu = EU.has(a.country) && EU.has(b.country) ? BORDER.eu : 0;
  const mult = (BORDER.pairMult as Record<string, number>)[[a.country, b.country].sort().join("-")] ?? 1;
  return Math.exp(BORDER.const + BORDER.logKmMinus8 * (lk(km) - 8) + eu + (g[a.country] ?? 0) + (g[b.country] ?? 0)) * mult;
}

const landmassPop = new Map<number, number>();
for (const r of regions.values()) landmassPop.set(r.landmass, (landmassPop.get(r.landmass) ?? 0) + r.pop);
/** 小島の度合い: 陸塊の人口が100万未満なら log(100万/陸塊人口)。陸路の代替が無く、住民も観光客も飛行機に頼る */
export const smallIsland = (r: Region) => Math.max(0, Math.log(1e6) - Math.log(landmassPop.get(r.landmass) ?? r.pop));

/** 層1: 地域ペアの潜在需要(人/日, 往復両方向の合計)。基準運賃・鉄道なしの値 */
export function latentRegionDemand(a: Region, b: Region): number {
  const km = greatCircleKm(a, b), l = lk(km);
  const [ps, pl] = [Math.log(a.pop), Math.log(b.pop)].sort((x, y) => x - y);
  const water = a.landmass !== b.landmass ? 1 : 0;
  const eta = L1.const + L1.logPopSmall * ps + L1.logPopLarge * pl + L1.logIncProd * Math.log(a.income * b.income)
    + L1.logKm * l + L1.logKmMinus7Sq * (l - 7) ** 2 + L1.shortPenalty600 * Math.max(0, Math.log(600) - l)
    + L1.waterShort1500 * water * Math.max(0, Math.log(1500) - l)
    + L1.hotelDensitySum * (a.hotelDensity + b.hotelDensity) + L1.isolationSum * (a.isolation + b.isolation)
    + L1.ringSum * (a.ringLog + b.ringLog)
    + L1.islandSmall * water * (smallIsland(a) + smallIsland(b));
  const mult = (r: Region) => (overrides.regionDemandMultiplier as Record<string, { mult: number }>)[r.id]?.mult ?? 1;
  return Math.exp(eta) * mult(a) * mult(b) * borderFactor(a, b, km) * domesticFactor(a, b)
    * ((pairMultJson.pairs as Record<string, number>)[pairKey(a.id, b.id)] ?? 1);  // 実績のある国内ペアは実績に合わせる
}

/** 国内線の国別補正(米国=1)。Eurostat・ANACの国内実績で推定 */
export function domesticFactor(a: Region, b: Region): number {
  return a.country === b.country ? ((domesticJson.country as Record<string, number>)[a.country] ?? 1) : 1;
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

/** 層3: 地域ペア内で、空港ペア(o,d)が選ばれる割合(研究用の便数込みモデル) */
export function airportPairShare(o: Airport, d: Airport, freq: (o: string, d: string) => number): number {
  const A = airportsByRegion.get(o.region) ?? [], B = airportsByRegion.get(d.region) ?? [];
  const u = (x: Airport, y: Airport) => Math.exp(L3.logFreq * Math.log1p(freq(x.iata, y.iata)) + L3.logPopSum * (Math.log1p(x.pop) + Math.log1p(y.pop)));
  let sum = 0;
  for (const x of A) for (const y of B) sum += u(x, y);
  return sum > 0 ? u(o, d) / sum : 0;
}

const mcache = new Map<string, number>();
/** 空港ペアの市場全体の需要(人/日, 片方向, 基準運賃)。空港選択は到達圏人口(半径50km, 重複可)と大規模空港かどうかで配分 */
export function marketPairDemand(o: Airport, d: Airport): number {
  const key = pairKey(o.iata, d.iata);
  const hit = mcache.get(key); if (hit !== undefined) return hit;
  const M = coef.layer3Market;
  const A = airportsByRegion.get(o.region) ?? [], B = airportsByRegion.get(d.region) ?? [];
  const u = (x: Airport, y: Airport) => Math.exp(M.logAccessSum * (Math.log1p(x.access) + Math.log1p(y.access))
    + M.largeAirport * (Number(x.type === "large_airport") + Number(y.type === "large_airport")));
  let sum = 0;
  for (const x of A) for (const y of B) sum += u(x, y);
  const v = sum > 0 ? regionAirDemandOneWay(o.region, d.region) * u(o, d) / sum : 0;
  mcache.set(key, v); return v;
}

const realRoutes = new Set<string>(realRoutesJson.pairs);
/** 実在の直行便がある空港ペアか(OpenFlights 2014年時点) */
export const hasRealRoute = (o: string, d: string) => realRoutes.has(pairKey(o, d));

/** 見えない市場の便数(片方向/日)。実路線が無ければ乗継便だけなので小さい */
export const marketFreq = (o: Airport, d: Airport) =>
  Math.max(0.5, marketPairDemand(o, d) / ASSUMED.freqShare.avgPaxPerFlight * (hasRealRoute(o.iata, d.iata) ? 1 : ASSUMED.noRealRouteFactor));
/** 自社の取り分 = min(上限比率, 便数シェアのS字)。f は自社の実効便数(片方向/日) */
export function playerShare(o: Airport, d: Airport, f: number): number {
  if (f <= 0) return 0;
  const a = ASSUMED.freqShare.alpha, F = marketFreq(o, d);
  return Math.min(ASSUMED.capturableShare, f ** a / (f ** a + F ** a));
}

/** 運賃弾力性による需要倍率 */
export const fareMultiplier = (fare: number, ref: number, e: number) => (Math.max(fare, 1) / ref) ** e;

export type ClassDemand = Record<CabinClass, number>;
const k6 = (km: number) => Math.min(1, km / 6000);
/** クラス別の需要比率(基準運賃時)。長距離ほど上位クラスの比率が高い。仮置き */
export function classShare(km: number): ClassDemand {
  const C = 0.04 + 0.06 * k6(km), W = 0.02 + 0.06 * k6(km), F = 0.003 + 0.015 * Math.min(1, km / 8000);
  return { F, C, W, Y: 1 - F - C - W };
}
/** クラス別の基準運賃倍率(Y=1) */
export function classFareMult(km: number): ClassDemand {
  const C = 2.2 + 1.8 * k6(km);
  return { F: 1.5 * C, C, W: 1.7, Y: 1 };
}
/** クラス別の基準運賃(USD, 片道) */
export const referenceFares = (o: string, d: string): ClassDemand => {
  const ref = referenceFareFor(o, d), a = airports.get(o)!, b = airports.get(d)!, m = classFareMult(greatCircleKm(a, b));
  return { F: ref * m.F, C: ref * m.C, W: ref * m.W, Y: ref };
};
/** その距離で客が期待する座席の格(Y=標準, Wはリクライナー, Cは近距離リクライナー〜長距離フルフラット) */
export function expectedGrade(cls: CabinClass, km: number) {
  if (cls === "Y") return 1; if (cls === "W") return 2;
  if (cls === "C") return km < 2000 ? 2 : km < 5000 ? 3 : 4;
  return km < 3000 ? 3 : km < 6000 ? 4 : 5;
}
/** 座席の品質による需要倍率(クラスごと)。席の無いクラスは0 */
export function cabinQuality(cabin: CabinConfig, km: number): ClassDemand {
  const q = { F: 0, C: 0, W: 0, Y: 0 };
  for (const c of CLASSES) {
    const p = classProduct(cabin, c); if (!p) continue;
    const t = 1 + ASSUMED.qualityPerGrade * (p.grade - expectedGrade(c, km)) + 0.02 * (p.width - 17.5) * (c === "Y" || c === "W" ? 1 : 0.5);
    q[c] = Math.min(1.3, Math.max(0.6, t));
  }
  return q;
}
const NEXT_DOWN: Record<CabinClass, CabinClass[]> = { F: ["C", "W", "Y"], C: ["W", "Y"], W: ["Y"], Y: [] };
/**
 * 空港ペアの片方向・1日あたりのクラス別需要。
 * effFreq: 自社の実効便数, marketFareRatio: 見えない市場の運賃水準(基準=1, 自社の値下げに追随して下がる)
 * quality: クラス別の品質倍率(0=そのクラスは無い → 下位クラスへ一部流れる)。省略時は全クラス1
 */
export function pairDemand(o: string, d: string, fares: ClassDemand, effFreq: number, marketFareRatio = 1, quality?: ClassDemand): ClassDemand {
  const ao = airports.get(o), ad = airports.get(d);
  if (!ao || !ad) throw new Error(`未知の空港 ${o} ${d}`);
  const market = marketPairDemand(ao, ad) * marketFareRatio ** ASSUMED.marketElasticity;
  const base = market * playerShare(ao, ad, effFreq);
  const share = classShare(greatCircleKm(ao, ad)), refs = referenceFares(o, d);
  const q = quality ?? { F: 1, C: 1, W: 1, Y: 1 };
  const raw = { F: 0, C: 0, W: 0, Y: 0 };
  for (const c of CLASSES) {
    raw[c] += base * share[c];
    if (q[c] > 0) continue;
    const to = NEXT_DOWN[c].find((x) => q[x] > 0);
    if (to) raw[to] += raw[c] * ASSUMED.spillDown;
    raw[c] = 0;
  }
  const out = { F: 0, C: 0, W: 0, Y: 0 };
  for (const c of CLASSES) if (raw[c] > 0) out[c] = raw[c] * q[c] * fareMultiplier(fares[c], refs[c] * marketFareRatio, ASSUMED.elasticity[c]);
  return out;
}
/** 互換用: 直行便の需要 */
export const airportPairDemand = (o: string, d: string, fares: ClassDemand, freq: (o: string, d: string) => number, mfr = 1) =>
  pairDemand(o, d, fares, freq(o, d), mfr);

/** 乗継便の実効便数(迂回が大きすぎれば0) */
export function connectionFreq(o: string, h: string, d: string, f1: number, f2: number): number {
  const A = airports.get(o)!, H = airports.get(h)!, D = airports.get(d)!;
  const detour = (greatCircleKm(A, H) + greatCircleKm(H, D)) / Math.max(greatCircleKm(A, D), 1);
  const C = ASSUMED.connection;
  if (detour > C.maxDetour) return 0;
  return Math.min(f1, f2) * C.freqFactor * (1 / detour) ** C.detourPower;
}

/** 自社が就航していない(実路線も無い)需要の大きい空港ペア。新規路線の候補探し用 */
export function unservedPairs(fromIata: string, opts: { limit?: number; minKm?: number; onlyNoRealRoute?: boolean } = {}) {
  const o = airports.get(fromIata); if (!o) throw new Error(`未知の空港 ${fromIata}`);
  const out: { iata: string; name: string; country: string; km: number; demandOneWay: number; realRoute: boolean }[] = [];
  for (const d of airports.values()) {
    if (d.iata === o.iata || d.region === o.region || d.type === "small_airport") continue;
    const km = greatCircleKm(o, d); if (km < (opts.minKm ?? 150)) continue;
    const real = hasRealRoute(o.iata, d.iata);
    if (opts.onlyNoRealRoute && real) continue;
    out.push({ iata: d.iata, name: d.name, country: d.country, km: Math.round(km), demandOneWay: marketPairDemand(o, d), realRoute: real });
  }
  return out.sort((a, b) => b.demandOneWay - a.demandOneWay).slice(0, opts.limit ?? 20);
}
