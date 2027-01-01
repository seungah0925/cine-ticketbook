/* ticket-export.js
 * 화면에 보이는 티켓을 그대로 PNG / PDF로 만든다. 외부 라이브러리 없음.
 * 원리: 화면을 다시 흉내 내 그리지 않고, 브라우저가 계산해 둔 모양(computed style)을
 *       그대로 SVG에 담아 브라우저에게 한 번에 그리게 한다.
 *
 *   await TicketExport.toPng(ticketEl)                        -> Blob (image/png)
 *   await TicketExport.toPdf([coverEl, ...ticketEls, receiptEl], {
 *       onProgress: (done, total) => {}, signal: abortController.signal
 *   })                                                        -> Blob (application/pdf)
 *   TicketExport.save(blob, '파일이름.png')
 *
 * 내보낸 결과에서 빼고 싶은 요소에는 data-export-hide 속성을 붙인다(자리는 유지된다).
 */
const TicketExport = (function () {

  const XHTML = 'http://www.w3.org/1999/xhtml';
  const MAX_AREA = 16000000;   // iPhone 사파리의 캔버스 한도(4096x4096) 안쪽
  const MAX_SIDE = 8192;
  const SKIP = /^(-webkit-locale|-webkit-user|-webkit-tap|inline-size|block-size|(min|max)-(inline|block)-size|inset-|(margin|padding|border)-(inline|block)|border-(start|end)-|scroll-|overscroll|animation|transition|view-transition|view-timeline|timeline|cursor|pointer-events|user-select|touch-action|will-change|content-visibility|contain|perspective-origin|interactivity|caret|app-region|speak|orphans|widows|page|break-|offset-|anchor|position-|zoom|d$|resize|appearance)/;
  const INHERITED = new Set(('color,direction,font-family,font-size,font-style,font-weight,font-stretch,font-variant-ligatures,font-variant-caps,font-variant-numeric,font-variant-east-asian,font-feature-settings,font-variation-settings,font-kerning,font-synthesis-weight,font-optical-sizing,letter-spacing,line-height,list-style-type,list-style-position,list-style-image,text-align,text-align-last,text-indent,text-shadow,text-transform,text-rendering,text-wrap-mode,text-wrap-style,white-space-collapse,white-space,word-break,line-break,word-spacing,overflow-wrap,visibility,writing-mode,text-orientation,quotes,tab-size,hyphens,fill,fill-opacity,fill-rule,stroke,stroke-width,stroke-opacity,stroke-linecap,stroke-linejoin,stroke-dasharray,stroke-dashoffset,stroke-miterlimit,border-collapse,border-spacing,-webkit-text-fill-color,-webkit-text-stroke-width,-webkit-text-stroke-color,-webkit-font-smoothing,text-size-adjust,-webkit-text-size-adjust').split(','));

  const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent) || /iP(hone|ad|od)/.test(navigator.userAgent);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const aborted = (s) => { if (s && s.aborted) throw new DOMException('내보내기를 취소했어요.', 'AbortError'); };

  /* ---------- 파일 -> data URL (한 번 받은 것은 다시 받지 않는다) ---------- */
  const dataCache = new Map();
  const readBlob = (b) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => no(f.error); f.readAsDataURL(b); });
  function toDataUrl(url) {
    if (url.startsWith('data:')) return Promise.resolve(url);
    if (!dataCache.has(url)) {
      const p = fetch(url, { credentials: 'same-origin' }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); }).then(readBlob);
      p.catch(() => dataCache.delete(url));
      dataCache.set(url, p);
    }
    return dataCache.get(url);
  }

  /* 포스터: 화면에 보이는 크기에 맞춘 사본을 쓴다. 비율은 원본 그대로 둔다. */
  const imgCache = new Map();
  async function imageData(img, scale) {
    const src = img.currentSrc || img.src;
    if (!src) return '';
    if (img.loading === 'lazy') img.loading = 'eager';
    if (!img.complete) await new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); });
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const need = Math.max(img.clientWidth / (nw || 1), img.clientHeight / (nh || 1)) * scale;
    const key = src + '|' + (need >= 0.8 ? 1 : Math.ceil(need * 10));
    if (!imgCache.has(key)) {
      const p = (async () => {
        const raw = await toDataUrl(src);
        if (!nw || need >= 0.8 || /^data:image\/svg/.test(raw)) return raw;
        const k = Math.ceil(need * 10) / 10;
        const bmp = new Image(); bmp.src = raw; await bmp.decode();
        const c = document.createElement('canvas');
        c.width = Math.round(nw * k); c.height = Math.round(nh * k);
        const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
        x.drawImage(bmp, 0, 0, c.width, c.height);
        return c.toDataURL(/^data:image\/(png|webp|gif)/.test(raw) ? 'image/png' : 'image/jpeg', 0.92);
      })();
      p.catch(() => imgCache.delete(key));
      imgCache.set(key, p);
    }
    try { return await imgCache.get(key); }
    catch (e) { throw new Error('포스터를 불러오지 못했어요: ' + (img.alt || src.slice(0, 80)) + ' (' + e.message + ')'); }
  }
  async function inlineUrls(css) {
    const urls = [...css.matchAll(/url\((["']?)(.*?)\1\)/g)];
    for (const m of urls) {
      if (!m[2] || m[2].startsWith('data:') || m[2].includes('#')) continue;
      css = css.split(m[0]).join('url("' + await toDataUrl(new URL(m[2], document.baseURI).href) + '")');
    }
    return css;
  }

  /* ---------- 글꼴: 티켓에 실제로 쓰인 글자의 조각만 담는다 ---------- */
  let facesPromise = null;
  function parseRange(r) {
    if (!r) return null;
    return r.split(',').map((t) => {
      t = t.trim().replace(/^u\+/i, '');
      if (t.includes('?')) return [parseInt(t.replace(/\?/g, '0'), 16), parseInt(t.replace(/\?/g, 'F'), 16)];
      const [a, b] = t.split('-'); return [parseInt(a, 16), parseInt(b || a, 16)];
    });
  }
  const clean = (s) => s.replace(/["']/g, '').trim().toLowerCase();
  async function collectFaces() {
    const faces = [];
    const walk = async (rules, base) => {
      for (const r of rules) {
        if (r.type === 3) { await sheet(r.styleSheet, new URL(r.href, base).href); }
        else if (r.type === 5) {
          const s = r.style, src = s.getPropertyValue('src');
          const list = [...src.matchAll(/url\((["']?)(.*?)\1\)(?:\s*format\((["']?)(.*?)\3\))?/g)];
          const pick = list.find((m) => /woff2/.test((m[4] || '') + m[2])) || list[0];
          if (!pick) continue;
          faces.push({ family: clean(s.getPropertyValue('font-family')), weight: s.getPropertyValue('font-weight') || '400', style: s.getPropertyValue('font-style') || 'normal', range: parseRange(s.getPropertyValue('unicode-range')), rangeText: s.getPropertyValue('unicode-range'), url: pick[2].startsWith('data:') ? pick[2] : new URL(pick[2], base).href });
        } else if (r.cssRules) await walk(r.cssRules, base);
      }
    };
    const sheet = async (ss, href) => {
      const base = (ss && ss.href) || href || document.baseURI;
      let rules = null;
      try { rules = ss && ss.cssRules; } catch (e) { /* 다른 주소의 CSS */ }
      if (!rules) {
        try {
          const text = await (await fetch(base)).text();
          const tmp = new CSSStyleSheet(); tmp.replaceSync(text); rules = tmp.cssRules;
          for (const m of text.matchAll(/@import\s+(?:url\()?["']?([^"')]+)/g)) await sheet(null, new URL(m[1], base).href);
        } catch (e) { console.warn('[TicketExport] 글꼴 CSS를 읽지 못함:', base); return; }
      }
      await walk(rules, base);
    };
    for (const ss of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) await sheet(ss);
    return faces;
  }
  async function fontCss(used) {
    const faces = await (facesPromise = facesPromise || collectFaces());
    const jobs = [];
    for (const f of faces) {
      const u = used.get(f.family); if (!u) continue;
      const [lo, hi] = (() => { const w = f.weight.replace('normal', '400').replace('bold', '700').split(/\s+/).map(Number); return [w[0], w[1] || w[0]]; })();
      // 가변 글꼴이 아니면 실제로 쓰인 굵기에 가장 가까운 것만
      if (lo === hi) {
        const mine = faces.filter((g) => g.family === f.family && g.style === f.style).map((g) => parseInt(g.weight.replace('normal', '400').replace('bold', '700'), 10));
        const near = [...u.weights].some((w) => { const below = mine.filter((m) => m <= w), above = mine.filter((m) => m >= w); const best = mine.includes(w) ? w : w > 500 ? (above.length ? Math.min(...above) : Math.max(...below)) : (below.length ? Math.max(...below) : Math.min(...above)); return best === lo; });
        if (!near) continue;
      }
      if (f.range && ![...u.chars].some((c) => f.range.some(([a, b]) => c >= a && c <= b))) continue;
      jobs.push(toDataUrl(f.url).then((d) => `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:${f.style};src:url(${d})${f.rangeText ? ';unicode-range:' + f.rangeText : ''}}`, () => ''));
    }
    return (await Promise.all(jobs)).join('');
  }

  /* ---------- 화면 요소 -> SVG ---------- */
  let PROPS = null; const defaults = new Map(); let sandbox = null;
  function defaultStyle(el) {
    const key = el.namespaceURI + el.localName;
    if (!defaults.has(key)) {
      if (!sandbox) { sandbox = document.createElement('iframe'); sandbox.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;left:-9999px'; sandbox.setAttribute('aria-hidden', 'true'); document.body.appendChild(sandbox); }
      const d = sandbox.contentDocument, n = d.createElementNS(el.namespaceURI, el.localName);
      d.body.appendChild(n);
      const cs = sandbox.contentWindow.getComputedStyle(n), o = {};
      for (const p of PROPS) o[p] = cs.getPropertyValue(p);
      // 브라우저 기본값이 em 단위(h1, p 등)라 글자 크기에 따라 달라지는 것들은 항상 직접 적는다
      for (const p of PROPS) if (/^(margin|padding)-/.test(p)) o[p] = '0px'; else if (p === 'font-size') o[p] = '';
      n.remove(); defaults.set(key, o);
    }
    return defaults.get(key);
  }
  function singleLine(el) {
    if (!el.firstChild || [...el.childNodes].some((n) => n.nodeType !== 3)) return false;
    const r = document.createRange(); r.selectNodeContents(el);
    const tops = new Set([...r.getClientRects()].map((b) => Math.round(b.top)));
    return tops.size === 1;
  }

  async function buildSvg(root, scale) {
    if (!PROPS) PROPS = [...getComputedStyle(document.body)].filter((p) => !SKIP.test(p) && !p.startsWith('--'));
    const w = root.offsetWidth, h = root.offsetHeight;
    if (!w || !h) throw new Error('티켓이 화면에 그려지지 않은 상태예요.');
    const classes = new Map(), pseudo = [], used = new Map(), defs = [], waits = [];

    const note = (cs, text) => {
      for (const fam of cs.getPropertyValue('font-family').split(',').map(clean)) {
        let u = used.get(fam); if (!u) used.set(fam, u = { weights: new Set(), chars: new Set() });
        u.weights.add(parseInt(cs.getPropertyValue('font-weight'), 10) || 400);
        for (const ch of text) u.chars.add(ch.codePointAt(0));
      }
    };
    const read = (cs, def, pcs) => {
      const out = {}; let css = '';
      for (const p of PROPS) {
        const v = out[p] = cs.getPropertyValue(p);
        if (v === '') continue;
        if (v !== def[p] || (INHERITED.has(p) && pcs && pcs[p] !== v)) css += p + ':' + v + ';';
      }
      return [out, css];
    };
    const defIds = new Set();
    const addDef = (id) => { const t = id && !defIds.has(id) && document.getElementById(id); if (t && !root.contains(t)) { defIds.add(id); defs.push(t.cloneNode(true)); } };
    const classFor = (css) => { if (!classes.has(css)) classes.set(css, 'x' + classes.size); return classes.get(css); };

    const visit = (src, pcs) => {
      if (src.nodeType === 3) return document.createTextNode(src.data);
      if (src.nodeType !== 1 || /^(script|style|noscript|template)$/i.test(src.localName)) return null;
      const cs = getComputedStyle(src);
      if (cs.display === 'none') return null;
      let [vals, css] = read(cs, defaultStyle(src), pcs);
      for (const m of css.matchAll(/url\(["']?[^"')]*#([^"')]+)["']?\)/g)) addDef(m[1]);   // 그라데이션, 클립 등
      css = css.replace(/url\(["']?[^"')]*(#[^"')]+)["']?\)/g, 'url("$1")');
      if (src === root) css += `margin:0;position:relative;inset:auto;transform:none;translate:none;scale:none;rotate:none;opacity:1;box-shadow:none;float:none;width:${w}px;height:${h}px;box-sizing:border-box;`;
      if (src.hasAttribute('data-export-hide')) css += 'visibility:hidden;';
      if (singleLine(src)) css += 'white-space:nowrap;';
      let out;
      if (src.localName === 'canvas') { out = document.createElementNS(XHTML, 'img'); out.setAttribute('src', src.toDataURL()); }
      else out = src.cloneNode(false);
      for (const a of [...out.attributes]) if (/^(on|style$|srcset$|sizes$|loading$|data-|aria-)/.test(a.name)) out.removeAttribute(a.name);
      if (src.localName === 'img') waits.push(imageData(src, scale).then((d) => out.setAttribute('src', d)));
      if (src.localName === 'use') {
        addDef((src.getAttribute('href') || src.getAttribute('xlink:href') || '').slice(1));
      }
      let own = ''; for (const n of src.childNodes) if (n.nodeType === 3) own += n.data;
      if (/^(input|textarea|select)$/.test(src.localName)) { own += src.value; out.setAttribute('value', src.value); if (src.localName === 'textarea') out.textContent = src.value; }
      if (own.trim()) note(cs, cs.textTransform === 'none' ? own : own + own.toUpperCase() + own.toLowerCase());
      const cls = classFor(css);
      const names = [cls];
      for (const ps of ['::before', '::after']) {
        const q = getComputedStyle(src, ps), c = q.getPropertyValue('content');
        if (!c || c === 'none' || c === 'normal') continue;
        const [, pc] = read(q, defaultStyle(document.createElementNS(XHTML, 'span')), vals);
        const n = 'p' + pseudo.length; names.push(n);
        pseudo.push(`.${n}${ps}{${pc}content:${c};}`); note(q, c);
      }
      out.setAttribute('class', names.join(' '));
      if (src.localName !== 'textarea') for (const k of src.childNodes) { const n = visit(k, vals); if (n) out.appendChild(n); }
      return out;
    };
    const node = visit(root, null);
    const rr = root.getBoundingClientRect(), z = rr.width / w || 1, probes = [];
    const probe = (b) => { if (b.width > 1 && b.height > 1) probes.push([(b.left - rr.left) / z, (b.top - rr.top) / z, b.width / z, b.height / z]); };
    const tw = document.createTreeWalker(root, 5), rg = document.createRange();
    for (let n = tw.currentNode; n; n = tw.nextNode()) {
      if (n.nodeType === 1) { if (n.localName === 'img' && n.naturalWidth) probe(n.getBoundingClientRect()); continue; }
      const pe = n.parentElement;
      if (!n.data.trim() || pe.closest('[data-export-hide],script,style') || getComputedStyle(pe).visibility === 'hidden') continue;
      for (let i = 0; i < n.data.length; i++) { const cc = n.data.charCodeAt(i); if (cc <= 32 || cc === 160 || (cc >= 0x200b && cc <= 0x200f) || (cc >= 0xd800 && cc <= 0xdfff) || cc === 0xfe0f) continue; rg.setStart(n, i); rg.setEnd(n, i + 1); probe(rg.getBoundingClientRect()); }
    }
    await Promise.all(waits);
    let css = [...classes].map(([c, n]) => `.${n}{${c}}`).join('') + pseudo.join('');
    css = await fontCss(used) + await inlineUrls(css);

    const wrap = document.createElementNS(XHTML, 'div');
    const st = document.createElementNS(XHTML, 'style'); st.textContent = '*{margin:0;padding:0}' + css; wrap.appendChild(st);
    if (defs.length) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('style', 'position:absolute;width:0;height:0'); defs.forEach((d) => s.appendChild(d)); wrap.appendChild(s); }
    wrap.appendChild(node);
    const body = new XMLSerializer().serializeToString(wrap).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    return { w, h, body, probes };
  }

  /* y0~y1(화면 px) 구간을 캔버스에 그린다 */
  async function paint(svg, y0, y1, scale, canvas, bg) {
    const W = Math.round(svg.w * scale), H = Math.round((y1 - y0) * scale);
    const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 ${y0} ${svg.w} ${y1 - y0}"><foreignObject x="0" y="0" width="${svg.w}" height="${svg.h}">${svg.body}</foreignObject></svg>`;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    await img.decode().catch(() => new Promise((ok, no) => { if (img.complete && img.naturalWidth) return ok(); img.onload = ok; img.onerror = () => no(new Error('티켓을 그리지 못했어요.')); }));
    canvas.width = W; canvas.height = H;
    const x = canvas.getContext('2d');
    svg.viewH = y1 - y0;
    const draw = () => { x.clearRect(0, 0, W, H); if (bg) { x.fillStyle = bg; x.fillRect(0, 0, W, H); } x.drawImage(img, 0, 0, W, H); };
    await settle(img, svg, y0);
    draw();
  }
  /* SVG 안의 글꼴과 사진은 첫 그리기 뒤에 늦게 뜨는 일이 있다.
     글자와 사진이 있어야 할 자리에 실제로 무언가 그려졌는지 확인한 다음에만 넘어간다. */
  async function settle(img, svg, y0) {
    const c = document.createElement('canvas'), k = Math.min(1, Math.sqrt(MAX_AREA / 4 / (svg.w * svg.h)));
    const W = c.width = Math.round(svg.w * k), H = c.height = Math.round(Math.min(svg.h, svg.viewH) * k);
    const x = c.getContext('2d', { willReadFrequently: true });
    let left = svg.probes.map((r) => [r[0], r[1] - y0, r[2], r[3]]).filter((r) => r[1] >= 0 && r[1] + r[3] <= svg.viewH && r[0] >= 0 && r[0] + r[2] <= svg.w), last = -1, since = performance.now();
    for (let t = 0; left.length; t++) {
      x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(img, 0, 0, W, H);
      const d = x.getImageData(0, 0, W, H).data;
      left = left.filter(([rx, ry, rw, rh]) => {
        let lo = 255, hi = 0;
        const x1 = Math.min(W, Math.ceil((rx + rw) * k)), y1 = Math.min(H, Math.ceil((ry + rh) * k));
        for (let yy = Math.floor(ry * k); yy < y1; yy++) for (let xx = Math.floor(rx * k); xx < x1; xx++) { const i = (yy * W + xx) * 4, v = d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1; if (v < lo) lo = v; if (v > hi) hi = v; }
        return hi - lo < 22;
      });
      if (!left.length) break;
      const now = performance.now();
      if (left.length !== last) { last = left.length; since = now; } else if (now - since > (isSafari ? 900 : 500)) break;  // 원래 잉크가 없는 글자
      await sleep(Math.min(60, 8 + t * 8));
    }
    c.width = c.height = 0;
  }
  const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob((b) => b ? ok(b) : no(new Error('이미지를 저장하지 못했어요.')), type, q));

  async function toPng(el, { scale = 3 } = {}) {
    await document.fonts.ready;
    const w = el.offsetWidth, h = el.offsetHeight;
    scale = Math.min(scale, Math.sqrt(MAX_AREA / (w * h)), 16000 / h);
    const c = document.createElement('canvas');
    await paint(await buildSvg(el, scale), 0, h, scale, c, null);
    const b = await toBlob(c, 'image/png'); c.width = c.height = 0; return b;
  }

  /* ---------- PDF: 쪽마다 티켓 크기 그대로, 사진(JPEG)을 그대로 끼워 넣는다 ---------- */
  async function toPdf(items, { scale = 2, quality = 0.9, background = '#17130F', onProgress, signal } = {}) {
    await document.fonts.ready;
    const parts = [], offsets = []; let pos = 0, objs = 2; const pages = [];
    const put = (x) => { const b = typeof x === 'string' ? new TextEncoder().encode(x) : x; parts.push(b); pos += b.size ?? b.length; };
    const obj = (id, head, stream) => { offsets[id] = pos; put(`${id} 0 obj\n${head}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
    put('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
    const canvas = document.createElement('canvas');
    for (let i = 0; i < items.length; i++) {
      aborted(signal);
      const el = typeof items[i] === 'function' ? await items[i]() : items[i];
      const svg = await buildSvg(el, scale);
      const step = Math.floor(Math.min(MAX_SIDE / scale, MAX_AREA / (svg.w * scale * scale)));
      const k = Math.min(0.75, 14400 / svg.h);           // 화면 px -> pt, PDF 한 쪽 최대 높이 14400pt
      const PW = (svg.w * k).toFixed(2), PH = (svg.h * k).toFixed(2);
      let draw = '', res = '';
      for (let y = 0, n = 0; y < svg.h; y += step, n++) {
        aborted(signal);
        const y1 = Math.min(svg.h, y + step);
        await paint(svg, y, y1, scale, canvas, background);
        const jpg = await toBlob(canvas, 'image/jpeg', quality), id = ++objs;
        obj(id, `<</Type/XObject/Subtype/Image/Width ${canvas.width}/Height ${canvas.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.size}>>`, jpg);
        draw += `q ${PW} 0 0 ${((y1 - y) * k).toFixed(3)} 0 ${((svg.h - y1) * k).toFixed(3)} cm /I${n} Do Q\n`; res += `/I${n} ${id} 0 R `;
      }
      const cid = ++objs; obj(cid, `<</Length ${draw.length}>>`, draw);
      const pid = ++objs; obj(pid, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PW} ${PH}]/Resources<</XObject<<${res}>>>>/Contents ${cid} 0 R>>`);
      pages.push(pid);
      if (onProgress) onProgress(i + 1, items.length);
      await sleep(0);                                     // 진행 표시와 취소 버튼이 멈추지 않게
    }
    canvas.width = canvas.height = 0;
    obj(1, '<</Type/Catalog/Pages 2 0 R>>');
    obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((p) => p + ' 0 R').join(' ')}]>>`);
    const xref = pos; let t = `xref\n0 ${objs + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objs; i++) t += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    put(t + `trailer\n<</Size ${objs + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  function save(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  return { toPng, toPdf, save };
})();
export default TicketExport;
