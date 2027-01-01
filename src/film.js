/* 영화 검색. 위키데이터·위키백과 공개 API를 방문자의 브라우저에서 바로 부른다. 키도 서버도 필요 없다. */

const FILM_TYPES = ["Q11424", "Q202866", "Q24869", "Q29168811", "Q20650540", "Q506240", "Q24862", "Q93204", "Q17517379", "Q31235", "Q110900120"];
const FILM_FILTER = "haswbstatement:" + FILM_TYPES.map((q) => "P31=" + q).join("|");
const GENRES = [
  [/애니|만화|anim/i, "애니메이션"], [/다큐|documentary/i, "다큐멘터리"], [/로맨|로맨틱|연애|멜로|roman/i, "로맨스"],
  [/코미디|comedy/i, "코미디"], [/스릴러|thriller/i, "스릴러"], [/공포|호러|horror/i, "공포"], [/판타지|fantasy/i, "판타지"],
  [/SF|과학|사이언스|science fiction/i, "SF"], [/액션|action/i, "액션"], [/모험|어드벤처|adventure/i, "모험"],
  [/범죄|느와르|누아르|crime|noir/i, "범죄"], [/미스터리|추리|mystery/i, "미스터리"], [/뮤지컬|musical/i, "뮤지컬"],
  [/음악|music/i, "음악"], [/전쟁|war\b/i, "전쟁"], [/역사|사극|시대|histor|period/i, "역사"], [/가족|family/i, "가족"],
  [/서부|western/i, "서부"], [/드라마|drama|성장|coming-of-age/i, "드라마"],
];
const COUNTRY = { 대한민국: "한국", "미국": "미국", "독일 연방공화국": "독일", "중화인민공화국": "중국", "영국령 홍콩": "홍콩", "소비에트 연방": "소련" };

