/* 포스터: 비율을 그대로 둔 채 알맞은 크기로 줄여 티켓과 함께 보관하고, 포스터 색에서 종이 색을 고른다 */
const PAPERS = [[356, "#F5CBCD"], [18, "#F6D5C6"], [42, "#F6E6C4"], [68, "#E9EBC6"], [150, "#CBEFDB"], [205, "#CCDEEE"], [245, "#D8D4F5"], [305, "#F0CFEC"]];

const loadImage = (src) => new Promise((ok, no) => {
  const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("사진을 열지 못했어요.")); i.src = src;
});

function paperFrom(canvas) {
  const c = document.createElement("canvas"); c.width = 32; c.height = 48;
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(canvas, 0, 0, 32, 48);
  const d = x.getImageData(0, 0, 32, 48).data, bins = Array(36).fill(0);
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]], hi = Math.max(r, g, b), lo = Math.min(r, g, b), ch = hi - lo;
    if (ch < 28 || hi < 45) continue;
    let h = hi === r ? ((g - b) / ch) % 6 : hi === g ? (b - r) / ch + 2 : (r - g) / ch + 4;
    bins[Math.floor((((h * 60) + 360) % 360) / 10)] += ch / 255;
  }
  const soft = bins.map((v, i) => v + 0.6 * (bins[(i + 1) % 36] + bins[(i + 35) % 36]));
  const best = Math.max(...soft); if (best < 12) return "#F6E6C4";   // 흑백에 가까운 포스터
  const hue = soft.indexOf(best) * 10 + 5, far = (a) => Math.min(Math.abs(a - hue), 360 - Math.abs(a - hue));
  return PAPERS.reduce((a, b) => (far(b[0]) < far(a[0]) ? b : a))[1];
}

export async function posterFromBlob(blob) {
  if (!/^image\//.test(blob.type) && blob.type) throw new Error("사진 파일만 올릴 수 있어요.");
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url), k = Math.min(1, 600 / img.naturalWidth, 1200 / img.naturalHeight);
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    return { poster: c.toDataURL("image/jpeg", 0.88), paper: paperFrom(c) };
  } finally { URL.revokeObjectURL(url); }
}
export async function posterFromUrl(url) {
  const get = () => fetch(url, { signal: AbortSignal.timeout(7000), referrerPolicy: "no-referrer" });
  let r = await get().catch(() => null);
  if (!r?.ok) { await new Promise((ok) => setTimeout(ok, 800)); r = await get(); }
  if (!r.ok) throw new Error("HTTP " + r.status);
  return posterFromBlob(await r.blob());
}
