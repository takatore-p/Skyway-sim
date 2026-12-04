// シミュレーション本体を別スレッドで回し、画面には定期的に状態の要約を送る
import { AIRCRAFT, blockHours, defaultCabin } from "../src/aircraft";
import { marketPairDemand, pairDemand, playerShare, referenceFareFor } from "../src/demand";
import { payloadLimitKg, slotPricing, totalCost } from "../src/economics";
import { MIN_PER_DAY, Simulation } from "../src/sim";
import { airports, greatCircleKm } from "../src/world";

const post = (m: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);
const START_CASH = 50_000_000;
let sim = newSim();
let seq = 1;
function newSim() { const s = new Simulation(START_CASH); s.keepDays = 60; s.speed = 0; return s; }

const km = (o: string, d: string) => greatCircleKm(airports.get(o)!, airports.get(d)!);

const commands: Record<string, (a: any) => unknown> = {
  newGame: () => { sim = newSim(); seq = 1; },
  setSpeed: ({ speed }) => { sim.speed = speed; },
  addPlane: ({ type, withJ, base }) => {
    const id = `P${String(seq++).padStart(3, "0")}`;
    sim.addPlane(id, type, defaultCabin(AIRCRAFT[type], withJ), base); return id;
  },
  removePlane: ({ id }) => sim.removePlane(id),
  setSlots: ({ iata, n }) => sim.setSlots(iata, n),
  addRoute: (r) => { const id = `R${String(seq++).padStart(3, "0")}`; sim.addRoute({ ...r, id }); return id; },
  updateRoute: ({ id, patch }) => sim.updateRoute(id, patch),
  removeRoute: ({ id }) => sim.removeRoute(id),
  /** 路線開設前の見積り: 距離・所要時間・機材ごとの最大往復数・基準運賃・需要 */
  estimate: ({ o, d, roundTrips }) => {
    const k = km(o, d), A = airports.get(o)!, D = airports.get(d)!, ref = referenceFareFor(o, d);
    const market = marketPairDemand(A, D);
    const planes = [...sim.planes.values()].map((p) => {
      const cycle = 2 * (blockHours(p.type, k) * 60 + p.type.minTurnMin);
      const assigned = [...sim.routes.values()].find((r) => r.planeId === p.id)?.id;
      return { id: p.id, type: p.type.code, seats: p.seats.J + p.seats.Y, canFly: payloadLimitKg(p.type, k) >= 0, maxRoundTrips: Math.floor(MIN_PER_DAY / cycle), assigned, blockMin: Math.round(blockHours(p.type, k) * 60) };
    });
    const rt = roundTrips ?? 1, dm = pairDemand(o, d, { Y: ref, J: ref * 3 }, rt + sim.freq(o, d));
    return { km: Math.round(k), ref, market, share: playerShare(A, D, rt + sim.freq(o, d)), paxPerDay: dm.Y + dm.J, planes };
  },
  slotInfo: ({ iata }) => {
    const a = airports.get(iata)!;
    return { held: sim.slots.get(iata) ?? 0, used: sim.slotUsage(iata), ...slotPricing(a.pop) };
  },
};

function snapshot() {
  const day = Math.floor(sim.now / MIN_PER_DAY), from = day - 7;
  const byRoute = new Map<string, { n: number; pax: number; seats: number; rev: number; cost: number; spill: number; conn: number }>();
  const daily = new Map<number, { rev: number; cost: number; fixed: number }>();
  for (const f of sim.log) {
    const dd = daily.get(f.day) ?? { rev: 0, cost: 0, fixed: 0 }; dd.rev += f.revenue; dd.cost += totalCost(f.cost); daily.set(f.day, dd);
    if (f.day < from || f.day >= day) continue;
    const s = byRoute.get(f.routeId) ?? { n: 0, pax: 0, seats: 0, rev: 0, cost: 0, spill: 0, conn: 0 };
    s.n++; s.pax += f.pax.J + f.pax.Y; s.seats += f.seats.J + f.seats.Y; s.rev += f.revenue; s.cost += totalCost(f.cost); s.spill += f.spilled; s.conn += f.connectPax;
    byRoute.set(f.routeId, s);
  }
  for (const x of sim.fixedCostLog) { const dd = daily.get(x.day) ?? { rev: 0, cost: 0, fixed: 0 }; dd.fixed += x.lease + x.slots; daily.set(x.day, dd); }
  for (const x of sim.slotChangeLog) { const d0 = Math.floor(x.min / MIN_PER_DAY), dd = daily.get(d0) ?? { rev: 0, cost: 0, fixed: 0 }; dd.fixed += x.fee; daily.set(d0, dd); }
  const days = [...new Set([...daily.keys()])].filter((d) => d < day && d >= day - 60).sort((a, b) => a - b);
  return {
    now: sim.now, speed: sim.speed, cash: sim.cash,
    planes: [...sim.planes.values()].map((p) => ({ id: p.id, type: p.type.code, name: p.type.name, seats: p.seats, lease: p.type.leaseUsdPerMonth,
      routeId: [...sim.routes.values()].find((r) => r.planeId === p.id)?.id })),
    positions: sim.planePositions(),
    routes: [...sim.routes.values()].map((r) => ({ ...r, ref: referenceFareFor(r.o, r.d), rep: sim.reputation.get(r.id) ?? 1, km: Math.round(km(r.o, r.d)), stats: byRoute.get(r.id) ?? null })),
    slots: [...sim.slots].map(([iata, held]) => ({ iata, held, used: sim.slotUsage(iata), ...slotPricing(airports.get(iata)!.pop) })),
    daily: days.map((d) => ({ day: d, ...daily.get(d)! })),
  };
}

self.onmessage = (e: MessageEvent) => {
  const { id, cmd, args } = e.data;
  try { const result = commands[cmd](args ?? {}); post({ id, ok: true, result }); }
  catch (err) { post({ id, ok: false, error: (err as Error).message }); }
  post({ type: "state", state: snapshot() });
};

let last = performance.now(), lastPost = 0;
setInterval(() => {
  const t = performance.now(); sim.step(t - last); last = t;
  if (t - lastPost > 200) { lastPost = t; post({ type: "state", state: snapshot() }); }
}, 50);
export {};
