#!/usr/bin/env node
// The tikzdesk command: serves the built page and the compile API on this machine only.
import { spawn } from "node:child_process";
import http from "node:http";
import { createReadStream, readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HERE = path.dirname(fileURLToPath(import.meta.url)), DIST = path.resolve(HERE, "../dist"), VERSION = JSON.parse(readFileSync(path.join(HERE, "../package.json"), "utf8")).version;
const HELP = `tikzdesk ${VERSION}: edit TikZ figures as code and by mouse, next to the picture your own LaTeX makes

  tikzdesk [figure.tex ...]   opens the files; save writes back to them. A file that does not exist is created.

  --port <n>      port, normally 5188
  --no-open       do not open the browser
  --no-sandbox    run TeX without a sandbox (only for figures you trust)
  --check         show which LaTeX and tools were found, then stop
  --version, --help

Image to TikZ and "ask the model" need a model server: TIKZDESK_MODEL_URL, TIKZDESK_MODEL, TIKZDESK_MODEL_KEY.
TIKZDESK_TEXBIN and TIKZDESK_PDFTOCAIRO point to tools that are not found by themselves.`;
const fail = (m) => { console.error(`tikzdesk: ${m}`); process.exit(1); };
let a; try { a = parseArgs({ allowPositionals: true, options: { port: { type: "string" }, "no-open": { type: "boolean" }, "no-sandbox": { type: "boolean" }, check: { type: "boolean" }, version: { type: "boolean", short: "v" }, help: { type: "boolean", short: "h" } } }); } catch (e) { fail(`${e.message}\n\n${HELP}`); }
if (a.values.help) { console.log(HELP); process.exit(0); }
if (a.values.version) { console.log(VERSION); process.exit(0); }
if (a.values["no-sandbox"]) process.env.TIKZDESK_SANDBOX = "off";
const PORT = Number(a.values.port ?? process.env.PORT ?? 5188); if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) fail("--port needs a number");

const { report, tools } = await import("./tools.mjs"), lines = await report();
console.log(lines.join("\n"));
if (a.values.check) { const t = await tools(); process.exit(t.pdflatex && t.pdftocairo ? 0 : 1); }
if (!(await stat(path.join(DIST, "index.html")).catch(() => null))) fail("the page is not built yet, run: npm run build");
const { allowed, api } = await import("./api.mjs"), { cleanup } = await import("./compile.mjs"), { share } = await import("./files.mjs");
for (const f of a.positionals) try { console.log(`file        ${await share(f)}`); } catch (e) { fail(e.message); }

const TYPE = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".wasm": "application/wasm", ".json": "application/json", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => api(req, res, async () => {
  if (!allowed(req)) { res.statusCode = 403; return res.end(); }
  let f; try { f = path.join(DIST, decodeURIComponent(new URL(req.url, "http://x").pathname)); } catch { res.statusCode = 400; return res.end(); }
  if (f !== DIST && !f.startsWith(DIST + path.sep)) { res.statusCode = 404; return res.end(); }
  if ((await stat(f).catch(() => null))?.isDirectory()) f = path.join(f, "index.html");
  if (!(await stat(f).catch(() => null))?.isFile()) { res.statusCode = 404; return res.end(); }
  res.setHeader("Content-Type", TYPE[path.extname(f)] ?? "application/octet-stream"); createReadStream(f).on("error", () => { res.destroy(); }).pipe(res);
}));
server.on("error", (e) => { fail(e.code === "EADDRINUSE" ? `port ${PORT} is in use, maybe by another tikzdesk. Close that one or add --port ${PORT + 1}` : e.message); });
server.listen(PORT, "127.0.0.1", () => {
  const url = `http://localhost:${server.address().port}`; console.log(`\ntikzdesk    ${url}   (Ctrl+C stops it)`);
  if (a.values["no-open"]) return;
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["explorer", [url]] : ["xdg-open", [url]];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => { /* the address is printed above */ }).unref();
});
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, async () => { await cleanup(); process.exit(0); });
