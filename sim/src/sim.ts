import { AIRCRAFT, AircraftType, CLASSES, CabinClass, CabinConfig, CabinSection, Seats, blockHours, cabinCostUsd, emptySeats, inProduction, leaseMonthly, seatsOf, usedAge, valueAtAge } from "./aircraft";
import { ClassDemand, cabinQuality, connectionFreq, pairDemand, referenceFareFor, referenceFares } from "./demand";
import { regProblem } from "./registry";
import { FlightCost, PRICES, flightCost, isSlotTier, payloadLimitKg, slotPricing, totalCost } from "./economics";
import { airports, greatCircleKm, pairKey } from "./world";

export const MIN_PER_DAY = 1440;

/** 評判の仮パラメータ */
export const REPUTATION = {
  min: 0.5, max: 1.2,
  dailyStep: 0.05,         // 目標値へ1日に5%ずつ近づく
  fareTolerance: 1.2,      // 基準運賃の1.2倍までは評判に影響しない
  farePenalty: 0.6,        // それを超えた比率1.0あたりの低下
  pitchPerInch: 0.03,      // Y席ピッチ30インチ基準、1インチあたり
  cheapThreshold: 0.8,     // 基準運賃の0.8倍未満の安売りを続けると
  cheapPenalty: 0.8,       // 比率0.1下回るごとに0.08低下(安物ブランド化)
};
/** 見えない既存会社の対抗値下げ */
export const MARKET_RESPONSE = {
  match: 0.6,              // 自社の値下げ幅の6割まで市場運賃が追随
  floor: 0.7,              // 市場運賃は基準の0.7倍より下がらない
  dailyStep: 0.03,         // 目標へ1日3%ずつ動く(値上げすれば戻る)
};
/** 路線の評判の目標値 */
export function reputationTarget(fareRatioY: number, pitchY: number) {
  const t = 1 + REPUTATION.pitchPerInch * (pitchY - 30) - REPUTATION.farePenalty * Math.max(0, fareRatioY - REPUTATION.fareTolerance)
    - REPUTATION.cheapPenalty * Math.max(0, REPUTATION.cheapThreshold - fareRatioY);
  return Math.min(REPUTATION.max, Math.max(REPUTATION.min, t));
}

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

/** 区間を流れる旅客(1日分)。pax はクラス別人数、fare はこの区間で得る1人あたり収入(乗継は距離で按分) */
interface Flow { kind: "local" | "connect"; pax: ClassDemand; fare: ClassDemand }
const sum4 = (x: Record<CabinClass, number>) => x.F + x.C + x.W + x.Y;
export const DAYS_PER_YEAR = 365, DAYS_PER_MONTH = 30.4;
/** リース早期返却の違約金(月額の何か月分)、売却時の手数料率 */
export const FLEET_RULES = { leaseReturnMonths: 3, saleHaircut: 0.05 };

// ---- 会社の状態 ----
/** 機体。id は登録記号(レジ番)。age は取得時点の機齢、acquiredMin は取得時刻 */
export interface Plane {
  id: string; country: string; type: AircraftType; cabin: CabinConfig; seats: Seats; location: string; busyUntil: number;
  ownership: "own" | "lease"; ageAtAcq: number; acquiredMin: number; priceUsd: number; leaseUsdPerMonth: number;
}
export interface AcquireOpts { reg: string; country: string; type: string; cabin: CabinConfig; base: string; ownership: "own" | "lease"; used?: boolean }
/** 路線: 機材1機が o→d→o を1日 roundTrips 回、firstDepMin(UTC分)から折り返し運航 */
export interface Route { id: string; o: string; d: string; planeId: string; roundTrips: number; firstDepMin: number; fares: ClassDemand; startDay?: number }
export interface FlightRecord {
  day: number; routeId: string; from: string; to: string; planeId: string; depMin: number;
  pax: Seats; connectPax: number; seats: Seats; cargoKg: number; spilled: number; reputation: number; revenue: number; cost: FlightCost; offloadedByWeight: number;
}

