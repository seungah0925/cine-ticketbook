export const KINDS = { general: ["일반 영화관", 15000], indie: ["독립영화관", 10000], ott: ["OTT", 0] };
export const won = (n) => "₩" + Number(n).toLocaleString("ko-KR");

/* 관람일 순서. 날짜를 모르는 티켓은 뒤로, 그 안에서는 추가한 순서대로 */
export const sortTickets = (list) => [...list].sort((a, b) => (a.date || "9").localeCompare(b.date || "9") || a.createdAt - b.createdAt);

const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n);
const count = (arr) => { const m = new Map(); for (const x of arr) m.set(x, (m.get(x) || 0) + 1); return m; };

export function stats(list) {
  const rated = list.filter((t) => t.rating != null), priced = list.filter((t) => t.price != null);
  const months = Array(12).fill(0); let noMonth = 0;
  for (const t of list) { const m = Number((t.date || "").slice(5, 7)); if (m) months[m - 1]++; else noMonth++; }
  const spent = priced.reduce((s, t) => s + t.price, 0), best = Math.max(...months);
  return {
    total: list.length, rated: rated.length, priced: priced.length, spent,
    average: rated.length ? Math.round((rated.reduce((s, t) => s + t.rating, 0) / rated.length) * 100) / 100 : null,
    five: rated.filter((t) => t.rating === 5).length, reviewed: list.filter((t) => t.review).length,
    perFilm: priced.length ? Math.round(spent / priced.length) : null, unpriced: list.length - priced.length,
    months, noMonth, bestMonths: best ? months.flatMap((n, i) => (n === best ? [i + 1] : [])) : [], best,
    kinds: Object.keys(KINDS).map((k) => { const l = priced.filter((t) => t.kind === k); return [k, l.length, l.reduce((s, t) => s + t.price, 0)]; }),
    other: (() => { const l = priced.filter((t) => !t.kind); return [l.length, l.reduce((s, t) => s + t.price, 0)]; })(),
    venues: top(count(list.map((t) => t.venue.trim()).filter(Boolean)), 3), noVenue: list.filter((t) => !t.venue.trim()).length,
    ratings: [...count(rated.map((t) => t.rating))].sort((a, b) => b[0] - a[0]),
    genres: top(count(list.flatMap((t) => t.genres)), 5), countries: top(count(list.flatMap((t) => t.countries)), 5),
  };
}
