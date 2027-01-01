/** How alike a compiled version and the pasted image are. Works on plain pixels, so it can be tested outside a browser. */
export type Pixels = { data: ArrayLike<number>; width: number; height: number };
/** What is compared: the ink (everything that is not paper), stretched to a common square, and where it sits in the picture (fractions). */
export type Ink = { fine: Float32Array; coarse: Float32Array; lines: Float32Array; layout: Float32Array; aspect: number; edge: number; colours: Float32Array; marks: Float32Array; box: { x: number; y: number; w: number; h: number } };
type Found = { p: Pixels; bg: number[]; mask: Uint8Array; x0: number; y0: number; w: number; h: number };
const N = 64, CELLS = 16, DIRS = 6, LONG = 256;
/** Fitted on 284 figures with 2 to 6 compiled versions each, to put the version first that DreamSim finds closest. */
const WEIGHT = { fine: 1.663, coarse: 3.317, lines: 2.459, layout: 5.732, aspect: 2.111, edge: 1.576, colours: 1.931, marks: 1.544 };

/** Screenshots often catch a strip of the page's text: marks at the edge, thin, with an empty band before the figure. Returns its width. */
function strip(n: number, at: (i: number) => number): number {
  if (!at(0) && !at(1)) return 0;
  let end = 0; while (end < n && (at(end) || at(end + 1))) end++;
  if (end > .07 * n || end >= n - 1) return 0;
  let gap = 0; while (end + gap < n && !at(end + gap)) gap++;
  return gap >= 3 && end + gap < n ? end : 0;
}
/** The colour along the edge, unless hardly anything else has it: then the edge is the figure's own frame, and the most common colour is the paper. */
function paper({ data: d, width: W, height: H }: Pixels): number[] {
  const edge: number[][] = [[], [], []], add = (x: number, y: number) => { edge.forEach((c, k) => c.push(d[(y * W + x) * 4 + k] ?? 255)); };
  for (let x = 0; x < W; x++) { add(x, 0); add(x, H - 1); } for (let y = 0; y < H; y++) { add(0, y); add(W - 1, y); }
  const bg = edge.map((c) => c.sort((u, v) => u - v)[c.length >> 1] ?? 255), bins = new Map<number, number[]>(); let like = 0;
  for (let i = 0; i < W * H * 4; i += 4) {
    const c = [d[i] ?? 255, d[i + 1] ?? 255, d[i + 2] ?? 255]; if (c.every((v, k) => Math.abs(v - (bg[k] ?? 255)) <= 24)) like++;
    const q = c.reduce((s, v) => s * 16 + (v >> 4), 0), b = bins.get(q); if (b) { b[0] = (b[0] ?? 0) + 1; c.forEach((v, k) => { b[k + 1] = (b[k + 1] ?? 0) + v; }); } else bins.set(q, [1, ...c]);
  }
  if (like > .15 * W * H) return bg;
  let top = [0, ...bg]; for (const b of bins.values()) if ((b[0] ?? 0) > (top[0] ?? 0)) top = b;
  return top.slice(1).map((v) => v / Math.max(1, top[0] ?? 1));
}
function find(p: Pixels, pasted: boolean): Found | null {
  const { data: d, width: W, height: H } = p, bg = pasted ? paper(p) : [255, 255, 255], mask = new Uint8Array(W * H), rows = new Uint32Array(H), cols = new Uint32Array(W);
  const count = () => { rows.fill(0); cols.fill(0); for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (mask[i]) { rows[y] = (rows[y] ?? 0) + 1; cols[x] = (cols[x] ?? 0) + 1; } };
  for (let i = 0; i < W * H; i++) for (let k = 0; k < 3; k++) if (Math.abs((d[i * 4 + k] ?? 0) - (bg[k] ?? 255)) > 24) { mask[i] = 1; break; }
  count();
  if (pasted) {
    const t = strip(H, (i) => rows[i] ?? 0), b = strip(H, (i) => rows[H - 1 - i] ?? 0), l = strip(W, (i) => cols[i] ?? 0), r = strip(W, (i) => cols[W - 1 - i] ?? 0);
    if (t || b || l || r) { for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (y < t || y >= H - b || x < l || x >= W - r) mask[i] = 0; count(); }
  }
  const y0 = rows.findIndex(Boolean), x0 = cols.findIndex(Boolean); if (y0 < 0) return null;
  return { p, bg, mask, x0, y0, w: cols.findLastIndex(Boolean) - x0 + 1, h: rows.findLastIndex(Boolean) - y0 + 1 };
}
/** Differences from the paper colour, averaged over a w x h grid laid on the ink; small pictures are sampled several times per pixel. */
function grid({ p, bg, x0, y0, w, h }: Found, gw: number, gh: number): Float32Array {
  const g = new Float32Array(gw * gh * 3), n = new Uint32Array(gw * gh), mx = Math.max(1, Math.ceil(2 * gw / w)), my = Math.max(1, Math.ceil(2 * gh / h));
  for (let y = 0; y < h * my; y++) {
    const v = Math.min(gh - 1, Math.floor((y + .5) / my / h * gh)), row = (y0 + Math.floor(y / my)) * p.width + x0;
    for (let x = 0; x < w * mx; x++) { const c = v * gw + Math.min(gw - 1, Math.floor((x + .5) / mx / w * gw)), i = (row + Math.floor(x / mx)) * 4; n[c] = (n[c] ?? 0) + 1; for (let k = 0; k < 3; k++) g[c * 3 + k] = (g[c * 3 + k] ?? 0) + ((bg[k] ?? 255) - (p.data[i + k] ?? 0)) / 255; }
  }
  n.forEach((c, i) => { if (c) for (let k = 0; k < 3; k++) g[i * 3 + k] = (g[i * 3 + k] ?? 0) / c; });
  return g;
}
function blur(g: Float32Array, r: number): Float32Array {
  let a = g;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 0], [0, 1]] as const) {
    const o = new Float32Array(a.length);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) for (let k = 0; k < 3; k++) { let s = 0; for (let d = -r; d <= r; d++) { const u = x + d * dx, v = y + d * dy; if (u >= 0 && u < N && v >= 0 && v < N) s += a[(v * N + u) * 3 + k] ?? 0; } o[(y * N + x) * 3 + k] = s / (2 * r + 1); }
    a = o;
  }
  return a;
}
/** Which way the lines run in each part of the picture, and how much line there is in all. */
function strokes(f: Found): { lines: Float32Array; layout: Float32Array; edge: number } {
  const k = Math.min(1, LONG / Math.max(f.w, f.h)), w = Math.max(4, Math.round(f.w * k)), h = Math.max(4, Math.round(f.h * k)), g = grid(f, w, h), a = new Float32Array(CELLS * CELLS * DIRS), b = new Float32Array(16 * DIRS); let edge = 0;
  const at = (x: number, y: number, q: number) => x < 0 || y < 0 || x >= w || y >= h ? 0 : g[(y * w + x) * 3 + q] ?? 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let gx = 0, gy = 0, m = 0; for (let q = 0; q < 3; q++) { const u = at(x + 1, y, q) - at(x - 1, y, q), v = at(x, y + 1, q) - at(x, y - 1, q); if (u * u + v * v > m) { m = u * u + v * v; gx = u; gy = v; } }
    m = Math.min(Math.sqrt(m), .5); if (m < .08) continue; edge += m;
    let t = Math.atan2(gy, gx) / Math.PI * DIRS; if (t < 0) t += DIRS;
    const d = Math.floor(t), fd = t - d, u = (x + .5) / w * CELLS - .5, v = (y + .5) / h * CELLS - .5, u0 = Math.floor(u), v0 = Math.floor(v);
    for (const [cx, wx] of [[u0, 1 - u + u0], [u0 + 1, u - u0]] as const) for (const [cy, wy] of [[v0, 1 - v + v0], [v0 + 1, v - v0]] as const) {
      if (cx < 0 || cy < 0 || cx >= CELLS || cy >= CELLS) continue;
      for (const [o, wo] of [[d % DIRS, 1 - fd], [(d + 1) % DIRS, fd]] as const) { const s = m * wx * wy * wo, i = (cy * CELLS + cx) * DIRS + o, j = ((cy >> 2) * 4 + (cx >> 2)) * DIRS + o; a[i] = (a[i] ?? 0) + s; b[j] = (b[j] ?? 0) + s; }
    }
  }
  return { lines: a.map(Math.sqrt), layout: b.map(Math.sqrt), edge: edge / (w + h) };
}
/** Shares of the ink's colours, each pixel spread over its 8 nearest of 125 colours. */
function colours({ p, bg, mask }: Found): Float32Array {
  const h = new Float32Array(125); let n = 0;
  mask.forEach((m, i) => {
    if (!m) return; n++; const c = [0, 1, 2].map((k) => Math.max(0, Math.min(3.999, ((p.data[i * 4 + k] ?? 0) - (bg[k] ?? 255) + 255) / 255 * 4)));
    for (let e = 0; e < 8; e++) { let w = 1, j = 0; c.forEach((v, k) => { const f = Math.floor(v), s = e >> k & 1; w *= s ? v - f : 1 - v + f; j = j * 5 + f + s; }); h[j] = (h[j] ?? 0) + w; }
  });
  return h.map((v) => v / Math.max(1, n));
}
/** How many connected marks there are of each size (letters, nodes, frames): tells small labels from large ones and sees overlaps. */
function marks({ p: { width: W, height: H }, mask, w, h }: Found): Float32Array {
  const left = mask.slice(), todo: number[] = [], out = new Float32Array(8);
  for (let i = 0; i < left.length; i++) {
    if (!left[i]) continue; let x0 = W, x1 = 0, y0 = H, y1 = 0, n = 0; todo.push(i); left[i] = 0;
    for (let q = todo.pop(); q != null; q = todo.pop()) {
      const x = q % W, y = (q - x) / W; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) if (left[v * W + u]) { left[v * W + u] = 0; todo.push(v * W + u); }
    }
    if (n >= 3) { const b = Math.max(0, Math.min(7, Math.round(Math.log2(Math.max(x1 - x0, y1 - y0) / Math.max(w, h) + 1e-3) + 8))); out[b] = (out[b] ?? 0) + 1; }
  }
  return out;
}
/** `pasted` is for the user's image: its paper may be tinted and a strip of page text may sit at its edge. Compiled versions are drawn on white. */
export function inkOf(p: Pixels, pasted = false): Ink | null {
  const f = find(p, pasted); if (!f) return null; const g = grid(f, N, N);
  return { fine: blur(g, 1), coarse: blur(g, 7), ...strokes(f), aspect: f.w / f.h, colours: colours(f), marks: marks(f), box: { x: f.x0 / p.width, y: f.y0 / p.height, w: f.w / p.width, h: f.h / p.height } };
}
function dots(a: Float32Array, b: Float32Array): [number, number, number] { let ab = 0, aa = 0, bb = 0; a.forEach((v, i) => { const w = b[i] ?? 0; ab += v * w; aa += v * v; bb += w * w; }); return [ab, aa, bb]; }
const dice = (a: Float32Array, b: Float32Array) => { const [ab, aa, bb] = dots(a, b); return Math.max(0, 2 * ab / (aa + bb + 1e-9)); };
const angle = (a: Float32Array, b: Float32Array) => { const [ab, aa, bb] = dots(a, b); return ab / Math.sqrt(aa * bb + 1e-12); };
const ratio = (a: number, b: number) => 1 - Math.min(2, Math.abs(Math.log((a + 1e-4) / (b + 1e-4))));
const shared = (a: Float32Array, b: Float32Array) => { let lo = 0, hi = 0; a.forEach((v, i) => { const w = b[i] ?? 0; lo += Math.min(v, w); hi += Math.max(v, w); }); return [lo, lo / Math.max(1e-9, hi)] as const; };
/** Only good for putting versions of the same image in order: 1 is the same picture, and 0 stands for no picture at all. */
export function similarity(a: Ink | null, b: Ink | null): number {
  if (!a || !b) return 0;
  const s = { fine: dice(a.fine, b.fine), coarse: dice(a.coarse, b.coarse), lines: angle(a.lines, b.lines), layout: angle(a.layout, b.layout), aspect: ratio(a.aspect, b.aspect), edge: ratio(a.edge, b.edge), colours: shared(a.colours, b.colours)[0], marks: shared(a.marks, b.marks)[1] };
  let sum = 0, all = 0; for (const k of Object.keys(WEIGHT) as (keyof typeof WEIGHT)[]) { sum += WEIGHT[k] * s[k]; all += WEIGHT[k]; }
  return Math.max(0, sum / all);
}
