import { AIRCRAFT, cabinCostUsd, defaultCabin } from "../src/aircraft";
import { describe, expect, it } from "vitest";
import { borderFactor, connectionFreq, hasRealRoute, marketFreq, unservedPairs } from "../src/demand";
import { MIN_PER_DAY, Simulation, reputationTarget } from "../src/sim";
import { referenceFareFor } from "../src/demand";
import { airports, regions } from "../src/world";

const narrow = defaultCabin(AIRCRAFT.A20N, "CY");
const A = (x: string) => airports.get(x)!;

describe("国際線・実路線", () => {
  it("国際線は国内より需要倍率が小さく、実績のある国ペアは補正倍率が掛かる", () => {
    const tyo = regions.get(A("HND").region)!, sel = regions.get(A("ICN").region)!, hkg = regions.get(A("HKG").region)!, lon = regions.get(A("LHR").region)!;
    expect(borderFactor(tyo, tyo, 500)).toBe(1);
    expect(borderFactor(tyo, sel, 1200)).toBeLessThan(0.5);
    expect(borderFactor(tyo, hkg, 2900)).toBeGreaterThan(borderFactor(tyo, lon, 2900) * 2);  // JP-HKは実績で上方補正、JP-GBは実績なし
  });
  it("実路線の無いペアは見えない競合が少ない", () => {
    expect(hasRealRoute("HND", "CTS")).toBe(true);
    const cands = unservedPairs("HND", { onlyNoRealRoute: true, limit: 5 });
    expect(cands.length).toBe(5);
    expect(cands.every((c) => !c.realRoute && c.demandOneWay > 0)).toBe(true);
  });
  it("迂回の大きい乗継は成立しない", () => {
    expect(connectionFreq("CTS", "HND", "FUK", 5, 5)).toBeGreaterThan(0);
    expect(connectionFreq("CTS", "FUK", "SDJ", 5, 5)).toBe(0);
  });
});

describe("乗継需要", () => {
  it("ハブ経由で乗継客が乗る", () => {
    const s = new Simulation(1e8);
    s.addPlane("P1", "A20N", narrow, "HND"); s.addPlane("P2", "A20N", narrow, "HND");
    for (const a of ["HND", "CTS", "FUK"]) s.setSlots(a, 20);
    s.addRoute({ id: "R1", o: "HND", d: "CTS", planeId: "P1", roundTrips: 4, firstDepMin: 0 });
    s.addRoute({ id: "R2", o: "HND", d: "FUK", planeId: "P2", roundTrips: 3, firstDepMin: 0 });
    s.advanceTo(2 * MIN_PER_DAY - 1);
    expect(s.connectLog.some((c) => c.via === "HND" && ((c.o === "CTS" && c.d === "FUK") || (c.o === "FUK" && c.d === "CTS")))).toBe(true);
    expect(s.log.reduce((x, f) => x + f.connectPax, 0)).toBeGreaterThan(0);
  });
});

describe("値下げ対策", () => {
  it("安売りは評判を下げる", () => expect(reputationTarget(0.6, 30)).toBeLessThan(reputationTarget(0.9, 30)));
  it("値下げを続けると見えない市場の運賃も下がる", () => {
    const s = new Simulation(1e8);
    s.addPlane("P", "A20N", narrow, "HND"); s.setSlots("HND", 10); s.setSlots("CTS", 10);
    s.addRoute({ id: "R", o: "HND", d: "CTS", planeId: "P", roundTrips: 3, firstDepMin: 0, fares: { Y: referenceFareFor("HND", "CTS") * 0.7 } });
    s.advanceTo(90 * MIN_PER_DAY);
    const m = s.marketFare.get("CTS-HND")!;
    expect(m).toBeLessThan(0.9); expect(m).toBeGreaterThanOrEqual(0.7);
  });
  it("実路線の無いペアでは見えない便数が小さい", () => {
    const [c] = unservedPairs("HND", { onlyNoRealRoute: true, limit: 1 });
    const dem = c.demandOneWay / 140;
    expect(marketFreq(A("HND"), A(c.iata))).toBeLessThan(Math.max(0.5, dem) + 1e-9);
  });
});

describe("UI用の操作", () => {
  it("路線の変更・廃止、機材の重複割当の禁止、現在位置", () => {
    const s = new Simulation(1e8);
    s.addPlane("P", "A20N", narrow, "HND"); s.setSlots("HND", 10); s.setSlots("CTS", 10);
    s.addRoute({ id: "R", o: "HND", d: "CTS", planeId: "P", roundTrips: 2, firstDepMin: 60 });
    expect(() => s.addRoute({ id: "R2", o: "HND", d: "CTS", planeId: "P", roundTrips: 1, firstDepMin: 0 })).toThrow(/割当済み/);
    expect(() => s.updateRoute("R", { roundTrips: 9 })).toThrow();
    expect(s.routes.get("R")!.roundTrips).toBe(2);
    s.updateRoute("R", { fares: { Y: 100 } }); expect(s.routes.get("R")!.fares.Y).toBe(100);
    s.advanceTo(90);  // 初便(60分発)の飛行中
    const pos = s.planePositions().find((p) => p.id === "P")!;
    expect(pos.from).toBe("HND"); expect(pos.progress).toBeGreaterThan(0);
    expect(() => s.removePlane("P")).toThrow(/割当中/);
    s.removeRoute("R"); s.removePlane("P"); expect(s.planes.size).toBe(0);
  });
  it("記録は keepDays 日分に間引かれる", () => {
    const s = new Simulation(1e8); s.keepDays = 3;
    s.addPlane("P", "A20N", narrow, "HND"); s.setSlots("HND", 10); s.setSlots("CTS", 10);
    s.addRoute({ id: "R", o: "HND", d: "CTS", planeId: "P", roundTrips: 2, firstDepMin: 0 });
    s.advanceTo(10 * MIN_PER_DAY);
    expect(Math.min(...s.log.map((f) => f.day))).toBeGreaterThanOrEqual(10 - 3);
  });
});

