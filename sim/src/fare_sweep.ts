// 運賃を変えたときの搭乗率と便利益(羽田-新千歳, A320neo 1日4往復, 120日)
import { Simulation, MIN_PER_DAY } from "./sim";
import { referenceFareFor } from "./demand";
import { totalCost } from "./economics";

const narrow = { sections: [{ cls: "J" as const, rows: 2, pitchIn: 38 }, { cls: "Y" as const, rows: 27, pitchIn: 30 }] };
for (const m of [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2]) {
  const s = new Simulation(1e8);
  s.addPlane("P", "A20N", narrow, "HND"); s.setSlots("HND", 10); s.setSlots("CTS", 10);
  s.addRoute({ id: "R", o: "HND", d: "CTS", planeId: "P", roundTrips: 4, firstDepMin: 0, fares: { Y: referenceFareFor("HND", "CTS") * m } });
  s.advanceTo(120 * MIN_PER_DAY);
  const pax = s.log.reduce((a, f) => a + f.pax.J + f.pax.Y, 0), seats = s.log.reduce((a, f) => a + f.seats.J + f.seats.Y, 0);
  const p = s.log.reduce((a, f) => a + f.revenue - totalCost(f.cost), 0);
  console.log(`運賃x${m}: 搭乗率${(100 * pax / seats).toFixed(0)}% 便利益$${Math.round(p).toLocaleString()}`);
}
