// アカウントとセーブの保存先。claude.ai の Artifact 上ではログイン中のアカウントに紐づけてクラウド(db)に、
// それ以外(手元の npm run dev など)ではこのブラウザ(localStorage)に保存する
export interface SaveMeta { slot: string; company: string; gameDay: number; cash: number; savedAt: string }
interface Store { kind: "cloud" | "local"; userName: string; list(): Promise<SaveMeta[]>; read(slot: string): Promise<unknown | null>;
  write(slot: string, meta: Omit<SaveMeta, "slot">, data: unknown): Promise<void>; remove(slot: string): Promise<void> }

type Use = (name: string) => Promise<any>;
const claudeUse = (): Use | null => ((window as any).claude?.use ? (n: string) => (window as any).claude.use(n) : null);
const MAX_BYTES = 240 * 1024;  // db の1文書は 256KiB まで

function localStore(): Store {
  const key = (s: string) => `skyway:save:${s}`;
  const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
  return {
    kind: "local", userName: "",
    async list() {
      const out: SaveMeta[] = [];
      try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith("skyway:save:")) out.push(JSON.parse(localStorage.getItem(k)!).meta); } } catch { /* 使えない環境 */ }
      return out;
    },
    async read(slot) { const v = get(key(slot)); return v ? JSON.parse(v).data : null; },
    async write(slot, meta, data) {
      try { localStorage.setItem(key(slot), JSON.stringify({ meta: { ...meta, slot }, data })); }
      catch { throw new Error("このブラウザでは保存できません(プライベートモードなど)"); }
    },
    async remove(slot) { try { localStorage.removeItem(key(slot)); } catch { /* 無視 */ } },
  };
}

/** claude.ai 上ならアカウント(=閲覧者)ごとの非公開領域 data/users/<id>/ に保存 */
async function cloudStore(): Promise<Store | null> {
  const use = claudeUse(); if (!use) return null;
  const timeout = new Promise<null>((ok) => setTimeout(() => ok(null), 10000));
  const [db, user] = await Promise.race([Promise.all([use("db"), use("user")]), timeout.then(() => [null, null])]);
  if (!db || !user) return null;
  const me = await user.me(); if (!me.id) return null;
  const col = db.collection(`data/users/${me.id}`);
  return {
    kind: "cloud", userName: me.name || "",
    async list() { const snap = await col.get(); return snap.docs.map((d: any) => d.data().meta).filter(Boolean); },
    async read(slot) { const d = await col.doc(slot).get(); return d.exists ? JSON.parse(d.data().data) : null; },
    async write(slot, meta, data) {
      const s = JSON.stringify(data);
      if (s.length > MAX_BYTES) throw new Error(`セーブデータが大きすぎます(${Math.round(s.length / 1024)}KB)`);
      await col.doc(slot).set({ meta: { ...meta, slot }, data: s });
    },
    async remove(slot) { await col.doc(slot).delete(); },
  };
}

let store: Promise<Store> | null = null;
export const getStore = () => (store ??= cloudStore().then((s) => s ?? localStore()));
