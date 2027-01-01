import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { isolateHistory, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { useShallow } from "zustand/react/shallow";
import { NODE_SHAPE_OPTIONS } from "@tikz-editor/core/edit/inspector";
import type { EditorShellProps } from "@tikz-editor/app";
import type { AppMenuCommandId } from "@tikz-editor/app/app-menu";
import { useEditorStore } from "@desk/app/store/store";
import { CanvasPanel } from "@desk/app/ui/canvas-panel/CanvasPanel";
import { SourcePanel } from "@desk/app/ui/source-panel/SourcePanel";
import { InspectorPanelSwitch } from "@desk/app/ui/inspector-panel/InspectorPanelSwitch";
import { TOOL_BUTTONS } from "@desk/app/ui/tool-config";
import { zoomPercentForScale } from "@desk/app/ui/canvas-zoom";
import { snapshotRoots } from "@desk/app/root-inventory";
import { compare, type Comparison } from "./compare";
import { useCompile, type CompileError } from "./compile";
import { FixPanel } from "./FixPanel";
import { useFix } from "./fix";
import { isPdf, isPicture, isSvg, openPicture, useModel, type Picture } from "./convert";
import { ImagePanel, type Used } from "./ImagePanel";
import { Underlay } from "./Underlay";
import { TexView } from "./TexView";

type View = "edit" | "tex" | "diff" | "img";
const Source = memo(SourcePanel), Canvas = memo(CanvasPanel), Inspector = memo(InspectorPanelSwitch);
const FILLS = ["black", "white", "gray", "red", "orange", "yellow", "green", "teal", "cyan", "blue", "violet", "magenta", "brown"];
const ACTIONS: ReadonlyArray<readonly [AppMenuCommandId, string, string]> = [
  ["edit.align-left", "|<", "Align left"], ["edit.align-center", "-|-", "Align centres"], ["edit.align-right", ">|", "Align right"],
  ["edit.align-top", "top", "Align top"], ["edit.align-middle", "mid", "Align middle"], ["edit.align-bottom", "bot", "Align bottom"],
  ["edit.distribute-horizontal", "|||", "Space evenly across"], ["edit.distribute-vertical", "≡", "Space evenly down"],
  ["edit.group", "grp", "Group"], ["edit.ungroup", "ungrp", "Ungroup"], ["edit.bring-to-front", "front", "Bring to front"], ["edit.send-to-back", "back", "Send to back"],
  ["edit.duplicate", "dup", "Duplicate"], ["edit.delete", "del", "Delete"]
];
const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent), DISK = { changed: "changed on disk, save to choose", missing: "file is gone", "permission-needed": "file not open in tikzdesk", error: "file not readable" };
const readWidth = () => { try { const n = Number(localStorage.getItem("tikzdesk.split")); return n > .15 && n < .85 ? n : .42; } catch { return .42; } };

function codeView(): EditorView | null { const dom = document.querySelector<HTMLElement>(".st-code .cm-editor"); return dom && EditorView.findFromDOM(dom); }
function goToLine(line: number): void {
  const view = codeView();
  if (!view) return;
  const at = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines));
  view.dispatch({ selection: { anchor: at.from, head: at.to }, effects: EditorView.scrollIntoView(at.from, { y: "center" }) }); view.focus();
}
function save(name: string, data: BlobPart, type: string): void {
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([data], { type })); a.href = url; a.download = name; a.click(); window.setTimeout(() => { URL.revokeObjectURL(url); }, 1000);
}