export class Simulation {
  now = 0;                      // ゲーム内経過時間[分]
  speed = 60;                   // 実時間1秒あたりのゲーム内秒数(60 = 1分/秒)
  cash: number;
  planes = new Map<string, Plane>();
  routes = new Map<string, Route>();
  log: FlightRecord[] = [];
  reputation = new Map<string, number>();  // 路線IDごと。初期値1.0
  marketFare = new Map<string, number>();  // 空港ペアごとの見えない市場の運賃水準(基準=1)
  connectLog: { day: number; o: string; via: string; d: string; paxPerDay: number }[] = [];
  fixedCostLog: { day: number; lease: number; slots: number }[] = [];
  fleetLog: { min: number; reg: string; what: string; usd: number }[] = [];
  slots = new Map<string, number>();   // 空港ごとの保有枠数
  slotChangeLog: { min: number; iata: string; from: number; to: number; fee: number }[] = [];
  private nextDay = 0;          // まだ始まっていない最初の日(路線はこの日から運航)
  keepDays = Infinity;
  daily = new Map<number, { rev: number; cost: number; fixed: number }>();  // 日次の収支(直近120日)
  private addDaily(day: number, k: "rev" | "cost" | "fixed", v: number) { const d = this.daily.get(day) ?? { rev: 0, cost: 0, fixed: 0 }; d[k] += v; this.daily.set(day, d); }          // 運航記録を残す日数(ブラウザでは有限にしてメモリを抑える)
  private q = new EventQueue();

  constructor(startCash: number) {
    this.cash = startCash;
    this.q.push(0, () => this.startDay(0));
  }

  /** 機体の取得(購入/リース, 新造/中古)。購入は機体価格+客室装備費、リースは客室装備費のみを即時に支払う */
  acquire(o: AcquireOpts, free = false): Plane {
    const type = AIRCRAFT[o.type]; if (!type) throw new Error(`未知の機材 ${o.type}`);
    if (!airports.get(o.base)) throw new Error(`未知の空港 ${o.base}`);
    const rp = free ? null : regProblem(o.country, o.reg); if (rp) throw new Error(rp);
    if (this.planes.has(o.reg)) throw new Error(`登録記号 ${o.reg} は使用中`);
    const used = o.used || !inProduction(type), age = used ? usedAge(type) : 0;
    const seats = seatsOf(type, o.cabin), cabinCost = cabinCostUsd(o.cabin);
    const price = valueAtAge(type, age), lease = leaseMonthly(type, age);
    const upfront = free ? 0 : cabinCost + (o.ownership === "own" ? price : 0);
    if (upfront > this.cash) throw new Error(`資金不足 (必要 $${Math.round(upfront).toLocaleString("en-US")})`);
    if (upfront) { this.cash -= upfront; this.addDaily(this.today, "fixed", upfront); }
    const p: Plane = { id: o.reg, country: o.country, type, cabin: o.cabin, seats, location: o.base, busyUntil: 0,
      ownership: o.ownership, ageAtAcq: age, acquiredMin: this.now, priceUsd: price, leaseUsdPerMonth: o.ownership === "lease" ? lease : 0 };
    this.planes.set(p.id, p);
    this.fleetLog.push({ min: this.now, reg: p.id, what: o.ownership === "own" ? "購入" : "リース", usd: -upfront });
    return p;
  }
  /** テスト・CLI用: 所持金を減らさずに新造リース機を加える */
  addPlane(id: string, typeCode: string, cabin: CabinConfig, base: string) {
    this.acquire({ reg: id, country: "", type: typeCode, cabin, base, ownership: "lease" }, true);
  }
  private get today() { return Math.floor(this.now / MIN_PER_DAY); }
  /** 現在の機齢(年) */
  ageOf(p: Plane) { return p.ageAtAcq + (this.now - p.acquiredMin) / MIN_PER_DAY / DAYS_PER_YEAR; }
  /** 現在の機体価値(USD)。自社保有機の売却額は ×(1-手数料) */
  valueOf(p: Plane) { return valueAtAge(p.type, this.ageOf(p)); }
  /** 手放したときの入出金: 保有機は売却益(+)、リース機は違約金(-) */
  disposalUsd(p: Plane) {
    return p.ownership === "own" ? this.valueOf(p) * (1 - FLEET_RULES.saleHaircut) : -p.leaseUsdPerMonth * FLEET_RULES.leaseReturnMonths;
  }
  /** 座席構成の変更(路線に割当中は不可)。新しい客室の装備費を支払う */
  reconfigure(id: string, cabin: CabinConfig) {
    const p = this.planes.get(id); if (!p) throw new Error(`未知の機体 ${id}`);
    for (const r of this.routes.values()) if (r.planeId === id) throw new Error(`${id} は路線 ${r.id} に割当中`);
    const seats = seatsOf(p.type, cabin), cost = cabinCostUsd(cabin);
    if (cost > this.cash) throw new Error("資金不足");
    this.cash -= cost; this.addDaily(this.today, "fixed", cost);
    p.cabin = cabin; p.seats = seats;
    this.fleetLog.push({ min: this.now, reg: id, what: "座席改修", usd: -cost });
  }

