import { describe, expect, it } from "vitest";
import { AIRCRAFT, CabinSection, defaultCabin, sectionProblems, seatsOf } from "../src/aircraft";
import { regProblem, suggestReg } from "../src/registry";
import { ASSUMED, airportPairDemand, pairDemand, referenceFares, marketFreq, playerShare, referenceFareFor } from "../src/demand";
import { isSlotTier, payloadLimitKg, slotPricing, totalCost } from "../src/economics";
import { MIN_PER_DAY, Simulation, reputationTarget } from "../src/sim";
import { airports, greatCircleKm } from "../src/world";

const narrow = defaultCabin(AIRCRAFT.A20N, "CY");
const km = (a: string, b: string) => greatCircleKm(airports.get(a)!, airports.get(b)!);

describe("座席構成", () => {
  const Y = (o: Partial<CabinSection>): CabinSection => ({ cls: "Y", seat: "standard", layout: "3-3", widthIn: 17.5, pitchIn: 30, rows: 20, ...o });
  it("並び・列数から座席数を出す", () => expect(seatsOf(AIRCRAFT.A20N, narrow)).toEqual({ F: 0, C: 8, W: 0, Y: 156 }));
  it("客室長を超えると拒否", () => expect(() => seatsOf(AIRCRAFT.A20N, { sections: [Y({ rows: 31 })] })).toThrow(/客室長/));
  it("非常口制限を超えると拒否", () => expect(() => seatsOf(AIRCRAFT.A20N, { sections: [Y({ seat: "slim", layout: "3-4", widthIn: 16, pitchIn: 28, rows: 32 })] })).toThrow(/非常口/));
  it("横幅・通路数・座席の種類の範囲を検証", () => {
    expect(sectionProblems(AIRCRAFT.A20N, Y({ layout: "3-3", widthIn: 19 }))).toEqual([]);
    expect(sectionProblems(AIRCRAFT.A20N, Y({ layout: "3-4", widthIn: 18 })).join()).toMatch(/横幅超過/);
    expect(sectionProblems(AIRCRAFT.A20N, Y({ layout: "2-2-2" })).join()).toMatch(/単通路/);
    expect(sectionProblems(AIRCRAFT.A20N, Y({ layout: "4" })).join()).toMatch(/通路が必要/);
    expect(sectionProblems(AIRCRAFT.A20N, Y({ pitchIn: 40 })).join()).toMatch(/ピッチ/);
  });
  it("全機種で標準構成が成立する", () => {
    for (const t of Object.values(AIRCRAFT)) for (const k of ["Y", "CY", "CWY", "FCWY"] as const) expect(() => seatsOf(t, defaultCabin(t, k))).not.toThrow();
  });
});

describe("登録記号", () => {
  it("国ごとの書式", () => {
    expect(regProblem("JP", "JA801A")).toBeNull();
    expect(regProblem("JP", "JA-801A")).toMatch(/書式/);
    expect(regProblem("US", "N123AB")).toBeNull();
    expect(regProblem("GB", "G-EUPA")).toBeNull();
    expect(regProblem("GB", "G-EUP")).toMatch(/書式/);
  });
  it("未使用の記号を提案", () => {
    const a = suggestReg("JP", new Set()), b = suggestReg("JP", new Set([a]));
    expect(regProblem("JP", a)).toBeNull(); expect(b).not.toBe(a); expect(regProblem("JP", b)).toBeNull();
  });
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
  const ref = referenceFareFor("HND", "CTS"), rf = referenceFares("HND", "CTS");
  it("運賃を上げると需要が減る", () => {
    const f = () => 4;
    expect(airportPairDemand("HND", "CTS", { ...rf, Y: ref * 1.5 }, f).Y).toBeLessThan(airportPairDemand("HND", "CTS", rf, f).Y);
  });
  it("直行便を増やすとその空港ペアのシェアが上がる", () => {
    const d = (n: number) => airportPairDemand("HND", "CTS", rf, (o, x) => (o + x === "HNDCTS" ? n : 0)).Y;
    expect(d(10)).toBeGreaterThan(d(1));
  });
  it("上位クラスが無いと下位クラスへ一部流れ、良い座席ほど需要が増える", () => {
    const all = pairDemand("HND", "JFK", referenceFares("HND", "JFK"), 1, 1, { F: 1, C: 1, W: 1, Y: 1 });
    const noF = pairDemand("HND", "JFK", referenceFares("HND", "JFK"), 1, 1, { F: 0, C: 1, W: 1, Y: 1 });
    expect(noF.F).toBe(0); expect(noF.C).toBeGreaterThan(all.C);
    const better = pairDemand("HND", "JFK", referenceFares("HND", "JFK"), 1, 1, { F: 1, C: 1.2, W: 1, Y: 1 });
    expect(better.C).toBeGreaterThan(all.C);
  });
});