export function Desk({ commandRuntime, repeatPreviewModel }: EditorShellProps) {
  const s = useEditorStore(useShallow((x) => ({
    source: x.source, snapshot: x.snapshot, pending: x.pendingRequestId, tool: x.toolMode, selected: x.selectedElementIds.size, drag: x.activeCanvasDragKind, scrub: x.activeSourceScrubSourceId,
    root: x.activeRootId, scale: x.canvasTransform.scale, hint: x.canvasStatusHint, shape: x.selectedAddShape, fill: x.bucketFillColor, title: x.documents[x.activeDocumentId]?.title ?? "", doc: x.activeDocumentId, path: x.documents[x.activeDocumentId]?.fileRef?.path ?? null, dirty: x.documents[x.activeDocumentId]?.dirty ?? false, disk: x.documents[x.activeDocumentId]?.externalChangeStatus ?? "none", kind: x.documentKind, rulers: x.showRulers, dispatch: x.dispatch
  })));
  const { dispatch } = s, roots = useMemo(() => snapshotRoots(s.snapshot), [s.snapshot]);
  const page = Math.max(0, roots.findIndex((r) => r.id === s.root)) + 1;
  const tex = useCompile(s.source, page, s.drag != null || s.scrub != null, s.path);
  const broken = tex.current != null && !tex.current.ok && !tex.offline, fix = useFix(s.source, page, broken, s.path), model = useModel(broken);
  const [chosen, setView] = useState<View>("edit"), [split, setSplit] = useState(readWidth), [props, setProps] = useState(true), [cmp, setCmp] = useState<Comparison | null>(null), [cmpError, setCmpError] = useState<string | null>(null);
  const body = useRef<HTMLDivElement | null>(null), first = useRef(true);
  const run = useCallback((id: AppMenuCommandId) => { commandRuntime.runCommand(id, "menu"); }, [commandRuntime]);

  useEffect(() => { if (!first.current) return; first.current = false; if (s.rulers) dispatch({ type: "TOGGLE_CANVAS_AID", aid: "rulers" }); }, [dispatch, s.rulers]);

  // A pasted or opened figure gets a fresh fit; ordinary edits leave the view alone.
  const before = useRef(s.source), refit = useRef(false);
  useEffect(() => {
    const a = before.current, b = s.source; before.current = b; if (a === b) return;
    const n = Math.min(a.length, b.length); let i = 0, j = 0; while (i < n && a[i] === b[i]) i++; while (j < n - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    if (b.length - i - j > .5 * b.length && b.length - i - j > 80) refit.current = true;
  }, [s.source]);
  useEffect(() => { if (refit.current && s.pending == null && s.snapshot.source === s.source) { refit.current = false; dispatch({ type: "REQUEST_FIT_TO_CONTENT" }); } }, [dispatch, s.pending, s.snapshot, s.source]);

  // The preview is only a preview: check it against the compiled picture of the same code.
  const preview = s.pending == null && s.snapshot.source === s.source ? s.snapshot.svg?.svg ?? null : null;
  const compiled = tex.current?.ok ? tex.current.svg ?? null : null;
  const empty = (s.snapshot.scene?.elements.length ?? 0) === 0;
  useEffect(() => {
    let live = true; setCmp(null); setCmpError(null);
    if (compiled != null && preview != null && !empty) compare(preview, compiled).then((c) => { if (live) setCmp(c); }, (e: unknown) => { if (live) setCmpError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [compiled, preview, empty]);

  // A figure the canvas cannot draw at all (tikzcd, circuitikz, ...) is shown compiled.
  const cannotDraw = preview != null && empty && compiled != null && s.source.replace(/%.*/g, "").replace(/\\(begin|end)\{(tikzpicture|document)\}/g, "").trim().length > 0 && /<(path|use|image)\b/.test(compiled);
  const picked = s.selected > 0 && !empty;
  const view: View = cannotDraw && chosen !== "tex" && chosen !== "img" ? "tex" : chosen;

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); e.stopPropagation(); tex.now(); setView((v) => v === "edit" ? "tex" : "edit"); } };
    window.addEventListener("keydown", key, true); return () => { window.removeEventListener("keydown", key, true); };
  }, [tex.now]);

  const drag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => { const b = body.current?.getBoundingClientRect(); if (b) setSplit(Math.min(.8, Math.max(.2, (m.clientX - b.left) / b.width))); };
    const up = () => { el.removeEventListener("pointermove", move); setSplit((v) => { try { localStorage.setItem("tikzdesk.split", String(v)); } catch { /* not remembered */ } return v; }); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up, { once: true });
  };

  // Image to TikZ. The picture stays loaded behind its tab until it is closed.
  const [image, setImage] = useState<{ open: boolean; file: File | null; picture: Picture | null; page: number | null; problem: string | null }>({ open: false, file: null, picture: null, page: null, problem: null });
  const [used, setUsed] = useState<{ was: Used; source: string; before: string; doc: string } | null>(null), [strength, setStrength] = useState(30), chooser = useRef<HTMLInputElement | null>(null), loads = useRef(0);
  const load = useCallback((file: File, page = 1) => {
    const n = ++loads.current; setView("img"); setImage((i) => ({ ...i, open: true, problem: "reading the image" }));
    openPicture(file, page).then((picture) => { if (n === loads.current) setImage({ open: true, file, picture, page: isPdf(file) ? page : null, problem: null }); }, (e: unknown) => { if (n === loads.current) setImage((i) => ({ ...i, problem: e instanceof Error ? e.message : String(e) })); });
  }, []);
  const imgView = view === "img";
  useEffect(() => {
    // An SVG dropped on the canvas is still imported exactly, as drawing commands; on the image tab it is converted like any picture.
    const find = (d: DataTransfer | null) => Array.from(d?.files ?? []).find((f) => isPicture(f) && (imgView || !isSvg(f)));
    const paste = (e: ClipboardEvent) => {
      const f = find(e.clipboardData), typing = e.target instanceof Element && e.target.closest("input,textarea,[contenteditable=true]");
      if (!f || (typing && e.clipboardData?.getData("text/plain"))) return; e.preventDefault(); e.stopImmediatePropagation(); load(f);
    };
    const over = (e: globalThis.DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const drop = (e: globalThis.DragEvent) => { const f = find(e.dataTransfer); if (!f) return; e.preventDefault(); e.stopImmediatePropagation(); load(f); };
    window.addEventListener("paste", paste, true); window.addEventListener("dragover", over, true); window.addEventListener("drop", drop, true);
    return () => { window.removeEventListener("paste", paste, true); window.removeEventListener("dragover", over, true); window.removeEventListener("drop", drop, true); };
  }, [imgView, load]);
  const use = (u: Used) => {
    const view = codeView(), code = u.candidate.code; if (!view || code == null) return;
    view.dispatch({ userEvent: "input", changes: { from: 0, to: view.state.doc.length, insert: code } }); refit.current = true; setUsed({ was: u, source: code, before: s.source, doc: s.doc }); setView("edit");
  };

  const under = used && used.doc === s.doc && s.source !== used.before ? used : null;
  // Canvas edits have their own history; typed or converted code is undone in the code editor.
  const back = (id: "edit.undo" | "edit.redo") => { const v = codeView(); if (commandRuntime.bindings[id].enabled) run(id); else if (v) (id === "edit.undo" ? undo : redo)(v); };
  const canBack = (id: "edit.undo" | "edit.redo") => { const v = codeView(); return commandRuntime.bindings[id].enabled || (v != null && (id === "edit.undo" ? undoDepth : redoDepth)(v.state) > 0); };

  const errors: CompileError[] = tex.current?.errors ?? [], added = tex.current?.added ?? [], name = (s.title || "figure").replace(/\.tex$/, "");
  const writeAdded = () => {
    const libs = added.filter((a) => a.startsWith("tikz: ")).map((a) => a.slice(6)), packs = added.filter((a) => !a.startsWith("tikz: "));
    const view = codeView(), at = view ? view.state.doc.toString().search(/\\begin\s*\{document\}/) : -1; if (!view || at < 0) return;
    view.dispatch({ userEvent: "input", changes: { from: at, insert: packs.map((p) => `\\usepackage{${p}}\n`).join("") + (libs.length ? `\\usetikzlibrary{${libs.join(",")}}\n` : "") } });
  };
  const applyFix = () => {
    const v = codeView(); if (!v || fix.state !== "ok" || v.state.doc.toString() !== s.source) return;
    v.dispatch({ userEvent: "input", annotations: isolateHistory.of("full"), changes: fix.fix.hunks.map((h) => ({ from: h.from, to: h.to, insert: h.insert })) }); v.focus();
  };
  const verdict = tex.offline ? ["bad", `no compiler: ${tex.offline}`] : tex.busy || !tex.current ? ["dim", "compiling"] : tex.current.ok ? ["ok", `${tex.current.engine} ok ${(tex.current.ms / 1000).toFixed(1)}s`] : ["bad", `${tex.current.engine} failed, line ${errors[0]?.line ?? "?"}`];

  return (
    <div className="st">
      <div className="st-bar" role="toolbar" aria-label="Drawing tools">
        {TOOL_BUTTONS.filter((t) => t.mode !== "magnify").map((t) => (
          <button key={t.mode} type="button" title={t.title} aria-label={t.label} aria-pressed={s.tool === t.mode} className={t.separatorBefore ? "sep" : ""} onClick={() => { setView("edit"); dispatch({ type: "SET_TOOL_MODE", mode: s.tool === t.mode ? "select" : t.mode }); }}>
            <t.icon size={15} />{t.shortcut ? <kbd>{t.shortcut}</kbd> : null}
          </button>
        ))}
        {s.tool === "addShape" ? <select aria-label="Shape" value={s.shape} onChange={(e) => { const o = NODE_SHAPE_OPTIONS.find((x) => x.value === e.target.value); if (o) dispatch({ type: "SET_ADD_SHAPE_PRESET", value: o.value }); }}>{NODE_SHAPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label.toLowerCase()}</option>)}</select> : null}
        {s.tool === "addBucket" ? <select aria-label="Fill colour" value={s.fill} onChange={(e) => { dispatch({ type: "SET_BUCKET_FILL_COLOR", value: e.target.value }); }}>{[...new Set([s.fill, ...FILLS])].map((c) => <option key={c}>{c}</option>)}</select> : null}
        <span className="sep" />
        {picked ? ACTIONS.map(([id, label, title]) => commandRuntime.bindings[id].enabled ? <button key={id} type="button" title={title} aria-label={title} onClick={() => { run(id); }}>{label}</button> : null) : null}
        <span className="grow" />
        <button type="button" title="Undo" disabled={!canBack("edit.undo")} onClick={() => { back("edit.undo"); }}>undo</button>
        <button type="button" title="Redo" disabled={!canBack("edit.redo")} onClick={() => { back("edit.redo"); }}>redo</button>
        <button type="button" className="sep" title="Turn an image into TikZ (or paste or drop one)" aria-pressed={view === "img"} onClick={() => { setImage((i) => ({ ...i, open: true })); setView(view === "img" ? "edit" : "img"); }}>img</button>
        <input ref={chooser} type="file" hidden aria-label="Image file" accept="image/*,.svg,.pdf,application/pdf" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) load(f); }} />
        <button type="button" className="sep" onClick={() => { run("file.new-tikz-document"); }}>new</button>
        <button type="button" onClick={() => { run("file.open-document"); }}>open</button>
        <button type="button" onClick={() => { run("file.save-document"); }}>save</button>
        <button type="button" className="sep" title="Download the compiled PDF" disabled={!tex.current?.pdf} onClick={() => { save(`${name}.pdf`, Uint8Array.from(atob(tex.current?.pdf ?? ""), (c) => c.charCodeAt(0)), "application/pdf"); }}>pdf</button>
        <button type="button" title="Download the compiled SVG" disabled={compiled == null} onClick={() => { save(`${name}.svg`, compiled ?? "", "image/svg+xml"); }}>svg</button>
      </div>
      <div className="st-body" ref={body} style={{ gridTemplateColumns: `${split}fr 5px ${1 - split}fr` }}>
        <div className="st-code">
          <div className={`st-source${tex.offline ? "" : " compiled"}${tex.current?.ok ? " fine" : ""}`}><Source /></div>
          {picked && props && view === "edit" ? <aside className="st-props"><Inspector /></aside> : null}
          {errors.length > 0 || added.length > 0 ? <div className="st-log" role="log">
            {errors.map((e, i) => <button type="button" key={i} onClick={() => { goToLine(e.line); }} title={e.message}><b>{e.line}</b><span>{e.hint ?? e.message}{e.hint ? <i>{e.message}</i> : null}</span></button>)}
            {added.length > 0 ? <button type="button" className="note" onClick={writeAdded}><b>+</b><span>loaded for you: {added.map((a) => a.replace("tikz: ", "")).join(", ")}<i>click to write it into the code</i></span></button> : null}
          </div> : null}
          {broken ? <FixPanel fix={fix} model={model} onApply={applyFix} onLine={goToLine} /> : null}
        </div>
        <div className="st-split" onPointerDown={drag} role="separator" aria-orientation="vertical" />
        <div className="st-pic">
          <div className="st-tabs" role="tablist">
            {(["edit", "tex", "diff"] as const).map((v) => <button key={v} type="button" role="tab" aria-selected={view === v} disabled={(v === "diff" && !cmp) || (v === "edit" && cannotDraw)} onClick={() => { setView(v); }}>{v}</button>)}
            {image.open ? <button type="button" role="tab" aria-selected={view === "img"} onClick={() => { setView("img"); }}>img</button> : null}
            <span>{view === "img" ? image.picture?.name ?? "" : cannotDraw ? "this kind of figure is edited in code" : view === "tex" && tex.current && !tex.current.ok && tex.picture ? "last picture that compiled" : view === "diff" ? "red: preview and compiled picture disagree" : ""}</span>
            {under && view === "edit" ? <label>original <input type="range" min={0} max={100} value={strength} aria-label="Show the original image over the figure" onChange={(e) => { setStrength(Number(e.target.value)); }} /><button type="button" title="Remove the original image" aria-label="Remove the original image" onClick={() => { setUsed(null); }}>x</button></label> : null}
            {roots.length > 1 ? <select aria-label="Figure" value={s.root ?? ""} onChange={(e) => { dispatch({ type: "SET_ACTIVE_ROOT", rootId: e.target.value }); }}>{roots.map((r, i) => <option key={r.id} value={r.id}>figure {i + 1}/{roots.length}</option>)}</select> : null}
          </div>
          <div className="st-stage" hidden={view !== "edit"}><Canvas repeatPreviewModel={repeatPreviewModel} />{under ? <Underlay used={under.was} source={under.source} strength={strength} /> : null}</div>
          <div className="st-imgtab" hidden={view !== "img"}>{image.open ? <ImagePanel picture={image.picture} pdf={image.page} problem={image.problem} onUse={use} onOpen={() => { chooser.current?.click(); }} onPage={(n) => { if (image.file) load(image.file, n); }}
            onClose={() => { loads.current++; setImage({ open: false, file: null, picture: null, page: null, problem: null }); setView("edit"); }} /> : null}</div>
          {view === "tex" || view === "diff" ? <TexView url={tex.picture?.url ?? null} stale={!tex.current?.ok} size={tex.picture?.size ?? null} mark={view === "diff" ? cmp : null} /> : null}
        </div>
      </div>
      <div className="st-status" role="status">
        <span className={verdict[0]}>{verdict[1]}</span>
        {cannotDraw ? null : cmp ? <button type="button" className={cmp.same ? "ok" : "bad"} onClick={() => { setView(view === "diff" ? "edit" : "diff"); }}>{cmp.same ? "preview = compiled" : "preview ≠ compiled"}</button> : cmpError ? <span className="bad" title={cmpError}>not compared</span> : null}
        {tex.current?.missing?.length ? <span className="bad">missing glyphs: {tex.current.missing.join(" ")}</span> : null}
        {tex.current?.unsafe ? <span title={`A figure cannot run commands or change your files, but it can read them: ${tex.current.unsafe}`}>no sandbox</span> : null}
        {s.path ? <span className={s.disk === "none" ? "" : "bad"} title={s.path}>{s.title}{s.disk !== "none" ? `: ${DISK[s.disk]}` : s.dirty ? " *" : ""}</span> : null}
        <span className="grow">{s.hint}</span>
        {picked ? <button type="button" aria-pressed={props} onClick={() => { setProps(!props); }}>properties</button> : null}
        <span>{s.snapshot.scene?.elements.length ?? 0} obj</span>
        <button type="button" title="Fit the figure to the view" onClick={() => { dispatch({ type: "REQUEST_FIT_TO_CONTENT" }); }}>{zoomPercentForScale(s.scale)}%</button>
        <button type="button" title="Compile and flip between editing and the compiled picture" onClick={() => { tex.now(); setView(view === "edit" ? "tex" : "edit"); }}>{MAC ? "⌘↵" : "Ctrl+↵"} {view === "edit" ? "tex" : "edit"}</button>
      </div>
    </div>
  );
}
