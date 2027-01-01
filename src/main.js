import { searchFilms, filmDetail } from "./film.js";
import { posterFromBlob, posterFromUrl } from "./poster.js";
import { stats, sortTickets, KINDS, won } from "./stats.js";
import * as store from "./store.js";
import TicketExport from "./export.js";

/* ---------- 작은 도구 ---------- */
const NS = "http://www.w3.org/2000/svg";
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "style") n.style.cssText = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.flat(3).filter((x) => x != null && x !== false));
  return n;
}
function svg(w, h, view, ...paths) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("width", w); s.setAttribute("height", h); s.setAttribute("viewBox", view); s.setAttribute("aria-hidden", "true");
  for (const [tag, a] of paths) { const p = document.createElementNS(NS, tag); for (const k in a) p.setAttribute(k, a[k]); s.append(p); }
  return s;
}
const line = (d) => svg(20, 20, "0 0 24 24", ["path", { d, fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" }]);
const ICON = { down: "M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14", share: "M12 15V4m0 0L8 8m4-4l4 4M7 11H5v9h14v-9h-2", close: "M5 5l14 14M19 5L5 19" };
const STAR = "M12 2l2.9 6.6 7.1.7-5.4 4.8 1.6 7L12 17.4 5.8 21.1l1.6-7L2 9.3l7.1-.7z", HALF = "M12 2v15.4L5.8 21.1l1.6-7L2 9.3l7.1-.7z";
const star = (fill, size) => svg(size, size, "0 0 24 24", ["path", { d: STAR, fill: fill === 1 ? "currentColor" : "none", stroke: "currentColor", "stroke-width": 1.7, "stroke-linejoin": "round" }], ...(fill === 0.5 ? [["path", { d: HALF, fill: "currentColor" }]] : []));
const starRow = (v, size) => [1, 2, 3, 4, 5].map((i) => star(v >= i ? 1 : v >= i - 0.5 ? 0.5 : 0, size));
const pad = (n, w = 3) => String(n).padStart(w, "0");

function barcode(seed) {
  let h = 2166136261; const bars = []; let x = 0;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const next = () => { h = Math.imul(h ^ (h >>> 13), 1540483477); h ^= h >>> 15; return h >>> 0; };
  while (x < 176) { const w = 1 + (next() % 4); bars.push(["rect", { x, y: 0, width: Math.min(w, 178 - x), height: 48, fill: "#17130F" }]); x += w + 1 + (next() % 3); }
  return svg(178, 48, "0 0 178 48", ...bars);
}
const row = (k, v, cls) => el("div", { class: "row " + (cls || "") }, el("span", { class: "k" }, k), el("i"), el("span", { class: "v" }, v || el("u", { class: "blank" })));

/* ---------- 상태 ---------- */
const UA = navigator.userAgent;
const inApp = /Instagram|FBAN|FBAV|KAKAOTALK|NAVER\(inapp| Line\//i.test(UA);
const touch = matchMedia("(pointer: coarse)").matches;
const nowYear = new Date().getFullYear();
const YEARS = []; for (let y = 2026; y <= Math.max(2027, nowYear); y++) YEARS.push(y);
const S = { all: [], year: YEARS[YEARS.length - 1], view: "book", page: 0, scroll: false, f: null };
const blankFilter = () => ({ q: "", month: 0, grade: "", genre: "" });
S.f = blankFilter();
let root, ui;
const book = () => sortTickets(S.all.filter((t) => t.year === S.year));

/* ---------- 종이 세 가지: 표지, 티켓, 영수증 ---------- */
const DOTLINE = () => el("div", { class: "dash" });
function paper(cls, color, ...kids) { return el("article", { class: "paper " + cls, style: "--paper:" + color }, el("div", { class: "sheet" }, kids)); }

function coverPage(list) {
  const s = stats(list), y = S.year, posters = list.filter((t) => t.poster).slice(0, 8);
  return paper("film cover", "#FBFAF6",
    el("div", { class: "head" }, el("span", {}, "UNDER THE CINE"), el("b", { class: "rec" }, el("i"), "REC")),
    el("p", { class: "sub" }, "영화관람권 모음"), el("h1", { class: "year" }, String(y)), el("h2", {}, "영화 티켓북"),
    el("p", { class: "note" }, list.length ? "한 해의 관람 기록" : "이제부터 채워 갈 관람 기록"),
    posters.length ? el("div", { class: "reel" }, posters.map((t) => el("img", { src: t.poster, alt: "" }))) : null,
    row("총 관람", s.total + "편", "num"), row("별 다섯 개", s.five + "편", "num"), row("평균 별점", s.average == null ? "" : "★ " + s.average, "num"),
    row("한줄평 남긴 작품", s.reviewed + "편", "num"), row("이 티켓북의 가격", won(s.spent), "num"),
    DOTLINE(), el("div", { class: "bar" }, barcode("cover" + y), el("span", {}, `${y} 0101 1231 UTC`)));
}

function ticketPage(t, no, total, forExport) {
  const date = t.date.replaceAll("-", ".");
  const price = t.price == null ? el("span", { class: "dim" }, "가격 미정") : won(t.price) + (t.price === 0 ? " · 무료" : "");
  return paper("film ticket", t.paper,
    el("div", { class: "head" }, el("span", {}, "UNDER THE CINE"), el("b", {}, "#" + pad(no))),
    el("h1", { class: "word" }, "TICKET"), el("p", { class: "sub tight" }, "영화관람권"), DOTLINE(),
    el("p", { class: "cap" }, "TITLE"), el("h2", { class: t.title.length > 16 ? "long" : "" }, `《${t.title}》`),
    t.director ? el("p", { class: "by" }, t.director + " 감독") : null,
    t.poster ? el("img", { class: "poster", src: t.poster, alt: t.title + " 포스터" }) : el("div", { class: "poster none" }, t.title),
    t.rating != null ? el("div", { class: "rate" }, el("span", {}, "Rating :"), el("span", { class: "stars" }, starRow(t.rating, 24)), el("span", {}, `[${t.rating}/5]`)) : null,
    t.review ? el("p", { class: "review" }, "한줄평: " + t.review) : null,
    DOTLINE(), row("감독", t.director), row("장르", t.genres.join(", ")), row("국가/시리즈", t.countries.join(" · ")),
    el("div", { class: "box" }, el("p", {}, "관람 정보"), row("관람일", date, "num"), row("영화관", t.venue), row("관람 방식", KINDS[t.kind]?.[0]), row("가격", price, "num green")),
    el("div", { class: "cut" }, DOTLINE()),
    el("p", { class: "quote" }, t.quote ? `“${t.quote.replace(/^["“”']+|["“”']+$/g, "")}”` : "ADMIT ONE · HAVE A KINDA COOL DAY!"),
    el("div", { class: "bar" }, barcode(t.id), el("span", {}, `${t.year} ${pad(no, 4)} ${pad(total, 4)} UTC`)),
    el("div", { class: "foot" }, el("span", {}, `* 본 티켓은 ${t.year}년의 기록용입니다.`), forExport ? null : el("button", { type: "button", onclick: () => openForm(t) }, "고치기")));
}

const title6 = (s) => el("p", { class: "star6" }, "****** " + s + " ******");
function meter(name, n, max, best, unit = "편") {
  return el("div", { class: "row meter" + (n ? "" : " zero") + (best ? " best" : "") }, el("span", { class: "k" }, name), el("i"),
    el("span", { class: "gauge" }, el("span", { style: `width:${max ? (n / max) * 100 : 0}%` })), el("span", { class: "v" }, n + unit));
}
function receiptPage(list, forExport) {
  const s = stats(list), y = S.year, out = [];
  const add = (...x) => out.push(...x);
  add(el("h1", { class: "year" }, String(y), el("sup", {}, "®")), title6("영화 총결산 영수증"),
    el("div", { class: "meta" }, el("p", {}, `Date: ${y}-01-01 ~ ${y}-12-31`), el("p", {}, "Terminal: Under the Cine"), el("p", {}, "Served by: 나의 영화 기록"), el("p", { class: "clip" }, "*".repeat(46))),
    el("hr"), el("p", { class: "sub tight mono" }, "이 티켓북의 가격"), el("p", { class: "sum" }, won(s.spent)),
    el("p", { class: "mono mid" }, `평균 별점 ★ ${s.average ?? "-"} · 편당 ${s.perFilm == null ? "-" : won(s.perFilm)}`), el("hr"),
    row("총 관람 작품", s.total + "편"), row("별점 매긴 작품", s.rated + "편"), row("평균 별점", s.average == null ? "-" : "★ " + s.average), row("별 다섯 개", s.five + "편"), row("한줄평 남긴 작품", s.reviewed + "편"));
  add(title6("월별 관람"), s.months.map((n, i) => meter(i + 1 + "월", n, s.best, n && n === s.best)), DOTLINE(),
    row("가장 많이 본 달", s.best ? `${s.bestMonths.map((m) => m + "월").join(", ")} · ${s.best}편` : "-"), row("월별 합계", s.total - s.noMonth + "편"),
    s.noMonth ? [row("월 모름", s.noMonth + "편"), el("p", { class: "tiny" }, `관람일이 없는 ${s.noMonth}편은 월별 통계에서 뺐어요.`)] : null);
  add(title6("어디서 봤나"), s.kinds.map(([k, n, sum]) => row(`${KINDS[k][0]} (${won(KINDS[k][1])})`, `${n}편 · ${won(sum)}`)),
    s.other[0] ? row("직접 적은 금액", `${s.other[0]}편 · ${won(s.other[1])}`) : null, DOTLINE(), row("쓴 돈 합계", won(s.spent)), s.unpriced ? row("가격 미정", s.unpriced + "편") : null,
    s.unpriced && !forExport ? el("button", { type: "button", class: "pill line", onclick: () => { S.f = { ...blankFilter(), grade: "price" }; go("index"); } }, `가격 미정 ${s.unpriced}편 채우러 가기 →`) : null);
  if (s.venues.length) add(title6("최애 관람 장소 TOP 3"), s.venues.map(([v, n], i) => meter(`${i + 1}. ${v}`, n, s.venues[0][1], i === 0)), s.noVenue ? el("p", { class: "tiny" }, `장소가 비어 있는 ${s.noVenue}편은 빼고 셌어요.`) : null);
  const bars = (t, l, f = (x) => x) => l.length && add(title6(t), l.map(([k, n]) => meter(f(k), n, Math.max(...l.map((x) => x[1])))));
  bars("별점 분포", s.ratings, (r) => "★" + r); bars("많이 본 장르", s.genres); bars("국가 / 시리즈", s.countries);
  if (list.length) add(title6("티켓 내역"), list.map((t, i) => row(`#${pad(i + 1)} ${t.title}`, t.price == null ? "미정" : won(t.price), t.price == null ? "item dimv" : "item")), DOTLINE(), row("합계", won(s.spent), "total"));
  add(el("div", { class: "bar" }, barcode("receipt" + y), el("span", {}, `${y} ${pad(s.total, 4)} THANK YOU`)));
  return el("article", { class: "paper receipt", style: "--paper:#B9DFF3" }, el("div", { class: "sheet" }, out));
}

const makePage = (list, i, forExport) => (i === 0 ? coverPage(list) : i > list.length ? receiptPage(list, forExport) : ticketPage(list[i - 1], i, list.length, forExport));
const fileName = (list, i) => (i === 0 ? `${S.year}_영화티켓북_표지` : i > list.length ? `${S.year}_총결산_영수증` : `${pad(i)}_${list[i - 1].title}`).replace(/[\\/:*?"<>|\n]/g, "").slice(0, 80);

/* ---------- 이미지·PDF 저장 ---------- */
async function offscreen(make, work) {
  const host = el("div", { class: "offscreen", "aria-hidden": "true" }); root.append(host);
  try {
    return await work(async (i) => {
      const p = make(i); host.replaceChildren(p);
      await Promise.all([...p.querySelectorAll("img")].map((m) => m.decode().catch(() => {})));
      await document.fonts.ready; return p;
    });
  } finally { host.remove(); }
}
let busy = false;
async function saveImage(i, how) {
  if (busy) return; busy = true;
  const list = book(), name = fileName(list, i) + ".png", done = toast("이미지를 만들고 있어요", 0);
  try {
    const blob = await offscreen((n) => makePage(list, n, true), async (page) => TicketExport.toPng(await page(i), { scale: 3 }));
    done();
    if (how === "save" && !touch && !inApp) { TicketExport.save(blob, name); toast("이미지를 저장했어요"); }
    else resultSheet(blob, name);
  } catch (e) { console.error(e); done(); toast("이미지를 만들지 못했어요. 다시 눌러 주세요."); } finally { busy = false; }
}
function resultSheet(blob, name) {
  const url = URL.createObjectURL(blob), file = new File([blob], name, { type: blob.type });
  const can = navigator.canShare?.({ files: [file] });
  const m = modal("이미지가 나왔어요", [
    el("img", { class: "result", src: url, alt: "저장할 티켓 이미지" }), el("p", { class: "hint mid" }, "이미지를 길게 눌러도 저장할 수 있어요."),
    el("div", { class: "two" }, el("button", { type: "button", class: "pill white ink", onclick: () => TicketExport.save(blob, name) }, "파일로 저장"),
      can ? el("button", { type: "button", class: "pill go", onclick: () => navigator.share({ files: [file] }).catch(() => {}) }, "저장·공유하기") : null)], () => setTimeout(() => URL.revokeObjectURL(url), 30000));
  return m;
}
async function savePdf() {
  if (busy) return;
  const list = book(); if (!list.length) return toast("티켓을 한 장 이상 만든 다음 내보낼 수 있어요.");
  if (inApp) return toast("여기서는 PDF 저장이 막혀 있어요. 사파리나 크롬에서 열어 주세요.", 5000);
  busy = true;
  const stop = new AbortController(), total = list.length + 2, msg = el("p", { class: "mid" }, `0 / ${total}장`), fill = el("span");
  const m = modal("PDF를 만들고 있어요", [msg, el("div", { class: "progress light" }, fill), el("button", { type: "button", class: "pill line", onclick: () => m.close() }, "취소")], () => stop.abort());
  try {
    const blob = await offscreen((n) => makePage(list, n, true), (page) => TicketExport.toPdf(Array.from({ length: total }, (_, i) => () => page(i)), { signal: stop.signal, onProgress: (a) => { msg.textContent = `${a} / ${total}장`; fill.style.width = (a / total) * 100 + "%"; } }));
    m.close(); TicketExport.save(blob, `${S.year}_영화티켓북.pdf`); toast("PDF를 저장했어요");
  } catch (e) { m.close(); if (e.name !== "AbortError") { console.error(e); toast("PDF를 만들지 못했어요. 다시 눌러 주세요."); } } finally { busy = false; }
}

/* ---------- 알림과 창 ---------- */
function toast(text, ms = 2600) {
  root.querySelector(".toast")?.remove();
  const t = el("div", { class: "toast", role: "status" }, text); root.append(t);
  const off = () => t.remove(); if (ms) setTimeout(off, ms); return off;
}
function modal(title, kids, onclose) {
  const back = document.activeElement;
  const box = el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-label": title, tabindex: "-1" },
    el("div", { class: "grab" }), el("div", { class: "mhead" }, el("h3", {}, title), el("button", { type: "button", class: "x", "aria-label": "닫기", onclick: () => m.close() }, line(ICON.close))), kids);
  const veil = el("div", { class: "veil", onmousedown: (e) => { if (e.target === veil && !m.keep) m.close(); } }, box);
  let open = true;
  const m = { box, keep: false, close(fromBack) {
    if (!open) return; open = false; veil.remove(); removeEventListener("popstate", pop); removeEventListener("keydown", key);
    if (fromBack !== true) history.back(); back?.focus?.({ preventScroll: true }); onclose?.();
  } };
  const pop = () => m.close(true), key = (e) => { if (e.key === "Escape") m.close(); };
  history.pushState({ tb: 1 }, ""); addEventListener("popstate", pop); addEventListener("keydown", key);
  root.append(veil); box.focus({ preventScroll: true }); return m;
}

/* ---------- 티켓 쓰기 ---------- */
const FORM = `
<p class="hint">모르는 칸은 비워 둬도 돼요. 나중에 다시 채울 수 있어요.</p>
<section class="card"><label for="f-q">작품 검색해서 고르기</label>
<input id="f-q" type="search" enterkeyhint="search" autocomplete="off" maxlength="80" placeholder="제목을 입력하면 후보가 떠요 (예: 모아나)">
<p class="hint" data-s aria-live="polite">고르면 포스터, 감독, 장르, 국가가 자동으로 채워져요.</p><div class="found" data-found></div></section>
<label for="f-title">제목 *</label><input id="f-title" maxlength="200" placeholder="후보를 고르면 채워져요. 직접 써도 돼요">
<div class="pickposter"><div class="mini" data-mini>포스터<br>없음</div><div><b data-pt>포스터가 없어요</b><p class="hint" data-pn>검색이 안 되면 포스터 사진을 직접 올려도 돼요. 비율은 찌그러지지 않게 들어가요.</p>
<label class="link" tabindex="0" role="button">포스터 직접 올리기<input type="file" accept="image/*" hidden data-file></label> <button type="button" class="link" data-nop hidden>포스터 빼기</button></div></div>
<label for="f-dir">감독</label><input id="f-dir" maxlength="200">
<label for="f-rate">별점</label><div class="rating"><div data-stars role="group" aria-label="별점"></div><input id="f-rate" type="number" inputmode="decimal" min="0" max="5" step="0.5" placeholder="4.5"><span>/ 5</span></div>
<p class="hint">별을 누르거나, 숫자를 직접 입력해도 돼요. 별 왼쪽을 누르면 반 개예요.</p>
<label for="f-rev">한줄평</label><textarea id="f-rev" rows="2" maxlength="500" placeholder="한 줄로 남겨 보세요"></textarea>
<label for="f-quo">바코드 위 명대사</label><input id="f-quo" maxlength="300" placeholder="좋아하는 대사를 적어 주세요"><p class="hint">적은 문구가 바코드 위에 찍혀요.</p>
<section class="card dashed"><p class="legend">관람 정보</p>
<label for="f-date">관람일</label><input id="f-date" type="date"><select id="f-month" hidden aria-label="관람한 달"></select>
<label class="switch"><span><b>일이 기억 안 나요</b><small>켜면 달만 고를 수 있어요.</small></span><input type="checkbox" role="switch" data-mo><i></i></label>
<label for="f-ven">영화관</label><input id="f-ven" maxlength="80" placeholder="CGV 용산" list="f-venues"><datalist id="f-venues"></datalist>
<p class="lab">어디서 봤어요?</p><div class="kinds" data-kinds></div>
<label for="f-price">가격 (원)</label><input id="f-price" type="number" inputmode="numeric" min="0" max="10000000" step="1" placeholder="15000"><p class="hint">방식을 고르면 기본 가격이 들어가요. 실제 낸 금액이 다르면 고쳐도 돼요.</p></section>
<div class="two"><div><label for="f-gen">장르 (쉼표로 구분)</label><input id="f-gen" maxlength="120" placeholder="드라마, 로맨스"></div><div><label for="f-cty">국가/시리즈</label><input id="f-cty" maxlength="120" placeholder="한국"></div></div>
<p class="err" role="alert" data-err></p><button type="submit" class="pill go wide">티켓에 저장하기</button>`;

function openForm(old) {
  const year = old?.year || S.year, form = el("form", { novalidate: true, autocomplete: "off" });
  form.innerHTML = FORM;   // 고정된 문구만 들어 있다. 사용자가 적은 값은 아래에서 value로 넣는다
  const $ = (s) => form.querySelector(s), t = old ? { ...old } : { id: store.newId(), year, poster: "", paper: "#F6E6C4", kind: "", createdAt: Date.now() };
  const m = modal(old ? "티켓 고치기" : `${year}년 새 티켓 추가`, form, () => { ctl?.abort(); clearTimeout(timer); });
  m.keep = true; m.box.classList.add("tall");

  const setPoster = (p, paper) => {
    t.poster = p; if (paper) t.paper = paper;
    $("[data-mini]").replaceChildren(p ? el("img", { src: p, alt: "" }) : "포스터 없음");
    $("[data-pt]").textContent = p ? "포스터가 들어갔어요" : "포스터가 없어요"; $("[data-nop]").hidden = !p;
    $("[data-pn]").textContent = p ? "다른 포스터가 좋으면 직접 올려서 바꿀 수 있어요." : "검색이 안 되면 포스터 사진을 직접 올려도 돼요. 비율은 찌그러지지 않게 들어가요.";
  };
  const paintStars = () => {
    const v = parseFloat($("#f-rate").value) || 0;
    $("[data-stars]").replaceChildren(...starRow(v, 34).map((s, i) => el("button", { type: "button", "aria-label": `별 ${i + 1}개`, onclick: (e) => {
      const r = e.currentTarget.getBoundingClientRect(), half = e.clientX && e.clientX - r.left < r.width / 2; $("#f-rate").value = i + (half ? 0.5 : 1); paintStars();
    } }, s)));
  };
  const paintKinds = () => $("[data-kinds]").replaceChildren(...[["general", "일반"], ["indie", "독립"], ["ott", "OTT"]].map(([k, n]) => el("button", { type: "button", "aria-pressed": String(t.kind === k), onclick: () => {
    const same = t.kind === k; t.kind = same ? "" : k; $("#f-price").value = same ? "" : KINDS[k][1]; paintKinds();
  } }, `${n} ${won(KINDS[k][1])}`)));
  const monthOnly = (on) => { $("#f-date").hidden = on; $("#f-month").hidden = !on; $("[data-mo]").checked = on; };

  $("#f-month").append(el("option", { value: "" }, "달을 골라 주세요"), ...Array.from({ length: 12 }, (_, i) => el("option", { value: `${year}-${pad(i + 1, 2)}` }, `${year}년 ${i + 1}월`)));
  $("#f-date").min = `${year}-01-01`; $("#f-date").max = `${year}-12-31`;
  $("#f-venues").append(...[...new Set(S.all.map((x) => x.venue).filter(Boolean))].map((v) => el("option", { value: v })));
  if (old) {
    const v = { title: old.title, dir: old.director, rate: old.rating ?? "", rev: old.review, quo: old.quote, ven: old.venue, price: old.price ?? "", gen: old.genres.join(", "), cty: old.countries.join(", ") };
    for (const k in v) $("#f-" + k).value = v[k];
    if (old.date.length === 7) $("#f-month").value = old.date; else $("#f-date").value = old.date;
  }
  monthOnly(old?.date.length === 7); setPoster(t.poster); paintStars(); paintKinds();
  $("#f-rate").oninput = paintStars; $("[data-mo]").onchange = (e) => monthOnly(e.target.checked); $("[data-nop]").onclick = () => setPoster("", "#F6E6C4");
  $("label.link").onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("[data-file]").click(); } };
  $("[data-file]").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; job++; try { const r = await posterFromBlob(f); setPoster(r.poster, r.paper); } catch { toast("이 사진은 열 수 없어요. JPG나 PNG로 올려 주세요."); } };

  /* 검색 */
  let ctl, timer, job = 0; const say = (x) => { $("[data-s]").textContent = x; }, found = $("[data-found]");
  const run = async () => {
    const q = $("#f-q").value.trim(); ctl?.abort(); clearTimeout(timer); if (!q) { found.replaceChildren(); return say("고르면 포스터, 감독, 장르, 국가가 자동으로 채워져요."); }
    const my = (ctl = new AbortController()); say("찾고 있어요…"); found.setAttribute("aria-busy", "true");
    try {
      const list = await searchFilms(q, my.signal); if (my.signal.aborted) return;
      found.replaceChildren(...list.map((c) => el("button", { type: "button", class: "cand", onclick: () => pick(c) },
        c.thumb ? el("img", { src: c.thumb, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : el("span", { class: "noimg" }, "포스터 없음"), el("span", {}, el("b", {}, c.title), el("small", {}, [c.year, c.director || c.original].filter(Boolean).join(" · "))))));
      say(list.length ? "보신 작품을 골라 주세요." : "후보를 찾지 못했어요. 제목을 바꿔 보거나 아래 칸에 직접 적어 주세요.");
    } catch (e) { if (my.signal.aborted) return; console.warn(e); found.replaceChildren(); say("지금은 검색이 잘 안 돼요. 잠시 뒤에 다시 해보거나 아래 칸에 직접 적어 주세요."); }
    finally { if (ctl === my) found.removeAttribute("aria-busy"); }
  };
  $("#f-q").oninput = () => { clearTimeout(timer); ctl?.abort(); const n = $("#f-q").value.trim().length; if (n === 0 || n > 1) timer = setTimeout(run, 600); };
  $("#f-q").onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); run(); } };
  const pick = async (c) => {
    const my = ++job; ctl?.abort(); found.replaceChildren(); $("#f-q").value = ""; say(`《${c.title}》 정보를 채우고 있어요…`);
    const fill = (d) => { $("#f-title").value = d.title; $("#f-dir").value = d.director || ""; $("#f-gen").value = (d.genres || []).join(", "); $("#f-cty").value = (d.countries || []).join(", "); };
    fill(c); setPoster("", "#F6E6C4");
    let d = c, missed = false; try { d = await filmDetail(c); if (my !== job) return; fill(d); } catch { missed = true; }
    if (my !== job) return;
    let ok = false; if (d.poster) try { const r = await posterFromUrl(d.poster); if (my !== job) return; setPoster(r.poster, r.paper); ok = true; } catch (e) { console.warn(e); }
    if (my !== job) return;
    say(missed ? "제목만 채웠어요. 나머지는 직접 적어 주세요." : ok ? `《${d.title}》을(를) 채웠어요. 틀린 곳이 있으면 고쳐 주세요.` : `《${d.title}》 정보를 채웠어요. 포스터는 찾지 못했으니 직접 올려 주세요.`);
  };

  const split = (s) => [...new Set(s.split(/[,·/]/).map((x) => x.trim()).filter(Boolean))].slice(0, 10);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const bad = (msg, f) => { $("[data-err]").textContent = msg; $(f).focus(); }, v = (k) => $("#f-" + k).value.trim();
    if (!v("title")) return bad("제목을 적어 주세요.", "#f-title");
    const rate = v("rate") === "" ? null : Number(v("rate")), price = v("price") === "" ? null : Number(v("price"));
    if ($("#f-rate").validity.badInput || (rate != null && !(rate >= 0 && rate <= 5))) return bad("별점은 0부터 5 사이로 적어 주세요.", "#f-rate");
    if ($("#f-price").validity.badInput || (price != null && !(price >= 0 && price <= 1e7))) return bad("가격은 0원부터 적을 수 있어요.", "#f-price");
    const date = $("[data-mo]").checked ? $("#f-month").value : $("#f-date").value;
    if (date && !date.startsWith(year + "-")) return bad(`${year}년 티켓북에는 ${year}년에 본 날짜만 넣을 수 있어요.`, "#f-date");
    job++;
    const next = store.cleanTicket({ ...t, title: v("title"), director: v("dir").replace(/\s*감독$/, ""), rating: rate == null ? null : Math.round(rate * 10) / 10, review: v("rev"), quote: v("quo"), date, venue: v("ven"), price, genres: split(v("gen")), countries: split(v("cty")) });
    try { await store.put(next); } catch (err) { console.error(err); return bad("저장하지 못했어요. 저장 공간이 부족할 수 있어요.", "#f-title"); }
    S.all = [...S.all.filter((x) => x.id !== next.id), next]; m.close();
    S.view = "book"; S.page = book().findIndex((x) => x.id === next.id) + 1; render(1); toast(old ? "고친 내용을 저장했어요" : "티켓 한 장이 나왔어요");
  };
  if (old) form.append(el("button", { type: "button", class: "del", onclick: async (e) => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = "정말 지울까요? 한 번 더 누르면 지워져요"; return; }
    await store.remove(old.id); S.all = S.all.filter((x) => x.id !== old.id); m.close(); S.page = Math.min(S.page, book().length); render(); toast("티켓을 지웠어요");
  } }, "이 티켓 지우기"));
}

