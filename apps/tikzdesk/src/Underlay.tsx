import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useEditorStore } from "@desk/app/store/store";
import { drawn } from "./convert";
import { layOver, type Used } from "./ImagePanel";

type Place = { left: number; top: number; w: number; h: number }; // in the figure's own units, y upwards, so later edits do not move it
/** The pasted image over the editing canvas. It is laid on the figure once, when the version is taken over. */
export function Underlay({ used, source, strength }: { used: Used; source: string; strength: number }) {
  const s = useEditorStore(useShallow((x) => ({ t: x.canvasTransform, snap: x.snapshot, pending: x.pendingRequestId }))), [place, setPlace] = useState<Place | null>(null);
  const vb = s.snap.svg?.viewBox, svg = s.pending == null && s.snap.source === source ? s.snap.svg?.svg ?? null : null;
  useEffect(() => { setPlace(null); }, [used]);
  useEffect(() => {
    if (place || svg == null || !vb) return; let live = true;
    void drawn(svg).then((d) => {
      URL.revokeObjectURL(d.url); if (!live || !d.ink) return;
      const b = d.ink.box, r = layOver(used.job, { x: vb.x + b.x * vb.width, y: vb.y + b.y * vb.height, w: b.w * vb.width, h: b.h * vb.height });
      setPlace({ left: r.x, top: 2 * vb.y + vb.height - r.y, w: r.w, h: r.h });
    }, () => { /* no preview to lay it on */ });
    return () => { live = false; };
  }, [place, svg, vb, used]);
  if (!place || !vb || !strength) return null;
  const { scale: k, translateX, translateY } = s.t, y = 2 * vb.y + vb.height - place.top;
  return <div className="st-under"><img src={used.job.url} alt="" style={{ left: translateX + (place.left - vb.x) * k, top: translateY + (y - vb.y) * k, width: place.w * k, height: place.h * k, opacity: strength / 100 }} /></div>;
}
