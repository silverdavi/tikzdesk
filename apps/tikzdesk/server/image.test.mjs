// Image to TikZ against a stand-in model server.
import test, { after, before } from "node:test"; import assert from "node:assert/strict"; import http from "node:http";
const doc = (b) => `\\documentclass[tikz]{standalone}\n\\begin{document}\n\\begin{tikzpicture}\n${b}\n\\end{tikzpicture}\n\\end{document}`;
const say = { good: "```latex\n" + doc("\\draw (0,0) -- (1,1);") + "\n```", bad: "```latex\n" + doc("\\drew (0,0);") + "\n```", loop: doc("\\draw (0,0) -- (1,1);\n".repeat(4000)), empty: doc("\\path (0,0) -- (1,1);") };
let prefer = () => .5, plan = [], asked = [], open = 0, server, image, cleanup;
before(async () => {
  server = http.createServer(async (q, r) => {
    if (q.url === "/v1/models") return r.end(JSON.stringify({ data: [{ id: "stand-in" }] }));
    let b = ""; for await (const c of q) b += c; asked.push(JSON.parse(b)); if (asked.at(-1).logprobs) { const u = asked.at(-1).messages[0].content.filter((x) => x.image_url).map((x) => x.image_url.url), p = prefer(u[1], u[2]); return r.end(JSON.stringify({ choices: [{ logprobs: { content: [{ top_logprobs: [{ token: "A", logprob: Math.log(p) }, { token: " B", logprob: Math.log(1 - p) }] }] } }] })); } const what = plan.shift() ?? "good"; if (what === "500") { r.statusCode = 500; return r.end("broken"); }
    open++; r.on("close", () => open--); const t = say[what] ?? ""; r.writeHead(200, { "Content-Type": "text/event-stream" });
    for (let i = 0; i < t.length && !r.destroyed; i += 400) { r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: t.slice(i, i + 400) } }] })}\n\n`); await new Promise((x) => setTimeout(x, 2)); }
    if (what === "hang") return; r.end(what === "cut" ? "" : `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
  }).listen(0, "127.0.0.1"); await new Promise((x) => server.once("listening", x));
  process.env.TIKZDESK_MODEL_URL = `http://127.0.0.1:${server.address().port}/v1`; image = await import("./image.mjs"); ({ cleanup } = await import("./compile.mjs"));
});
after(async () => { server.closeAllConnections(); server.close(); await cleanup(); });
const go = async (p, tries, signal = new AbortController().signal) => { plan = p; asked = []; const out = []; await image.imageToTikz("data:image/png;base64,AA==", tries, signal, (e) => out.push(e)); return out; };
const last = (o, id) => o.filter((e) => e.id === id).at(-1);
test("versions are written and compiled", async () => { const o = await go([], 2); for (const i of [0, 1]) { assert.equal(last(o, i).state, "ok"); assert.match(last(o, i).svg, /<svg/); assert.match(last(o, i).code, /^\\documentclass/); } assert.notEqual(asked[0].seed, asked[1].seed); });
test("a version that fails is sent back with its error", async () => { const o = await go(["bad", "good"], 1); assert.equal(last(o, 0).state, "ok"); assert.equal(last(o, 0).fixed, true); assert.match(asked[1].messages[0].content[1].text, /does not compile[\s\S]*Undefined control sequence[\s\S]*\\drew/); });
test("a version that repeats itself is cut short and started again", async () => { const o = await go(["loop", "good"], 1); assert.equal(last(o, 0).state, "ok"); assert.ok(Math.max(...o.map((e) => e.chars ?? 0)) < 6000); assert.doesNotMatch(asked[1].messages[0].content[1].text, /does not compile/); });
test("twice wrong and empty pictures count as failed", async () => { assert.match(last(await go(["bad", "bad"], 1), 0).why, /line 4/); assert.match(last(await go(["empty", "empty"], 1), 0).why, /empty/); });
test("a broken model server is reported", async () => { await assert.rejects(go(["500"], 1), /500/); await assert.rejects(go(["cut"], 1), /stopped in the middle/); });
test("one lost version does not lose the others", async () => { const o = await go(["500", "good"], 2); assert.deepEqual([last(o, 0).state, last(o, 1).state].sort(), ["failed", "ok"]); });
test("leaving the page stops the model", async () => { const c = new AbortController(); setTimeout(() => c.abort(), 150); await go(["hang", "hang"], 2, c.signal); await new Promise((x) => setTimeout(x, 100)); assert.equal(open, 0); });
test("long but varied code is not called a loop", () => { assert.equal(image.looping(Array.from({ length: 400 }, (_, i) => `\\draw (${i},0) -- (${i * 7 % 13},${i * 3 % 11});`).join("\n")), false); });
test("no model", async () => { const u = process.env.TIKZDESK_MODEL_URL; process.env.TIKZDESK_MODEL_URL = "http://127.0.0.1:9/v1"; const m = await import("./image.mjs?off"); process.env.TIKZDESK_MODEL_URL = u; assert.equal((await m.modelStatus()).ready, false); await assert.rejects(m.imageToTikz("x", 1, new AbortController().signal, () => {}), /does not answer/); });
test("the model moves a version up only when it is sure, whichever comes first", async () => {
  const V = ["one", "two", "three"], run = (f) => { prefer = f; asked = []; return image.chooseBest("orig", V, new AbortController().signal); };
  assert.equal(await run((a) => a === "two" ? .95 : .4), 1); assert.equal(asked.length, 6);
  assert.equal(await run(() => .9), 0); // always the first one: no opinion
  assert.equal(await run((a, b) => a === "three" ? .62 : b === "three" ? .4 : .5), 0);
  assert.equal(await run((a) => a === "one" ? .99 : .3), 0);
});
test("a strict server is asked again without the settings it refuses, and choosing stops without numbers", async () => {
  const seen = []; const strict = http.createServer(async (q, r) => {
    if (q.url === "/v1/models") return r.end(JSON.stringify({ data: [{ id: "a" }, { id: "picked:latest" }] }));
    let b = ""; for await (const c of q) b += c; b = JSON.parse(b); seen.push(b);
    const no = (m) => { r.statusCode = 400; r.end(JSON.stringify({ error: { message: m } })); };
    if (b.chat_template_kwargs) return no("Bad request"); if ("top_k" in b) return no("Unknown parameter: 'top_k'."); if (b.max_tokens) return no("Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead.");
    if (b.stream) { r.writeHead(200, { "Content-Type": "text/event-stream" }); r.end(`data: ${JSON.stringify({ choices: [{ delta: { content: say.good } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`); }
    else r.end(JSON.stringify({ choices: [{ message: { content: "A" } }] }));
  }).listen(0, "127.0.0.1"); await new Promise((x) => strict.once("listening", x));
  const was = process.env.TIKZDESK_MODEL_URL, load = async (tag) => await import(`./image.mjs?${tag}`); process.env.TIKZDESK_MODEL_URL = `http://127.0.0.1:${strict.address().port}/v1/`;
  try {
    assert.match((await (await load("many")).modelStatus()).why, /2 models/);
    process.env.TIKZDESK_MODEL = "picked"; const m = await load("strict"), out = []; assert.equal((await m.modelStatus()).ready, true);
    await m.imageToTikz("data:image/png;base64,AA==", 1, new AbortController().signal, (e) => out.push(e)); assert.equal(out.at(-1).state, "ok"); assert.equal(seen.at(-1).max_completion_tokens, 6144); assert.equal(seen.length, 4);
    assert.equal(await m.chooseBest("o", ["x", "y"], new AbortController().signal), 0); const n = seen.length; assert.equal(await m.chooseBest("o", ["x", "y"], new AbortController().signal), 0); assert.equal(seen.length, n);
    process.env.TIKZDESK_MODEL = "other"; assert.match((await (await load("wrong")).modelStatus()).why, /no model "other"/);
  } finally { process.env.TIKZDESK_MODEL_URL = was; delete process.env.TIKZDESK_MODEL; strict.closeAllConnections(); strict.close(); }
});