/* ---------- 목차와 백업 ---------- */
function match(t, f) {
  return (!f.q || (t.title + " " + t.director).toLowerCase().replace(/\s/g, "").includes(f.q.toLowerCase().replace(/\s/g, ""))) && (!f.month || Number(t.date.slice(5, 7)) === f.month)
    && (!f.grade || (f.grade === "review" ? !!t.review : f.grade === "price" ? t.price == null : f.grade === "5" ? t.rating === 5 : t.rating >= Number(f.grade))) && (!f.genre || t.genres.includes(f.genre));
}
function indexView() {
  const list = book(), f = S.f, s = stats(list), grid = el("div", { class: "grid" }), n = el("span", { class: "mono dimw" });
  const chip = (on, text, fn, sub) => el("button", { type: "button", class: "chip", "aria-pressed": String(on), onclick: fn }, text, sub != null ? el("small", {}, sub) : null);
  const genres = [...new Set(list.flatMap((t) => t.genres))], filters = el("div", { class: "filters" });
  const draw = () => {
    const set = (k, v) => () => { f[k] = v; draw(); }, left = filters.children[0]?.scrollLeft || 0, g = filters.children[2]?.scrollLeft || 0;
    filters.replaceChildren(el("div", { class: "chips" }, el("b", {}, "월별"), chip(!f.month, "전체", set("month", 0)), s.months.map((c, i) => chip(f.month === i + 1, i + 1 + "월", set("month", i + 1), c))),
      el("div", { class: "chips" }, [["", "전체"], ["5", "★5"], ["4.5", "★4.5 이상"], ["4", "★4 이상"], ["review", "한줄평 있음"], ["price", "가격 미정 " + s.unpriced]].map(([k, x]) => chip(f.grade === k, x, set("grade", k)))),
      el("div", { class: "chips" }, chip(!f.genre, "모든 장르", set("genre", "")), genres.map((x) => chip(f.genre === x, x, set("genre", x)))));
    filters.children[0].scrollLeft = left; filters.children[2].scrollLeft = g;
    const shown = list.map((t, i) => [t, i + 1]).filter(([t]) => match(t, f)); n.textContent = `${shown.length} / ${list.length}편`;
    grid.replaceChildren(...(shown.length ? shown.map(([t, i]) => el("button", { type: "button", class: "tile", style: "--paper:" + t.paper, onclick: () => go("book", i) },
      t.poster ? el("img", { src: t.poster, alt: "" }) : el("span", { class: "noimg" }, t.title), el("span", { class: "r" }, el("b", {}, "#" + pad(i)), el("b", {}, t.rating == null ? "" : "★" + t.rating)),
      el("span", { class: "r" }, el("span", {}, t.date.replaceAll("-", ".") || "날짜 모름"), el("span", { class: t.price == null ? "" : "g" }, t.price == null ? "가격 미정" : won(t.price))), el("strong", {}, t.title)))
      : [el("p", { class: "empty" }, list.length ? "조건에 맞는 티켓이 없어요." : "아직 티켓이 없어요. 위의 + 티켓을 눌러 첫 장을 만들어 보세요.")]));
  };
  draw();
  return el("div", { class: "index" }, el("div", { class: "ihead" }, el("h2", {}, "목차 ", el("small", {}, String(S.year))), n),
    el("button", { type: "button", class: "pill white wide", onclick: savePdf }, line(ICON.down), "PDF로 내보내기"),
    el("input", { type: "search", class: "find", placeholder: "제목·감독으로 찾기", "aria-label": "제목·감독으로 찾기", value: f.q, oninput: (e) => { f.q = e.target.value.trim(); draw(); } }), filters, grid, keepBox());
}
function keepBox() {
  const file = el("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try {
      const raw = JSON.parse(await f.text()), got = (Array.isArray(raw.tickets) ? raw.tickets : []).map(store.cleanTicket).filter(Boolean);
      if (!got.length) throw new Error("empty");
      await store.put(...got); const seen = new Set(got.map((t) => t.id)); S.all = [...S.all.filter((t) => !seen.has(t.id)), ...got]; render(); toast(`티켓 ${got.length}장을 불러왔어요`);
    } catch (err) { console.warn(err); toast("티켓북 백업 파일이 아니에요."); }
  } });
  return el("section", { class: "keep" }, el("h3", {}, "내 기록 보관하기"),
    el("p", {}, "기록은 서버가 아니라 지금 이 기기의 이 브라우저에만 저장돼서 나만 볼 수 있어요. 방문 기록을 지우거나 기기를 바꾸면 사라지고, 아이폰은 오래 열지 않으면 지울 수도 있어요. 가끔 백업 파일을 저장해 두세요."),
    el("div", { class: "two" }, el("button", { type: "button", class: "pill line", onclick: () => {
      if (!S.all.length) return toast("아직 백업할 티켓이 없어요."); const d = new Date();
      TicketExport.save(new Blob([JSON.stringify({ app: "ticketbook", version: 1, tickets: S.all })], { type: "application/json" }), `영화티켓북_백업_${d.getFullYear()}${pad(d.getMonth() + 1, 2)}${pad(d.getDate(), 2)}.json`);
      toast(inApp ? "저장이 안 되면 사파리나 크롬에서 열어 주세요." : "백업 파일을 저장했어요");
    } }, "백업 파일 저장"), el("button", { type: "button", class: "pill line", onclick: () => file.click() }, "백업 불러오기"), file),
    el("p", { class: "credit" }, "휴대폰 홈 화면에 추가하면 앱처럼 바로 열려요. 홈 화면에서 연 티켓북은 기록이 따로 저장되니 먼저 추가한 다음 쓰기 시작하는 게 좋아요."),
    el("p", { class: "credit" }, "영화 정보와 포스터: 위키데이터, 위키백과. 포스터의 저작권은 각 권리자에게 있어요."));
}

