import { Fragment } from "react";
import type { Model } from "./convert";
import { marks, type FixState, type Hunk } from "./fix";

function Lines({ h }: { h: Hunk }) {
  const pair = h.old.length === h.now.length; // the same lines, changed: mark only what differs
  const row = (sign: "-" | "+", i: number, text: string, other?: string) => <div key={sign + i} className={sign === "-" ? "del" : "add"}><b>{sign === "-" || pair ? h.line + i : ""}</b><i>{sign}</i><code>{other == null ? text : marks(text, other).map((m, k) => m.hot ? <mark key={k}>{m.text}</mark> : m.text)}</code></div>;
  if (pair) return <>{h.old.map((l, i) => <Fragment key={i}>{row("-", i, l, h.now[i])}{row("+", i, h.now[i] ?? "", l)}</Fragment>)}</>;
  return <>{h.old.map((l, i) => row("-", i, l))}{h.now.map((l, i) => row("+", i, l))}</>;
}
/** The suggested fix under the error: what changes, what it will look like, and nothing happens until "apply". */
export function FixPanel({ fix: f, model, onApply, onLine }: { fix: FixState & { ask: () => void; drop: () => void }; model: Model | null; onApply: () => void; onLine: (line: number) => void }) {
  if (f.state === "idle") return null;
  const gone = f.state === "ok" ? f.fix.hunks.reduce((n, h) => n + Math.max(0, h.old.filter((l) => l.trim()).length - h.now.filter((l) => l.trim()).length), 0) : 0;
  const askable = model?.ready === true, ask = <button type="button" disabled={!askable} title={askable ? "Sends this code to the model" : "Needs a model server, see the README"} onClick={f.ask}>{askable ? "ask the model" : model?.why ?? "model is off"}</button>;
  return (
    <div className="st-fix" role="region" aria-label="Suggested fix" aria-live="polite">
      <div className="st-fixbar">
        <span>{f.state === "ok" ? <><b>fix</b> {f.fix.by === "model" ? "by the model" : f.fix.notes.join("; ")}{gone ? <em> removes {gone} line{gone > 1 ? "s" : ""}</em> : null}</> : f.state === "none" ? `no fix: ${f.why}` : f.state === "asking" ? `model is writing${f.round ? `, try ${f.round + 1}` : ""}${f.chars ? ` ${f.chars}` : ""}` : f.state === "checking" ? "compiling the model's fix" : "looking for a fix"}</span>
        {f.state === "ok" && f.fix.by === "rules" && askable ? ask : null}
        {f.state === "none" ? ask : null}
        {f.state === "ok" ? <button type="button" className="hot" onClick={onApply}>apply</button> : null}
        <button type="button" title="Hide" aria-label="Hide the suggested fix" onClick={f.drop}>x</button>
      </div>
      {f.state === "ok" ? <div className="st-fixbody">
        <div className="st-hunks">{f.fix.hunks.map((h) => <div key={h.from} onClick={() => { onLine(h.line); }}><Lines h={h} /></div>)}</div>
        <img src={f.fix.url} alt="The figure after the fix" />
      </div> : null}
    </div>
  );
}
