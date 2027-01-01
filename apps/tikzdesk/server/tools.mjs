// Finds TeX, pdftocairo and a sandbox on this machine. Everything can be set by hand with TIKZDESK_* variables.
import { execFile } from "node:child_process";
import { access, constants, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export const setting = (name) => process.env[`TIKZDESK_${name}`] || undefined;
const WIN = process.platform === "win32", EXE = WIN ? ".exe" : "", home = homedir();
const out = (cmd, args, ms = 15_000) => new Promise((done) => { execFile(cmd, args, { timeout: ms, windowsHide: true }, (e, stdout, stderr) => { done({ ok: !e, text: String(stdout).trim(), err: String(stderr).trim() || (e ? String(e.message) : "") }); }); });
const runnable = async (f) => { try { await access(f, constants.X_OK); return f; } catch { return null; } };
async function first(names, dirs) { for (const d of dirs) for (const n of names) { const f = await runnable(path.join(d, n + EXE)); if (f) return f; } return null; }
/** `<base>/<year>/bin/<machine>`, newest year first. */
async function texlives(base) {
  const list = (d) => readdir(d).catch(() => []), dirs = [];
  for (const y of (await list(base)).filter((x) => /^\d{4}$|^current$/.test(x)).sort().reverse()) for (const a of await list(path.join(base, y, "bin"))) dirs.push(path.join(base, y, "bin", a));
  return dirs;
}
const tiny = async (d) => (await readdir(path.join(d, "bin")).catch(() => [])).map((a) => path.join(d, "bin", a));

async function look() {
  const PATH = (process.env.PATH ?? "").split(path.delimiter).filter((d) => path.isAbsolute(d)), local = process.env.LOCALAPPDATA ?? "", files = process.env.ProgramFiles ?? "C:\\Program Files";
  const texDirs = setting("TEXBIN") ? [setting("TEXBIN")] : [...PATH, ...(WIN
    ? [...await texlives("C:\\texlive"), path.join(local, "Programs\\MiKTeX\\miktex\\bin\\x64"), path.join(files, "MiKTeX\\miktex\\bin\\x64"), ...await tiny(path.join(process.env.APPDATA ?? "", "TinyTeX"))]
    : ["/Library/TeX/texbin", ...await texlives("/usr/local/texlive"), ...await texlives(path.join(home, "texlive")), ...await texlives("/opt/texlive"), ...await tiny(path.join(home, ".TinyTeX")), ...await tiny(path.join(home, "Library/TinyTeX"))])];
  const pdflatex = await first(["pdflatex"], texDirs), lualatex = await first(["lualatex"], texDirs), texbin = pdflatex && path.dirname(pdflatex);
  const pdftocairo = setting("PDFTOCAIRO") ?? await first(["pdftocairo", "miktex-pdftocairo"], [...PATH, ...(texbin ? [texbin] : []), ...(WIN ? [] : ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin"])]);

  // TeX's own folders: the only places besides the job that the sandbox lets TeX read.
  const kpse = texbin && await first(["kpsewhich"], [texbin, ...texDirs]), roots = new Set(), vars = {};
  if (kpse) {
    await Promise.all(["TEXMFROOT", "TEXMFDIST", "TEXMFLOCAL", "TEXMFHOME", "TEXMFSYSVAR", "TEXMFSYSCONFIG"].map(async (v) => { const r = await out(kpse, [`-var-value=${v}`]); if (r.ok && path.isAbsolute(r.text)) vars[v] = r.text; }));
    for (const d of Object.values(vars)) { roots.add(d); roots.add(await realpath(d).catch(() => d)); }
  }
  for (const f of [pdflatex, lualatex, pdftocairo]) if (f) { roots.add(path.dirname(f)); roots.add(path.dirname(await realpath(f).catch(() => f))); }
  // Never a whole home folder or disk, whatever a configuration says.
  const safe = [...roots].filter((d) => d !== home && !home.startsWith(d.endsWith(path.sep) ? d : d + path.sep));
  const find = async (f) => { const r = kpse ? await out(kpse, [f]) : null; return r?.ok && path.isAbsolute(r.text) ? path.normalize(r.text) : null; };
  return { pdflatex, lualatex, pdftocairo, texbin, kpsewhich: kpse, roots: safe, texmfhome: vars.TEXMFHOME ?? null, find, sandbox: await sandbox() };
}

async function sandbox() {
  if (setting("SANDBOX") === "off") return { kind: "off", why: "switched off by you" };
  if (process.platform === "darwin") return await runnable("/usr/bin/sandbox-exec") ? { kind: "macos" } : { kind: "none", why: "sandbox-exec is missing" };
  if (process.platform !== "linux") return { kind: "none", why: "there is none for Windows" };
  const bwrap = await first(["bwrap"], ["/usr/bin", "/usr/local/bin", "/bin"]); if (!bwrap) return { kind: "none", why: "bubblewrap is not installed" };
  const r = await out(bwrap, [...BWRAP, "true"]);
  return r.ok ? { kind: "bwrap", bwrap } : { kind: "none", why: `bubblewrap does not work here: ${r.err.split("\n").at(-1).slice(0, 160)}` };
}
const SYSTEM = ["/bin", "/sbin", "/lib", "/lib64", "/lib32", "/opt", "/nix", "/gnu", "/var/lib/texmf", "/var/cache/fontconfig", "/etc/texmf", "/etc/fonts", "/etc/ld.so.cache", "/etc/ld.so.conf", "/etc/ld.so.conf.d", "/etc/alternatives"];
export const BWRAP = ["--unshare-all", "--die-with-parent", "--new-session", "--ro-bind", "/usr", "/usr", ...SYSTEM.flatMap((d) => ["--ro-bind-try", d, d]), "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp"];

let found = null;
export const tools = () => (found ??= look());
export const MISSING_TEX = "No LaTeX found. Install TeX Live, MacTeX or MiKTeX, or set TIKZDESK_TEXBIN to the folder with pdflatex.";
export const MISSING_CAIRO = "pdftocairo not found. Install poppler (macOS: brew install poppler, Debian/Ubuntu: apt install poppler-utils, Windows: choco install poppler).";
/** What was found, as lines for the terminal. */
export async function report() {
  const t = await tools(), s = t.sandbox, version = async (f) => f ? (await out(f, ["--version"])).text.split("\n")[0] : "";
  return [
    `LaTeX       ${t.pdflatex ? `${t.pdflatex}\n            ${await version(t.pdflatex)}` : MISSING_TEX}`,
    `LuaLaTeX    ${t.lualatex ?? "not found (only needed for figures that use it)"}`,
    `pdftocairo  ${t.pdftocairo ?? MISSING_CAIRO}`,
    `sandbox     ${s.kind === "macos" ? "sandbox-exec" : s.kind === "bwrap" ? "bubblewrap" : `none: ${s.why}${s.kind === "none" ? ". pdfLaTeX cannot run commands or write elsewhere, but can read your files; LuaLaTeX is refused (--no-sandbox allows it)" : ""}`}`
  ];
}
