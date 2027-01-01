// Likely repairs for a compile error, without a model. Each one is only a guess: the caller compiles it before showing it.
import { COLOURS, near } from "./names.mjs";

const STARTERS = "draw|node|fill|path|filldraw|coordinate|shade|shadedraw|clip|pattern|foreach|matrix|graph|pic|addplot|begin|end";
const OPS = "node at to circle ellipse rectangle arc grid plot edge coordinate controls and cycle parabola sin cos foreach in pic child coordinates let svg".split(" ");
const COMMANDS = (STARTERS + "|usepackage|usetikzlibrary|tikzset|tikzstyle|documentclass|definecolor|colorlet|newcommand|renewcommand|def|textbf|textit|texttt|textrm|textsf|textcolor|color|emph|small|footnotesize|scriptsize|tiny|large|Large|LARGE|huge|normalsize|centering|bfseries|itshape|ttfamily|sffamily|frac|dfrac|tfrac|sqrt|sum|prod|int|partial|nabla|infty|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|mathbf|mathrm|mathcal|mathbb|mathfrak|mathsf|mathit|boldsymbol|text|hat|bar|tilde|vec|dot|ddot|overline|underline|widehat|widetilde|left|right|langle|rangle|cdot|cdots|ldots|dots|vdots|ddots|times|otimes|oplus|leq|geq|neq|approx|equiv|sim|simeq|cong|subset|subseteq|cup|cap|in|notin|forall|exists|rightarrow|leftarrow|Rightarrow|Leftarrow|leftrightarrow|mapsto|to|longrightarrow|uparrow|downarrow|quad|qquad|hspace|vspace|pgfmathsetmacro|pgfmathparse|pgfmathresult|pgfplotsset|addlegendentry|legend|tikz|ell|hbar|dagger|star|circ|bullet|prime|log|ln|exp|min|max|lim|sup|inf|det|dim|ker|operatorname|mid|parallel|perp|angle|triangle|square|arrow|linewidth|textwidth|baselineskip|includegraphics|pgfdeclarelayer|pgfsetlayers|scalebox|resizebox|rotatebox|raisebox").split("|");
const ENVIRONMENTS = "tikzpicture scope axis document tikzcd circuitikz groupplot semilogxaxis semilogyaxis loglogaxis polaraxis pgfonlayer tabular array matrix pmatrix bmatrix align aligned cases center minipage itemize enumerate equation".split(" ");
const PACKAGE_OF = Object.fromEntries(Object.entries({
  siunitx: "SI si qty unit num ang", booktabs: "toprule midrule bottomrule", bm: "bm", pifont: "ding", mathrsfs: "mathscr", mathtools: "coloneqq mathclap prescript", fontawesome5: "faIcon faUser faCog faLock faDatabase", multirow: "multirow",
  amssymb: "mathbb mathfrak square blacksquare triangle checkmark varnothing lesssim gtrsim", amsmath: "text dfrac tfrac boldsymbol operatorname", stmaryrd: "llbracket rrbracket", graphicx: "includegraphics", physics: "ket bra braket dv pdv", marvosym: "Letter", dsfont: "mathds", xspace: "xspace", "tikz-3dplot": "tdplotsetmaincoords", hyperref: "href url"
}).flatMap(([p, l]) => l.split(" ").map((c) => [c, p])));
const PACKAGES = [...new Set([...Object.values(PACKAGE_OF), ..."tikz pgfplots tikz-cd circuitikz amsmath amssymb amsfonts amsthm xcolor inputenc fontenc fontspec lmodern geometry caption array colortbl forest xstring ifthen calc etoolbox helvet times unicode-math".split(" ")])];
const TIP = ["length", "width", "inset", "scale", "open", "round", "reversed", "sep", "bend", "quick", "left", "right", "scale length", "scale width", "line width"];
const CD = "from to rightarrow leftarrow leftrightarrow dashrightarrow dashleftarrow hookrightarrow hookleftarrow twoheadrightarrow rightarrowtail mapsto maps to harpoon Rightarrow Leftarrow Leftrightarrow equal equals phantom two heads tail hook squiggly dashed shift left shift right shorten marking crossing over column sep row sep ampersand replacement description swap curve start anchor end anchor".split(" ").concat(["two heads", "maps to", "shift left", "shift right", "crossing over", "column sep", "row sep"]);
const ANCHORS = "north south east west center base mid text north east north west south east south west mid east mid west base east base west".split(" "), UNITS = ["cm", "mm", "pt", "em", "ex", "in", "bp"];
const MATHS = /\\(?:alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|frac|dfrac|sqrt|sum|prod|int|partial|nabla|infty|math[a-z]+|hat|bar|tilde|vec|dot|ddot|overline|widehat|widetilde|cdot|cdots|times|otimes|oplus|leq|geq|neq|approx|equiv|sim|subset|cup|cap|in|forall|exists|rightarrow|leftarrow|Rightarrow|to|langle|rangle|ell|hbar|bm|boldsymbol)(?![a-zA-Z])/;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Same text with comments and escaped characters blanked, so positions stay the same. */
const mask = (s) => s.replace(/\\[\\{}[\]%$&#_]/g, "  ").replace(/%.*/g, (c) => " ".repeat(c.length));
const put = (s, at, text, cut = 0) => s.slice(0, at) + text + s.slice(at + cut);
const lineAt = (s, at) => s.slice(0, at).split("\n").length;

/** Unclosed and surplus brackets. Brackets of one kind only pair with their own kind. */
function unbalanced(m, from, to, kinds) {
  const open = [], extra = [], shut = { "{": "}", "[": "]", "(": ")" };
  for (let i = from; i < to; i++) { const c = m[i], k = kinds.find((x) => shut[x] === c);
    if (kinds.includes(c)) open.push(i); else if (k) { if (open.length && m[open.at(-1)] === k) open.pop(); else if (open.some((o) => m[o] === k)) { while (m[open.at(-1)] !== k) extra.push(open.pop()); open.pop(); } else extra.push(i); } }
  return { open: [...extra.filter((i) => kinds.includes(m[i])), ...open].sort((a, b) => a - b), extra: extra.filter((i) => !kinds.includes(m[i])) };
}

/** Candidate repairs of `source` for its first error, most plausible first. `n` is what names() gave. */
export function propose(source, error, n) {
  const out = [], seen = new Set([source]), m = mask(source), L = source.split("\n"), starts = [0]; for (const l of L) starts.push(starts.at(-1) + l.length + 1);
  const at = Math.min(Math.max(1, error.line), L.length), msg = error.message, end = starts[at] - 1;
  const add = (code, note) => { if (!seen.has(code)) { seen.add(code); out.push({ code, note }); } };
  const swap = (re, to, note) => { // every uncommented match; `re` has the kept text before the name as group 1
    let first = 0; const code = source.replace(re, (all, pre, ...r) => { const i = r.find((x) => typeof x === "number"); if (/(^|[^\\])%/.test(source.slice(source.lastIndexOf("\n", i) + 1, i))) return all; first ||= lineAt(source, i + pre.length); return pre + to; });
    if (first) add(code, `line ${first}: ${note}`);
  };
  const preamble = (line, note) => { const doc = m.search(/\\begin\s*\{document\}/); add(doc < 0 ? `${line}\n${source}` : put(source, doc, `${line}\n`), note); };
  const defined = (re) => [...m.matchAll(re)].map((x) => x[1].trim());
  const colours = [...COLOURS, ...defined(/\\(?:definecolor|colorlet)\{([^}]+)\}/g)];
  const environments = () => {
    const open = [];
    for (const x of m.matchAll(/\\(begin|end)\s*\{([^}\n]+)\}/g)) {
      if (x[1] === "begin") { open.push({ name: x[2], i: x.index }); continue; }
      const k = open.findLastIndex((o) => o.name === x[2]);
      if (k < 0) {
        const o = open.at(-1); if (o && near(x[2], [o.name]).length) add(put(source, x.index, `\\end{${o.name}}`, x[0].length), `line ${lineAt(source, x.index)}: ${x[2]} → ${o.name}`);
        const e = x.index + x[0].length; add(put(source, x.index, "", source[e] === "\n" ? x[0].length + 1 : x[0].length), `line ${lineAt(source, x.index)}: removed surplus \\end{${x[2]}}`); return;
      }
      if (k < open.length - 1) { const miss = open.slice(k + 1).reverse(); add(put(source, x.index, miss.map((o) => `\\end{${o.name}}\n`).join("")), `line ${lineAt(source, x.index)}: added ${miss.map((o) => `\\end{${o.name}}`).join(" ")}`); return; }
      open.length = k;
    }
    if (open.length) { const miss = open.reverse(); add(`${source.trimEnd()}\n${miss.map((o) => `\\end{${o.name}}`).join("\n")}\n`, `end: added ${miss.map((o) => `\\end{${o.name}}`).join(" ")}`); }
  };
  const semicolons = () => {
    const re = new RegExp(`\\\\(?:${STARTERS})(?![a-zA-Z])|^[ \\t]*\\}`, "gm"); let k = 0; // also before the } that ends a loop
    for (const x of [...m.matchAll(re)].filter((x) => x.index <= end).reverse()) {
      let p = x.index - 1; while (p >= 0 && /\s/.test(m[p])) p--; if (p < 0 || /[;{\[,]/.test(m[p])) continue;
      const from = m.lastIndexOf("\n", p) + 1; if (/^\s*\\(begin|end|documentclass|use\w+|tikzset|def|newcommand)/.test(m.slice(from, p))) continue;
      add(put(source, p + 1, ";"), `line ${lineAt(source, p)}: added ;`); if (++k === 5) return;
    }
  };
  const brackets = () => {
    const re = new RegExp(`\\\\(?:${STARTERS}|usetikzlibrary|tikzset|usepackage)(?![a-zA-Z])`, "g"), cuts = [...m.matchAll(re)].map((x) => x.index); cuts.push(m.length);
    const g = unbalanced(m, 0, m.length, ["{", "["]); if (!g.open.length && !g.extra.length) return; const firsts = [];
    for (let c = 0; c < cuts.length - 1; c++) {
      const a = cuts[c]; let b = cuts[c + 1]; while (b > a && /\s/.test(m[b - 1])) b--;
      const u = unbalanced(m, a, b, ["{", "["]);
      for (const o of u.open.reverse()) {
        if (o >= b - 1 || (m[o] === "{" && /^\s*$/.test(m.slice(o + 1, (m.indexOf("\n", o) + 1 || m.length + 1) - 1)))) continue; // opens a body
        const close = m[o] === "{" ? "}" : "]", rest = m.slice(o + 1, b), spots = [], line = lineAt(source, o);
        const semi = rest.lastIndexOf(";"), eol = rest.indexOf("\n");
        if (close === "]") for (const r of [/\s*(?=\()/, /\s*(?=\{)/]) { const i = rest.search(r); if (i > 0) spots.push(i); }
        for (const r of [/\s+(?=\()/, /\s+(?=at\b|--|node\b|circle|rectangle)/, /(?=\])/]) { const i = rest.search(r); if (i > 0 && close === "}") spots.push(i); }
        if (semi >= 0) spots[close === "}" ? "unshift" : "push"](semi); if (eol >= 0) spots.push(eol); if (semi < 0) spots.push(rest.length);
        if (spots.length) firsts.push({ at: o + 1 + spots[0], close, line });
        for (const i of [...new Set(spots)].slice(0, 4)) add(put(source, o + 1 + i, close), `line ${lineAt(source, o + 1 + i)}: closed the ${m[o]} from line ${line}`);
      }
    }
    if (firsts.length > 1) add(firsts.sort((p, q) => q.at - p.at).reduce((t, f) => put(t, f.at, f.close), source), `closed the brackets opened on lines ${[...new Set(firsts.map((f) => f.line))].sort((p, q) => p - q).join(", ")}`);
    for (const i of g.extra.slice(0, 2)) add(put(source, i, "", 1), `line ${lineAt(source, i)}: removed a surplus ${m[i]}`);
    for (const i of g.open.slice(-2)) { const close = m[i] === "{" ? "}" : "]", e = m.search(/\\end\s*\{(tikzpicture|document)\}/); add(put(source, e > i ? e : source.length, e > i ? `${close}\n` : close), `closed the ${m[i]} from line ${lineAt(source, i)}`); }
  };
  // Places $ so that formulas are inside, words are outside and nothing is empty. Lower is better.
  const price = (t) => t.split("$").reduce((sum, bit, i) => sum + (i % 2
    ? (bit.trim() ? 0 : 6) + 2 * (bit.replace(/\\[a-zA-Z]+(\{[^{}]*\})?/g, " ").match(/[a-zA-Z]{3,}/g) ?? []).length + (bit.includes("\\\\") ? 3 : 0) + (/^\s|\s$/.test(bit) ? 1 : 0) + .1 * (bit.match(/[,.~]/g) ?? []).length + (/\\(small|footnotesize|scriptsize|tiny|normalsize|large|bf|it|rm|sf|tt|\w+(series|shape|family))\b/.test(bit) ? 3 : 0)
      + (/[=+\-<>(,/]\s*$|^\s*[)=,/]/.test(bit) ? 2 : 0) + 2 * Math.abs(bit.split("(").length - bit.split(")").length)
    : 4 * (bit.replace(/\\[_^]/g, "").match(/[_^]/g) ?? []).length + 4 * (bit.match(new RegExp(MATHS, "g")) ?? []).length + .5 * (/[=<>+]/.test(bit) ? 1 : 0) + .3 * (/[a-zA-Z]\($|^\)/.test(bit) ? 1 : 0)), 0);
  // One $ is missing: look at the smallest piece of text on a line that has an odd number of them, nearest to the error first.
  const dollars = () => {
    const found = [];
    for (let l = 1; l <= L.length; l++) {
      const a = starts[l - 1], stack = []; if (m.slice(a, starts[l] - 1).split("$").length % 2) continue; let best = null;
      for (let i = a; i < starts[l] - 1; i++) { if (m[i] === "{" || m[i] === '"') { if (m[i] === '"' && stack.length && m[stack.at(-1) - 1] === '"') { const g = { a: stack.pop(), b: i }; if (!best && m.slice(g.a, g.b).split("$").length % 2 === 0) best = g; } else stack.push(i + 1); } else if (m[i] === "}" && stack.length) { const g = { a: stack.pop(), b: i }; if (!best && m.slice(g.a, g.b).split("$").length % 2 === 0) best = g; } }
      if (best) found.push({ ...best, l });
    }
    for (const odd of found.sort((p, q) => Math.abs(p.l - at) - Math.abs(q.l - at)).slice(0, 2)) {
      const t = source.slice(odd.a, odd.b), tries = []; let depth = 0;
      for (let i = 0; i <= t.length; i++) {
        if (t[i] === "}") depth--;
        const edge = i === t.length || !/[a-zA-Z\\]/.test(t[i - 1] ?? " ") || !/[a-zA-Z]/.test(t[i]);
        if (depth <= 0 && edge && t[i - 1] !== "\\") tries.push([price(put(t, i, "$")), i]);
        if (t[i] === "{") depth++;
      }
      for (const [, i] of tries.sort((p, q) => p[0] - q[0]).slice(0, 3)) add(put(source, odd.a + i, "$"), `line ${odd.l}: added the missing $`);
    }
  };
  const maths = () => {
    for (let l = at; l >= Math.max(1, at - 3); l--) {
      const a = starts[l - 1], b = starts[l] - 1, stack = [], groups = []; let dollar = false, found = false;
      for (let i = a; i < b; i++) {
        const c = m[i];
        if (c === "$") dollar = !dollar;
        else if (c === "{") stack.push({ a: i + 1, hit: false });
        else if (c === "}") { const x = stack.pop(); if (x) { groups.push({ ...x, b: i }); if (stack.length && x.hit) stack.at(-1).hit = true; } }
        else if (!dollar && stack.length && (c === "_" || c === "^" || (c === "\\" && m.slice(i).search(MATHS) === 0))) stack.at(-1).hit = true;
      }
      // No $ at all: the outermost group that holds the formula is the node text.
      const hits = groups.filter((g) => g.hit && !groups.some((o) => o !== g && o.hit && o.a < g.a && o.b > g.b));
      for (const g of hits) {
        const t = source.slice(g.a, g.b), outside = (f) => t.split(/(\$[^$]*\$)/).map((x, i) => i % 2 ? x : f(x)).join("");
        const all = () => { if (!t.includes("$")) add(put(source, g.a, `$${t.trim()}$`, t.length), `line ${l}: put $ around the formula`); };
        const word = () => { add(put(source, g.a, outside((x) => x.replace(/(?:\\[a-zA-Z]+(?:\{[^{}]*\})*|[A-Za-z0-9])*(?:[_^](?:\{[^{}]*\}|\\[a-zA-Z]+|[A-Za-z0-9]))+|\\[a-zA-Z]+(?:\{[^{}]*\})*/g, (w) => /[_^]/.test(w) || MATHS.test(w) ? `$${w}$` : w)), t.length), `line ${l}: put $ around the formula`); };
        const plain = () => { if (/_/.test(t)) add(put(source, g.a, outside((x) => x.replace(/(^|[^\\])_/g, "$1\\_")), t.length), `line ${l}: _ written as \\_`); };
        const name = /[A-Za-z]{2,}_[A-Za-z]{2,}/.test(t) && !/\\/.test(t), words = /[a-zA-Z]{3,}/.test(t.replace(/\\[a-zA-Z]+(\{[^{}]*\})*|\{[^{}]*\}/g, " ")); found = true;
        if (name) { plain(); word(); } else if (words) { word(); all(); plain(); } else { all(); word(); plain(); }
      }
      if (found) return;
    }
  };
  // A closing bracket without its opening one.
  const openers = () => {
    const cuts = [...m.matchAll(/\\(?:draw|node|fill|path|filldraw|coordinate|shade|clip|foreach|addplot|begin|end|matrix)/g)].map((x) => x.index); cuts.push(m.length);
    const g = unbalanced(m, 0, m.length, ["{", "["]); if (!g.extra.length && !g.open.length) return;
    for (let c = 0; c < cuts.length - 1; c++) {
      const a = cuts[c], u = unbalanced(m, a, cuts[c + 1], ["{", "["]); if (!u.extra.length) continue;
      if (m[u.extra[0] - 1] === m[u.extra[0]]) add(put(source, u.extra[0], "", 1), `line ${lineAt(source, u.extra[0])}: removed a surplus ${m[u.extra[0]]}`); // typed twice
      const i = u.extra[0], text = m.slice(a, i), open = m[i] === "]" ? "[" : "{", spots = [];
      const re = open === "["
        ? /\\(?:draw|node|fill|path|filldraw|coordinate|shade|clip|addplot|matrix)|\b(?:to|node|edge|grid|plot|arc)\b ?|\\begin\{\w+\}|\)|\}/g
        : /\\(?:begin|end)|[\])]\s*|=\s*|[_^]|\\(?:text\w\w|math\w\w|frac|hat|bar|tilde|vec|overline|textcolor|color|foreach)|\bin\s*/g;
      for (const x of text.matchAll(re)) spots.push(x.index + x[0].length);
      for (const p of spots.reverse().slice(0, 5)) add(put(source, a + p, open), `line ${lineAt(source, a + p)}: added the missing ${open}`);
    }
  };

  let x; dollars();
  if (/Undefined control sequence/.test(msg) && error.name) {
    const c = error.name.slice(1), own = defined(/\\(?:newcommand|renewcommand|def|DeclareMathOperator|pgfmathsetmacro|newcommand\*)\s*\{?\\([a-zA-Z]+)/g);
    if (!c.includes("@") && !COMMANDS.slice(0, 17).includes(c)) {
      if (PACKAGE_OF[c]) preamble(`\\usepackage{${PACKAGE_OF[c]}}`, `loaded ${PACKAGE_OF[c]} for \\${c}`);
      for (const k of near(c, [...own, ...COMMANDS, ...Object.keys(PACKAGE_OF)])) swap(new RegExp(`()\\\\${esc(c)}(?![a-zA-Z])`, "g"), `\\${k}`, `\\${c} → \\${k}`);
      const glued = [...own, ...COMMANDS].filter((k) => k.length > 2 && c.startsWith(k) && c.length > k.length).sort((a, b) => b.length - a.length)[0]; if (glued) swap(new RegExp(`()\\\\${esc(c)}(?![a-zA-Z])`, "g"), `\\${glued} ${c.slice(glued.length)}`, `space after \\${glued}`);
    }
  } else if ((x = /I do not know the key '([^']+)'/.exec(msg))) {
    const full = x[1], key = full.replace(/^.*\//, "").trim(), plot = /\/pgfplots\//.test(full) || /\\begin\{\w*(axis|plot)\}/.test(m), styles = defined(/(?:^|[{,])\s*([\w \-]+?)\s*\/\.style/gm);
    const known = [...styles, ...n.keys.keys(), ...n.shapes.keys(), ...colours, ...(full.includes("/") ? [] : TIP), ...(/\\begin\{tikzcd\}/.test(m) ? CD : []), ...(plot ? n.plot : [])], is = new Set(known), here = (to, note) => { swap(new RegExp(`([\\[,{=]\\s*)${esc(key).replace(/ /g, "\\s+")}(?=\\s*[\\],=}!\\n/])`, "g"), to, note); };
    const lib = n.keys.get(key) ?? n.shapes.get(key); if (lib) preamble(`\\usetikzlibrary{${lib}}`, `loaded the ${lib} library for "${key}"`);
    if (n.dvips.has(key.split("!")[0])) dvips(key.split("!")[0]);
    const w = key.split(" ");
    for (let i = w.length - 1; i > 0; i--) { // "line width 2pt", "thick red"
      const a = w.slice(0, i).join(" "), b = w.slice(i).join(" ").trim(); if (!is.has(a)) continue;
      const eq = () => { here(`${a}=${b}`, `${a} ${b} → ${a}=${b}`); }, comma = () => { here(`${a}, ${b}`, `${a} ${b} → ${a}, ${b}`); };
      if (!/^(fill|draw|text|color|top color|bottom color|ball color)$/.test(a) && (is.has(b) || colours.includes(b.split("!")[0]))) comma(); else { eq(); }
    }
    for (const k of near(key, known)) here(k, `${key} → ${k}`);
    const base = key.split("!")[0]; if (key.includes("!")) for (const k of near(base, colours)) here(k + key.slice(base.length), `${base} → ${k}`);
  } else if ((x = /Undefined color [`']?([^'`]+)'/.exec(msg))) {
    if (n.dvips.has(x[1])) dvips(x[1]);
    for (const k of near(x[1], [...colours, ...n.dvips])) swap(new RegExp(`([=,{\\[!]\\s*)${esc(x[1])}(?![\\w])`, "g"), k, `${x[1]} → ${k}`);
  } else if ((x = /No shape named [`']?([^'`]+?)'? is known/.exec(msg))) {
    const a = x[1], known = [...defined(/\\(?:node|coordinate|matrix|pic)[^;{]*?\(([^()$,]+?)\)/g), ...defined(/\bname\s*=\s*\{?([\w \-]+)/g), ...defined(/\bnode\s*(?:\[[^\]]*\])?\s*\(([^()$,]+)\)/g)].filter((k) => !/^[-\d.]/.test(k));
    if (!near(a, known).length) known.push(...defined(/\(\s*([a-zA-Z][\w ]*?)\s*(?:\.[a-z ]+)?\)/g)); // nodes made in a loop: another name in use
    for (const k of near(a, known)) swap(new RegExp(`(\\(\\s*|\\bof\\s+|=\\s*)${esc(a)}(?![\\w])`, "g"), k, `${a} → ${k}`);
    const num = /^([\s\S]+?)\.(.+)$/.exec(a); if (num) for (const k of near(num[2], ANCHORS)) swap(new RegExp(`(\\(\\s*${esc(num[1])}\\.)${esc(num[2])}(?=\\s*\\))`, "g"), k, `${num[2]} → ${k}`);
  } else if ((x = /Unknown function [`']([^'`]+)'/.exec(msg))) {
    for (const k of near(x[1], [...ANCHORS, "north east", "north west", "south east", "south west"])) swap(new RegExp(`(\\.\\s*)${esc(x[1])}(?=\\s*\\))`, "g"), k, `${x[1]} → ${k}`);
    for (const k of near(x[1], ["sin", "cos", "tan", "sqrt", "exp", "ln", "abs", "min", "max", "mod", "round", "floor", "ceil", "rand", "rnd", "pi"])) swap(new RegExp(`([^a-zA-Z\\\\])${esc(x[1])}(?![a-zA-Z])`, "g"), k, `${x[1]} → ${k}`);
  } else if ((x = /\(in '(-?[\d.]+)\s*([a-zA-Z]+)'\)/.exec(msg)) && !UNITS.includes(x[2])) {
    for (const k of UNITS.filter((u) => u[0] === x[2][0] || u[1] === x[2].at(-1) || x[2].startsWith(u))) swap(new RegExp(`(${esc(x[1])}\\s*)${x[2]}(?![a-zA-Z])`, "g"), k, `${x[2]} → ${k}`);
  } else if ((x = /Unknown arrow tip kind '([^']+)'/.exec(msg))) {
    for (const k of near(x[1], [...n.tips, "stealth", "latex", "to", "Bar", "Bracket", "Triangle", "Parenthesis"])) swap(new RegExp(`([-{,.<>=\\s])${esc(x[1])}(?![a-zA-Z])`, "g"), k, `${x[1]} → ${k}`);
  } else if ((x = /did not find the (?:tikz|pgf\w*) library '([^']+)'/.exec(msg))) {
    for (const k of near(x[1], n.libraries)) swap(new RegExp(`(\\\\usetikzlibrary\\s*\\{[^}]*?)${esc(x[1])}(?=\\s*[,}])`, "g"), k, `${x[1]} → ${k}`);
  } else if ((x = /File [`']([^']+)\.sty' not found/.exec(msg))) {
    for (const k of near(x[1], PACKAGES)) swap(new RegExp(`(\\\\usepackage(?:\\[[^\\]]*\\])?\\s*\\{[^}]*?)${esc(x[1])}(?=\\s*[,}])`, "g"), k, `${x[1]} → ${k}`);
  } else if ((x = /Environment (\S+) undefined/.exec(msg))) {
    for (const k of near(x[1], ENVIRONMENTS)) swap(new RegExp(`(\\\\(?:begin|end)\\s*\\{)${esc(x[1])}(?=\\})`, "g"), k, `${x[1]} → ${k}`);
  } else if ((x = /input coordinate [`']([^']+)' has not been defined with 'symbolic (.) coords=\{?([^}']*)/.exec(msg))) {
    for (const k of near(x[1], x[3].split(",").map((c) => c.trim()))) swap(new RegExp(`([(,]\\s*)${esc(x[1])}(?=\\s*[,)])`, "g"), k, `${x[1]} → ${k}`);
  } else if (/Missing \$ inserted|Extra \}, or forgotten \$|Display math should end|allowed only in math mode/.test(msg)) maths();
  else if (/Misplaced alignment tab/.test(msg)) add(L.map((l, i) => i === at - 1 ? l.replace(/(^|[^\\])&/g, "$1\\&") : l).join("\n"), `line ${at}: & written as \\&`);
  else if (/macro parameter character #/.test(msg)) add(L.map((l, i) => i === at - 1 ? l.replace(/(^|[^\\])#/g, "$1\\#") : l).join("\n"), `line ${at}: # written as \\#`);

  if (/semicolon|Cannot parse this coordinate|match its definition|Undefined control sequence/.test(msg)) {
    const a = starts[at - 1], l = L[at - 1], note = `line ${at}: `;
    if (/\)\s*(-|->|---)\s*\(/.test(l)) add(put(source, a, l.replace(/\)(\s*)(?:---|->|-)(\s*)\(/g, ")$1--$2("), l.length), `${note}- → --`);
    // A misspelled path word, such as "rectngle". Node texts and options are left out.
    let flat = m.slice(a, a + l.length); for (let p = ""; p !== flat;) { p = flat; flat = flat.replace(/\{[^{}]*\}|\[[^\[\]]*\]|\([^()]*\)/g, (t) => " ".repeat(t.length)); }
    for (const w of flat.matchAll(/(?<![\\\w])[a-z]{2,}(?!\w)/g)) if (!OPS.includes(w[0])) for (const k of near(w[0], OPS, 2)) add(put(source, a + w.index, k, w[0].length), `${note}${w[0]} → ${k}`);
  }
  const last = /semicolon/.test(msg); if (last) semicolons();
  environments(); openers(); brackets(); if (!last) semicolons();
  return out.slice(0, 18);

  function dvips(c) {
    const cls = m.search(/\\documentclass/); if (cls < 0) return;
    add(put(source, cls, "\\PassOptionsToPackage{dvipsnames}{xcolor}\n"), `loaded the colour names for ${c}`);
  }
}