describe("シミュレーション", () => {
  const make = () => {
    const s = new Simulation(1e7);
    s.addPlane("P1", "A20N", narrow, "HND");
    s.setSlots("HND", 10); s.setSlots("CTS", 10);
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
    const net = s.log.reduce((x, f) => x + f.revenue - totalCost(f.cost), 0) - s.fixedCostLog.reduce((x, l) => x + l.lease + l.slots, 0)
      - s.slotChangeLog.reduce((x, c) => x + c.fee, 0);
    expect(s.cash).toBeCloseTo(1e7 + net, 3);
  });
  it("step() は speed に応じてゲーム時間を進める", () => {
    const s = make(); s.speed = 3600; s.step(1000); expect(s.now).toBeCloseTo(60);
  });
});

describe("発着枠", () => {
  const make = () => { const s = new Simulation(1e7); s.addPlane("P1", "A20N", narrow, "HND"); return s; };
  it("選べる枠数は 10..60,80,100,以降50刻み", () => {
    expect([10, 60, 80, 100, 150, 300].every(isSlotTier)).toBe(true);
    expect([5, 70, 90, 120, 175].some(isSlotTier)).toBe(false);
  });
  it("枠が足りない路線は開設できない", () => {
    const s = make(); s.setSlots("HND", 10);
    expect(() => s.addRoute({ id: "R", o: "HND", d: "CTS", planeId: "P1", roundTrips: 3, firstDepMin: 0 })).toThrow(/CTS: 発着枠不足/);
  });
  it("変更1回ごとに手数料、使用中の枠は売却できない", () => {
    const s = make(); s.setSlots("HND", 20); s.setSlots("CTS", 20);
    expect(s.cash).toBe(1e7 - slotPricing(airports.get("HND")!.pop).changeFeeUsd - slotPricing(airports.get("CTS")!.pop).changeFeeUsd);
    s.addRoute({ id: "R", o: "HND", d: "CTS", planeId: "P1", roundTrips: 5, firstDepMin: 0 });
    expect(() => s.setSlots("HND", 0)).toThrow(/下回る/);
    const before = s.cash; s.setSlots("HND", 20); expect(s.cash).toBe(before);
  });
  it("保有枠には使っていなくても日割り固定費がかかる", () => {
    const s = make(); s.setSlots("HND", 50); s.advanceTo(1);
    expect(s.fixedCostLog[0].slots).toBe(50 * slotPricing(airports.get("HND")!.pop).usdPerSlotDay);
  });
});

describe("釣り合いの仕組み", () => {
  it("混雑空港ほど枠が高い", () => expect(slotPricing(30e6).usdPerSlotDay).toBeGreaterThan(slotPricing(1e6).usdPerSlotDay * 3));
  it("高すぎる運賃と狭いピッチは評判を下げ、広いピッチは上げる", () => {
    expect(reputationTarget(2.0, 30)).toBeLessThan(1);
    expect(reputationTarget(1.0, 28)).toBeLessThan(1);
    expect(reputationTarget(1.0, 33)).toBeGreaterThan(1);
  });
  it("高運賃を続けると評判と旅客が徐々に減る", () => {
    const s = new Simulation(1e8);
    s.addPlane("P1", "A20N", narrow, "HND"); s.setSlots("HND", 10); s.setSlots("CTS", 10);
    s.addRoute({ id: "R", o: "HND", d: "CTS", planeId: "P1", roundTrips: 3, firstDepMin: 0, fares: { Y: referenceFareFor("HND", "CTS") * 2.5 } });
    s.advanceTo(60 * MIN_PER_DAY);
    expect(s.reputation.get("R")!).toBeLessThan(0.6);
  });
});

describe("便数シェア", () => {
  const o = airports.get("HND")!, d = airports.get("CTS")!;
  it("便数が少ないと取り分は小さく、増便でS字に増え、上限比率で頭打ち", () => {
    expect(playerShare(o, d, 0)).toBe(0);
    expect(playerShare(o, d, 2)).toBeLessThan(2 / marketFreq(o, d));
    const F = marketFreq(o, d);
    expect(playerShare(o, d, 4)).toBeLessThan(4 / (4 + F));  // alpha>1: 少便数は便数比より不利
    expect(playerShare(o, d, 20)).toBeGreaterThan(playerShare(o, d, 10));
    expect(playerShare(o, d, 10000)).toBe(ASSUMED.capturableShare);
  });
});

describe("運賃水準", () => {
  it("日本の国内線は米国の約0.7倍、ANA実績(約22円/人キロ)に近い", () => {
    const yenPerKm = (referenceFareFor("HND", "CTS") * 152) / km("HND", "CTS");
    expect(yenPerKm).toBeGreaterThan(17); expect(yenPerKm).toBeLessThan(30);
  });
});
