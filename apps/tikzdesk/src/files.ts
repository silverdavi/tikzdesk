import type { EditorPlatform } from "@tikz-editor/app/platform/types";
import type { DocumentFileRef } from "@tikz-editor/app/store/types";
import type { LinkedTextReadResult, LinkedTextWriteResult } from "@tikz-editor/app/linked-file-sync";

type Answer<T> = T extends unknown ? Omit<T, "fileRef"> : never;
const refOf = (path: string): DocumentFileRef => ({ kind: "file", provider: "desktop-fs", path, name: path.split(/[\\/]/).at(-1) ?? path });
const ours = (f: DocumentFileRef | null | undefined): f is DocumentFileRef & { path: string } => f?.provider === "desktop-fs" && f.path != null;
const get = async <T,>(url: string): Promise<T> => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json() as T; };
const LOOK_MS = 1500;

/** Files named on the command line are opened, saved and watched through the local server; all others stay with the browser. */
export function withServerFiles(files: NonNullable<EditorPlatform["files"]>): NonNullable<EditorPlatform["files"]> {
  let watched: string[] = []; const seen = new Map<string, number | null>(), listeners = new Set<(f: DocumentFileRef) => void>();
  window.setInterval(() => {
    for (const path of watched) void get<{ mtimeMs: number | null }>(`/api/file?when&path=${encodeURIComponent(path)}`).then(({ mtimeMs }) => {
      const before = seen.get(path); seen.set(path, mtimeMs); if (before !== undefined && before !== mtimeMs) listeners.forEach((f) => { f(refOf(path)); });
    }, () => { /* the status line already says that the server is gone */ });
  }, LOOK_MS);
  const read = async (path: string): Promise<LinkedTextReadResult> => {
    try { const r = await get<Answer<LinkedTextReadResult>>(`/api/file?path=${encodeURIComponent(path)}`); return r.status === "ok" ? { ...r, fileRef: refOf(path) } : r; }
    catch (e) { return { status: "failed", reason: e instanceof Error ? e.message : String(e) }; }
  };
  return {
    ...files,
    readLinkedText: async (f) => ours(f) ? await read(f.path) : await (files.readLinkedText?.(f) ?? { status: "failed" }),
    writeLinkedText: async (f, source, expected) => {
      if (!ours(f)) return await (files.writeLinkedText?.(f, source, expected) ?? { status: "failed" });
      try {
        const r = await fetch("/api/file", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: f.path, source, expected: expected?.hash ?? null }) });
        if (!r.ok) return { status: "failed", reason: `HTTP ${r.status}` };
        const a = await r.json() as Answer<LinkedTextWriteResult>; return a.status === "saved" || a.status === "changed-on-disk" ? { ...a, fileRef: refOf(f.path) } : a;
      } catch (e) { return { status: "failed", reason: e instanceof Error ? e.message : String(e) }; }
    },
    syncLinkedFileWatches: (refs) => { watched = refs.filter(ours).map((f) => f.path); for (const k of seen.keys()) if (!watched.includes(k)) seen.delete(k); },
    bindLinkedFileChange: (f) => { listeners.add(f); return () => { listeners.delete(f); }; },
    bindOpenRequest: (open) => {
      let live = true;
      void get<{ path: string }[]>("/api/files").then(async (list) => {
        for (const { path } of list) { const r = await read(path); if (!live) return; if (r.status === "ok") open({ source: r.source, fileRef: r.fileRef }); else if (r.status === "failed") window.alert(`${path}\n${r.reason ?? "could not be read"}`); }
      }, () => { /* no server, no files */ });
      return () => { live = false; };
    }
  };
}
