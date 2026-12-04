// シミュレーション本体を別スレッドで回し、画面には定期的に状態の要約を送る
import { CLASSES, blockHours } from "../src/aircraft";
import { marketPairDemand, pairDemand, playerShare, referenceFareFor, referenceFares } from "../src/demand";
import { payloadLimitKg, slotPricing, totalCost } from "../src/economics";
import { MIN_PER_DAY, Simulation } from "../src/sim";
import { airports, greatCircleKm } from "../src/world";

const post = (m: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);
const START_CASH = 150_000_000;
let sim = newSim();
let seq = 1;
function newSim() { const s = new Simulation(START_CASH); s.keepDays = 8; s.speed = 0; return s; }

const sum = (x: Record<string, number>) => CLASSES.reduce((a, c) => a + x[c], 0);
const km = (o: string, d: string) => greatCircleKm(airports.get(o)!, airports.get(d)!);

const commands: Record<string, (a: any) => unknown> = {
  newGame: () => { sim = newSim(); seq = 1; },
  save: () => ({ ...sim.toSave(), seq }),
  load: ({ data }) => { const s = Simulation.fromSave(data); s.keepDays = 8; s.speed = 0; sim = s; seq = data.seq ?? 1000; },
  setSpeed: ({ speed }) => { sim.speed = speed; },
  acquire: (o) => sim.acquire(o).id,
  reconfigure: ({ id, cabin }) => sim.reconfigure(id, cabin),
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
      return { id: p.id, type: p.type.code, seats: sum(p.seats), canFly: payloadLimitKg(p.type, k) >= 0, maxRoundTrips: Math.floor(MIN_PER_DAY / cycle), assigned, blockMin: Math.round(blockHours(p.type, k) * 60) };
    });
    const rt = roundTrips ?? 1, refs = referenceFares(o, d), dm = pairDemand(o, d, refs, rt + sim.freq(o, d));
    return { km: Math.round(k), ref, refs, market, share: playerShare(A, D, rt + sim.freq(o, d)), paxPerDay: sum(dm), demand: dm, planes };
  },
  slotInfo: ({ iata }) => {
    const a = airports.get(iata)!;
    return { held: sim.slots.get(iata) ?? 0, used: sim.slotUsage(iata), ...slotPricing(a.pop) };
  },
};

function snapshot() {
  const day = Math.floor(sim.now / MIN_PER_DAY), from = day - 7;
  const byRoute = new Map<string, { n: number; pax: number; seats: number; rev: number; cost: number; spill: number; conn: number }>();
  const daily = sim.daily;
  for (const f of sim.log) {
    if (f.day < from || f.day >= day) continue;
    const s = byRoute.get(f.routeId) ?? { n: 0, pax: 0, seats: 0, rev: 0, cost: 0, spill: 0, conn: 0 };
    s.n++; s.pax += sum(f.pax); s.seats += sum(f.seats); s.rev += f.revenue; s.cost += totalCost(f.cost); s.spill += f.spilled; s.conn += f.connectPax;
    byRoute.set(f.routeId, s);
  }
  const days = [...new Set([...daily.keys()])].filter((d) => d < day && d >= day - 60).sort((a, b) => a - b);
  return {
    now: sim.now, speed: sim.speed, cash: sim.cash,
    planes: [...sim.planes.values()].map((p) => ({ id: p.id, country: p.country, type: p.type.code, name: p.type.name, seats: p.seats, cabin: p.cabin,
      ownership: p.ownership, lease: p.leaseUsdPerMonth, age: sim.ageOf(p), value: sim.valueOf(p), disposal: sim.disposalUsd(p),
      routeId: [...sim.routes.values()].find((r) => r.planeId === p.id)?.id })),
    positions: sim.planePositions(),
    routes: [...sim.routes.values()].map((r) => ({ ...r, ref: referenceFareFor(r.o, r.d), refs: referenceFares(r.o, r.d), rep: sim.reputation.get(r.id) ?? 1, km: Math.round(km(r.o, r.d)), stats: byRoute.get(r.id) ?? null })),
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