  /** 空港での1日あたり使用枠数(自社路線の発着回数合計) */
  slotUsage(iata: string, except?: string) {
    let n = 0;
    for (const r of this.routes.values()) if (r.id !== except && (r.o === iata || r.d === iata)) n += 2 * r.roundTrips;
    return n;
  }

  /** 保有枠数を変更。変更1回ごとに規模別の手数料。使用中の枠を下回る売却は不可 */
  setSlots(iata: string, n: number) {
    const a = airports.get(iata); if (!a) throw new Error(`未知の空港 ${iata}`);
    if (!isSlotTier(n)) throw new Error(`枠数 ${n} は選べない(10,20,30,40,50,60,80,100,以降50刻み)`);
    const cur = this.slots.get(iata) ?? 0;
    if (n === cur) return;
    if (n < this.slotUsage(iata)) throw new Error(`${iata}: 使用中 ${this.slotUsage(iata)}枠を下回る`);
    const fee = slotPricing(a.pop).changeFeeUsd;
    this.cash -= fee; this.slots.set(iata, n); this.addDaily(Math.floor(this.now / MIN_PER_DAY), "fixed", fee);
    this.slotChangeLog.push({ min: this.now, iata, from: cur, to: n, fee });
  }

  /** 路線追加。1日の回転が24時間に収まるか、航続距離内かを検証 */
  addRoute(r: Omit<Route, "fares"> & { fares?: Partial<ClassDemand> }) {
    const p = this.planes.get(r.planeId); if (!p) throw new Error(`未知の機材ID ${r.planeId}`);
    const km = this.km(r.o, r.d);
    if (payloadLimitKg(p.type, km) < 0) throw new Error(`${p.type.code} は ${r.o}-${r.d} (${Math.round(km)}km) を飛べない`);
    const cycle = 2 * (blockHours(p.type, km) * 60 + p.type.minTurnMin);
    if (cycle * r.roundTrips > MIN_PER_DAY) throw new Error(`1日${r.roundTrips}往復は回転不能 (1往復${Math.round(cycle)}分)`);
    for (const x of [r.o, r.d]) {
      const need = this.slotUsage(x, r.id) + 2 * r.roundTrips, have = this.slots.get(x) ?? 0;
      if (need > have) throw new Error(`${x}: 発着枠不足 (必要${need} / 保有${have})`);
    }
    for (const x of this.routes.values()) if (x.id !== r.id && x.planeId === r.planeId) throw new Error(`${r.planeId} は路線 ${x.id} に割当済み`);
    const route: Route = { ...r, fares: { ...referenceFares(r.o, r.d), ...r.fares }, startDay: this.nextDay };
    this.routes.set(r.id, route);
  }

