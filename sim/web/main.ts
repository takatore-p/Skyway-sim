// 画面: 地図(canvas)と操作パネル。シミュレーションは worker.ts で動く
import landJson from "../data/land.json" with { type: "json" };
import { AIRCRAFT, AISLE_IN, CLASSES, CLASS_NAME, SEAT_TYPES, cabinCostUsd, cabinLengthUsed, defaultCabin, inProduction, leaseMonthly, parseLayout,
  sectionProblems, sectionSeats, seatsOf, usedAge, valueAtAge, type CabinClass, type CabinSection, type SeatType } from "../src/aircraft";
import { REGISTRIES, regProblem, registryOf, suggestReg } from "../src/registry";
import { PRICES, isSlotTier, payloadLimitKg } from "../src/economics";
import { airports, greatCircleKm, type Airport } from "../src/world";
import { getStore, type SaveMeta } from "./storage";

type State = any;
let tab = "airport", selected: string | null = null, lastStatic = "";
const plan: { o: string | null } = { o: null };
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const fmt = (x: number, d = 0) => x.toLocaleString("ja-JP", { maximumFractionDigits: d, minimumFractionDigits: d });
const usd = (x: number) => (x < 0 ? "-$" : "$") + fmt(Math.abs(Math.round(x)));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const fareInputs = (pre: string, f: Record<string, number>) => `<div class="row fares">${CLASSES.map((c) => `<label>${c}<input id="${pre}${c}" type="number" min="1" value="${Math.round(f[c])}"></label>`).join("")}</div>`;
const readFares = (pre: string) => Object.fromEntries(CLASSES.map((c) => [c, +$<HTMLInputElement>(`#${pre}${c}`).value]));
const seatStr = (x: Record<string, number>) => CLASSES.filter((c) => x[c] > 0).map((c) => `${c}${x[c]}`).join(" ") || "0";
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`;

// ---- worker との通信 ----
const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
let reqId = 0; const pending = new Map<number, { ok: (v: any) => void; ng: (e: Error) => void }>();
let S: State | null = null;
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === "state") { S = m.state; onState(); return; }
  const p = pending.get(m.id); if (!p) return; pending.delete(m.id);
  m.ok ? p.ok(m.result) : p.ng(new Error(m.error));
};
function call<T = any>(cmd: string, args?: unknown): Promise<T> {
  const id = ++reqId; worker.postMessage({ id, cmd, args });
  return new Promise((ok, ng) => pending.set(id, { ok, ng }));
}
let toastTimer = 0;
function toast(msg: string) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => (t.hidden = true), 4000);
}
const run = (p: Promise<unknown>, ok?: string) => p.then(() => ok && toast(ok)).catch((e) => toast(e.message));

// ---- 上部バー ----
const SPEEDS: [string, number][] = [["⏸", 0], ["1分/秒", 60], ["10分/秒", 600], ["1時間/秒", 3600], ["6時間/秒", 21600], ["1日/秒", 86400]];
$("#speeds").innerHTML = SPEEDS.map(([l, v]) => `<button data-speed="${v}">${l}</button>`).join("");
$("#speeds").onclick = (e) => { const b = (e.target as HTMLElement).closest("button"); if (b) call("setSpeed", { speed: +b.dataset.speed! }); };
const START = Date.UTC(2026, 0, 1);
function renderTop() {
  if (!S) return;
  const day = Math.floor(S.now / 1440), date = new Date(START + day * 86400000);
  $("#clock").textContent = `${date.getUTCFullYear()}/${date.getUTCMonth() + 1}/${date.getUTCDate()} ${hhmm(S.now % 1440)} UTC`;
  $("#cash").innerHTML = `${esc(company)}　資金 <span class="${S.cash < 0 ? "bad" : ""}">${usd(S.cash)}</span>`;
  document.querySelectorAll<HTMLButtonElement>("#speeds button").forEach((b) => b.classList.toggle("on", +b.dataset.speed! === S.speed));
}

// ---- 地図(メルカトル) ----
const cv = $<HTMLCanvasElement>("#map"), ctx = cv.getContext("2d")!;
const R = Math.PI / 180, MAXLAT = 82;
const merc = (lat: number, lon: number): [number, number] => [lon * R, Math.log(Math.tan(Math.PI / 4 + (Math.max(-MAXLAT, Math.min(MAXLAT, lat)) * R) / 2))];
const view = { x: 138 * R, y: merc(36, 0)[1], s: 900 };  // 中心(メルカトル座標)と 1ラジアンあたりの画素数
const W = () => cv.clientWidth, H = () => cv.clientHeight;
const toPx = (mx: number, my: number, off = 0): [number, number] => [W() / 2 + (mx + off - view.x) * view.s, H() / 2 - (my - view.y) * view.s];
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const showAirport = (a: Airport) => a.type === "large_airport" || (a.type === "medium_airport" && view.s > 700) || view.s > 3000;
// 座標変換は一度だけ: 陸地は Path2D(メルカトル座標)にして描画時は変換行列だけ変える。空港・大圏航路も事前計算してキャッシュ
const apts = [...airports.values()].filter((a) => a.type !== "small_airport" && a.type !== "heliport").map((a) => Object.assign(a, { m: merc(a.lat, a.lon) }));
const land = new Path2D();
for (const poly of landJson.polys as number[][][]) poly.forEach(([lon, lat], i) => { const [x, y] = merc(lat, lon); i ? land.lineTo(x, y) : land.moveTo(x, y); }), land.closePath();
let dirty = true;

/** 大圏航路をメルカトル座標の点列(日付変更線で分割)にして返す。路線ごとにキャッシュ */
const gcCache = new Map<string, Path2D>();
function greatCirclePts(a: { lat: number; lon: number }, b: { lat: number; lon: number }, n = 48) {
  const p1 = [a.lat * R, a.lon * R], p2 = [b.lat * R, b.lon * R];
  const d = greatCircleKm(a, b) / 6371; const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n; if (d < 1e-6) { pts.push([a.lat, a.lon]); continue; }
    const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1[0]) * Math.cos(p1[1]) + B * Math.cos(p2[0]) * Math.cos(p2[1]);
    const y = A * Math.cos(p1[0]) * Math.sin(p1[1]) + B * Math.cos(p2[0]) * Math.sin(p2[1]);
    const z = A * Math.sin(p1[0]) + B * Math.sin(p2[0]);
    pts.push([Math.atan2(z, Math.hypot(x, y)) / R, Math.atan2(y, x) / R]);
  }
  return pts;
}
function gcPath(o: string, d: string) {
  const k = `${o}>${d}`; let p = gcCache.get(k); if (p) return p;
  p = new Path2D(); let prev: number | null = null;
  for (const [lat, lon] of greatCirclePts(airports.get(o)!, airports.get(d)!)) {
    const [x, y] = merc(lat, lon);
    if (prev === null || Math.abs(lon - prev) > 180) p.moveTo(x, y); else p.lineTo(x, y);
    prev = lon;
  }
  gcCache.set(k, p); return p;
}
/** 世界のコピー(経度±360°)のうち画面に入るもの */
const visibleOffs = () => [-2 * Math.PI, 0, 2 * Math.PI].filter((off) => toPx(Math.PI, 0, off)[0] > 0 && toPx(-Math.PI, 0, off)[0] < W());

function draw() {
  dirty = false;
  const dpr = devicePixelRatio || 1, w = W(), h = H();
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  const C = { land: css("--land"), landline: css("--landline"), route: css("--route"), muted: css("--muted"), accent: css("--accent"), ink: css("--ink") };
  const offs = visibleOffs();
  /** メルカトル座標をそのまま描くための変換 */
  const geo = (off: number) => ctx.setTransform(dpr * view.s, 0, 0, -dpr * view.s, dpr * (w / 2 + (off - view.x) * view.s), dpr * (h / 2 + view.y * view.s));
  ctx.fillStyle = C.land; ctx.strokeStyle = C.landline;
  for (const off of offs) { geo(off); ctx.lineWidth = 0.6 / view.s; ctx.fill(land); ctx.stroke(land); }
  // 自社路線・計画中の路線
  for (const off of offs) {
    geo(off); ctx.strokeStyle = C.route; ctx.lineWidth = 2 / view.s;
    for (const r of S?.routes ?? []) ctx.stroke(gcPath(r.o, r.d));
    if (plan.o && selected && selected !== plan.o) { ctx.setLineDash([6 / view.s, 4 / view.s]); ctx.strokeStyle = C.muted; ctx.stroke(gcPath(plan.o, selected)); ctx.setLineDash([]); }
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // 空港
  const mine = new Set<string>((S?.slots ?? []).map((s: any) => s.iata));
  ctx.font = "11px system-ui";
  for (const off of offs) for (const a of apts) {
    const m = mine.has(a.iata);
    if (!m && !showAirport(a) && a.iata !== selected) continue;
    const [x, y] = toPx(a.m[0], a.m[1], off);
    if (x < -10 || y < -10 || x > w + 10 || y > h + 10) continue;
    const r = Math.max(1.5, Math.min(6, Math.log10(Math.max(a.access, 1e4)) - 3.2)) * (view.s > 2000 ? 1.3 : 1);
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = a.iata === selected ? "#e8590c" : m ? C.accent : C.muted; ctx.fill();
    if (view.s > 1400 || m || a.iata === selected) { ctx.fillStyle = C.ink; ctx.fillText(a.iata, x + r + 2, y + 4); }
  }
  // 飛行中の機材
  ctx.fillStyle = "#e8590c";
  for (const p of S?.positions ?? []) {
    if (!p.from) continue;
    const g = greatCirclePts(airports.get(p.from)!, airports.get(p.to)!, 64), i = Math.min(63, Math.floor(p.progress * 64));
    const [lat, lon] = g[i], [la2, lo2] = g[i + 1];
    for (const off of offs) {
      const [x, y] = toPx(...merc(lat, lon), off), [x2, y2] = toPx(...merc(la2, lo2), off);
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(y2 - y, x2 - x));
      ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, -4); ctx.lineTo(-3, 0); ctx.lineTo(-5, 4); ctx.closePath(); ctx.fill(); ctx.restore();
    }
  }
}
new ResizeObserver(() => (dirty = true)).observe(cv);

let drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
cv.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; cv.setPointerCapture(e.pointerId); };
cv.onpointermove = (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.hypot(dx, dy) > 4) drag.moved = true;
  view.x = drag.vx - dx / view.s; view.y = Math.max(-2.6, Math.min(2.6, drag.vy + dy / view.s));
  if (view.x > Math.PI) view.x -= 2 * Math.PI; if (view.x < -Math.PI) view.x += 2 * Math.PI; dirty = true;
};
cv.onpointerup = (e) => { if (drag && !drag.moved) pick(e); drag = null; };
cv.onwheel = (e) => {
  e.preventDefault(); const rect = cv.getBoundingClientRect(), px = e.clientX - rect.left - W() / 2, py = e.clientY - rect.top - H() / 2;
  const k = Math.exp(-e.deltaY * 0.0015), ns = Math.max(W() / (2 * Math.PI), Math.min(40000, view.s * k));
  view.x += px / view.s - px / ns; view.y -= py / view.s - py / ns; view.s = ns; dirty = true;
};
function pick(e: PointerEvent) {
  const rect = cv.getBoundingClientRect(), mx = e.clientX - rect.left, my = e.clientY - rect.top;
  let best: Airport | null = null, bd = 12;
  for (const off of [-2 * Math.PI, 0, 2 * Math.PI]) for (const a of apts) {
    if (!showAirport(a) && !(S?.slots ?? []).some((s: any) => s.iata === a.iata)) continue;
    const [x, y] = toPx(a.m[0], a.m[1], off), d = Math.hypot(x - mx, y - my);
    if (d < bd) { bd = d; best = a; }
  }
  if (best) select(best.iata);
}

// ---- パネル ----
const TABS: [string, string][] = [["airport", "空港・路線"], ["routes", "路線"], ["fleet", "機材"], ["finance", "財務"], ["save", "セーブ"]];
$("#tabs").innerHTML = TABS.map(([k, l]) => `<button data-tab="${k}">${l}</button>`).join("");
$("#tabs").onclick = (e) => { const b = (e.target as HTMLElement).closest("button"); if (b) { tab = b.dataset.tab!; renderPanel(true); } };
function select(iata: string) { selected = iata; tab = "airport"; dirty = true; renderPanel(true); }
function hint() {
  $("#hint").textContent = plan.o ? `${plan.o} 発の路線: 行き先の空港をクリック（Escで中止）` : "空港をクリックで選択 / ドラッグで移動 / ホイールで拡大";
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && plan.o) { plan.o = null; hint(); dirty = true; renderPanel(true); } });

const nextTier = (need: number) => { let n = 10; while (n < need || !isSlotTier(n)) n += n < 60 ? 10 : n < 100 ? 20 : 50; return n; };
const tierOptions = (cur: number) => { const o: number[] = [0]; for (let n = 10; n <= Math.max(500, cur); n += n < 60 ? 10 : n < 100 ? 20 : 50) if (isSlotTier(n)) o.push(n); return o; };

/** force=false のときは入力中のフォームを壊さないよう、表だけ更新する */
function renderPanel(force = false) {
  if (!S) return;
  const key = `${tab}|${selected}|${plan.o}|${S.planes.length}|${S.routes.length}|${acq.reconf}`;
  if (!force && key === lastStatic) { renderLive(); return; }
  lastStatic = key;
  document.querySelectorAll<HTMLButtonElement>("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  const P = $("#panel");
  if (tab === "airport") P.innerHTML = airportPanel();
  if (tab === "routes") P.innerHTML = `<h3>路線（直近7日の平均）</h3><div id="live"></div><p class="muted">運賃・往復数の変更は行をクリック。運賃は即時、往復数は翌日から反映。</p><div id="edit"></div>`;
  if (tab === "fleet") P.innerHTML = fleetPanel();
  if (tab === "finance") P.innerHTML = `<div id="live"></div>`;
  if (tab === "save") { P.innerHTML = `<div id="savebox">読込中…</div>`; renderSaves(); }
  bindPanel(); renderLive(); hint();
}

function airportPanel() {
  const search = `<div class="row"><input id="q" placeholder="IATAコード・空港名で検索" style="flex:1"><button id="qgo">検索</button></div>`;
  if (!selected) return search + `<p class="muted">地図上の空港をクリックするか、検索してください。</p>`;
  const a = airports.get(selected)!;
  let h = search + `<h3>${esc(a.name)} (${a.iata}) <span class="muted">${a.country}</span></h3>
    <div class="muted">到達圏人口(50km) ${fmt(a.access / 1e4)}万人</div><div id="slotbox" class="card">発着枠 読込中…</div>`;
  if (!plan.o) h += `<div class="row"><button class="primary" id="startplan">ここから路線を開設</button></div>`;
  else if (plan.o === selected) h += `<p>行き先の空港を地図でクリックしてください。<button id="cancelplan">中止</button></p>`;
  else h += `<div class="card" id="planbox">見積り中…</div>`;
  return h;
}
async function loadSlotBox() {
  if (!selected) return;
  const iata = selected, s = await call("slotInfo", { iata }); if (iata !== selected || !$("#slotbox")) return;
  $("#slotbox").innerHTML = `<div>発着枠: 保有 <b>${s.held}</b> / 使用 ${s.used}（1日あたりの発着回数）</div>
    <div class="muted">固定費 ${usd(s.usdPerSlotDay)}/枠・日、変更手数料 ${usd(s.changeFeeUsd)}/回</div>
    <div class="row"><select id="tier">${tierOptions(s.held).map((n) => `<option ${n === s.held ? "selected" : ""}>${n}</option>`).join("")}</select>
    <button id="settier">枠数を変更</button></div>`;
  $("#settier").onclick = () => run(call("setSlots", { iata, n: +$<HTMLSelectElement>("#tier").value }).then(loadSlotBox), "発着枠を変更しました");
}
async function loadPlan() {
  const o = plan.o!, d = selected!, rt = +($<HTMLInputElement>("#rt")?.value ?? 1) || 1;
  const est = await call("estimate", { o, d, roundTrips: rt }); if (!$("#planbox") || selected !== d) return;
  const usable = est.planes.filter((p: any) => p.canFly && !p.assigned);
  const keep = { plane: $<HTMLSelectElement>("#plane")?.value, dep: $<HTMLInputElement>("#dep")?.value, fares: $("#pfY") ? readFares("pf") : est.refs };
  $("#planbox").innerHTML = `<b>${o} → ${d}</b> <span class="muted">${fmt(est.km)}km</span>
    <div class="muted">市場全体の需要 ${fmt(est.market)}人/日(片道)・基準運賃Y ${usd(est.ref)}</div>
    <div class="row"><label>機材</label><select id="plane">${usable.map((p: any) => `<option value="${p.id}" data-max="${p.maxRoundTrips}">${p.id} ${p.type} ${p.seats}席・最大${p.maxRoundTrips}往復・${p.blockMin}分</option>`).join("") || "<option value=''>使える空き機材なし(機材タブで取得)</option>"}</select></div>
    <div class="row"><label>1日の往復数</label><input id="rt" type="number" min="1" value="${rt}"> <label style="min-width:0">初便(UTC)</label><input id="dep" type="time" value="${keep.dep ?? "00:00"}"></div>
    <div class="muted">片道運賃(USD)。基準 ${CLASSES.map((c) => `${c} ${usd(est.refs[c])}`).join("・")}。機材に無いクラスの運賃は使われません</div>${fareInputs("pf", keep.fares)}
    <div class="muted">この往復数での自社の取り分 ${fmt(est.share * 100, 1)}% → 基準運賃なら約 ${fmt(est.paxPerDay)}人/日(片道)</div>
    <div class="row"><label></label><label style="min-width:0"><input type="checkbox" id="autoslot" checked> 不足する発着枠を自動で確保</label></div>
    <div class="row"><button class="primary" id="open" ${usable.length ? "" : "disabled"}>開設（翌日から運航）</button><button id="cancelplan">中止</button></div>`;
  if (keep.plane && usable.some((p: any) => p.id === keep.plane)) $<HTMLSelectElement>("#plane").value = keep.plane;
  $("#rt").onchange = () => loadPlan();
  $("#cancelplan").onclick = cancelPlan;
  $("#open").onclick = async () => {
    const roundTrips = +$<HTMLInputElement>("#rt").value, [hh, mm] = $<HTMLInputElement>("#dep").value.split(":").map(Number);
    try {
      if ($<HTMLInputElement>("#autoslot").checked) for (const x of [o, d]) {
        const s = await call("slotInfo", { iata: x }), need = s.used + 2 * roundTrips;
        if (need > s.held) await call("setSlots", { iata: x, n: nextTier(need) });
      }
      await call("addRoute", { o, d, planeId: $<HTMLSelectElement>("#plane").value, roundTrips, firstDepMin: hh * 60 + mm, fares: readFares("pf") });
      toast(`${o}-${d} を開設しました`); plan.o = null; tab = "routes"; dirty = true; renderPanel(true);
    } catch (e) { toast((e as Error).message); }
  };
}
/** 確認ダイアログの代わり: 1回目で文言を変え、3秒以内にもう一度押すと実行 */
function twoStep(b: HTMLButtonElement, label: string, act: () => void) {
  const orig = b.textContent;
  b.onclick = () => {
    if (b.dataset.armed) { delete b.dataset.armed; b.textContent = orig; act(); return; }
    b.dataset.armed = "1"; b.textContent = label; b.classList.add("warn");
    setTimeout(() => { delete b.dataset.armed; b.textContent = orig; b.classList.remove("warn"); }, 3000);
  };
}
function cancelPlan() { plan.o = null; dirty = true; renderPanel(true); }

// ---- 機材: 取得(購入/リース)と座席構成の編集 ----
const acq = { type: "A20N", used: false, own: "lease" as "own" | "lease", country: "JP", reg: "", base: "HND", sections: defaultCabin(AIRCRAFT.A20N, "CY").sections, reconf: null as string | null };
/** 標準構成の満席で飛べる最大距離(100km刻み) */
const rangeKm = (t: typeof AIRCRAFT[string]) => { const pax = CLASSES.reduce((a, c) => a + seatsOf(t, defaultCabin(t, "CY"))[c], 0) * PRICES.paxKg; let k = 0; while (k < 20000 && payloadLimitKg(t, k + 100) >= pax) k += 100; return k; };
const SEAT_SHORT: Record<SeatType, string> = { slim: "スリム", standard: "標準", recliner: "リクライナー", angled: "斜めフラット", flatbed: "フルフラット", suite: "個室" };
const typeOf = () => AIRCRAFT[acq.type];
const acqAge = () => (acq.used || !inProduction(typeOf()) ? usedAge(typeOf()) : 0);
function fleetPanel() {
  const types = Object.values(AIRCRAFT), t = typeOf();
  if (!acq.reg || regProblem(acq.country, acq.reg)) acq.reg = suggestReg(acq.country, new Set(S.planes.map((p: any) => p.id)));
  const head = acq.reconf ? `<h3>座席改修: ${esc(acq.reconf)} (${esc(t.name)})</h3>` : `<h3>機材を取得</h3>
    <div class="row"><label>機種</label><select id="ptype">${types.map((x) => `<option value="${x.code}" ${x.code === acq.type ? "selected" : ""}>${esc(x.name)}${inProduction(x) ? "" : "（生産終了・中古のみ）"}</option>`).join("")}</select></div>
    <div class="muted">${t.years[0]}年就航・航続(満席時)約${fmt(rangeKm(t))}km・客室 幅${t.cabinWidthIn}in×長さ${t.cabinLengthIn}in・非常口制限${t.exitLimit}席</div>
    <div class="row"><label>新造/中古</label><select id="pused" ${inProduction(t) ? "" : "disabled"}><option value="0" ${!acq.used && inProduction(t) ? "selected" : ""}>新造</option><option value="1" ${acq.used || !inProduction(t) ? "selected" : ""}>中古（機齢${usedAge(t)}年）</option></select>
      <select id="pown"><option value="lease" ${acq.own === "lease" ? "selected" : ""}>リース</option><option value="own" ${acq.own === "own" ? "selected" : ""}>購入</option></select></div>
    <div class="row"><label>登録国</label><select id="pcountry">${REGISTRIES.map((r) => `<option value="${r.country}" ${r.country === acq.country ? "selected" : ""}>${esc(r.name)} (${esc(r.prefix)})</option>`).join("")}</select></div>
    <div class="row"><label>登録記号</label><input id="preg" value="${esc(acq.reg)}" size="10"> <span class="muted" id="regmsg"></span></div>
    <div class="row"><label>配置空港</label><input id="pbase" value="${esc(selected ?? acq.base)}" size="5"></div>`;
  return `${head}<h4>座席構成</h4><div class="row"><label>標準構成</label><select id="preset"><option value="">選ぶと置き換え…</option><option value="Y">全席エコノミー</option><option value="CY">ビジネス＋エコノミー</option><option value="CWY">ビジネス＋プレエコ＋エコノミー</option><option value="FCWY">4クラス</option></select></div>
    <div class="scroll"><table class="cab" id="cabtab"></table></div><div class="row"><button id="addsec">＋区画を追加</button></div>
    <div id="cabsum" class="card"></div>
    <div class="row">${acq.reconf ? `<button class="primary" id="doreconf">改修する</button><button id="cancelreconf">やめる</button>` : `<button class="primary" id="doacq">取得</button>`}</div>
    <h3>保有機材</h3><div id="live"></div>`;
}
function renderCabTable() {
  const tb = $("#cabtab"); if (!tb) return;
  tb.innerHTML = `<tr><th>クラス</th><th>座席</th><th>並び</th><th>幅in</th><th>ピッチin</th><th>列</th><th>席</th><th></th></tr>` + acq.sections.map((x, i) => `<tr data-i="${i}">
    <td><select data-k="cls">${CLASSES.map((c) => `<option value="${c}" ${c === x.cls ? "selected" : ""}>${c}</option>`).join("")}</select></td>
    <td><select data-k="seat">${(Object.keys(SEAT_TYPES) as SeatType[]).map((k) => `<option value="${k}" ${k === x.seat ? "selected" : ""}>${SEAT_SHORT[k]}</option>`).join("")}</select></td>
    <td><input data-k="layout" value="${esc(x.layout)}" size="6"></td><td><input data-k="widthIn" type="number" step="0.5" value="${x.widthIn}"></td>
    <td><input data-k="pitchIn" type="number" value="${x.pitchIn}"></td><td><input data-k="rows" type="number" min="1" value="${x.rows}"></td>
    <td class="n" data-seats>${sectionSeats(x)}</td><td><button data-del="${i}" title="削除">×</button></td></tr><tr class="prob"><td colspan="8" data-prob="${i}"></td></tr>`).join("");
  tb.querySelectorAll<HTMLElement>("[data-k]").forEach((el) => (el.oninput = () => {
    const i = +el.closest("tr")!.dataset.i!, k = el.dataset.k as keyof CabinSection, v = (el as HTMLInputElement).value;
    (acq.sections[i] as any)[k] = k === "widthIn" || k === "pitchIn" || k === "rows" ? +v : v;
    if (k === "seat") { const st = SEAT_TYPES[v as SeatType], sec = acq.sections[i]; sec.pitchIn = Math.max(st.pitch[0], Math.min(st.pitch[1], sec.pitchIn)); sec.widthIn = Math.max(st.width[0], Math.min(st.width[1], sec.widthIn)); renderCabTable(); }
    renderCabSummary();
  }));
  tb.querySelectorAll<HTMLButtonElement>("button[data-del]").forEach((b) => (b.onclick = () => { acq.sections.splice(+b.dataset.del!, 1); renderCabTable(); }));
  renderCabSummary();
}
const bar = (v: number, max: number) => `<span class="bar"><i style="width:${Math.min(100, (100 * v) / max)}%" class="${v > max ? "over" : ""}"></i></span>`;
function renderCabSummary() {
  const box = $("#cabsum"); if (!box) return;
  const t = typeOf(), cfg = { sections: acq.sections };
  acq.sections.forEach((x, i) => {
    const g = parseLayout(x.layout), used = g.reduce((a, n) => a + n, 0) * (x.widthIn + (SEAT_TYPES[x.seat]?.extra ?? 0)) + (g.length - 1) * AISLE_IN;
    const pr = sectionProblems(t, x), cell = document.querySelector(`[data-prob="${i}"]`), sc = document.querySelector(`tr[data-i="${i}"] [data-seats]`);
    if (sc) sc.textContent = String(sectionSeats(x) || 0);
    if (cell) cell.innerHTML = `<span class="muted">横幅 ${fmt(used, 1)}/${t.cabinWidthIn}in</span> ${bar(used, t.cabinWidthIn)} ${pr.length ? `<span class="bad">${esc(pr.join("、"))}</span>` : ""}`;
  });
  const seats: Record<CabinClass, number> = { F: 0, C: 0, W: 0, Y: 0 }; acq.sections.forEach((x) => (seats[x.cls] += sectionSeats(x) || 0));
  const total = CLASSES.reduce((a, c) => a + seats[c], 0), len = cabinLengthUsed(cfg);
  let err = ""; try { seatsOf(t, cfg); } catch (e) { err = (e as Error).message; }
  const cost = cabinCostUsd(cfg), age = acq.reconf ? null : acqAge();
  box.innerHTML = `<div><b>${CLASSES.filter((c) => seats[c]).map((c) => `${CLASS_NAME[c]} ${seats[c]}`).join(" / ") || "座席なし"}</b>（計${total}席・非常口制限${t.exitLimit}）</div>
    <div>客室長 ${fmt(len)}/${t.cabinLengthIn}in ${bar(len, t.cabinLengthIn)}</div>
    <div>客室装備費 ${usd(cost)}${age === null ? "" : acq.own === "own" ? `・機体価格 ${usd(valueAtAge(t, age))}・支払計 <b>${usd(cost + valueAtAge(t, age))}</b>` : `・リース料 <b>${usd(leaseMonthly(t, age))}/月</b>（機齢${age}年）・初期費用 ${usd(cost)}`}</div>
    ${err ? `<div class="bad">${esc(err)}</div>` : `<div class="good">この構成で成立します</div>`}`;
  const go = $<HTMLButtonElement>(acq.reconf ? "#doreconf" : "#doacq"); if (go) go.disabled = !!err;
}
function bindFleet() {
  if (!$("#cabtab")) return;
  renderCabTable();
  const rerender = () => renderPanel(true);
  const pt = $<HTMLSelectElement>("#ptype");
  if (pt) pt.onchange = () => { acq.type = pt.value; acq.used = !inProduction(typeOf()); acq.sections = defaultCabin(typeOf(), typeOf().cabinWidthIn >= 170 ? "CWY" : "CY").sections; rerender(); };
  const pu = $<HTMLSelectElement>("#pused"); if (pu) pu.onchange = () => { acq.used = pu.value === "1"; renderCabSummary(); };
  const po = $<HTMLSelectElement>("#pown"); if (po) po.onchange = () => { acq.own = po.value as "own" | "lease"; renderCabSummary(); };
  const pc = $<HTMLSelectElement>("#pcountry"); if (pc) pc.onchange = () => { acq.country = pc.value; acq.reg = ""; rerender(); };
  const pr = $<HTMLInputElement>("#preg");
  if (pr) { const chk = () => { acq.reg = pr.value.trim().toUpperCase(); const m = regProblem(acq.country, acq.reg) ?? (S.planes.some((p: any) => p.id === acq.reg) ? "使用中" : null); $("#regmsg").innerHTML = m ? `<span class="bad">${esc(m)}</span>` : `<span class="good">OK</span>`; }; pr.oninput = chk; chk(); }
  const pb = $<HTMLInputElement>("#pbase"); if (pb) pb.onchange = () => (acq.base = pb.value.trim().toUpperCase());
  $<HTMLSelectElement>("#preset").onchange = (e) => { const k = (e.target as HTMLSelectElement).value as any; if (k) { acq.sections = defaultCabin(typeOf(), k).sections; renderCabTable(); } };
  $("#addsec").onclick = () => { const last = acq.sections[acq.sections.length - 1]; acq.sections.push(last ? { ...last, rows: 1 } : { cls: "Y", seat: "standard", layout: typeOf().cabinWidthIn >= 132 ? "3-3" : "2-2", widthIn: 17.5, pitchIn: 31, rows: 10 }); renderCabTable(); };
  const da = $("#doacq");
  if (da) da.onclick = () => {
    const base = $<HTMLInputElement>("#pbase").value.trim().toUpperCase(); if (!airports.has(base)) return toast(`空港 ${base} が見つかりません`);
    acq.base = base;
    run(call("acquire", { reg: acq.reg, country: acq.country, type: acq.type, cabin: { sections: acq.sections.map((x) => ({ ...x })) }, base, ownership: acq.own, used: acq.used })
      .then(() => { acq.reg = ""; }), `${acq.reg} を${acq.own === "own" ? "購入" : "リース"}しました`);
  };
  const dr = $("#doreconf");
  if (dr) dr.onclick = () => run(call("reconfigure", { id: acq.reconf, cabin: { sections: acq.sections.map((x) => ({ ...x })) } }).then(() => { acq.reconf = null; rerender(); }), "座席を改修しました");
  const cr = $("#cancelreconf"); if (cr) cr.onclick = () => { acq.reconf = null; acq.sections = defaultCabin(typeOf(), "CY").sections; rerender(); };
}

function bindPanel() {
  const q = $<HTMLInputElement>("#q");
  if (q) {
    const go = () => {
      const s = q.value.trim().toUpperCase(); if (!s) return;
      const a = airports.get(s) ?? apts.find((x) => x.name.toUpperCase().includes(s));
      if (!a) return toast("見つかりません");
      const [mx, my] = merc(a.lat, a.lon); view.x = mx; view.y = my; view.s = Math.max(view.s, 1500); select(a.iata);
    };
    $("#qgo").onclick = go; q.onkeydown = (e) => e.key === "Enter" && go();
  }
  if ($("#slotbox")) loadSlotBox();
  if ($("#planbox")) loadPlan();
  const sp = $("#startplan"); if (sp) sp.onclick = () => { plan.o = selected; renderPanel(true); };
  const cp = $("#cancelplan"); if (cp) cp.onclick = cancelPlan;
  bindFleet();
}

/** 状態の更新ごとに描き直す部分(表・数値) */
function renderLive() {
  const L = $("#live"); if (!L || !S) return;
  if (tab === "routes") {
    if (!S.routes.length) { L.innerHTML = `<p class="muted">路線はまだありません。空港タブから開設できます。</p>`; return; }
    L.innerHTML = `<table><tr><th>路線</th><th>往復</th><th>搭乗率</th><th>旅客/日</th><th>損益/日</th><th>評判</th></tr>${S.routes.map((r: any) => {
      const s = r.stats, days = 7;
      return `<tr data-route="${r.id}" style="cursor:pointer"><td>${r.o}-${r.d}<div class="muted">${esc(r.planeId)} ${hhmm(r.firstDepMin)}発</div></td><td>${r.roundTrips}</td>
        <td>${s ? fmt((100 * s.pax) / s.seats) + "%" : "—"}</td><td>${s ? fmt(s.pax / days) : "—"}</td>
        <td class="${s && s.rev - s.cost < 0 ? "bad" : "good"}">${s ? usd((s.rev - s.cost) / days) : "—"}</td><td>${fmt(r.rep, 2)}</td></tr>`;
    }).join("")}</table><p class="muted">損益は運航費のみ（リース料・発着枠の固定費は財務タブ）。</p>`;
    L.querySelectorAll<HTMLElement>("tr[data-route]").forEach((tr) => (tr.onclick = () => editRoute(tr.dataset.route!)));
  }
  if (tab === "fleet") {
    L.innerHTML = S.planes.length ? `<div class="scroll"><table><tr><th>機体</th><th>座席</th><th>機齢</th><th>契約</th><th>路線</th><th></th></tr>${S.planes.map((p: any) => {
      const r = S.routes.find((x: any) => x.id === p.routeId), reg = registryOf(p.country);
      return `<tr><td><b>${esc(p.id)}</b> ${esc(p.type)}<div class="muted">${reg ? esc(reg.name) : "—"}</div></td><td>${seatStr(p.seats)}</td><td>${fmt(p.age, 1)}年</td>
        <td>${p.ownership === "own" ? `保有<div class="muted">時価${usd(p.value)}</div>` : `リース<div class="muted">${usd(p.lease)}/月</div>`}</td><td>${r ? `${r.o}-${r.d}` : "未割当"}</td>
        <td>${r ? "" : `<button data-cfg="${esc(p.id)}">改修</button><button data-ret="${esc(p.id)}">${p.ownership === "own" ? `売却 +${usd(p.disposal)}` : `返却 ${usd(p.disposal)}`}</button>`}</td></tr>`;
    }).join("")}</table></div>` : `<p class="muted">機材がありません。</p>`;
    L.querySelectorAll<HTMLButtonElement>("button[data-ret]").forEach((b) => twoStep(b, "もう一度押すと確定", () => run(call("removePlane", { id: b.dataset.ret }), "手放しました")));
    L.querySelectorAll<HTMLButtonElement>("button[data-cfg]").forEach((b) => (b.onclick = () => {
      const p = S.planes.find((x: any) => x.id === b.dataset.cfg); if (!p) return;
      acq.reconf = p.id; acq.type = p.type; acq.sections = p.cabin.sections.map((x: CabinSection) => ({ ...x })); renderPanel(true);
    }));
  }
  if (tab === "finance") {
    const last = S.daily.slice(-7), sum = (k: string) => last.reduce((a: number, d: any) => a + d[k], 0), n = Math.max(1, last.length);
    const slotsCost = S.slots.reduce((a: number, s: any) => a + s.held * s.usdPerSlotDay, 0);
    L.innerHTML = `<h3>直近${last.length}日の平均（1日あたり）</h3><table>
      <tr><td>運航収入</td><td>${usd(sum("rev") / n)}</td></tr><tr><td>運航費</td><td>${usd(-sum("cost") / n)}</td></tr>
      <tr><td>固定費（リース・発着枠・枠変更手数料）</td><td>${usd(-sum("fixed") / n)}</td></tr>
      <tr><td><b>損益</b></td><td><b>${usd((sum("rev") - sum("cost") - sum("fixed")) / n)}</b></td></tr></table>
      <h3>日次損益（直近60日）</h3><canvas class="chart" id="chart"></canvas>
      <h3>発着枠</h3>${S.slots.length ? `<table><tr><th>空港</th><th>保有</th><th>使用</th><th>固定費/日</th></tr>${S.slots.map((s: any) => `<tr><td>${s.iata}</td><td>${s.held}</td><td>${s.used}</td><td>${usd(s.held * s.usdPerSlotDay)}</td></tr>`).join("")}
      <tr><td>合計</td><td></td><td></td><td>${usd(slotsCost)}</td></tr></table>` : `<p class="muted">なし</p>`}`;
    drawChart($<HTMLCanvasElement>("#chart"), S.daily.map((d: any) => d.rev - d.cost - d.fixed));
  }
}
function drawChart(c: HTMLCanvasElement, v: number[]) {
  const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext("2d")!; g.scale(dpr, dpr);
  if (!v.length) { g.fillStyle = css("--muted"); g.fillText("データなし（1日経過後に表示）", 8, 20); return; }
  const sorted = v.map(Math.abs).sort((a, b) => a - b), m = Math.max(1, sorted[Math.floor(sorted.length * 0.9)] ?? 1) * 1.2, bw = w / Math.max(v.length, 20), y0 = h / 2;
  g.strokeStyle = css("--line"); g.beginPath(); g.moveTo(0, y0); g.lineTo(w, y0); g.stroke();
  v.forEach((x, i) => { g.fillStyle = x >= 0 ? css("--good") : css("--bad"); const bh = (Math.max(-m, Math.min(m, x)) / m) * (h / 2 - 4); /* 枠購入日などの外れ値は端で切る */ g.fillRect(i * bw + 1, y0 - Math.max(bh, 0), bw - 2, Math.abs(bh)); });
  g.fillStyle = css("--muted"); g.font = "11px system-ui"; g.fillText(usd(m), 4, 12); g.fillText(usd(-m), 4, h - 4);
}
function editRoute(id: string) {
  const r = S.routes.find((x: any) => x.id === id); if (!r) return;
  $("#edit").innerHTML = `<div class="card"><b>${r.o}-${r.d}</b> <span class="muted">${fmt(r.km)}km</span>
    <div class="muted">基準 ${CLASSES.map((c) => `${c} ${usd(r.refs[c])}`).join("・")}</div>${fareInputs("ef", r.fares)}
    <div class="row"><label>1日の往復数</label><input id="ert" type="number" min="1" value="${r.roundTrips}"></div>
    <div class="row"><button class="primary" id="esave">保存</button><button id="edel">廃止</button></div></div>`;
  $("#esave").onclick = () => {
    const patch: any = { fares: readFares("ef") };
    const rt = +$<HTMLInputElement>("#ert").value; if (rt !== r.roundTrips) patch.roundTrips = rt;
    run(call("updateRoute", { id, patch }), "保存しました");
  };
  twoStep($("#edel"), "もう一度押すと廃止", () => run(call("removeRoute", { id }).then(() => ($("#edit").innerHTML = "")), "廃止しました"));
}

// ---- アカウントとセーブ ----
let company = (() => { try { return localStorage.getItem("skyway:company") || "スカイウェイ航空"; } catch { return "スカイウェイ航空"; } })();
const SLOTS = ["save-1", "save-2", "save-3"];
const gameDate = (min: number) => { const d = new Date(START + Math.floor(min / 1440) * 86400000); return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
async function saveTo(slot: string) {
  const st = await getStore(), data = await call("save");
  await st.write(slot, { company, gameDay: Math.floor(data.now / 1440), cash: data.cash, savedAt: new Date().toISOString() }, { ...data, company });
}
async function renderSaves() {
  const st = await getStore(); let metas: SaveMeta[] = [];
  try { metas = await st.list(); } catch (e) { toast((e as Error).message); }
  const box = $("#savebox"); if (!box || tab !== "save") return;
  const by = new Map(metas.map((m) => [m.slot, m]));
  const who = st.kind === "cloud" ? `claude.ai アカウント${st.userName ? `「${esc(st.userName)}」` : ""}に保存（他の人からは見えません）` : "このブラウザに保存（claude.ai 上で開くとアカウントに保存されます）";
  const row = (slot: string, label: string, canSave: boolean) => {
    const m = by.get(slot);
    return `<div class="card"><div class="row" style="justify-content:space-between"><b>${label}</b>
      <span class="muted">${m ? `${new Date(m.savedAt).toLocaleString("ja-JP")}` : "空き"}</span></div>
      ${m ? `<div>${esc(m.company)}・${gameDate(m.gameDay * 1440)}・資金 ${usd(m.cash)}</div>` : ""}
      <div class="row">${canSave ? `<button data-save="${slot}">保存</button>` : ""}${m ? `<button data-load="${slot}">読み込む</button><button data-del="${slot}">削除</button>` : ""}</div></div>`;
  };
  box.innerHTML = `<h3>アカウント</h3><div class="muted">${who}</div>
    <div class="row"><label>会社名</label><input id="company" value="${esc(company)}" maxlength="30"></div>
    <h3>セーブデータ</h3>${SLOTS.map((s, i) => row(s, `スロット${i + 1}`, true)).join("")}${row("auto", "オートセーブ（3分ごと）", false)}
    <p class="muted">保存されるのは会社の状態（資金・機材・路線・発着枠・評判・日次収支）。路線別の直近7日の実績は読み込み後に再集計されます。</p>
    <h3>新しいゲーム</h3><div class="row"><button id="newgame">最初から始める</button></div>`;
  $<HTMLInputElement>("#company").onchange = (e) => { company = (e.target as HTMLInputElement).value.trim() || "スカイウェイ航空"; try { localStorage.setItem("skyway:company", company); } catch { /* 無視 */ } renderTop(); };
  box.querySelectorAll<HTMLButtonElement>("button[data-save]").forEach((b) => {
    const slot = b.dataset.save!, act = () => run(saveTo(slot).then(renderSaves), "保存しました");
    by.has(slot) ? twoStep(b, "もう一度押すと上書き", act) : (b.onclick = act);
  });
  box.querySelectorAll<HTMLButtonElement>("button[data-load]").forEach((b) => twoStep(b, "もう一度押すと読込（現在の進行は失われます）", async () => {
    const data: any = await st.read(b.dataset.load!); if (!data) return toast("データがありません");
    await run(call("load", { data }).then(() => { if (data.company) company = data.company; selected = null; plan.o = null; dirty = true; renderTop(); }), "読み込みました");
  }));
  box.querySelectorAll<HTMLButtonElement>("button[data-del]").forEach((b) => twoStep(b, "もう一度押すと削除", () => run(st.remove(b.dataset.del!).then(renderSaves), "削除しました")));
  twoStep($("#newgame"), "もう一度押すと最初から（未保存の進行は失われます）", () => run(call("newGame").then(() => { selected = null; plan.o = null; dirty = true; }), "新しいゲームを始めました"));
}
let lastAutoNow = -1;
setInterval(() => { if (S && S.now !== lastAutoNow && S.now > 0) { lastAutoNow = S.now; saveTo("auto").catch(() => {}); } }, 180000);

function onState() { renderTop(); renderPanel(); dirty = true; }
hint();
(function loop() { if (dirty) draw(); requestAnimationFrame(loop); })();
