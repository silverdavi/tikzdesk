import { useMemo, useState, type WheelEvent } from "react";
import type { Comparison } from "./compare";

function toUrl(mark: Comparison | null): string | null {
  if (!mark?.image) return null;
  const c = document.createElement("canvas"); c.width = mark.image.width; c.height = mark.image.height; c.getContext("2d")?.putImageData(mark.image, 0, 0); return c.toDataURL();
}
/** The compiled picture on white paper: wheel to zoom, drag to pan, double-click to fit. */
export function TexView({ url, size, stale, mark }: { url: string | null; size: [number, number] | null; stale: boolean; mark: Comparison | null }) {
  const [t, setT] = useState({ x: 0, y: 0, k: 1 }), red = useMemo(() => toUrl(mark), [mark]);
  if (!url || !size) return <div className="st-tex empty">nothing compiled yet</div>;
  const [w, h] = size;
  const wheel = (e: WheelEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), px = e.clientX - b.left - b.width / 2, py = e.clientY - b.top - b.height / 2, f = Math.exp(-e.deltaY * .002);
    setT((v) => { const k = Math.min(20, Math.max(.2, v.k * f)), r = k / v.k; return { k, x: px - (px - v.x) * r, y: py - (py - v.y) * r }; });
  };
  return (
    <div className="st-tex" onWheel={wheel} onDoubleClick={() => { setT({ x: 0, y: 0, k: 1 }); }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (e.buttons === 1) setT((v) => ({ ...v, x: v.x + e.movementX, y: v.y + e.movementY })); }}>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Compiled figure" className={stale ? "stale" : undefined} style={{ transform: `translate(${t.x}px,${t.y}px) scale(${t.k})` }}>
        <rect width={w} height={h} fill="#fff" />
        <image href={url} width={w} height={h} />
        {red && mark ? <image href={red} x={mark.box.x * w} y={mark.box.y * h} width={mark.box.w * w} height={mark.box.h * h} preserveAspectRatio="none" style={{ imageRendering: "pixelated" }} /> : null}
      </svg>
    </div>
  );
}