  /** 路線の変更(運賃・往復数・初便時刻)。検証に失敗したら元に戻す。運賃以外は翌日から反映 */
  updateRoute(id: string, patch: Partial<Pick<Route, "roundTrips" | "firstDepMin">> & { fares?: Partial<ClassDemand> }) {
    const old = this.routes.get(id); if (!old) throw new Error(`未知の路線 ${id}`);
    if (patch.roundTrips === undefined && patch.firstDepMin === undefined) { old.fares = { ...old.fares, ...patch.fares }; return; }
    this.routes.delete(id);
    try { this.addRoute({ ...old, ...patch, fares: { ...old.fares, ...patch.fares } }); }
    catch (e) { this.routes.set(id, old); throw e; }
  }
  /** 路線の廃止(当日の残りの便は運航される) */
  removeRoute(id: string) { this.routes.delete(id); this.reputation.delete(id); }
  /** 機体を手放す(路線に割当中は不可)。保有機は売却、リース機は違約金を払って返却。リース料は翌日から止まる */
  removePlane(id: string) {
    const p = this.planes.get(id); if (!p) throw new Error(`未知の機体 ${id}`);
    for (const r of this.routes.values()) if (r.planeId === id) throw new Error(`${id} は路線 ${r.id} に割当中`);
    const usd = this.disposalUsd(p);
    this.cash += usd; this.addDaily(this.today, "fixed", -usd);
    this.fleetLog.push({ min: this.now, reg: id, what: p.ownership === "own" ? "売却" : "リース返却", usd });
    this.planes.delete(id);
  }

  /** 地図表示用: 各機材の現在位置。飛行中なら区間と進捗(0-1) */
  planePositions() {
    const out: { id: string; at?: string; from?: string; to?: string; progress?: number }[] = [];
    const busy = new Set<string>();
    for (const r of this.routes.values()) {
      const p = this.planes.get(r.planeId); if (!p) continue; busy.add(p.id);
      if ((r.startDay ?? 0) * MIN_PER_DAY + r.firstDepMin > this.now) { out.push({ id: p.id, at: p.location }); continue; }
      const km = this.km(r.o, r.d), block = blockHours(p.type, km) * 60, leg = block + p.type.minTurnMin;
      const t = (((this.now - r.firstDepMin) % MIN_PER_DAY) + MIN_PER_DAY) % MIN_PER_DAY, k = Math.floor(t / leg);
      if (k >= 2 * r.roundTrips) { out.push({ id: p.id, at: r.o }); continue; }
      const from = k % 2 ? r.d : r.o, to = k % 2 ? r.o : r.d, x = t - k * leg;
      out.push(x < block ? { id: p.id, from, to, progress: x / block } : { id: p.id, at: to });
    }
    for (const p of this.planes.values()) if (!busy.has(p.id)) out.push({ id: p.id, at: p.location });
    return out;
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
    const t0 = day * MIN_PER_DAY; this.nextDay = day + 1;
    let lease = 0;
    for (const p of this.planes.values()) lease += p.leaseUsdPerMonth / DAYS_PER_MONTH;
    let slots = 0;
    for (const [iata, n] of this.slots) slots += n * slotPricing(airports.get(iata)!.pop).usdPerSlotDay;
    this.cash -= lease + slots; this.fixedCostLog.push({ day, lease, slots }); this.addDaily(day, "fixed", lease + slots);
    for (const d of this.daily.keys()) if (d < day - 120) this.daily.delete(d);
    if (Number.isFinite(this.keepDays)) {
      const cut = day - this.keepDays;
      if (this.log.length && this.log[0].day < cut) this.log = this.log.filter((f) => f.day >= cut);
      if (this.connectLog.length && this.connectLog[0].day < cut) this.connectLog = this.connectLog.filter((f) => f.day >= cut);
      if (this.fixedCostLog.length > this.keepDays * 2) this.fixedCostLog = this.fixedCostLog.slice(-this.keepDays);
    }
    this.scheduleDay(day, this.networkDemand(day), -Infinity);
    this.q.push(t0 + MIN_PER_DAY, () => this.startDay(day + 1));
  }

