// 画面なしデモ: 羽田拠点の会社を30日間運航して損益を出す
import { regionAirDemandOneWay, latentRegionDemand, airShare, marketFreq, playerShare, unservedPairs } from "./demand";
import { airports, regions } from "./world";
import { Simulation, MIN_PER_DAY } from "./sim";
import { totalCost } from "./economics";

const fmt = (x: number) => Math.round(x).toLocaleString("en-US");
const reg = (a: string) => airports.get(a)!.region;

console.log("== 地域ペア需要(片方向・人/日) 参考実績は国交省 空港間旅客流動表2024(地域内の全空港合計) ÷1.38(区間→O&D換算) ==");
const refs: [string, string, number][] = [["HND", "CTS", 12746], ["HND", "FUK", 18158], ["HND", "OKA", 7405], ["HND", "ITM", 9105], ["ITM", "CTS", 3413], ["HND", "HIJ", 5897]];
for (const [o, d, actual] of refs) {
  const r1 = reg(o), r2 = reg(d);
  console.log(`${o}-${d} 地域${r1}-${r2}: 潜在${fmt(latentRegionDemand(regions.get(r1)!, regions.get(r2)!) / 2)} ×航空シェア${airShare(r1, r2).toFixed(2)} = ${fmt(regionAirDemandOneWay(r1, r2))} (実績≈${fmt(actual)})`);
}

const sim = new Simulation(50_000_000);
const narrow = { sections: [{ cls: "J" as const, rows: 2, pitchIn: 38 }, { cls: "Y" as const, rows: 27, pitchIn: 30 }] };
const wide = { sections: [{ cls: "J" as const, rows: 7, pitchIn: 60 }, { cls: "Y" as const, rows: 36, pitchIn: 32 }] };
sim.addPlane("JA01", "A20N", narrow, "HND");
sim.addPlane("JA02", "A20N", narrow, "HND");
sim.addPlane("JA03", "B789", wide, "HND");
sim.addPlane("JA05", "A20N", narrow, "HND");
sim.addPlane("JA04", "DH8D", { sections: [{ cls: "Y", rows: 19, pitchIn: 31 }] }, "ITM");
for (const [a, n] of [["HND", 40], ["CTS", 10], ["ITM", 20], ["OKA", 10], ["KOJ", 10], ["ICN", 10]] as const) sim.setSlots(a, n);
sim.addRoute({ id: "R1", o: "HND", d: "CTS", planeId: "JA01", roundTrips: 4, firstDepMin: 0 });
sim.addRoute({ id: "R2", o: "HND", d: "ITM", planeId: "JA02", roundTrips: 5, firstDepMin: 0 });
sim.addRoute({ id: "R3", o: "HND", d: "OKA", planeId: "JA03", roundTrips: 2, firstDepMin: 0 });
sim.addRoute({ id: "R5", o: "HND", d: "ICN", planeId: "JA05", roundTrips: 3, firstDepMin: 0 });
sim.addRoute({ id: "R4", o: "ITM", d: "KOJ", planeId: "JA04", roundTrips: 3, firstDepMin: 0 });
for (const p of sim.planes.values()) console.log(`${p.id} ${p.type.name}: J${p.seats.J} Y${p.seats.Y}`);

const t0 = Date.now();
sim.advanceTo(30 * MIN_PER_DAY);
console.log(`\n== 30日運航 (計算${Date.now() - t0}ms) ==`);
for (const r of sim.routes.values()) {
  const f = sim.log.filter((x) => x.routeId === r.id);
  const pax = f.reduce((s, x) => s + x.pax.J + x.pax.Y, 0), seats = f.reduce((s, x) => s + x.seats.J + x.seats.Y, 0);
  const rev = f.reduce((s, x) => s + x.revenue, 0), cost = f.reduce((s, x) => s + totalCost(x.cost), 0);
  const spill = f.reduce((s, x) => s + x.spilled, 0);
  const ao = airports.get(r.o)!, ad = airports.get(r.d)!;
  const conn = f.reduce((s, x) => s + x.connectPax, 0);
  console.log(`${r.id} ${r.o}-${r.d} 乗継客${fmt(conn)} 市場${marketFreq(ao, ad).toFixed(0)}便/日 自社${r.roundTrips}便 取り分${(100 * playerShare(ao, ad, r.roundTrips)).toFixed(1)}% 評判${sim.reputation.get(r.id)!.toFixed(2)} 便${f.length} 搭乗率${(100 * pax / seats).toFixed(0)}% 取りこぼし${fmt(spill)}人 運賃Y$${fmt(r.fares.Y)}(¥${fmt(r.fares.Y * 152)}) 収入$${fmt(rev)} 変動費$${fmt(cost)} 便利益$${fmt(rev - cost)}`);
}
const lease = sim.fixedCostLog.reduce((s, x) => s + x.lease, 0), slots = sim.fixedCostLog.reduce((s, x) => s + x.slots, 0);
const fees = sim.slotChangeLog.reduce((s, x) => s + x.fee, 0);
console.log(`リース料 $${fmt(lease)} / 発着枠固定費 $${fmt(slots)} / 枠変更手数料 $${fmt(fees)} / 期末現金 $${fmt(sim.cash)} (開始 $50,000,000)`);

const lastDay = sim.connectLog.filter((c) => c.day === 29).sort((a, b) => b.paxPerDay - a.paxPerDay).slice(0, 5);
console.log("\n乗継需要 上位(最終日, 人/日):", lastDay.map((c) => `${c.o}-${c.via}-${c.d} ${c.paxPerDay.toFixed(0)}`).join(" / "));
console.log("\n== 羽田発 実路線の無い需要 上位(片方向・人/日, 市場全体) ==");
for (const c of unservedPairs("HND", { onlyNoRealRoute: true, limit: 8 })) console.log(`${c.iata} ${c.name} (${c.country}) ${fmt(c.km)}km ${c.demandOneWay.toFixed(0)}`);
