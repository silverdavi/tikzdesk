import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cut, FULL, ranked, useConvert, useModel, type Candidate, type Crop, type Job, type Picture } from "./convert";

export type Used = { job: Job; candidate: Candidate };
const label = (c: Candidate, i: number) => c.state === "ok" ? `${i ? `match ${i + 1}` : "best match"}${c.chosen ? ", model's pick" : ""}${c.fixed ? ", fixed" : ""}` : c.state === "failed" ? "failed" : c.state === "compiling" ? "compiling" : `${c.state} ${c.chars ?? 0}`;

/** Image in, several compiled versions out, best match first. Nothing touches the code until "use". */
export function ImagePanel({ picture, pdf, onPage, onUse, onOpen, onClose, problem }: { picture: Picture | null; pdf: number | null; onPage: (n: number) => void; onUse: (u: Used) => void; onOpen: () => void; onClose: () => void; problem: string | null }) {
  const model = useModel(true), { busy, choosing, list, error, job, start, cancel, clear } = useConvert();
  const [crop, setCrop] = useState<Crop>(FULL), [tries, setTries] = useState(4), [picked, setPicked] = useState<number | null>(null), [mix, setMix] = useState(0);
  const img = useRef<HTMLDivElement | null>(null), tried = useRef<{ picture: Picture; crop: Crop } | null>(null);
  useEffect(() => { setCrop(FULL); setPicked(null); clear(); }, [picture, clear]);
  const order = ranked(list), shown = list.find((c) => c.id === picked && c.state === "ok") ?? order.find((c) => c.state === "ok") ?? null;
  const whole = crop.w === 1 && crop.h === 1, moved = tried.current != null && (tried.current.picture !== picture || tried.current.crop !== crop);

  const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = img.current; if (!el || e.button !== 0 || busy) return; e.preventDefault(); el.setPointerCapture(e.pointerId);
    const b = el.getBoundingClientRect(), at = (m: { clientX: number; clientY: number }) => [Math.min(1, Math.max(0, (m.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (m.clientY - b.top) / b.height))] as const, [x0, y0] = at(e);
    const move = (m: PointerEvent) => { const [x, y] = at(m), c = { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) }; setCrop(c.w * b.width < 8 || c.h * b.height < 8 ? FULL : c); };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointercancel", up); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); if (!whole) setCrop(FULL);
  };
  const go = () => { if (!picture) return; tried.current = { picture, crop }; setPicked(null); void start(cut(picture, crop), tries); };

  return (
    <div className="st-img">
      <div className="st-imgbar">
        {busy ? <button type="button" className="hot" onClick={cancel}>stop</button> : <button type="button" className={shown && !moved ? "" : "hot"} disabled={!picture || !model?.ready} onClick={go}>{list.length ? "convert again" : "convert"}</button>}
        <label>versions <select value={tries} disabled={busy} onChange={(e) => { setTries(Number(e.target.value)); }}>{[1, 2, 4, 8].map((n) => <option key={n}>{n}</option>)}</select></label>
        {pdf != null ? <label>page <input type="number" min={1} defaultValue={pdf} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={(e) => { const n = Math.max(1, Math.trunc(Number(e.target.value)) || 1); if (n !== pdf) onPage(n); }} /></label> : null}
        <button type="button" onClick={onOpen}>choose file</button>
        <span className="grow" />
        <button type="button" className="hot" disabled={!shown} onClick={() => { if (shown && job) onUse({ job, candidate: shown }); }}>use this one</button>
        <button type="button" aria-label="Close image" onClick={onClose}>close</button>
      </div>
      <div className={`st-imgmsg ${problem || error ? "bad" : model && !model.ready ? "bad" : "dim"}`}>{problem ?? error ?? (!model ? "" : !model.ready ? `${model.why ?? "model is off"}, see "Image to TikZ" in the README` : !picture ? model.name : choosing ? "model is comparing the best versions" : moved && list.length ? "selection changed, convert again" : whole ? `${model.name}, drag on the image to select a part` : `${model.name}, part selected`)}</div>
      {!picture ? <button type="button" className="st-drop" onClick={onOpen}>paste, drop or choose an image<i>PNG, JPG, WebP, SVG, PDF or a screenshot</i></button> : <>
        <div className={`st-pair${shown ? picture.canvas.width > 1.6 * picture.canvas.height ? " wide" : "" : " one"}`}>
          <div className="st-orig"><div ref={img} onPointerDown={drag} style={{ aspectRatio: `${picture.canvas.width} / ${picture.canvas.height}`, "--ratio": picture.canvas.width / picture.canvas.height } as React.CSSProperties}>
            <img src={picture.url} alt="Original" draggable={false} />
            {whole ? null : <div className="st-crop" style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` }} />}
          </div></div>
          {shown && job ? <div className="st-result"><Overlay job={job} c={shown} mix={mix} />
            <label>original over it <input type="range" min={0} max={100} value={mix} aria-label="Show the original over the result" onChange={(e) => { setMix(Number(e.target.value)); }} /></label></div> : null}
        </div>
        {list.length ? <div className="st-cands" role="listbox" aria-label="Versions">{order.map((c, i) => (
          <button key={c.id} type="button" role="option" aria-selected={c === shown} disabled={c.state !== "ok"} title={c.why ?? (c.fixed ? "Did not compile at first; the model corrected it" : "")} className={c.state} onClick={() => { setPicked(c.id); }} onDoubleClick={() => { if (job && c.state === "ok") onUse({ job, candidate: c }); }}>
            <span>{c.url ? <img src={c.url} alt="" /> : c.state === "failed" ? <i>{c.why}</i> : null}</span>{label(c, i)}
          </button>))}</div> : null}
      </>}
    </div>
  );
}
/** Where the pasted image goes so that its ink lies on the ink of `at` (in the units of `at`). */
export function layOver(job: Job, at: { x: number; y: number; w: number; h: number }) {
  const b = job.ink?.box ?? { x: 0, y: 0, w: 1, h: 1 }, w = at.w / b.w, h = at.h / b.h; return { x: at.x - b.x * w, y: at.y - b.y * h, w, h };
}
function Overlay({ job, c, mix }: { job: Job; c: Candidate; mix: number }) {
  const [w, h] = c.size ?? [100, 100], b = c.ink?.box ?? { x: 0, y: 0, w: 1, h: 1 }, o = layOver(job, { x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h });
  return <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Compiled version"><rect width={w} height={h} fill="#fff" /><image href={c.url} width={w} height={h} opacity={1 - mix / 200} />
    {mix ? <image href={job.url} x={o.x} y={o.y} width={o.w} height={o.h} preserveAspectRatio="none" opacity={mix / 100} style={{ mixBlendMode: "multiply" }} /> : null}</svg>;
}