  /** day 日の便を予約(after より後に出発する便のみ) */
  private scheduleDay(day: number, flows: Map<string, Flow[]>, after: number) {
    const t0 = day * MIN_PER_DAY;
    for (const r of this.routes.values()) {
      if ((r.startDay ?? 0) > day) continue;
      const p = this.planes.get(r.planeId)!; const km = this.km(r.o, r.d);
      const legMin = blockHours(p.type, km) * 60 + p.type.minTurnMin;
      for (let k = 0; k < r.roundTrips * 2; k++) {
        const from = k % 2 ? r.d : r.o, to = k % 2 ? r.o : r.d, dep = t0 + r.firstDepMin + k * legMin;
        if (dep > after) this.q.push(dep, () => this.fly(day, r, p, from, to, dep, km, flows.get(`${from}>${to}`) ?? []));
      }
    }
  }

  /** セーブ用の状態(JSON化できる値のみ。運航記録は含めない) */
  toSave() {
    return {
      v: 2, now: this.now, cash: this.cash, nextDay: this.nextDay,
      planes: [...this.planes.values()].map(({ type, seats, busyUntil, ...p }) => ({ ...p, type: type.code })),
      routes: [...this.routes.values()], slots: [...this.slots], reputation: [...this.reputation], marketFare: [...this.marketFare],
      daily: [...this.daily],
    };
  }
  /** セーブから復元。当日の残りの便は、保存済みの評判・市場運賃で需要を計算し直して予約する */
  static fromSave(raw: any): Simulation {
    const o = raw?.v === 1 ? migrateV1(raw) : raw;
    if (o?.v !== 2) throw new Error("対応していないセーブデータ");
    const s = new Simulation(o.cash); s.q = new EventQueue();
    s.now = o.now; s.nextDay = o.nextDay;
    for (const p of o.planes) { const type = AIRCRAFT[p.type]; s.planes.set(p.id, { ...p, type, seats: seatsOf(type, p.cabin), busyUntil: 0 }); }
    for (const r of o.routes) s.routes.set(r.id, r);
    s.slots = new Map(o.slots); s.reputation = new Map(o.reputation); s.marketFare = new Map(o.marketFare); s.daily = new Map(o.daily);
    const today = o.nextDay - 1;
    if (today >= 0) s.scheduleDay(today, s.networkDemand(today, false), o.now);
    s.q.push(o.nextDay * MIN_PER_DAY, () => s.startDay(o.nextDay));
    return s;
  }

