import { describe, expect, it } from "vitest";
import { AIRCRAFT, seatsOf } from "../src/aircraft";
import { airportPairDemand, referenceFare } from "../src/demand";
import { payloadLimitKg, totalCost } from "../src/economics";
import { MIN_PER_DAY, Simulation } from "../src/sim";
import { airports, greatCircleKm } from "../src/world";

const narrow = { sections: [{ cls: "J" as const, rows: 2, pitchIn: 38 }, { cls: "Y" as const, rows: 27, pitchIn: 30 }] };
const km = (a: string, b: string) => greatCircleKm(airports.get(a)!, airports.get(b)!);

describe("座席構成", () => {
  it("ピッチと横列数から座席数を出す", () => expect(seatsOf(AIRCRAFT.A20N, narrow)).toEqual({ J: 8, Y: 162 }));
  it("客室長を超えると拒否", () => expect(() => seatsOf(AIRCRAFT.A20N, { sections: [{ cls: "Y", rows: 32, pitchIn: 30 }] })).toThrow(/客室長/));
  it("非常口制限を超えると拒否", () => expect(() => seatsOf(AIRCRAFT.A20N, { sections: [{ cls: "Y", rows: 33, pitchIn: 27 }] })).toThrow(/非常口/));
});

describe("重量・航続距離", () => {
  it("787-9は羽田-JFKを飛べ、E175は飛べない", () => {
    expect(payloadLimitKg(AIRCRAFT.B789, km("HND", "JFK"))).toBeGreaterThan(20000);
    expect(payloadLimitKg(AIRCRAFT.E175, km("HND", "JFK"))).toBe(-1);
  });
  it("遠いほど積める重量が減る", () =>
    expect(payloadLimitKg(AIRCRAFT.B789, 10000)).toBeLessThan(payloadLimitKg(AIRCRAFT.B789, 3000)));
});

describe("需要", () => {
  const ref = referenceFare(km("HND", "CTS"));
  it("運賃を上げると需要が減る", () => {
    const f = () => 0;
    expect(airportPairDemand("HND", "CTS", { Y: ref * 1.5, J: ref * 3 }, f).Y).toBeLessThan(airportPairDemand("HND", "CTS", { Y: ref, J: ref * 3 }, f).Y);
  });
  it("直行便を増やすとその空港ペアのシェアが上がる", () => {
    const d = (n: number) => airportPairDemand("HND", "CTS", { Y: ref, J: ref * 3 }, (o, x) => (o + x === "HNDCTS" ? n : 0)).Y;
    expect(d(10)).toBeGreaterThan(d(1));
  });
});

describe("シミュレーション", () => {
  const make = () => {
    const s = new Simulation(1e7);
    s.addPlane("P1", "A20N", narrow, "HND");
    s.addRoute({ id: "R", o: "HND", d: "CTS", planeId: "P1", roundTrips: 3, firstDepMin: 0 });
    return s;
  };
  it("1日に回り切れない便数は拒否", () => {
    const s = make(); expect(() => s.addRoute({ id: "X", o: "HND", d: "CTS", planeId: "P1", roundTrips: 7, firstDepMin: 0 })).toThrow(/回転不能/);
  });
  it("便は時刻順に処理され、現金は収支と一致する", () => {
    const s = make(); s.advanceTo(3 * MIN_PER_DAY - 1);
    expect(s.log.length).toBe(18);
    expect(s.log.every((f, i) => i === 0 || f.depMin >= s.log[i - 1].depMin)).toBe(true);
    const net = s.log.reduce((x, f) => x + f.revenue - totalCost(f.cost), 0) - s.fixedCostLog.reduce((x, l) => x + l.lease, 0);
    expect(s.cash).toBeCloseTo(1e7 + net, 3);
  });
  it("step() は speed に応じてゲーム時間を進める", () => {
    const s = make(); s.speed = 3600; s.step(1000); expect(s.now).toBeCloseTo(60);
  });
});
