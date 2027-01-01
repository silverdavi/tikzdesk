// Suggested fixes for a figure that does not compile. First likely slips (rules.mjs), then, when asked, the model.
// Nothing is suggested that has not been compiled.
import { compile } from "./compile.mjs";
import { hasPicture, modelStatus, write } from "./image.mjs";
import { names } from "./names.mjs";
import { propose } from "./rules.mjs";

const ROUNDS = 6, MODEL_ROUNDS = 3, MAX_SOURCE = 60_000, GUESS_MS = process.platform === "win32" ? 16_000 : 8000, ANSWER_TOKENS = 1200;
const lines = (s) => s.split("\n").length;

/** Applies the model's search/replace blocks. Returns null if one does not fit the code exactly once. */
export function applyBlocks(source, answer) {
  const blocks = [...answer.matchAll(/^<{5,}[^\n]*\n([\s\S]*?)^={5,}[ \t]*\n([\s\S]*?)^>{5,}/gm)]; if (!blocks.length) return null;
  let L = source.split("\n");
  for (const b of blocks) {
    const cut = (s) => { const x = s.replace(/\r/g, "").split("\n"); x.pop(); return x; }, from = cut(b[1]), to = cut(b[2]); if (!from.some((l) => l.trim())) return null;
    const spots = (same) => L.flatMap((_, i) => i + from.length <= L.length && from.every((l, k) => same(l, L[i + k])) ? [i] : []);
    let at = spots((a, b) => a === b); if (!at.length) at = spots((a, b) => a.trim() === b.trim());
    if (at.length !== 1) return null;
    // Models tend to drop the indentation of the first line; what they left out is put back.
    const pad = (l) => l.match(/^[ \t]*/)[0], had = pad(L[at[0]]), gave = pad(from[0]);
    if (from.length === to.length) to.forEach((l, i) => { if (pad(l) === pad(from[i])) to[i] = pad(L[at[0] + i]) + l.slice(pad(l).length); });
    else if (had !== gave && had.endsWith(gave)) to.forEach((l, i) => { if (l.trim() && pad(l).length < had.length) to[i] = had + l.slice(pad(l).length); });
    L = [...L.slice(0, at[0]), ...to, ...L.slice(at[0] + from.length)];
  }
  return L.join("\n");
}
/** The environments that are begun and never ended, outermost first. */
export function unclosed(code) {
  const open = [];
  code.split("\n").forEach((l, i) => { for (const m of l.replace(/(?<!\\)((?:\\\\)*)%.*/, "$1").matchAll(/\\(begin|end)\{([^{}]+)\}/g)) { if (m[1] === "begin") open.push({ name: m[2], line: i + 1 }); else { const k = open.findLastIndex((o) => o.name === m[2]); if (k >= 0) open.splice(k, 1); } } });
  return open;
}
// At the end of the file TeX reports line 1 and no cause, which sends the model looking in the wrong place.
const where = (code, e) => {
  if (!/Emergency stop|File ended/.test(e.message)) return `The compiler stops at line ${e.line}: ${e.message}`;
  const o = unclosed(code), what = o.length ? ` Never ended: ${o.map((x) => `\\begin{${x.name}} (line ${x.line})`).join(", ")}.` : "";
  return `The compiler reached the end of the code while something was still open (${e.message}). So an \\end{...} or a closing } or ] is missing, and nothing else is known to be wrong.${what}`;
};
const prompt = (code, e, note) => `This TikZ code does not compile. ${where(code, e)}

\`\`\`latex
${code}
\`\`\`

${/Emergency stop|File ended/.test(e.message) ? "" : `Line ${e.line} is: ${code.split("\n")[e.line - 1] ?? ""}\n`}${note}
Correct it with the smallest change that keeps the figure as its author meant it. Do not delete drawing commands to make the error go away, do not restyle or reformat anything, and correct other errors of the same kind if you see them. Missing packages are added with \\usepackage before \\begin{document}, or as the first line if there is no \\documentclass.
Answer at once, without any explanation, only with one or more blocks in exactly this form. The first part must be copied character for character from whole lines of the code and occur only once in it, so add a neighbouring line if needed:
<<<<<<< SEARCH
lines to replace
=======
new lines
>>>>>>> REPLACE`;

export async function suggestFix(source, { page = 1, model = false, signal, emit, folder = null }) {
  const check = async (code, drawn = false, ms = 0) => { const r = await compile(code, page, ms ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : signal, "fix", folder); if (signal.aborted) throw new Error("stopped"); if (r.aborted) return { ok: false, errors: [{ line: 0, message: "took too long", hint: null }] }; if (drawn && r.ok && !hasPicture(r.svg)) { r.ok = false; r.errors = [{ line: 1, message: "The picture is empty", hint: null }]; } return r; };
  const base = await check(source); if (base.ok) { emit({ state: "fine" }); return; }
  let code = source, error = base.errors[0]; const notes = [], known = await names();
  const done = (by, r) => { emit({ state: "ok", by, code, notes, svg: r.svg }); };

  // Asked for, the model goes straight to work: the guesses have been shown by then, and may be what the user did not want.
  // With several errors, a guess that gets past this one is kept and the next error is tried from there.
  const until = performance.now() + GUESS_MS, late = () => performance.now() >= until;
  for (let round = 0; !model && round < ROUNDS && !late(); round++) {
    emit({ state: "trying" }); let step = null;
    for (const g of propose(code, error, known)) {
      if (late()) break;
      const r = await check(g.code, false, Math.max(1, Math.ceil(until - performance.now()))); if (r.ok) { code = g.code; notes.push(g.note); done("rules", r); return; }
      const e = r.errors[0], moved = e.line - Math.max(0, lines(g.code) - lines(code)); // lines added above do not count as progress
      if ((moved > error.line || (moved === error.line && e.message !== error.message)) && (!step || moved > step.moved)) step = { ...g, error: e, moved };
    }
    if (!step) break; code = step.code; error = step.error; notes.push(step.note);
  }
  if (!model) { emit({ state: "none", why: "not one of the usual slips" }); return; }

  const st = await modelStatus(); if (!st.ready) throw new Error(st.why);
  if (source.length > MAX_SOURCE) throw new Error("this code is too long for the model");
  let note = "", why = "";
  for (let round = 0; round < MODEL_ROUNDS; round++) {
    emit({ state: "asking", round, chars: 0 });
    const a = await write(st.name, null, prompt(code, error, note), [.2, .5, .8][round], 1 + round, signal, (chars) => { emit({ state: "asking", round, chars }); }, ANSWER_TOKENS);
    const next = a.why ? null : applyBlocks(code, a.text.split("</think>").at(-1));
    if (next == null || next === code) { why = "the model's answer did not fit the code"; note = "An earlier answer could not be applied: the first part of every block must match the code exactly.\n"; continue; }
    emit({ state: "checking", round }); const r = await check(next, true); code = next;
    if (r.ok) { done("model", r); return; }
    error = r.errors[0]; why = `the model's fix still fails at line ${error.line}`; note = "";
  }
  emit({ state: "none", why, asked: true });
}
