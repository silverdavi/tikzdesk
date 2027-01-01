// Suggested fixes: the quick ones, against the real compiler.
import test, { after } from "node:test"; import assert from "node:assert/strict";
import { applyBlocks, suggestFix } from "./fix.mjs"; import { cleanup } from "./compile.mjs"; import { distance, near } from "./names.mjs"; import { hunksOf } from "../src/fix.ts";
const pic = (b) => `\\begin{tikzpicture}\n${b}\n\\end{tikzpicture}`, block = (a, b) => `<<<<<<< SEARCH\n${a}\n=======\n${b}\n>>>>>>> REPLACE`;
after(cleanup);
const go = async (source, model = false, signal = new AbortController().signal) => { let last; await suggestFix(source, { model, signal, emit: (e) => { last = e; } }); return last; };
const CASES = [
  ["\\draw (0,0) -- (1,1)\n\\draw (1,1) -- (2,2);", "\\draw (0,0) -- (1,1);\n\\draw (1,1) -- (2,2);"],
  ["\\foreach \\x in {1,2} {\n\\draw (\\x,0) -- (\\x,1)\n}", "\\foreach \\x in {1,2} {\n\\draw (\\x,0) -- (\\x,1);\n}"],
  ["\\draw[dahsed, line width 2pt] (0,0) -- (1,1);", "\\draw[dashed, line width=2pt] (0,0) -- (1,1);"],
  ["\\node (start) {A};\n\\draw[fill=bleu!20] (strat) -- (1,1);", "\\node (start) {A};\n\\draw[fill=blue!20] (start) -- (1,1);"],
  ["\\node {my_file} ;\n\\node at (1,1) {x_1};", "\\node {my\\_file} ;\n\\node at (1,1) {$x_1$};"],
  ["\\node at (0,0) {A;\n\\draw[thick (0,0) -- (1,1);", "\\node at (0,0) {A};\n\\draw[thick] (0,0) -- (1,1);"],
  ["\\node {$x$ and $y};", "\\node {$x$ and $y$};"], ["\\draw dashed] (0,0) -- (1,1);", "\\draw[ dashed] (0,0) -- (1,1);"], ["\\node at (0,0) {A}};", "\\node at (0,0) {A};"],
  ["\\draw[-Stealh] (0,0) -- (1,1); % \\draw dahsed", "\\draw[-Stealth] (0,0) -- (1,1); % \\draw dahsed"]
];
for (const [bad, good] of CASES) test(`quick fix: ${bad.split("\n")[0]}`, async () => { const r = await go(pic(bad)); assert.equal(r.state, "ok", r.why); assert.equal(r.by, "rules"); assert.equal(r.code, pic(good)); assert.match(r.svg, /<svg/); assert.ok(r.notes.length); });
test("packages, colour names and environments", async () => {
  assert.equal((await go(pic("\\node {\\SI{3}{m}};"))).code, `\\usepackage{siunitx}\n${pic("\\node {\\SI{3}{m}};")}`);
  assert.match((await go(`\\documentclass[tikz]{standalone}\n\\begin{document}\n${pic("\\draw[ForestGreen] (0,0) -- (1,1);")}\n\\end{document}`)).code, /^\\PassOptionsToPackage\{dvipsnames\}/);
  assert.match((await go(pic("\\begin{scope}\n\\draw (0,0) -- (1,1);"))).code, /;\n\\end\{scope\}\n\\end\{tikzpicture\}$/);
});
test("code that compiles, and errors with no quick fix", async () => { assert.equal((await go(pic("\\draw (0,0) -- (1,1);"))).state, "fine"); const r = await go(pic("\\draw (0,0) -- (\\nothinglikeit,1);")); assert.equal(r.state, "none"); });
test("blocks fit exactly once or not at all", () => {
  const s = "a\n  b\nc\n  b2\nc"; assert.equal(applyBlocks(s, block("  b", "  B")), "a\n  B\nc\n  b2\nc"); assert.equal(applyBlocks(s, block("b", "  B")), "a\n  B\nc\n  b2\nc", "indentation may differ");
  assert.equal(applyBlocks(s, block("c", "x")), null); assert.equal(applyBlocks(s, block("nope", "x")), null); assert.equal(applyBlocks(s, "no block"), null); assert.equal(applyBlocks(s, block("a", "$&") + "\n" + block("  b2\nc", "z")), "$&\n  b\nc\nz");
  assert.equal(applyBlocks("a\nb\nc", "<<<<<<< SEARCH\nb\n=======\n>>>>>>> REPLACE"), "a\nc");
});
test("names", () => { assert.equal(distance("dahsed", "dashed"), 1); assert.deepEqual(near("bleu", ["blue", "red"]), ["blue"]); assert.deepEqual(near("x", ["y"]), []); });
test("applying the shown changes gives exactly the fixed code", () => {
  let n = 1; const rnd = (k) => { n = (n * 48271) % 2147483647; return n % k; }, some = () => Array.from({ length: rnd(7) }, () => "abc"[rnd(3)]).join("\n");
  for (let i = 0; i < 4000; i++) { const a = some(), b = some(); let out = a; for (const h of hunksOf(a, b).reverse()) out = out.slice(0, h.from) + h.insert + out.slice(h.to); assert.equal(out, b, JSON.stringify([a, b])); }
});
