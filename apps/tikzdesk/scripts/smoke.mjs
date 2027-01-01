// Starts the installed `tikzdesk` on a file and checks the page, the file and a compile. Used by CI.
import { spawn } from "node:child_process"; import { resolve } from "node:path";
const file = resolve(process.argv[2]), win = process.platform === "win32", url = "http://localhost:5377";
const p = spawn(win ? `tikzdesk --no-open --port 5377 "${file}"` : "tikzdesk", win ? [] : ["--no-open", "--port", "5377", file], { shell: win, stdio: "inherit" }); let code = 1;
try {
  for (let i = 0; ; i++) { try { await fetch(url); break; } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 500)); } }
  if (!(await (await fetch(url)).text()).includes("tikzdesk")) throw new Error("no page");
  const [f] = await (await fetch(`${url}/api/files`)).json(), { source } = await (await fetch(`${url}/api/file?path=${encodeURIComponent(f.path)}`)).json();
  let r; for (let i = 0; i < 3 && !r?.ok; i++) r = await (await fetch(`${url}/api/compile`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, file: f.path }) })).json(); // MiKTeX builds its formats on first use
  if (!r.ok || !r.svg.includes("<svg")) throw new Error(JSON.stringify(r.errors)); console.log(`compiled in ${r.ms} ms`); code = 0;
} catch (e) { console.error(e); }
if (win) spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"]).on("close", () => process.exit(code)); else { p.kill("SIGINT"); p.on("close", () => process.exit(code)); setTimeout(() => process.exit(2), 5000); }