  /** 1日分の需要を、方向別の区間(from>to)ごとの旅客の流れとして計算。直行(地元)客と、自社便を乗り継ぐ客 */
  private networkDemand(day: number, mutate = true) {
    const flows = new Map<string, Flow[]>();
    const add = (from: string, to: string, f: Flow) => { const k = `${from}>${to}`; (flows.get(k) ?? flows.set(k, []).get(k)!).push(f); };
    const pairInfo = new Map<string, { r: Route; rep: number; ratio: ClassDemand; q: ClassDemand }>();
    for (const r of this.routes.values()) {
      const p = this.planes.get(r.planeId)!; const km = this.km(r.o, r.d);
      const rep = mutate ? this.updateReputation(r, p, km) : this.reputation.get(r.id) ?? 1;
      const ref = referenceFareFor(r.o, r.d);
      const mfr = mutate ? this.updateMarketFare(r, ref) : this.marketFare.get(pairKey(r.o, r.d)) ?? 1;
      const refs = referenceFares(r.o, r.d), q = cabinQuality(p.cabin, km);
      const ratio = { F: r.fares.F / refs.F, C: r.fares.C / refs.C, W: r.fares.W / refs.W, Y: r.fares.Y / refs.Y };
      pairInfo.set(pairKey(r.o, r.d), { r, rep, ratio, q });
      for (const [from, to] of [[r.o, r.d], [r.d, r.o]]) {
        const dm = pairDemand(from, to, r.fares, this.freq(from, to), mfr, q);
        add(from, to, { kind: "local", pax: scale(dm, rep), fare: { ...r.fares } });
      }
    }
    // 乗継: o-h と h-d の自社路線があり、o-d 直行が無い組合せ。o-dごとに最良の乗継空港のみ
    const nbr = new Map<string, Set<string>>();
    for (const r of this.routes.values()) for (const [a, b] of [[r.o, r.d], [r.d, r.o]]) (nbr.get(a) ?? nbr.set(a, new Set()).get(a)!).add(b);
    for (const [o, hs] of nbr) {
      const best = new Map<string, { h: string; f: number }>();
      for (const h of hs) for (const d of nbr.get(h) ?? []) {
        if (d === o || hs.has(d)) continue;
        const f = connectionFreq(o, h, d, this.freq(o, h), this.freq(h, d));
        if (f > (best.get(d)?.f ?? 0)) best.set(d, { h, f });
      }
      for (const [d, { h, f }] of best) {
        const a = pairInfo.get(pairKey(o, h))!, b = pairInfo.get(pairKey(h, d))!;
        const k1 = this.km(o, h), k2 = this.km(h, d), share1 = k1 / (k1 + k2);
        const refs = referenceFares(o, d), fares = { F: 0, C: 0, W: 0, Y: 0 }, q = { F: 0, C: 0, W: 0, Y: 0 };
        for (const c of CLASSES) { fares[c] = refs[c] * (a.ratio[c] + b.ratio[c]) / 2; q[c] = Math.min(a.q[c], b.q[c]); }
        const dm = pairDemand(o, d, fares, f, 1, q), rep = (a.rep + b.rep) / 2;
        if (sum4(dm) <= 0) continue;
        if (mutate) this.connectLog.push({ day, o, via: h, d, paxPerDay: sum4(dm) * rep });
        add(o, h, { kind: "connect", pax: scale(dm, rep), fare: scale(fares, share1) });
        add(h, d, { kind: "connect", pax: scale(dm, rep), fare: scale(fares, 1 - share1) });
      }
    }
    return flows;
  }

  /** 見えない既存会社が自社の値下げに追随する。値上げすれば元に戻る */
  private updateMarketFare(r: Route, ref: number) {
    const k = pairKey(r.o, r.d), M = MARKET_RESPONSE;
    const target = Math.max(M.floor, 1 - M.match * Math.max(0, 1 - r.fares.Y / ref));
    const cur = this.marketFare.get(k) ?? 1, next = cur + (target - cur) * M.dailyStep;
    this.marketFare.set(k, next); return next;
  }

  private updateReputation(r: Route, p: Plane, km: number) {
    const ys = p.cabin.sections.filter((s) => s.cls === "Y");
    const rows = ys.reduce((s, x) => s + x.rows, 0);
    const pitch = rows ? ys.reduce((s, x) => s + x.rows * x.pitchIn, 0) / rows : 34;
    const target = reputationTarget(r.fares.Y / referenceFareFor(r.o, r.d), pitch);
    const cur = this.reputation.get(r.id) ?? 1;
    const next = cur + (target - cur) * REPUTATION.dailyStep;
    this.reputation.set(r.id, next);
    return next;
  }

