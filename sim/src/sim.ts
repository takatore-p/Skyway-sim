import { AIRCRAFT, AircraftType, CabinConfig, Seats, blockHours, seatsOf } from "./aircraft";
import { ClassDemand, airportPairDemand, referenceFare } from "./demand";
import { FlightCost, PRICES, flightCost, payloadLimitKg, totalCost } from "./economics";
import { airports, greatCircleKm, pairKey } from "./world";

export const MIN_PER_DAY = 1440;

// ---- イベントキュー(二分ヒープ, 時刻[分]順) ----
type Ev = { t: number; seq: number; run: () => void };
class EventQueue {
  private h: Ev[] = []; private seq = 0;
  push(t: number, run: () => void) {
    const e = { t, seq: this.seq++, run }; this.h.push(e);
    let i = this.h.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (this.less(this.h[p], e)) break; this.h[i] = this.h[p]; i = p; }
    this.h[i] = e;
  }
  peek() { return this.h[0]; }
  pop(): Ev | undefined {
    const top = this.h[0], last = this.h.pop();
    if (!top || !last || this.h.length === 0) return top;
    let i = 0; const n = this.h.length;
    for (;;) {
      let c = 2 * i + 1; if (c >= n) break;
      if (c + 1 < n && this.less(this.h[c + 1], this.h[c])) c++;
      if (this.less(last, this.h[c])) break;
      this.h[i] = this.h[c]; i = c;
    }
    this.h[i] = last; return top;
  }
  get size() { return this.h.length; }
  private less(a: Ev, b: Ev) { return a.t < b.t || (a.t === b.t && a.seq < b.seq); }
}

// ---- 会社の状態 ----
export interface Plane { id: string; type: AircraftType; cabin: CabinConfig; seats: Seats; location: string; busyUntil: number }
/** 路線: 機材1機が o→d→o を1日 roundTrips 回、firstDepMin(UTC分)から折り返し運航 */
export interface Route { id: string; o: string; d: string; planeId: string; roundTrips: number; firstDepMin: number; fares: ClassDemand }
export interface FlightRecord {
  day: number; routeId: string; from: string; to: string; planeId: string; depMin: number;
  pax: Seats; seats: Seats; cargoKg: number; spilled: number; revenue: number; cost: FlightCost; offloadedByWeight: number;
}

export class Simulation {
  now = 0;                      // ゲーム内経過時間[分]
  speed = 60;                   // 実時間1秒あたりのゲーム内秒数(60 = 1分/秒)
  cash: number;
  planes = new Map<string, Plane>();
  routes = new Map<string, Route>();
  log: FlightRecord[] = [];
  fixedCostLog: { day: number; lease: number }[] = [];
  private q = new EventQueue();

  constructor(startCash: number) {
    this.cash = startCash;
    this.q.push(0, () => this.startDay(0));
  }

  addPlane(id: string, typeCode: string, cabin: CabinConfig, base: string) {
    const type = AIRCRAFT[typeCode]; if (!type) throw new Error(`未知の機材 ${typeCode}`);
    this.planes.set(id, { id, type, cabin, seats: seatsOf(type, cabin), location: base, busyUntil: 0 });
  }

  /** 路線追加。1日の回転が24時間に収まるか、航続距離内かを検証 */
  addRoute(r: Omit<Route, "fares"> & { fares?: Partial<ClassDemand> }) {
    const p = this.planes.get(r.planeId); if (!p) throw new Error(`未知の機材ID ${r.planeId}`);
    const km = this.km(r.o, r.d);
    if (payloadLimitKg(p.type, km) < 0) throw new Error(`${p.type.code} は ${r.o}-${r.d} (${Math.round(km)}km) を飛べない`);
    const cycle = 2 * (blockHours(p.type, km) * 60 + p.type.minTurnMin);
    if (cycle * r.roundTrips > MIN_PER_DAY) throw new Error(`1日${r.roundTrips}往復は回転不能 (1往復${Math.round(cycle)}分)`);
    const ref = referenceFare(km);
    const route: Route = { ...r, fares: { Y: r.fares?.Y ?? ref, J: r.fares?.J ?? ref * 3 } };
    this.routes.set(r.id, route);
  }

