import worldJson from "../data/world.json" with { type: "json" };
import coefJson from "../data/coef.json" with { type: "json" };
import railJson from "../data/rail.json" with { type: "json" };

export interface Region {
  id: string; name: string; country: string; lat: number; lon: number; landmass: number; pop: number;
  income: number; hotelDensity: number; hotelsImputed: boolean; isolation: number; ringLog: number;
}
export interface Airport { iata: string; name: string; country: string; type: string; lat: number; lon: number; pop: number; access: number; region: string }

export const regions = new Map<string, Region>((worldJson.regions as Region[]).map((r) => [r.id, r]));
export const airports = new Map<string, Airport>((worldJson.airports as Airport[]).map((a) => [a.iata, a]));
export const airportsByRegion = new Map<string, Airport[]>();
for (const a of airports.values()) {
  const l = airportsByRegion.get(a.region) ?? []; l.push(a); airportsByRegion.set(a.region, l);
}
export const coef = coefJson;

/** 鉄道所要時間[h]。キーは地域ID(=地域内最大空港)のペア */
const rail = new Map<string, number>();
for (const [k, h] of Object.entries(railJson.hours as Record<string, number>)) {
  const [a, b] = k.split("-").map((x) => airports.get(x)?.region ?? x);
  rail.set(pairKey(a, b), h);
}
export const railHours = (r1: string, r2: string) => rail.get(pairKey(r1, r2));

export function pairKey(a: string, b: string) { return a < b ? `${a}-${b}` : `${b}-${a}`; }

export function greatCircleKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

