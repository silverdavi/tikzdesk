// Image to TikZ: ask a vision model for several versions, compile each one, and give the ones that fail one more round
// with the compiler's error. The model is any OpenAI-style server (vLLM, LM Studio, Ollama, llama.cpp or a hosted one); everything else works without it.
import { compile } from "./compile.mjs";
import { setting } from "./tools.mjs";

const URL_ = setting("MODEL_URL")?.replace(/\/+$/, ""), KEY = setting("MODEL_KEY"), NAME = setting("MODEL");
const MAX_TOKENS = 6144, TEMPERATURES = [.7, .2, 1]; // order that did best on 300 figures
export const PROMPT = `Recreate this figure as TikZ code. Match the layout, proportions, colours, line styles, text and maths as closely as you can. Ignore anything around the figure that is not part of it, such as cropped page text or JPEG noise.
Return one complete LaTeX document that starts with \\documentclass[tikz,border=2pt]{standalone}, loads every package and TikZ library it uses, and compiles with pdflatex. Use pgfplots for data plots and tikz-cd for commutative diagrams if that helps. Do not use external files or images. Output only the code.`;
const headers = { "Content-Type": "application/json", ...(KEY ? { Authorization: `Bearer ${KEY}` } : {}) };

export function clean(s) {
  s = s.split("</think>").at(-1).trim();
  return (/```(?:latex|tex)?\s*\n([\s\S]*?)(?:```|$)/.exec(s)?.[1] ?? s.replace(/^```\w*\n/, "")).trim();
}
/** True when the end of the text is one short piece repeated over and over: the model is stuck. */
export function looping(s) {
  const t = s.slice(-1500); if (t.length < 1500) return false;
  for (let p = 1; p <= 250; p++) { let i = t.length - 1; while (i >= p && t[i] === t[i - p]) i--; if (t.length - 1 - i >= Math.max(900, p * 5)) return true; }
  return false;
}
const mine = (n) => n === NAME || n === `${NAME}:latest`;
/** Name of the model in use, or why there is none. */
export async function modelStatus() {
  if (!URL_) return { ready: false, why: "no model set up" };
  try {
    const r = await fetch(`${URL_}/models`, { headers, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return NAME && r.status === 404 ? { ready: true, name: NAME } : { ready: false, why: `model server says ${r.status}` };
    const all = ((await r.json())?.data ?? []).map((m) => m.id).filter(Boolean);
    if (NAME) return all.length === 0 || all.some(mine) ? { ready: true, name: NAME } : { ready: false, why: `the server has no model "${NAME}"` };
    return all.length === 1 ? { ready: true, name: all[0] } : { ready: false, why: all.length ? `the server has ${all.length} models, set TIKZDESK_MODEL to one` : "no model loaded" };
  } catch { return { ready: false, why: "model server does not answer" }; }
}
// Servers differ in which settings they accept. One that refuses a setting is asked again without it, and that is remembered.
const refused = new Set();
async function chat(body, signal) {
  for (;;) {
    const b = Object.fromEntries(Object.entries(body).filter(([k]) => !refused.has(k)));
    if (refused.has("max_tokens")) b.max_completion_tokens = body.max_tokens;
    const r = await fetch(`${URL_}/chat/completions`, { method: "POST", headers, signal, body: JSON.stringify(b) });
    if (r.ok) return r;
    const said = await r.text().catch(() => ""), left = ["chat_template_kwargs", "top_k", "seed", "temperature", "top_p", "max_tokens", "top_logprobs", "logprobs"].filter((k) => k in b);
    const named = left.find((k) => new RegExp(`\\b${k}\\b`).test(said)) ?? left.find((k) => k === "chat_template_kwargs" || k === "top_k"); // vague refusal: first the two that are not standard
    if ((r.status !== 400 && r.status !== 422) || !named) throw new Error(`model server says ${r.status}: ${said.slice(0, 200)}`);
    refused.add(named); if (named === "logprobs") refused.add("top_logprobs");
  }
}
/** One answer as it is written. `image` may be null. */
export async function write(model, image, text, temperature, seed, signal, onText, max = MAX_TOKENS) {
  const r = await chat({
    model, stream: true, max_tokens: max, temperature, top_p: .9, top_k: 50, seed, chat_template_kwargs: { enable_thinking: false },
    messages: [{ role: "user", content: image ? [{ type: "image_url", image_url: { url: image } }, { type: "text", text }] : text }] }, signal);
  if (!r.body) throw new Error("model server sent nothing");
  let out = "", buf = "", finish = null, seen = 0; const dec = new TextDecoder();
  for await (const c of r.body) {
    buf += dec.decode(c, { stream: true }); let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l.startsWith("data:") || l.endsWith("[DONE]")) continue;
      const d = JSON.parse(l.slice(5)); if (d.error) throw new Error(String(d.error.message ?? d.error).slice(0, 200));
      out += d.choices?.[0]?.delta?.content ?? ""; finish = d.choices?.[0]?.finish_reason ?? finish;
    }
    if (out.length - seen > 200) { seen = out.length; onText(out.length); if (looping(out)) return { code: clean(out), text: out, why: "went round in circles" }; }
  }
  if (finish == null) throw new Error("model server stopped in the middle");
  return { code: clean(out), text: out, why: finish === "length" ? "too long" : null };
}
/** Runs `tries` versions side by side and reports each step through `emit`. Rejects only if every version failed to be written. */
export async function imageToTikz(image, tries, signal, emit, { seed = Math.floor(Math.random() * 1e9) } = {}) {
  const st = await modelStatus(); if (!st.ready) throw new Error(st.why);
  let down = null, wrote = 0;
  const one = async (id) => {
    let text = PROMPT, best = null;
    for (let round = 0; round < 2; round++) {
      emit({ id, state: round ? "fixing" : "writing", chars: 0 });
      const { code, why } = await write(st.name, image, text, TEMPERATURES[(id + round) % TEMPERATURES.length], seed + id + round * 100, signal, (chars) => { emit({ id, state: round ? "fixing" : "writing", chars }); });
      wrote++;
      if (!why) {
        emit({ id, state: "compiling", chars: code.length });
        const r = await compile(code, 1, signal, "image"); if (r.aborted) return;
        if (r.ok && !hasPicture(r.svg)) r.ok = false, r.errors = [{ line: 1, message: "The picture is empty", hint: null }];
        if (r.ok) { emit({ id, state: "ok", code, svg: r.svg, fixed: round > 0 }); return; }
        const e = r.errors[0]; best = { code, why: `line ${e?.line ?? "?"}: ${e?.hint ?? e?.message ?? "failed"}` };
        text = `The code below was meant to recreate this figure but does not compile:\nline ${e?.line}: ${e?.message}\n\n\`\`\`latex\n${code.slice(0, 12000)}\n\`\`\`\n\nFix it and return the full corrected document only. ${PROMPT}`;
      } else { best ??= { code, why }; text = PROMPT; } // a stuck answer is no use as a starting point: begin again
    }
    emit({ id, state: "failed", ...best });
  };
  await Promise.all(Array.from({ length: tries }, (_, id) => one(id).catch((e) => { if (signal.aborted) return; down = e; emit({ id, state: "failed", why: e instanceof Error ? e.message : String(e) }); })));
  if (!wrote && down) throw down;
}
const CHOOSE = `Which version is the more faithful redrawing of the original figure? What matters, in this order: nothing missing or added, the right connections and shapes, no overlapping or misplaced parts, readable and correct labels, colours and line styles, proportions. Ignore cropped page text and blur in the original. Answer with one letter, A or B.`;
const SURE = .65; // below this the model's choice was no better than the order by likeness, see the README
/** Lets the model compare the versions in pairs, the closest one first in the list. Returns the place of a better one, or 0 if it is not sure. */
export async function chooseBest(image, versions, signal) {
  const st = await modelStatus(); if (!st.ready) throw new Error(st.why);
  const part = (t, url) => [{ type: "text", text: t }, { type: "image_url", image_url: { url } }];
  const ask = async (a, b) => {
    if (refused.has("logprobs")) return .5;
    const r = await chat({ model: st.name, max_tokens: 1, temperature: 0, logprobs: true, top_logprobs: 20, chat_template_kwargs: { enable_thinking: false },
      messages: [{ role: "user", content: [...part("Original:", image), ...part("Version A:", versions[a]), ...part("Version B:", versions[b]), { type: "text", text: CHOOSE }] }] }, signal);
    const top = (await r.json()).choices?.[0]?.logprobs?.content?.[0]?.top_logprobs; if (!top) { refused.add("logprobs").add("top_logprobs"); return .5; } // no numbers, no opinion
    const p = { A: 0, B: 0 }; for (const t of top) { const k = t.token.trim(); if (k in p) p[k] += Math.exp(t.logprob); }
    return p.A + p.B > .01 ? p.A / (p.A + p.B) : .5;
  };
  // The model favours whichever comes first, so every pair is asked both ways round.
  const n = versions.length, win = versions.map(() => new Array(n).fill(0)), jobs = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) jobs.push(ask(i, j).then((p) => { win[i][j] += p / 2; win[j][i] += (1 - p) / 2; }));
  await Promise.all(jobs);
  const sum = win.map((w) => w.reduce((s, v) => s + v, 0)), best = sum.indexOf(Math.max(...sum));
  return best && win[best][0] >= SURE ? best : 0;
}
export const hasPicture = (svg) => /<(path|use|image|rect|circle|line|polygon|polyline|ellipse)\b/.test(svg.replace(/<defs>[\s\S]*?<\/defs>/g, ""));
