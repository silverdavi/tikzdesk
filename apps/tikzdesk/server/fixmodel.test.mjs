// The model part of the suggested fixes, against a stand-in model server.
import test, { after, before } from "node:test"; import assert from "node:assert/strict"; import http from "node:http";
const pic = (b) => `\\begin{tikzpicture}\n${b}\n\\end{tikzpicture}`, block = (a, b) => `<<<<<<< SEARCH\n${a}\n=======\n${b}\n>>>>>>> REPLACE`;
const BAD = pic("\\foreach \\x in {1,2,3}\n\\draw (\\x,0) -- (\\y,1);"), GOOD = block("\\draw (\\x,0) -- (\\y,1);", "\\draw (\\x,0) -- (\\x,1);");
let server, answers = [], asked = [], open = 0, suggestFix, cleanup;
before(async () => {
  server = http.createServer(async (q, r) => {
    if (q.url === "/v1/models") return r.end(JSON.stringify({ data: [{ id: "stand-in" }] }));
    let b = ""; for await (const c of q) b += c; asked.push(JSON.parse(b).messages[0].content); open++; r.on("close", () => open--); r.writeHead(200, { "Content-Type": "text/event-stream" });
    const a = answers.shift() ?? ""; if (a === "hang") return void r.write("data: {}\n\n"); r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: a }, finish_reason: "stop" }] })}\n\n`);
  }).listen(0, "127.0.0.1"); await new Promise((x) => server.once("listening", x));
  process.env.TIKZDESK_MODEL_URL = `http://127.0.0.1:${server.address().port}/v1`; ({ suggestFix } = await import("./fix.mjs")); ({ cleanup } = await import("./compile.mjs"));
});
after(async () => { server.closeAllConnections(); server.close(); await cleanup(); });
const go = async (source, a, model = true, signal = new AbortController().signal) => { let last; asked = []; answers = a; await suggestFix(source, { model, signal, emit: (e) => { last = e; } }); return last; };
test("the model is not asked unless told to", async () => { assert.equal((await go(BAD, [GOOD], false)).state, "none"); assert.equal(asked.length, 0); });
test("a good answer is compiled and offered", async () => { const r = await go(BAD, [GOOD]); assert.equal(r.state, "ok", r.why); assert.equal(r.by, "model"); assert.match(r.code, /\(\\x,1\)/); assert.match(asked[0], /stops at line 3[\s\S]*Undefined control sequence/); });
test("an answer that does not fit, or still fails, gets another round", async () => { const r = await go(BAD, [block("nope", "x"), block("\\draw (\\x,0) -- (\\y,1);", "\\draw (\\x,0) -- (\\zz,1);"), block("\\draw (\\x,0) -- (\\zz,1);", "\\draw (\\x,0) -- (\\x,1);")]); assert.equal(r.state, "ok", r.why); assert.match(asked[1], /could not be applied/); assert.match(asked[2], /\\zz/); });
test("deleting the figure is not a fix", async () => { const r = await go(BAD, Array(3).fill(block("\\foreach \\x in {1,2,3}\n\\draw (\\x,0) -- (\\y,1);", ""))); assert.equal(r.state, "none"); });
test("editing the code stops the model", async () => { const c = new AbortController(); setTimeout(() => c.abort(), 1500); await assert.rejects(go(BAD, ["hang"], true, c.signal)); await new Promise((x) => setTimeout(x, 100)); assert.equal(open, 0); });
test("the model is asked even where a guess would do", async () => { const bad = pic("\\draw (0,0) -- (1,1)\n\\draw (0,1) -- (1,0);"); assert.equal((await go(bad, [], false)).by, "rules"); const r = await go(bad, [block("\\draw (0,0) -- (1,1)", "\\draw (0,0) -- (1,1);")]); assert.equal(r.by, "model", r.why); assert.equal(asked.length, 1); });
test("a missing \\end is named, not blamed on line 1", async () => { await go("\\documentclass[tikz]{standalone}\n\\begin{document}\n\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n", Array(3).fill("no")); assert.match(asked[0], /Never ended: \\begin\{document\} \(line 2\)\./); assert.doesNotMatch(asked[0], /line 1\b/); });
test("dropped indentation is put back", async () => { const { applyBlocks } = await import("./fix.mjs"); assert.equal(applyBlocks("a\n  b \\n\n    c\nd", block("b \\n\n  c", "b \\x\n  c")), "a\n  b \\x\n    c\nd"); assert.equal(applyBlocks("a\n  b\nd", block("b", "b\nc")), "a\n  b\n  c\nd"); });
