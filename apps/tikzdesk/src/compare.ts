/** Compares the instant preview with the compiled picture: both are cropped to their ink and laid on one grid. */
export type Comparison = { score: number; aspect: number; same: boolean; image: ImageData | null; box: Box };
/** Where the ink sits in the compiled picture, as fractions of its size. */
export type Box = { x: number; y: number; w: number; h: number };
const N = 96;
type Ink = { canvas: HTMLCanvasElement; width: number; height: number; box: Box };

function load(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })), im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error("picture could not be drawn")); };
    im.src = url;
  });
}
/** Without its own width and height an SVG draws at 300x150, so take them from the view box. */
export function sized(svg: string, long: number): string {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml"), el = doc.documentElement, vb = (el.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const w = vb[2], h = vb[3]; if (!w || !h) return svg;
  const k = long / Math.max(w, h); el.setAttribute("width", String(w * k)); el.setAttribute("height", String(h * k));
  return new XMLSerializer().serializeToString(doc);
}
const ink = async (svg: string): Promise<Ink | null> => inkOf(await load(sized(svg, 720)));
function inkOf(im: HTMLImageElement): Ink | null {
  const c = document.createElement("canvas"); c.width = Math.max(1, im.width); c.height = Math.max(1, im.height);
  const g = c.getContext("2d", { willReadFrequently: true }); if (!g) return null;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, i += 4) if ((d[i] ?? 255) < 243 || (d[i + 1] ?? 255) < 243 || (d[i + 2] ?? 255) < 243) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, o = document.createElement("canvas"); o.width = w; o.height = h; o.getContext("2d")?.drawImage(c, x0, y0, w, h, 0, 0, w, h);
  return { canvas: o, width: w, height: h, box: { x: x0 / c.width, y: y0 / c.height, w: w / c.width, h: h / c.height } };
}
function grid(i: Ink): Float32Array {
  const c = document.createElement("canvas"); c.width = N * 4; c.height = N * 4; const g = c.getContext("2d", { willReadFrequently: true }), out = new Float32Array(N * N * 3); if (!g) return out;
  g.imageSmoothingQuality = "high"; g.drawImage(i.canvas, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data;
  for (let y = 0, p = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, p += 4) { const q = ((y >> 2) * N + (x >> 2)) * 3; for (let k = 0; k < 3; k++) out[q + k] = (out[q + k] ?? 0) + (255 - (d[p + k] ?? 255)) / 255 / 16; }
  return out;
}
/** Cells of `a` whose colour lies outside what `b` shows within one cell. The range (not the nearest cell) keeps hairlines that fall between two cells from counting. */
function unmatched(a: Float32Array, b: Float32Array, mark: Uint8Array): [number, number] {
  let miss = 0, all = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const p = (y * N + x) * 3; if (Math.max(a[p] ?? 0, a[p + 1] ?? 0, a[p + 2] ?? 0) < .06) continue;
    let off = 0;
    for (let k = 0; k < 3; k++) {
      let lo = 1, hi = 0;
      for (let v = Math.max(0, y - 1); v <= Math.min(N - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(N - 1, x + 1); u++) { const c = b[(v * N + u) * 3 + k] ?? 0; if (c < lo) lo = c; if (c > hi) hi = c; }
      const c = a[p + k] ?? 0; off = Math.max(off, c - hi, lo - c);
    }
    all++; if (off > LIMITS.colour) { miss++; mark[y * N + x] = 1; }
  }
  return [miss, all];
}
/** Set on 300 judged figures: 113 of 115 clearly wrong previews are caught; 28 of 168 good ones are flagged, many of them for real but small differences (colour, dashes). */
export const LIMITS = { colour: .16, score: .04, aspect: .05 };
export async function compare(preview: string, compiled: string): Promise<Comparison> {
  const [a, b] = await Promise.all([ink(preview), ink(compiled)]);
  return judge(a, b);
}
/** The same check against a picture already drawn to pixels; used to set LIMITS from judged figures. */
export async function compareToImage(preview: string, compiled: HTMLImageElement): Promise<Comparison> { return judge(await ink(preview), inkOf(compiled)); }
function judge(a: Ink | null, b: Ink | null): Comparison {
  if (!a || !b) return { score: a === b ? 0 : 1, aspect: 1, same: a === b, image: null, box: { x: 0, y: 0, w: 1, h: 1 } };
  const mark = new Uint8Array(N * N), ga = grid(a), gb = grid(b), [m1, n1] = unmatched(ga, gb, mark), [m2, n2] = unmatched(gb, ga, mark);
  const score = (m1 + m2) / Math.max(1, n1 + n2), aspect = (a.width / a.height) / (b.width / b.height), image = new ImageData(N, N);
  mark.forEach((v, i) => { if (v) image.data.set([214, 40, 40, 110], i * 4); });
  // One-line figures have no meaningful proportions.
  const thin = Math.min(a.width, a.height, b.width, b.height) < 24;
  return { score, aspect, same: score <= LIMITS.score && (thin || Math.abs(Math.log(aspect)) <= LIMITS.aspect), image, box: b.box };
}
