import { useCallback, useEffect, useRef, useState } from "react";

export type Hunk = { line: number; from: number; to: number; insert: string; old: string[]; now: string[] };
export type Fix = { by: "rules" | "model"; code: string; notes: string[]; url: string; hunks: Hunk[] };
export type FixState = { state: "idle" } | { state: "trying" } | { state: "asking"; round: number; chars: number } | { state: "checking" } | { state: "ok"; fix: Fix } | { state: "none"; why: string; asked: boolean };
type Line = { state: "trying" | "asking" | "checking" | "ok" | "none" | "fine"; by?: "rules" | "model"; code?: string; notes?: string[]; svg?: string; why?: string; asked?: boolean; round?: number; chars?: number };

/** Places of the longest run of pieces that both lists share, in order. */
function common(X: string[], Y: string[]): [number, number][] {
  if (X.length * Y.length > 4e6) return [];
  const pairs: [number, number][] = [], W = Y.length + 1, T = new Uint16Array((X.length + 1) * W), t = (k: number) => T[k] ?? 0;
  for (let i = X.length - 1; i >= 0; i--) for (let j = Y.length - 1; j >= 0; j--) T[i * W + j] = X[i] === Y[j] ? t((i + 1) * W + j + 1) + 1 : Math.max(t((i + 1) * W + j), t(i * W + j + 1));
  for (let i = 0, j = 0; i < X.length && j < Y.length;) { if (X[i] === Y[j]) pairs.push([i++, j++]); else if (t((i + 1) * W + j) >= t(i * W + j + 1)) i++; else j++; }
  return pairs;
}
/** What changed, whole lines at a time. `from`/`to` are positions in the old text. */
export function hunksOf(a: string, b: string): Hunk[] {
  const A = a.split("\n"), B = b.split("\n"); let p = 0, e = 0;
  while (p < A.length && p < B.length && A[p] === B[p]) p++;
  while (e < A.length - p && e < B.length - p && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const X = A.slice(p, A.length - e), Y = B.slice(p, B.length - e), pairs = common(X, Y);
  const at = [0]; for (const l of A) at.push((at[at.length - 1] ?? 0) + l.length + 1);
  const out: Hunk[] = []; let i = 0, j = 0;
  for (const [x, y] of [...pairs, [X.length, Y.length] as const]) {
    if (x > i || y > j) {
      const old = X.slice(i, x), now = Y.slice(j, y), s = p + i, n = s + old.length, last = n >= A.length; // the last line has no line break of its own
      const from = last && old.length === 0 ? a.length : last && now.length === 0 ? Math.max(0, (at[s] ?? 0) - 1) : at[s] ?? 0, to = last ? a.length : at[n] ?? a.length;
      out.push({ line: s + 1, old, now, from, to, insert: last ? (old.length === 0 ? "\n" : "") + now.join("\n") : now.map((l) => `${l}\n`).join("") });
    }
    i = x + 1; j = y + 1;
  }
  return out;
}
/** `text` in pieces, each marked if `other` does not have it. */
export function marks(text: string, other: string): { text: string; hot: boolean }[] {
  const cut = (s: string) => s.match(/\\?[a-zA-Z]+|[\d.]+|\s+|./g) ?? [], X = cut(text), same = new Set(common(X, cut(other)).map((p) => p[0])), out: { text: string; hot: boolean }[] = [];
  X.forEach((w, i) => { const last = out[out.length - 1], hot = !same.has(i); if (last?.hot === hot) last.text += w; else out.push({ text: w, hot }); });
  return out;
}

const WAIT_MS = 600; // after the compiler has answered, so it stays quiet while you type
/** Looks for a fix as soon as `broken` holds, and asks the model only when told to. Any edit drops the answer. */
export function useFix(source: string, page: number, broken: boolean, file: string | null): FixState & { ask: () => void; drop: () => void } {
  const [st, set] = useState<FixState>({ state: "idle" }), stop = useRef<AbortController | null>(null), url = useRef<string | null>(null);
  const reset = useCallback(() => { stop.current?.abort(); stop.current = null; if (url.current) URL.revokeObjectURL(url.current); url.current = null; }, []);
  const start = useCallback(async (model: boolean) => {
    reset(); const c = new AbortController(); stop.current = c; set({ state: "trying" });
    const take = (l: Line) => {
      if (c.signal.aborted) return;
      if (l.state === "ok" && l.code != null) { url.current = URL.createObjectURL(new Blob([l.svg ?? ""], { type: "image/svg+xml" })); set({ state: "ok", fix: { by: l.by ?? "rules", code: l.code, notes: l.notes ?? [], url: url.current, hunks: hunksOf(source, l.code) } }); }
      else if (l.state === "none") set({ state: "none", why: l.why ?? "no fix found", asked: model });
      else if (l.state === "asking") set({ state: "asking", round: l.round ?? 0, chars: l.chars ?? 0 });
      else if (l.state === "fine") set({ state: "idle" }); else if (l.state === "trying" || l.state === "checking") set({ state: l.state });
    };
    try {
      const r = await fetch("/api/fix", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, page, model, file }), signal: c.signal });
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = "", ended = false;
      for (;;) { const { value, done } = await rd.read(); if (done) break; buf += value; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = JSON.parse(buf.slice(0, i)) as Line; buf = buf.slice(i + 1); ended = l.state === "ok" || l.state === "none" || l.state === "fine"; take(l); } }
      if (!ended) throw new Error("the server stopped answering");
    } catch (e) { if (!c.signal.aborted) set({ state: "none", why: e instanceof Error ? e.message : String(e), asked: model }); }
  }, [source, page, file, reset]);
  useEffect(() => {
    set({ state: "idle" }); if (!broken) return;
    const t = window.setTimeout(() => { void start(false); }, WAIT_MS); return () => { window.clearTimeout(t); reset(); };
  }, [broken, start, reset]);
  return { ...st, ask: useCallback(() => { void start(true); }, [start]), drop: useCallback(() => { reset(); set({ state: "idle" }); }, [reset]) };
}