  /** 実時間 realMs 分だけ進める(ブラウザのフレームループ用) */
  step(realMs: number) { this.advanceTo(this.now + (realMs / 1000) * this.speed / 60); }

  advanceTo(tMin: number) {
    while (this.q.size && this.q.peek()!.t <= tMin) { const e = this.q.pop()!; this.now = e.t; e.run(); }
    this.now = tMin;
  }

  /** 空港ペア(o→d)の1日あたり直行便数(自社) */
  freq = (o: string, d: string) => {
    let f = 0;
    for (const r of this.routes.values()) if (pairKey(r.o, r.d) === pairKey(o, d)) f += r.roundTrips;
    return f;
  };

  private km(o: string, d: string) {
    const a = airports.get(o), b = airports.get(d); if (!a || !b) throw new Error(`未知の空港 ${o} ${d}`);
    return greatCircleKm(a, b);
  }

  private startDay(day: number) {
    const t0 = day * MIN_PER_DAY;
    let lease = 0;
    for (const p of this.planes.values()) lease += p.type.leaseUsdPerMonth * 12 / 365;
    this.cash -= lease; this.fixedCostLog.push({ day, lease });
    for (const r of this.routes.values()) {
      const p = this.planes.get(r.planeId)!; const km = this.km(r.o, r.d);
      const legMin = blockHours(p.type, km) * 60 + p.type.minTurnMin;
      // 同一方向の便数で需要を等分(時間帯による差は未実装)
      const demand = { [r.o]: airportPairDemand(r.o, r.d, r.fares, this.freq), [r.d]: airportPairDemand(r.d, r.o, r.fares, this.freq) };
      for (let k = 0; k < r.roundTrips * 2; k++) {
        const from = k % 2 ? r.d : r.o, to = k % 2 ? r.o : r.d, dep = t0 + r.firstDepMin + k * legMin;
        this.q.push(dep, () => this.fly(day, r, p, from, to, dep, km, demand[from]));
      }
    }
    this.q.push(t0 + MIN_PER_DAY, () => this.startDay(day + 1));
  }

  private fly(day: number, r: Route, p: Plane, from: string, to: string, dep: number, km: number, daily: ClassDemand) {
    const n = this.freq(from, to);
    const want = { J: daily.J / n, Y: daily.Y / n };
    const pax: Seats = { J: Math.min(p.seats.J, Math.round(want.J)), Y: Math.min(p.seats.Y, Math.round(want.Y)) };
    // 重量制限: 旅客優先、残りを貨物
    let payload = payloadLimitKg(p.type, km), offloaded = 0;
    const paxKg = (pax.J + pax.Y) * PRICES.paxKg;
    if (paxKg > payload) {
      const keep = Math.floor(payload / PRICES.paxKg); offloaded = pax.J + pax.Y - keep;
      const cutY = Math.min(pax.Y, offloaded); pax.Y -= cutY; pax.J -= offloaded - cutY;
    }
    payload -= (pax.J + pax.Y) * PRICES.paxKg;
    const cargoKg = Math.max(0, Math.min(p.type.bellyCargoKg, payload, (want.J + want.Y) * PRICES.cargoKgPerPax));
    const revenue = pax.J * r.fares.J + pax.Y * r.fares.Y + cargoKg * PRICES.cargoUsdPerKg(km);
    const cost = flightCost(p.type, km, pax.J + pax.Y);
    this.cash += revenue - totalCost(cost);
    p.location = to;
    this.log.push({ day, routeId: r.id, from, to, planeId: p.id, depMin: dep, pax, seats: { ...p.seats }, cargoKg: Math.round(cargoKg),
      spilled: Math.max(0, Math.round(want.J + want.Y) - pax.J - pax.Y), revenue, cost, offloadedByWeight: offloaded });
  }
}