/* ---------- 화면 ---------- */
function go(view, page) { S.view = view; if (page != null) S.page = page; render(); }
function turn(d) { const last = book().length + 1, n = Math.max(0, Math.min(last, S.page + d)); if (n !== S.page) { S.page = n; render(d); } }
const actions = (i) => el("div", { class: "under" }, el("div", { class: "two" }, el("button", { type: "button", class: "pill white", onclick: () => saveImage(i, "save") }, line(ICON.down), "이미지로 저장"), el("button", { type: "button", class: "pill line", onclick: () => saveImage(i, "share") }, line(ICON.share), "이미지 공유")), i ? el("button", { type: "button", class: "link", onclick: savePdf }, "티켓북 전체 PDF") : null);

function render(dir = 0) {
  const list = book(), last = list.length + 1; S.page = Math.min(S.page, last);
  const inBook = S.view === "book", i = S.page;
  ui.left.replaceChildren(inBook ? "☰ 목차" : "← 티켓북");
  ui.where.textContent = !inBook ? `${S.year} 영화 티켓북` : S.scroll ? `전체 ${list.length}편` : i === 0 ? "표지" : i === last ? "총결산 영수증" : `#${pad(i)} / ${list.length}편`;
  ui.years.replaceChildren(...YEARS.map((y) => el("button", { type: "button", "aria-pressed": String(y === S.year), onclick: () => { S.year = y; S.page = 0; S.f = blankFilter(); try { localStorage.setItem("tb-year", y); } catch {} render(); } }, String(y))));
  ui.mode.hidden = !inBook || !list.length; ui.mode.textContent = S.scroll ? "↔ 한 장씩 보기" : "↕ 스크롤로 보기";
  ui.nav.hidden = !inBook || S.scroll; ui.fill.style.width = (i / last) * 100 + "%"; ui.prev.disabled = i === 0; ui.next.disabled = i === last; ui.mid.textContent = i === last ? "표지" : "총결산";
  const first = !list.length ? el("button", { type: "button", class: "pill go wide", onclick: () => openForm() }, "+ 첫 티켓 만들기") : null;
  const body = !inBook ? indexView() : S.scroll ? el("div", { class: "pages" }, Array.from({ length: last + 1 }, (_, n) => makePage(list, n))) : el("div", { class: "pages" + (dir ? (dir > 0 ? " in-r" : " in-l") : "") }, makePage(list, i), first && i === 0 ? el("div", { class: "under" }, first) : actions(i));
  ui.stage.replaceChildren(body); ui.stage.scrollTop = 0;
}

