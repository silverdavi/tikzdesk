// Names TikZ knows (options, shapes, arrow tips, libraries, colours), read once from the installed TeX files.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { tools } from "./tools.mjs";

export const COLOURS = "red green blue cyan magenta yellow black gray white darkgray lightgray brown lime olive orange pink purple teal violet".split(" ");
const KEY = /(?:\\tikzoption\{([a-z][\w \-]*)\}|(?:^|[{,\s/])([a-zA-Z][\w \-]*?)\s*\/\.(?:code|style|ecode|is |cd|initial|store in|estore in|value|code 2 args|code args|default))/gm;
let found = null;
async function load() {
  const keys = new Map(), shapes = new Map(), tips = new Set(), libraries = new Set(), plot = new Set(), dvips = new Set();
  const { find } = await tools(), [tikz, pgfplots, dvipsnam] = await Promise.all(["tikz.code.tex", "pgfplots.code.tex", "dvipsnam.def"].map(find));
  const TEX = tikz ? path.resolve(path.dirname(tikz), "../../../..") : "/nowhere"; // the folder above generic/pgf/frontendlayer/tikz
  const text = (f) => readFile(path.resolve(TEX, f), "latin1").catch(() => ""), list = (d) => readdir(path.join(TEX, d)).catch(() => []);
  const keysOf = (s) => [...s.matchAll(KEY)].map((m) => (m[1] ?? m[2]).trim()).filter((k) => k.length > 1 && !/^(every|execute|append|prefix|pgf|utils|handlers)\b/.test(k));
  for (const k of keysOf(await text("generic/pgf/frontendlayer/tikz/tikz.code.tex"))) keys.set(k, null);
  const base = await text("generic/pgf/modules/pgfmoduleshapes.code.tex"); for (const k of [...keysOf(base), "minimum width", "minimum height", "minimum size"]) keys.set(k, null);
  for (const m of base.matchAll(/\\pgfdeclareshape\{([^}#]+)\}/g)) shapes.set(m[1], null);
  const dir = "generic/pgf/frontendlayer/tikz/libraries";
  for (const f of await list(dir)) { const n = /^tikzlibrary(.+)\.code\.tex$/.exec(f)?.[1]; if (!n) continue; libraries.add(n); for (const k of keysOf(await text(`${dir}/${f}`))) if (!keys.has(k)) keys.set(k, n); }
  for (const d of ["generic/pgf/libraries", "generic/pgf/libraries/shapes"]) for (const f of await list(d)) {
    const n = /^pgflibrary(.+)\.code\.tex$/.exec(f)?.[1]; if (!n) continue; if (!n.startsWith("shapes.gates")) libraries.add(n);
    const s = await text(`${d}/${f}`); for (const m of s.matchAll(/\\pgfdeclareshape\{([^}#]+)\}/g)) shapes.set(m[1], n);
    if (n === "arrows.meta") for (const m of s.matchAll(/(?:name\s*=\s*|\\pgfdeclarearrow\{[^}]*?name\s*=\s*\{?)([A-Z][A-Za-z ]+)/g)) tips.add(m[1].trim());
  }
  if (pgfplots) for (const k of keysOf(await text(pgfplots))) plot.add(k);
  if (dvipsnam) for (const m of (await text(dvipsnam)).matchAll(/\\DefineNamedColor\{named\}\{(\w+)\}/g)) dvips.add(m[1]);
  return { keys, shapes, tips, libraries, plot, dvips };
}
export const names = () => (found ??= load());

/** Edit distance in which two swapped neighbours count as one slip. */
export function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let p2 = [], p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const r = [i];
    for (let j = 1; j <= b.length; j++) { r[j] = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) r[j] = Math.min(r[j], p2[j - 2] + 1); }
    p2 = p; p = r;
  }
  return p[b.length];
}
/** Known names one or two slips away from `word`, closest first. Short words allow only one slip, very short ones none. */
export function near(word, known, max = 3) {
  const lim = word.length < 3 ? 0 : word.length < 6 ? 1 : 2, w = word.toLowerCase(), out = [];
  for (const k of new Set(known)) { if (k === word) continue; const d = k.toLowerCase() === w ? .5 : distance(word, k); if (d <= lim || d === .5) out.push([d + (k[0] === word[0] ? 0 : .3) + ([...k].sort().join("") === [...word].sort().join("") ? -.2 : 0) - (k.length > word.length ? .1 : 0), k]); }
  return out.sort((a, b) => a[0] - b[0]).slice(0, max).map((x) => x[1]);
}
