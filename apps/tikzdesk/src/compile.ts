import { useCallback, useEffect, useRef, useState } from "react";

export type CompileError = { line: number; message: string; hint: string | null };
export type CompileResult = {
  ok: boolean; engine: string; ms: number; errors: CompileError[]; added: string[]; wrapped: boolean; cached?: boolean;
  svg?: string; pdf?: string; page?: number; pages?: number; unsafe?: string; missing?: string[];
};
export type CompileState = {
  busy: boolean;
  /** Answer for the current source, or null while it is out of date. */
  current: CompileResult | null;
  /** The last picture that compiled, kept on screen while the code is broken. */
  picture: { url: string; svg: string; pdf: string; source: string; page: number; size: [number, number] } | null;
  offline: string | null;
};

function sizeOf(svg: string): [number, number] {
  const m = /viewBox="[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)"/.exec(svg.slice(0, 2000)); return [Number(m?.[1] ?? 100) || 100, Number(m?.[2] ?? 100) || 100];
}
const PAUSE_MS = 450;

export function useCompile(source: string, page: number, hold: boolean, file: string | null): CompileState & { now: () => void } {
  const [state, setState] = useState<CompileState>({ busy: false, current: null, picture: null, offline: null });
  const [kick, setKick] = useState(0), lastKick = useRef(0), url = useRef<string | null>(null);
  useEffect(() => {
    if (hold) return;
    const stop = new AbortController(), wait = kick === lastKick.current ? PAUSE_MS : 0;
    lastKick.current = kick;
    setState((s) => ({ ...s, current: null }));
    const t = window.setTimeout(() => {
      setState((s) => ({ ...s, busy: true }));
      fetch("/api/compile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, page, file }), signal: stop.signal })
        .then(async (r) => { if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`); return await r.json() as CompileResult; })
        .then((r) => {
          if (stop.signal.aborted) return;
          let picture: CompileState["picture"] = null;
          if (r.ok && r.svg != null) {
            if (url.current) URL.revokeObjectURL(url.current);
            url.current = URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" }));
            picture = { url: url.current, svg: r.svg, pdf: r.pdf ?? "", source, page, size: sizeOf(r.svg) };
          }
          setState((s) => ({ busy: false, current: r, picture: picture ?? s.picture, offline: null }));
        })
        .catch((e: unknown) => { if (!stop.signal.aborted) setState((s) => ({ ...s, busy: false, offline: e instanceof Error ? e.message : String(e) })); });
    }, wait);
    return () => { window.clearTimeout(t); stop.abort(); setState((s) => ({ ...s, busy: false })); };
  }, [source, page, hold, kick, file]);
  return { ...state, now: useCallback(() => { setKick((k) => k + 1); }, []) };
}