export async function mount(node) {
  root = node; node.replaceChildren();
  const b = (cls, fn, ...k) => el("button", { type: "button", class: cls, onclick: fn }, k);
  ui = { left: b("ghost", () => go(S.view === "book" ? "index" : "book")), where: el("span", { class: "where mono" }), years: el("div", { class: "years", role: "group", "aria-label": "연도" }), mode: b("ghost small", () => { S.scroll = !S.scroll; render(); }), stage: el("main", { class: "stage" }), fill: el("span"), prev: b("pill line", () => turn(-1), "← 이전"), mid: b("ghost", () => { const end = book().length + 1; go("book", S.page === end ? 0 : end); }), next: b("pill white", () => turn(1), "다음 →") };
  ui.nav = el("nav", {}, el("div", { class: "progress" }, ui.fill), el("div", { class: "turn" }, ui.prev, ui.mid, ui.next));
  node.append(el("header", {}, el("div", { class: "line" }, ui.left, ui.where, b("pill go add", () => openForm(), "+ 티켓")), el("div", { class: "line" }, ui.years, ui.mode)), ui.stage, ui.nav);
  if (inApp) { let off = false; try { off = sessionStorage.getItem("tb-inapp"); } catch {} if (!off) { const bar = el("div", { class: "inapp" }, el("p", {}, "앱 안에서 열면 기록이 여기에만 남아요. 오른쪽 위 메뉴에서 사파리나 크롬으로 열어 주세요."), b("", async () => { try { await navigator.clipboard.writeText(location.href); toast("링크를 복사했어요"); } catch { toast("주소창의 링크를 복사해 주세요"); } }, "링크 복사"), b("", () => { bar.remove(); try { sessionStorage.setItem("tb-inapp", 1); } catch {} }, "닫기")); node.prepend(bar); } }
  addEventListener("keydown", (e) => { if (root.querySelector(".veil") || S.view !== "book" || S.scroll || /input|textarea|select/i.test(e.target.localName)) return; if (e.key === "ArrowRight") turn(1); if (e.key === "ArrowLeft") turn(-1); });
  let x0 = null, y0; ui.stage.addEventListener("touchstart", (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
  ui.stage.addEventListener("touchend", (e) => { if (x0 == null || S.view !== "book" || S.scroll) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.8) turn(dx < 0 ? 1 : -1); }, { passive: true });
  try { const y = Number(localStorage.getItem("tb-year")); if (YEARS.includes(y)) S.year = y; } catch {}
  S.all = (await store.load()).map(store.cleanTicket).filter(Boolean); render();
  if (!store.persistent) toast("이 브라우저에서는 기록이 저장되지 않아요. 비공개 창이라면 일반 창에서 열어 주세요.", 7000);
}
