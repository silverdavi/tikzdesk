// Compile one TikZ source with a real TeX engine. Input is untrusted, so it runs in a sandbox: no network, no reading of
// personal files, writes only in the job's own folder. macOS has sandbox-exec, Linux bubblewrap. Without one, pdfLaTeX still
// runs under TeX's own limits: no shell and no writing outside the job's folder, but it can read files (since TeX Live 2026
// openin_any does nothing). LuaLaTeX can write anywhere, so without a sandbox it is refused.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BWRAP, MISSING_CAIRO, MISSING_TEX, tools } from "./tools.mjs";

const LIMIT_MS = process.platform === "win32" ? { pdflatex: 60_000, lualatex: 90_000 } /* MiKTeX builds formats and fetches packages on first use */ : { pdflatex: 20_000, lualatex: 45_000 }; // the first lualatex run builds a font list

/** TikZ library -> pattern that shows the code needs it. */
const LIBRARIES = {
  "shadows": /drop shadow|circular glow|copy shadow|general shadow/,
  "shadows.blur": /blur shadow|shadow blur/,
  "decorations.pathreplacing": /\bbrace\b|show path construction/,
  "decorations.pathmorphing": /decoration\s*=.*\b(snake|zigzag|coil|random steps|bumps|saw)\b/,
  "decorations.markings": /markings|mark\s*=\s*at/,
  "decorations.text": /text along path/,
  "shapes.geometric": /\b(ellipse|diamond|star|regular polygon|cylinder|trapezium|isosceles triangle|kite|dart|semicircle)\b/,
  "shapes.symbols": /\b(cloud|signal|tape|starburst|magnifying glass|forbidden sign)\b/,
  "shapes.callouts": /callout/,
  "shapes.misc": /rounded rectangle|cross out|strike out|chamfered/,
  "shapes.multipart": /rectangle split|circle split/,
  "shapes.arrows": /single arrow|double arrow|arrow box/,
  "patterns": /pattern\s*=/,
  "patterns.meta": /pattern\s*=\s*\{/,
  "calc": /\(\$|let\s*\\p/,
  "backgrounds": /on background layer|show background|framed/,
  "fit": /\bfit\s*=/,
  "positioning": /(above|below|left|right)( left| right)?\s*=\s*[^,\]]*\bof\b|node distance/,
  "arrows.meta": /Stealth|Latex|Triangle|Circle\[|-\{|\{[A-Z]\w+\[/,
  "fadings": /fading/,
  "intersections": /name intersections|name path/,
  "matrix": /matrix of/,
  "angles": /pic.*angle/,
  "quotes": /"\s*[,\]]/,
  "trees": /grow cyclic|grow via three points/,
  "mindmap": /\bmindmap\b/,
  "automata": /\bautomata|initial text|accepting/,
  "chains": /on chain|start chain/
};
const PACKAGES = {
  "pgfplots": /\\begin\{(axis|semilogxaxis|semilogyaxis|loglogaxis|groupplot|polaraxis)\}|\\addplot/,
  "tikz-cd": /\\begin\{tikzcd\}/,
  "circuitikz": /\\begin\{circuitikz\}|to\s*\[\s*(R|C|L|V|I|D|battery)\b/,
  "tikz-3dplot": /\\tdplot/,
  "amsmath,amssymb": /\$|\\text\b|\\math/
};
const strip = (s) => s.replace(/(?<!\\)%.*/g, "");

/** Wrap a bare picture, or add what a full document forgot. Line numbers of the source stay known (`offset`). */
export function prepare(source) {
  const code = strip(source), added = [];
  const have = new Set([...code.matchAll(/\\usetikzlibrary\s*\{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((x) => x.trim())));
  const packs = new Set([...code.matchAll(/\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((x) => x.trim())));
  const libs = Object.entries(LIBRARIES).filter(([n, re]) => !have.has(n) && !have.has(n.split(".")[0]) && re.test(code)).map(([n]) => n);
  const pk = Object.entries(PACKAGES).filter(([n, re]) => !n.split(",").some((x) => packs.has(x)) && re.test(code)).map(([n]) => n);
  const extra = [...pk.map((p) => `\\usepackage{${p}}`), ...(pk.includes("pgfplots") ? ["\\pgfplotsset{compat=newest}"] : []), ...(libs.length ? [`\\usetikzlibrary{${libs.join(",")}}`] : [])].join("");
  if (/\\documentclass/.test(code)) {
    // Same line as \begin{document}, so later lines do not move.
    if (extra) added.push(...pk, ...libs.map((l) => `tikz: ${l}`));
    const at = source.search(/\\begin\s*\{document\}/);
    const tikz = !packs.has("tikz") && !/\\documentclass\[[^\]]*tikz/.test(code) ? "\\usepackage{tikz}" : "";
    return { tex: at < 0 ? source : source.slice(0, at) + tikz + extra + source.slice(at), offset: 0, added, wrapped: false };
  }
  const split = /\\begin\s*\{(tikzpicture|tikzcd|circuitikz)\}/.exec(source)?.index ?? 0;
  // Definitions before the first picture belong to the preamble, still on their own lines.
  // With the tikz option every tikzpicture is a page of its own; other kinds need one box around everything.
  const cls = /\\begin\s*\{tikzpicture\}/.test(code) ? "\\PassOptionsToPackage{dvipsnames}{xcolor}\\documentclass[tikz,border=2pt]{standalone}" : "\\PassOptionsToPackage{dvipsnames}{xcolor}\\documentclass[border=2pt]{standalone}\\usepackage{tikz}";
  const head = source.slice(0, split), tail = source.slice(split);
  return { tex: `${cls}${extra}\n${head}\\begin{document}${tail}\n\\end{document}\n`, offset: 1, added, wrapped: true };
}

export function engineFor(source) {
  const m = /%\s*!\s*TeX\s+(?:TS-)?program\s*=\s*(\w+)/i.exec(source);
  if (m && ["pdflatex", "lualatex"].includes(m[1].toLowerCase())) return m[1].toLowerCase();
  return /\\usepackage(\[[^\]]*\])?\{[^}]*(fontspec|unicode-math|luacode)|\\directlua|graphdrawing/.test(strip(source)) ? "lualatex" : "pdflatex";
}

const HINTS = [
  [/Undefined control sequence/, (d) => /@|^\\(draw|node|fill|path|filldraw|coordinate)$/.test(d ?? "") ? "A brace { or bracket [ is missing or one too many, on this line or the one before." : `Unknown command${d ? ` ${d}` : ""}. Check the spelling, or load the package that defines it.`],
  [/I do not know the key '\/tikz\/([^']+)'/, (_, m) => `TikZ has no option "${m[1].split("=")[0].trim()}". It may be misspelled or need a library.`],
  [/I do not know the key '([^']+)'/, (_, m) => `Unknown option "${m[1]}".`],
  [/No shape named [`']?([^'`]+?)'? is known/, (_, m) => `No node is called "${m[1]}". Name it before you use it.`],
  [/Did you forget a semicolon|Giving up on this path/, () => "This path is broken, most often by a missing semicolon on this line or the one before."],
  [/Missing \$ inserted/, () => "Maths outside maths mode: put it between $ signs."],
  [/Runaway argument|File ended while scanning|Paragraph ended before/, () => "A brace { or bracket [ was opened and never closed."],
  [/Environment (\S+) undefined/, (_, m) => `Environment ${m[1]} needs a package that is not loaded.`],
  [/File [`']([^']+)' not found/, (_, m) => `${m[1]} is not installed or not readable from here.`],
  [/Undefined color [`']?([^'`]+)'/, (_, m) => `Colour "${m[1]}" is not defined.`],
  [/Unknown arrow tip kind '([^']+)'/, (_, m) => `There is no arrow tip called "${m[1]}".`],
  [/did not find the (?:tikz|pgf\w*) library '([^']+)'/, (_, m) => `There is no TikZ library called "${m[1]}".`],
  [/Unknown function [`']([^'`]+)'/, (_, m) => `"${m[1]}" is neither an anchor nor a maths function.`],
  [/Unknown operator .*\(in '([^']+)'\)/, (_, m) => `"${m[1]}" is not a size TeX understands.`],
  [/Cannot parse this coordinate|doesn't match its definition/, () => "This path is not written the way TikZ expects."],
  [/Misplaced alignment tab/, () => "An & outside a table or matrix: write \\& for the character."],
  [/macro parameter character #/, () => "A # in plain text: write \\#."],
  [/forgotten \\endgroup|Missing \\endgroup|ended by/, () => "An environment was opened and never closed, or closed in the wrong order."],
  [/Emergency stop/, () => "The code stops too early, often because an \\end{...} is missing."],
  [/Dimension too large/, () => "A size or coordinate is larger than TeX allows (about 575 cm)."]
];

export function parseLog(log, offset, lineCount) {
  const out = [], L = log.split("\n");
  for (let i = 0; i < L.length && out.length < 5; i++) {
    const m = /^(?:\.\/)?f\.tex:(\d+): (.*)$/.exec(L[i]) ?? (/^! (.*)$/.exec(L[i]) ? [null, null, L[i].slice(2)] : null);
    if (!m || /^\s*==> Fatal error/.test(m[2])) continue;
    const rest = L.slice(i, i + 14).join("\n"), l = /^l\.(\d+)(.*)$/m.exec(rest);
    const line = Math.min(Math.max(1, Number(m[1] ?? l?.[1] ?? 1) - offset), lineCount);
    let text = m[2]; for (let j = i + 1; j < L.length && L[j].trim() && !/^(l\.|See|Type|\?|This error)/.test(L[j]) && text.length < 240; j++) text += " " + L[j].trim();
    // TeX breaks the line right after the command it does not know, inside a macro argument too.
    const cs = /(\\[A-Za-z@]+)\s*$/.exec(/Undefined control sequence/.test(m[2]) ? L[i + 1] ?? "" : l?.[2] ?? "")?.[1] ?? /(\\[A-Za-z@]+)\s*$/.exec(l?.[2] ?? "")?.[1], h = HINTS.find(([re]) => re.test(text));
    out.push({ line, message: text.replace(/\s+/g, " ").slice(0, 300), hint: h ? h[1](cs, h[0].exec(text)) : null, ...(cs ? { name: cs } : {}) });
  }
  return out;
}

// Nothing else of this process's environment reaches TeX, above all not the key of a model server.
const WINDOWS = ["SystemRoot", "SystemDrive", "windir", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "COMSPEC", "PATHEXT"];
const quoted = (p) => JSON.stringify(p);

/** `folder` is the extra place \input and \includegraphics may read from, or null. */
async function run(name, args, cwd, signal, home, folder = null) {
  const t = await tools(), cmd = t[name], limit = LIMIT_MS[name] ?? 20_000, kind = t.sandbox.kind;
  if (!cmd) return { code: -1, why: name === "pdftocairo" ? MISSING_CAIRO : name === "lualatex" && t.pdflatex ? "This figure needs LuaLaTeX, which is not installed." : MISSING_TEX };
  if (kind === "none" && name === "lualatex") return { code: -1, why: `LuaLaTeX can read and change any file, so it only runs in a sandbox, and ${t.sandbox.why}. Start tikzdesk with --no-sandbox if you trust your figures.` };
  const real = path.dirname(cwd), read = [...t.roots, ...(folder ? [folder] : [])], dirs = [...new Set([t.texbin, path.dirname(cmd)].filter(Boolean))], win = process.platform === "win32";
  const env = { PATH: [...dirs, ...(win ? [path.join(process.env.SystemRoot ?? "C:\\Windows", "System32")] : ["/usr/bin", "/bin"])].join(path.delimiter), HOME: home, TEXMFVAR: path.join(home, "var"), TEXMFCONFIG: path.join(home, "cfg"), openin_any: "p", openout_any: "p", MIKTEX_CORE_ALLOWUNSAFEINPUTFILES: "false", MIKTEX_CORE_ALLOWUNSAFEOUTPUTFILES: "false", max_print_line: "400",
    ...(t.texmfhome ? { TEXMFHOME: t.texmfhome } : {}), ...(folder ? { TEXINPUTS: [".", folder, ""].join(path.delimiter) } : {}), ...(win ? { TEMP: cwd, TMP: cwd, ...Object.fromEntries(WINDOWS.filter((k) => process.env[k]).map((k) => [k, process.env[k]])) } : {}) };
  let full = [cmd, ...args];
  if (kind === "macos") full = ["/usr/bin/sandbox-exec", "-p", `(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* (subpath ${quoted(real)}) (literal "/dev/null"))
(deny file-read-data (subpath "/Users") (subpath "/Volumes"))(allow file-read-data ${[...read, real].map((d) => `(subpath ${quoted(d)})`).join(" ")})(deny process-exec* (literal "/bin/sh") (literal "/bin/bash") (literal "/bin/zsh"))`, ...full];
  if (kind === "bwrap") full = [t.sandbox.bwrap, ...BWRAP, ...read.flatMap((d) => ["--ro-bind-try", d, d]), "--bind", real, real, "--chdir", cwd, ...full];
  return await new Promise((resolve) => {
    const p = spawn(full[0], full.slice(1), { cwd, env, stdio: "ignore", detached: !win, windowsHide: true });
    let why = null;
    const kill = (w) => { why ??= w; try { if (win) spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => p.kill()); else process.kill(-p.pid, "SIGKILL"); } catch { /* already gone */ } };
    const timer = setTimeout(() => kill("timeout"), limit), stop = () => kill("aborted");
    if (signal?.aborted) stop(); else signal?.addEventListener("abort", stop, { once: true });
    p.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, why: `${path.basename(full[0])} could not be started: ${e.message}` }); });
    p.on("close", (code) => { clearTimeout(timer); signal?.removeEventListener("abort", stop); resolve({ code, why }); });
  });
}

const cache = new Map();
const RM = { recursive: true, force: true, maxRetries: 5 }; // Windows holds on to files for a moment
let root = null; const lanes = new Map();

/** One job at a time per lane, so a slow image candidate never holds up what is being typed. */
function queue(lane, work) {
  const job = (lanes.get(lane) ?? Promise.resolve()).then(work);
  lanes.set(lane, job.catch(() => null));
  return job;
}
export function compile(source, page = 1, signal, lane = "code", folder = null) { return queue(lane, () => compileNow(source, page, signal, folder)); }
async function jobDir() { root ??= mkdtemp(path.join(tmpdir(), "tikzdesk-")).then(realpath); return await mkdtemp(path.join(await root, "job-")); }

/** One page of a PDF as a PNG, drawn in the same sandbox. */
export function renderPdf(data, page, signal) {
  return queue("image", async () => {
    const dir = await jobDir();
    try {
      await writeFile(`${dir}/f.pdf`, data);
      const r = await run("pdftocairo", ["-png", "-singlefile", "-scale-to", "3200", "-f", String(page), "-l", String(page), "f.pdf", "f"], dir, signal, await root);
      return r.code === 0 ? await readFile(`${dir}/f.png`).catch(() => null) : null;
    } finally { await rm(dir, RM); }
  });
}

async function compileNow(source, page, signal, folder) {
  if (signal?.aborted) return { ok: false, aborted: true };
  const key = createHash("sha256").update(`${page}\0${source}`).digest("hex"), hit = folder ? null : cache.get(key); // files next to the figure may have changed
  if (hit) { cache.delete(key); cache.set(key, hit); return { ...hit, cached: true }; }
  const t0 = performance.now(), engine = engineFor(source), { tex, offset, added, wrapped } = prepare(source);
  const dir = await jobDir(), home = await root;
  try {
    await mkdir(`${home}/var`, { recursive: true });
    await writeFile(`${dir}/f.tex`, tex);
    const r = await run(engine, ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "-file-line-error", "f.tex"], dir, signal, home, folder);
    if (r.why === "aborted") return { ok: false, aborted: true };
    const log = await readFile(`${dir}/f.log`, "latin1").catch(() => ""), lines = source.split("\n").length, base = { engine, added, wrapped, ...((await tools()).sandbox.kind === "none" ? { unsafe: (await tools()).sandbox.why } : {}) };
    const pages = Number(/Output written on .*?\((\d+) page/s.exec(log)?.[1] ?? 0);
    const known = r.why && r.why !== "timeout" ? r.why : null; // could not even start
    let result;
    if (r.code !== 0 || !pages) {
      const errors = r.why === "timeout" ? [{ line: 1, message: `Stopped after ${LIMIT_MS[engine] / 1000} s`, hint: "The figure takes too long, often an endless loop or far too many samples." }] : parseLog(log, offset, lines);
      result = { ...base, ok: false, errors: errors.length ? errors : [{ line: 1, message: known ?? (pages ? "The compiler failed" : "No picture was produced"), hint: null }] };
    } else {
      const n = Math.min(Math.max(1, page), pages), s = await run("pdftocairo", ["-svg", "-f", String(n), "-l", String(n), "f.pdf", "f.svg"], dir, signal, home);
      if (s.why === "aborted") return { ok: false, aborted: true };
      if (s.code !== 0) return { ...base, ok: false, errors: [{ line: 1, message: s.why && s.why !== "timeout" ? s.why : "The PDF could not be turned into a picture", hint: null }] };
      result = { ...base, ok: true, page: n, pages, svg: await readFile(`${dir}/f.svg`, "utf8"), pdf: (await readFile(`${dir}/f.pdf`)).toString("base64"), errors: [],
        missing: [...new Set([...log.matchAll(/Missing character: There is no (\S+)/g)].map((m) => m[1]))].slice(0, 5) };
    }
    result.ms = Math.round(performance.now() - t0);
    if (!r.why && !folder && (r.code !== 0 || result.ok)) { cache.set(key, result); if (cache.size > 60) cache.delete(cache.keys().next().value); }
    return result;
  } finally { await rm(dir, RM); }
}
export async function cleanup() { if (root) await rm(await root, RM); }
