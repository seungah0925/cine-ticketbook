/* 티켓은 이 기기의 이 브라우저 안(IndexedDB)에만 저장한다. 서버로 보내지 않는다. */
let db = null;
const mem = new Map();
export let persistent = true;

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open("ticketbook", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("tickets", { keyPath: "id" });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error("blocked"));
});
const tx = (mode, fn) => new Promise((ok, no) => {
  const t = db.transaction("tickets", mode), req = fn(t.objectStore("tickets"));
  t.oncomplete = () => ok(req?.result); t.onerror = t.onabort = () => no(t.error || new Error("저장하지 못했어요."));
});

export async function load() {
  try { db = await open(); return (await tx("readonly", (s) => s.getAll())) || []; }
  catch { persistent = false; return []; }
}
export async function put(...list) {
  if (!db) { list.forEach((t) => mem.set(t.id, t)); return; }
  await tx("readwrite", (s) => { list.forEach((t) => s.put(t)); });
  navigator.storage?.persist?.().catch(() => {});
}
export async function remove(id) { if (!db) { mem.delete(id); return; } await tx("readwrite", (s) => s.delete(id)); }

const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").map((x) => x.slice(0, 40)).slice(0, 10) : []);
/* 백업 파일은 밖에서 들어오는 값이라 모양을 확인하고 필요한 것만 받는다 */
export function cleanTicket(t) {
  if (!t || typeof t !== "object" || typeof t.title !== "string" || !t.title.trim()) return null;
  const year = Number(t.year); if (!(year >= 2000 && year <= 2100)) return null;
  const rating = Number(t.rating), price = Number(t.price);
  return {
    id: /^[\w-]{1,64}$/.test(t.id) ? t.id : newId(), year, title: str(t.title, 200).trim(), director: str(t.director, 200),
    poster: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(t.poster) && t.poster.length < 3e6 ? t.poster : "",
    paper: /^#[0-9a-f]{6}$/i.test(t.paper) ? t.paper : "#F6E6C4",
    rating: t.rating != null && rating >= 0 && rating <= 5 ? rating : null, review: str(t.review, 500), quote: str(t.quote, 300),
    date: /^\d{4}-\d{2}(-\d{2})?$/.test(t.date) ? t.date : "", venue: str(t.venue, 80),
    kind: ["general", "indie", "ott"].includes(t.kind) ? t.kind : "", price: t.price != null && price >= 0 && price <= 1e7 ? Math.round(price) : null,
    genres: list(t.genres), countries: list(t.countries), createdAt: Number(t.createdAt) || Date.now(),
  };
}
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