export const norm = (s) => String(s || "").toLowerCase().replace(/[\s:·\-–—'’".,!?~]/g, "");
const uniq = (a) => [...new Set(a.filter(Boolean))];

export function tidyGenres(list) {
  const out = [];
  for (const g of list) for (const [re, name] of GENRES) if (re.test(g)) out.push(name);
  return uniq(out).slice(0, 3);
}

class SearchDown extends Error {}
export const isDown = (e) => e instanceof SearchDown;

async function getJson(url, signal) {
  let r;
  try { r = await fetch(url, { signal }); } catch (e) { if (e.name === "AbortError") throw e; throw new SearchDown("network"); }
  if (!r.ok) throw new SearchDown("HTTP " + r.status);
  try { return await r.json(); } catch { throw new SearchDown("bad json"); }
}

/* ---------- 위키데이터 + 위키백과 ---------- */
const api = (host, params) => `https://${host}/w/api.php?` + new URLSearchParams({ format: "json", formatversion: "2", origin: "*", action: "query", ...params });
const val = (c) => c?.mainsnak?.datavalue?.value;
const ids = (claims, p) => {
  const all = (claims?.[p] || []).filter((c) => c.rank !== "deprecated");
  const best = all.filter((c) => c.rank === "preferred");
  return uniq((best.length ? best : all).map((c) => val(c)?.id));
};
const entityUrl = (list, props) => api("www.wikidata.org", { action: "wbgetentities", ids: list.join("|"), props, languages: "ko|en|mul", ...(props.includes("sitelinks") ? { sitefilter: "kowiki|enwiki" } : {}) });
const enName = (e) => e?.labels?.en?.value || e?.labels?.mul?.value || "";
const label = (e) => e?.labels?.ko?.value || enName(e);

async function wikiSearch(q, signal) {
  // 제목이 같은 영화가 많으면 널리 알려진 작품이 앞에 오도록, 그 작품을 다루는 위키백과 언어 수를 함께 받는다
  const first = await getJson(api("www.wikidata.org", { generator: "search", gsrlimit: "20", gsrsearch: `${q} ${FILM_FILTER}`, prop: "pageprops", ppprop: "wb-sitelinks" }), signal);
  const hits = (first.query?.pages || []).sort((a, b) => a.index - b.index), fame = {};
  for (const p of hits) fame[p.title] = Number(p.pageprops?.["wb-sitelinks"]) || 0;
  const known = [...hits].sort((a, b) => fame[b.title] - fame[a.title]);
  let found = uniq([...hits.slice(0, 4), ...known].map((p) => p.title)).slice(0, 8);
  found.sort((a, b) => hits.findIndex((p) => p.title === a) - hits.findIndex((p) => p.title === b));
  if (found.length < 3) {
    // 띄어쓰기가 다르거나 이름이 조금 다른 제목은 한국어 위키백과 검색이 더 잘 찾는다
    const ko = await getJson(api("ko.wikipedia.org", { generator: "search", gsrlimit: "8", gsrsearch: `${q} 영화`, prop: "pageprops", ppprop: "wikibase_item" }), signal).catch((e) => { if (e.name === "AbortError") throw e; return {}; });
    const extra = (ko.query?.pages || []).sort((a, b) => a.index - b.index).map((p) => p.pageprops?.wikibase_item);
    found = uniq([...found, ...extra]).slice(0, 10);
  }
  if (!found.length) return [];
  const ent = (await getJson(entityUrl(found, "labels|claims|sitelinks"), signal)).entities || {};
  const films = found.map((id) => ent[id]).filter((e) => e?.claims && ids(e.claims, "P31").some((t) => FILM_TYPES.includes(t)));
  if (!films.length) return [];

  const need = uniq(films.flatMap((e) => [...ids(e.claims, "P57").slice(0, 3), ...ids(e.claims, "P136").slice(0, 5), ...ids(e.claims, "P495").slice(0, 3)])).slice(0, 50);
  const posters = {};
  const pageImages = async (lang, list) => {
    const titles = list.map((e) => e.sitelinks?.[lang + "wiki"]?.title).filter(Boolean);
    if (!titles.length) return;
    const r = await getJson(api(lang + ".wikipedia.org", { prop: "pageimages", piprop: "original|name", pilicense: "any", pilimit: "20", titles: titles.join("|") }), signal).catch((e) => { if (e.name === "AbortError") throw e; return {}; });
    for (const p of r.query?.pages || []) {
      const o = p.original;
      // 포스터는 세로로 길다. 가로 사진이나 로고는 포스터로 쓰지 않는다.
      if (o && o.height > o.width * 1.15 && /\.(jpe?g|png|webp)(\?|$)/i.test(o.source)) posters[lang + p.title] = o.source.split("?")[0];
    }
  };
  const [names] = await Promise.all([
    need.length ? getJson(entityUrl(need, "labels"), signal).catch((e) => { if (e.name === "AbortError") throw e; return {}; }) : {},
    pageImages("ko", films),
  ]);
  const posterOf = (e) => posters["ko" + e.sitelinks?.kowiki?.title] || posters["en" + e.sitelinks?.enwiki?.title] || "";
  await pageImages("en", films.filter((e) => !posterOf(e)));

  const nameOf = (id) => label(names.entities?.[id]);
  const key = norm(q);
  return films.map((e, i) => {
    const years = (e.claims.P577 || []).map((c) => val(c)?.time?.slice(1, 5)).filter(Boolean).sort();
    const title = (e.labels?.ko?.value || e.sitelinks?.kowiki?.title || label(e)).replace(/ \((\d{4}년 )?영화\)$/, "").replace(/\s*(디지털\s*)?리마스터(링|드)?$/, "");
    return {
      source: "wiki", id: e.id, title, year: years[0] || "",
      director: ids(e.claims, "P57").slice(0, 3).map(nameOf).filter(Boolean).join(", "),
      genres: tidyGenres(ids(e.claims, "P136").slice(0, 5).map(nameOf)),
      countries: uniq(ids(e.claims, "P495").slice(0, 3).map(nameOf).map((c) => COUNTRY[c] || c)),
      poster: posterOf(e), thumb: posterOf(e),
      rank: norm(title) === key || norm(enName(e)) === key ? -1 - (fame[e.id] || 0) : i,
    };
  }).filter((f) => f.title).sort((a, b) => a.rank - b.rank);
}

/* 사람들이 줄여 부르는 제목 */
const SHORT = { 에에올: "에브리씽 에브리웨어 올 앳 원스", 헤결: "헤어질 결심", 콜바넴: "콜 미 바이 유어 네임", 그부호: "그랜드 부다페스트 호텔" };
const cache = new Map();
export async function searchFilms(q, signal) {
  q = q.trim().slice(0, 80); q = SHORT[norm(q)] || q;
  if (cache.has(q)) return cache.get(q);
  const out = await wikiSearch(q, signal);
  if (out.length) cache.set(q, out);
  return out;
}

export const filmDetail = async (c) => c;