describe("セーブ・ロード", () => {
  it("途中で保存して復元しても、その後の結果が同じになる", () => {
    const mk = () => {
      const s = new Simulation(1e8);
      s.addPlane("P1", "A20N", narrow, "HND"); s.addPlane("P2", "A20N", narrow, "HND");
      for (const a of ["HND", "CTS", "FUK"]) s.setSlots(a, 20);
      s.addRoute({ id: "R1", o: "HND", d: "CTS", planeId: "P1", roundTrips: 4, firstDepMin: 0 });
      s.addRoute({ id: "R2", o: "HND", d: "FUK", planeId: "P2", roundTrips: 3, firstDepMin: 120 });
      return s;
    };
    const a = mk(); a.advanceTo(10.4 * MIN_PER_DAY);
    const b = Simulation.fromSave(JSON.parse(JSON.stringify(a.toSave())));
    a.advanceTo(20 * MIN_PER_DAY); b.advanceTo(20 * MIN_PER_DAY);
    expect(b.cash).toBeCloseTo(a.cash, 2);
    expect(b.reputation.get("R1")).toBeCloseTo(a.reputation.get("R1")!, 9);
    expect(JSON.stringify(a.toSave()).length).toBeLessThan(200_000);
  });
});

describe("機体の取得・売却", () => {
  const base = { country: "JP", type: "A20N", cabin: narrow, base: "HND" } as const;
  it("購入は機体価格+装備費、リースは装備費のみ。登録記号は書式と重複を検証", () => {
    const s = new Simulation(5e8);
    const own = s.acquire({ ...base, reg: "JA801A", ownership: "own" });
    expect(s.cash).toBeCloseTo(5e8 - own.priceUsd - cabinCostUsd(narrow), 0);
    const c = s.cash; const ls = s.acquire({ ...base, reg: "JA802A", ownership: "lease" });
    expect(s.cash).toBeCloseTo(c - cabinCostUsd(narrow), 0); expect(ls.leaseUsdPerMonth).toBeGreaterThan(0);
    expect(() => s.acquire({ ...base, reg: "JA801A", ownership: "lease" })).toThrow(/使用中/);
    expect(() => s.acquire({ ...base, reg: "N123AB", ownership: "lease" })).toThrow(/書式/);
    s.advanceTo(1); expect(s.fixedCostLog[0].lease).toBeCloseTo(ls.leaseUsdPerMonth / 30.4, 6);
  });
  it("生産終了機は中古のみ、売却は時価の95%、リース返却は3か月分の違約金", () => {
    const s = new Simulation(5e8);
    const old = s.acquire({ ...base, type: "MD82", cabin: defaultCabin(AIRCRAFT.MD82), reg: "JA8001", ownership: "own" });
    expect(old.ageAtAcq).toBeGreaterThan(20);
    const ls = s.acquire({ ...base, reg: "JA802A", ownership: "lease" });
    let c = s.cash; s.removePlane("JA8001"); expect(s.cash - c).toBeCloseTo(old.priceUsd * 0.95, 0);
    c = s.cash; s.removePlane("JA802A"); expect(c - s.cash).toBeCloseTo(ls.leaseUsdPerMonth * 3, 0);
  });
  it("座席改修は割当中は不可、装備費がかかる", () => {
    const s = new Simulation(5e8); s.acquire({ ...base, reg: "JA801A", ownership: "lease" });
    const cfg = defaultCabin(AIRCRAFT.A20N, "Y"), c = s.cash; s.reconfigure("JA801A", cfg);
    expect(c - s.cash).toBeCloseTo(cabinCostUsd(cfg), 0); expect(s.planes.get("JA801A")!.seats.C).toBe(0);
  });
  it("v1 セーブを読み込める", () => {
    const v1 = { v: 1, now: 100, cash: 1e7, nextDay: 1, planes: [{ id: "P1", type: "A20N", cabin: { sections: [{ cls: "J", rows: 2, pitchIn: 38 }, { cls: "Y", rows: 26, pitchIn: 30 }] }, location: "HND" }],
      routes: [{ id: "R", o: "HND", d: "CTS", planeId: "P1", roundTrips: 2, firstDepMin: 0, fares: { Y: 100, J: 300 }, startDay: 0 }], slots: [["HND", 10], ["CTS", 10]], reputation: [], marketFare: [], daily: [] };
    const s = Simulation.fromSave(v1);
    expect(s.planes.get("P1")!.seats.C).toBe(8); expect(s.routes.get("R")!.fares.C).toBe(300);
    s.advanceTo(3 * MIN_PER_DAY); expect(s.log.length).toBeGreaterThan(0);
  });
});