  private fly(day: number, r: Route, p: Plane, from: string, to: string, dep: number, km: number, daily: Flow[]) {
    const n = this.freq(from, to);
    const want = emptySeats(), pax = emptySeats(), rev = emptySeats();
    let conn = 0;
    for (const f of daily) for (const c of CLASSES) { want[c] += f.pax[c] / n; rev[c] += f.pax[c] * f.fare[c]; if (f.kind === "connect") conn += f.pax[c] / n; }
    // 1人あたり平均運賃(需要で加重)。満席時は流れに比例して配分
    const avgFare = (c: CabinClass) => (want[c] > 0 ? rev[c] / (want[c] * n) : 0);
    for (const c of CLASSES) pax[c] = Math.min(p.seats[c], Math.round(want[c]));
    // 重量制限: 旅客優先(下位クラスから降ろす)、残りを貨物
    let payload = payloadLimitKg(p.type, km), offloaded = 0;
    if (sum4(pax) * PRICES.paxKg > payload) {
      offloaded = sum4(pax) - Math.floor(payload / PRICES.paxKg);
      let left = offloaded;
      for (const c of ["Y", "W", "C", "F"] as CabinClass[]) { const cut = Math.min(pax[c], left); pax[c] -= cut; left -= cut; }
    }
    payload -= sum4(pax) * PRICES.paxKg;
    const tot = sum4(want), boarded = sum4(pax);
    const cargoKg = Math.max(0, Math.min(p.type.bellyCargoKg, payload, tot * PRICES.cargoKgPerPax));
    const revenue = CLASSES.reduce((s, c) => s + pax[c] * avgFare(c), 0) + cargoKg * PRICES.cargoUsdPerKg(km);
    const connectPax = tot > 0 ? Math.round(boarded * conn / tot) : 0;
    const cost = flightCost(p.type, km, boarded, this.ageOf(p));
    this.cash += revenue - totalCost(cost); this.addDaily(day, "rev", revenue); this.addDaily(day, "cost", totalCost(cost));
    p.location = to;
    this.log.push({ day, routeId: r.id, from, to, planeId: p.id, depMin: dep, pax, connectPax, seats: { ...p.seats }, cargoKg: Math.round(cargoKg),
      spilled: Math.max(0, Math.round(tot) - boarded), reputation: this.reputation.get(r.id) ?? 1, revenue, cost, offloadedByWeight: offloaded });
  }
}

const scale = (x: ClassDemand, k: number): ClassDemand => ({ F: x.F * k, C: x.C * k, W: x.W * k, Y: x.Y * k });

/** v1 セーブ(J/Y・旧座席形式・登録記号なし)を v2 に変換。J席はビジネス(C)のリクライナーに */
function migrateV1(o: any) {
  return {
    ...o, v: 2,
    planes: o.planes.map((p: any) => {
      const t = AIRCRAFT[p.type] ?? AIRCRAFT.A20N;
      const sections: CabinSection[] = (p.cabin?.sections ?? []).map((s: any) => s.layout ? s : {
        cls: s.cls === "J" ? "C" : "Y", seat: s.cls === "J" ? "recliner" : "standard",
        layout: s.cls === "J" ? (t.cabinWidthIn >= 170 ? "2-2-2" : "2-2") : (t.cabinWidthIn >= 214 ? "3-3-3" : t.cabinWidthIn >= 170 ? "2-4-2" : t.cabinWidthIn >= 132 ? "3-3" : "2-2"),
        widthIn: s.cls === "J" ? 20 : 17.5, pitchIn: s.cls === "J" ? 38 : Math.max(29, Math.min(34, s.pitchIn)), rows: s.rows });
      return { id: p.id, country: "", type: t.code, cabin: { sections }, location: p.location, ownership: "lease", ageAtAcq: usedAge(t), acquiredMin: 0,
        priceUsd: valueAtAge(t, usedAge(t)), leaseUsdPerMonth: leaseMonthly(t, usedAge(t)) };
    }),
    routes: o.routes.map((r: any) => ({ ...r, fares: { ...referenceFares(r.o, r.d), Y: r.fares.Y, C: r.fares.J ?? referenceFares(r.o, r.d).C } })),
  };
}
