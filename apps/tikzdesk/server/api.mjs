import { compile, renderPdf } from "./compile.mjs";
import * as files from "./files.mjs";
import { suggestFix } from "./fix.mjs";
import { chooseBest, imageToTikz, modelStatus } from "./image.mjs";
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/** Only pages served from this machine may ask for a compile (stops other websites and DNS rebinding). */
export function allowed(req) {
  const host = req.headers.host ?? "", origin = req.headers.origin;
  if (!LOCAL.test(host)) return false;
  if (!origin) return true;
  try { return new URL(origin).host === host; } catch { return false; }
}
export async function api(req, res, next) {
  if (!req.url?.startsWith("/api/")) return next();
  const send = (code, body) => { res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify(body)); };
  if (!allowed(req)) return send(403, { error: "local pages only" });
  const stop = new AbortController(); res.on("close", () => { if (!res.writableFinished) stop.abort(); });
  const read = async (limit) => { const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > limit) return null; parts.push(c); } return Buffer.concat(parts); };
  const json = async (limit) => { const b = await read(limit); if (!b) { send(413, { error: "too large" }); return null; } try { return JSON.parse(b.toString("utf8")) ?? {}; } catch { send(400, { error: "bad json" }); return null; } };
  try {
    if (req.method === "GET" && req.url === "/api/model") return send(200, await modelStatus());
    if (req.method === "GET" && req.url === "/api/files") return send(200, files.list());
    if (req.method === "GET" && req.url.startsWith("/api/file?")) { const q = new URL(req.url, "http://x").searchParams, f = q.get("path"); return send(200, q.has("when") ? { mtimeMs: await files.modified(f) } : await files.read(f)); }
    if (req.method !== "POST") return send(404, { error: "not found" });
    const type = req.headers["content-type"] ?? "";
    if (req.url.startsWith("/api/pdf?") && type.startsWith("application/pdf")) {
      const data = await read(40_000_000), page = Number(new URL(req.url, "http://x").searchParams.get("page")) || 1;
      if (!data) return send(413, { error: "PDF is over 40 MB" });
      const png = await renderPdf(data, Math.min(9999, Math.max(1, Math.trunc(page))), stop.signal);
      if (!png) return send(422, { error: "this PDF page could not be drawn" });
      res.setHeader("Content-Type", "image/png"); res.end(png); return;
    }
    if (!type.startsWith("application/json")) return send(415, { error: "json only" });
    if (req.url === "/api/file") {
      const q = await json(20_000_000); if (!q) return;
      if (typeof q.source !== "string") return send(400, { error: "source missing" });
      return send(200, await files.write(q.path, q.source, q.expected).catch((e) => ({ status: "failed", reason: e.message })));
    }
    if (req.url === "/api/compile") {
      const q = await json(600_000); if (!q) return;
      if (typeof q.source !== "string") return send(400, { error: "source missing" });
      const r = await compile(q.source, Number.isInteger(q.page) ? q.page : 1, stop.signal, "code", files.folderOf(q.file)); if (!res.destroyed) send(200, r); return;
    }
    if (req.url === "/api/choose") {
      const q = await json(12_000_000); if (!q) return; const ok = (u) => typeof u === "string" && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(u);
      if (!ok(q.image) || !Array.isArray(q.versions) || q.versions.length < 2 || q.versions.length > 3 || !q.versions.every(ok)) return send(400, { error: "image missing" });
      try { const best = await chooseBest(q.image, q.versions, AbortSignal.any([stop.signal, AbortSignal.timeout(20_000)])); if (!res.destroyed) send(200, { best }); }
      catch (e) { if (!res.destroyed) send(502, { error: e instanceof Error ? e.message : String(e) }); }
      return;
    }
    const line = (o) => { if (!res.destroyed) { if (!res.headersSent) res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" }); res.write(JSON.stringify(o) + "\n"); } };
    if (req.url === "/api/fix") {
      const q = await json(600_000); if (!q) return;
      if (typeof q.source !== "string") return send(400, { error: "source missing" });
      try { await suggestFix(q.source, { page: Number.isInteger(q.page) ? q.page : 1, model: q.model === true, signal: stop.signal, emit: line, folder: files.folderOf(q.file) }); }
      catch (e) { line({ state: "none", why: e instanceof Error ? e.message : String(e) }); }
      return res.end();
    }
    if (req.url === "/api/image") {
      const q = await json(12_000_000); if (!q) return;
      if (typeof q.image !== "string" || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(q.image)) return send(400, { error: "image missing" });
      try { await imageToTikz(q.image, Math.min(8, Math.max(1, Math.trunc(Number(q.tries)) || 4)), stop.signal, line); line({ done: true }); }
      catch (e) { line({ error: e instanceof Error ? e.message : String(e) }); }
      return res.end();
    }
    send(404, { error: "not found" });
  } catch (e) { console.error(e); if (!res.destroyed && !res.headersSent) send(500, { error: "server error" }); else res.end(); }
}
