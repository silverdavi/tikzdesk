import { useCallback, useEffect, useRef, useState } from "react";
import { sized } from "./compare";
import { inkOf, similarity, type Ink, type Pixels } from "./rank";

export type Crop = { x: number; y: number; w: number; h: number };
export type Picture = { name: string; url: string; canvas: HTMLCanvasElement };
export type Candidate = { id: number; state: "writing" | "fixing" | "compiling" | "ok" | "failed"; chars?: number; code?: string; url?: string; score?: number; ink?: Ink | null; size?: [number, number]; why?: string; fixed?: boolean; chosen?: boolean };
type Line = Omit<Candidate, "url" | "score" | "ink" | "size" | "chosen"> & { svg?: string; done?: boolean; error?: string };
export const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };
const MAX_AREA = 1.4e6, MAX_SIDE = 4096; // what the model was measured with
const LOOK = 640; // longest side when pictures are compared, as when the order was fitted

function draw(im: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, k: number): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k)); const g = c.getContext("2d", { willReadFrequently: true });
  if (g) { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; g.drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height); } return c;
}
async function decode(url: string): Promise<HTMLImageElement> { const im = new Image(); im.src = url; try { await im.decode(); } catch { throw new Error("this image could not be read"); } return im; }
const pixels = (c: HTMLCanvasElement): Pixels => { const g = c.getContext("2d", { willReadFrequently: true }); if (!g) throw new Error("no canvas"); return g.getImageData(0, 0, c.width, c.height); };
const small = (c: HTMLCanvasElement) => draw(c, 0, 0, c.width, c.height, Math.min(1, LOOK / Math.max(c.width, c.height)));

export const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
export const isSvg = (f: File) => f.type === "image/svg+xml" || /\.svg$/i.test(f.name);
export const isPicture = (f: File) => isPdf(f) || isSvg(f) || /^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(f.type);

