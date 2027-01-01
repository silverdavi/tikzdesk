// The files named on the command line. The page can read and save these and no others.
import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const open = new Set(), home = await realpath(homedir()).catch(() => homedir());
export async function share(file) {
  const f = await realpath(path.resolve(file)).catch(() => null);
  if (f) { if (!(await stat(f)).isFile()) throw new Error(`${file} is not a file`); open.add(f); return f; }
  const dir = await realpath(path.dirname(path.resolve(file))).catch(() => { throw new Error(`no such folder: ${path.dirname(file)}`); });
  const made = path.join(dir, path.basename(file)); await writeFile(made, NEW, { flag: "wx" }); open.add(made); return made;
}
const NEW = "\\begin{tikzpicture}\n\\end{tikzpicture}\n";
export const shared = (f) => typeof f === "string" && open.has(f);
export const list = () => [...open].map((f) => ({ path: f, name: path.basename(f) }));
/** Folder TeX may read for \input and \includegraphics: that of a shared file, but never the home folder or one above it. */
export const folderOf = (f) => { const d = shared(f) ? path.dirname(f) : null; return d && path.relative(d, home).split(path.sep)[0] === ".." ? d : null; };

/** FNV-1a, the same as the editor's hashTextForRevision. */
function hash(text) { let h = 0x811c9dc5; for (const b of Buffer.from(text, "utf8")) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); }
async function load(f) {
  const s = await stat(f).catch(() => null); if (!s?.isFile()) return { status: "missing" };
  let text; try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await readFile(f)); } catch { return { status: "failed", reason: "The file is not UTF-8 text, so it was not opened: saving it would damage it." }; }
  const bom = text.startsWith("\ufeff"), crlf = /\r\n/.test(text), source = (bom ? text.slice(1) : text).replace(/\r\n/g, "\n");
  return { status: "ok", source, revision: { mtimeMs: s.mtimeMs, size: s.size, hash: hash(source) }, bom, crlf };
}
const shown = ({ bom: _b, crlf: _c, ...r }) => r;
export async function read(f) { return shared(f) ? shown(await load(f)) : { status: "permission-needed" }; }
export async function modified(f) { return shared(f) ? (await stat(f).catch(() => null))?.mtimeMs ?? null : null; }
/** Saves, unless the contents on disk are not the ones the editor last saw. Line endings and byte order mark stay as they were. */
export async function write(f, source, expected) {
  if (!shared(f)) return { status: "permission-needed" };
  const now = await load(f); if (now.status === "failed") return now;
  if (expected && now.status === "ok" && now.revision.hash !== expected) return { ...shown(now), status: "changed-on-disk" };
  await writeFile(f, (now.bom ? "\ufeff" : "") + (now.crlf ? source.replace(/\r?\n/g, "\r\n") : source));
  return { ...shown(await load(f)), status: "saved" };
}