/** Any supported file as plain pixels on white. */
export async function openPicture(f: File, page = 1): Promise<Picture> {
  let blob: Blob = f;
  if (isPdf(f)) {
    const r = await fetch(`/api/pdf?page=${page}`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: f });
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`); blob = await r.blob();
  } else if (isSvg(f)) blob = new Blob([sized(await f.text(), 1200)], { type: "image/svg+xml" });
  const src = URL.createObjectURL(blob);
  try {
    const im = await decode(src), w = im.naturalWidth || 300, h = im.naturalHeight || 150, k = isSvg(f) ? 1200 / Math.max(w, h) : Math.min(1, MAX_SIDE / Math.max(w, h));
    const canvas = draw(im, 0, 0, w, h, k); return { name: f.name || "pasted image", url: canvas.toDataURL("image/png"), canvas };
  } finally { URL.revokeObjectURL(src); }
}
export function cut(p: Picture, c: Crop): HTMLCanvasElement {
  const { width: W, height: H } = p.canvas, w = Math.max(1, c.w * W), h = Math.max(1, c.h * H);
  return draw(p.canvas, c.x * W, c.y * H, w, h, Math.min(1, Math.sqrt(MAX_AREA / (w * h))));
}
export async function drawn(svg: string): Promise<{ url: string; ink: Ink | null; size: [number, number]; canvas: HTMLCanvasElement }> {
  const url = URL.createObjectURL(new Blob([sized(svg, 1200)], { type: "image/svg+xml" })), m = /viewBox="[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)"/.exec(svg.slice(0, 2000)), size: [number, number] = [Number(m?.[1]) || 100, Number(m?.[2]) || 100];
  const im = await decode(url), canvas = draw(im, 0, 0, im.naturalWidth, im.naturalHeight, LOOK / Math.max(im.naturalWidth, im.naturalHeight)); return { url, size, canvas, ink: inkOf(pixels(canvas)) };
}

export type Model = { ready: boolean; name?: string; why?: string };
export function useModel(watch: boolean): Model | null {
  const [m, set] = useState<Model | null>(null);
  useEffect(() => {
    if (!watch) return; let live = true;
    const ask = () => { fetch("/api/model").then((r) => r.json()).then((x: Model) => { if (live) set(x); }, () => { if (live) set({ ready: false, why: "server is off" }); }); };
    ask(); const t = window.setInterval(ask, 5000); return () => { live = false; window.clearInterval(t); };
  }, [watch]);
  return m;
}
export type Job = { image: HTMLCanvasElement; url: string; ink: Ink | null };
/** One conversion at a time; starting another stops the first. */
export function useConvert() {
  const [busy, setBusy] = useState(false), [choosing, setChoosing] = useState(false), [list, setList] = useState<Candidate[]>([]), [error, setError] = useState<string | null>(null), [job, setJob] = useState<Job | null>(null);
  const stop = useRef<AbortController | null>(null), urls = useRef<string[]>([]);
  const cancel = useCallback(() => { stop.current?.abort(); stop.current = null; setBusy(false); setChoosing(false); setList((l) => l.map((c) => c.state === "ok" || c.state === "failed" ? c : { ...c, state: "failed", why: "stopped" })); }, []);
  const clear = useCallback(() => { cancel(); urls.current.forEach((u) => { URL.revokeObjectURL(u); }); urls.current = []; setList([]); setError(null); setJob(null); }, [cancel]);
  const start = useCallback(async (image: HTMLCanvasElement, tries: number) => {
    clear(); const c = new AbortController(); stop.current = c;
    const url = image.toDataURL("image/png"), look = small(image), ink = inkOf(pixels(look), true), done = new Map<number, { score: number; png: string }>();
    setJob({ image, url, ink }); if (!ink) { setError("this part of the image is empty"); return; }
    setBusy(true); setList(Array.from({ length: tries }, (_, id) => ({ id, state: "writing", chars: 0 })));
    const take = async ({ svg, ...l }: Line) => {
      if (l.error) throw new Error(l.error); if (l.done) return;
      let extra: Partial<Candidate> = {};
      if (svg != null) { const d = await drawn(svg); if (c.signal.aborted) { URL.revokeObjectURL(d.url); return; } urls.current.push(d.url); const { canvas, ...rest } = d, score = similarity(ink, d.ink); extra = { ...rest, score }; done.set(l.id, { score, png: canvas.toDataURL("image/png") }); }
      if (!c.signal.aborted) setList((old) => old.map((o) => o.id === l.id ? { ...l, ...extra } : o));
    };
    try {
      const r = await fetch("/api/image", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: url, tries }), signal: c.signal });
      if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = "", ended = false;
      for (;;) { const { value, done } = await rd.read(); if (done) break; buf += value; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = JSON.parse(buf.slice(0, i)) as Line; buf = buf.slice(i + 1); if (l.done) ended = true; await take(l); } }
      if (!ended) throw new Error("the server stopped answering");
    } catch (e) { if (!c.signal.aborted) { setError(e instanceof Error ? e.message : String(e)); setList((l) => l.filter((x) => x.state === "ok" || x.state === "failed")); } }
    if (stop.current !== c) return;
    setBusy(false);
    // The order above misses wrong connections and covered labels. The model sees those, so it may move a version up when it is sure.
    const top = [...done].sort((a, b) => b[1].score - a[1].score || a[0] - b[0]).slice(0, 3);
    if (top.length > 1) {
      setChoosing(true);
      try {
        const r = await fetch("/api/choose", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: look.toDataURL("image/png"), versions: top.map((t) => t[1].png) }), signal: c.signal });
        const { best } = r.ok ? await r.json() as { best: number } : { best: 0 }, id = top[best]?.[0];
        if (best && !c.signal.aborted) setList((l) => l.map((x) => x.id === id ? { ...x, chosen: true } : x));
      } catch { /* the order stays as it is */ }
    }
    if (stop.current === c) { stop.current = null; setChoosing(false); }
  }, [clear]);
  useEffect(() => () => { stop.current?.abort(); }, []);
  return { busy, choosing, list, error, job, start, cancel, clear };
}
/** The model's choice, then the most alike; the rest keep their order. */
export const ranked = (l: Candidate[]) => [...l].sort((a, b) => Number(b.chosen ?? false) - Number(a.chosen ?? false) || (b.score ?? -1) - (a.score ?? -1) || a.id - b.id);
