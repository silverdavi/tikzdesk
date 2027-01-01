// Files named on the command line, and what TeX may read.
import test, { after } from "node:test"; import assert from "node:assert/strict"; import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"; import { homedir, tmpdir } from "node:os"; import path from "node:path"; import { existsSync } from "node:fs";
import { folderOf, list, modified, read, share, shared, write } from "./files.mjs"; import { cleanup, compile } from "./compile.mjs"; import { tools } from "./tools.mjs";
const dir = await realpath(await mkdtemp(path.join(tmpdir(), "tikzdesk test ä "))), secret = await mkdtemp(path.join(homedir(), ".tikzdesk-test-")); // below home, which the sandbox must hide
after(async () => { await cleanup(); await rm(dir, { recursive: true, force: true, maxRetries: 5 }); await rm(secret, { recursive: true, force: true, maxRetries: 5 }); });
const PIC = "\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}\n", at = (n) => path.join(dir, n), { sandbox, lualatex } = await tools(), boxed = ["macos", "bwrap"].includes(sandbox.kind);
test("only shared files can be read or written", async () => {
  await writeFile(at("other.tex"), PIC); assert.equal((await read(at("other.tex"))).status, "permission-needed"); assert.equal((await write(at("other.tex"), "x", null)).status, "permission-needed");
  assert.equal(await modified(at("other.tex")), null); assert.equal(folderOf(at("other.tex")), null); assert.equal(await readFile(at("other.tex"), "utf8"), PIC); assert.equal(shared(undefined), false);
});
test("a save goes through, a file changed by someone else is kept", async () => {
  await writeFile(at("a.tex"), PIC); const f = await share(at("a.tex")); assert.deepEqual(list().at(-1), { path: f, name: "a.tex" });
  const r = await read(f); assert.equal(r.source, PIC); assert.equal((await write(f, `${PIC}% mine\n`, r.revision.hash)).status, "saved"); assert.equal(await readFile(f, "utf8"), `${PIC}% mine\n`);
  await writeFile(f, "theirs"); const w = await write(f, "mine", r.revision.hash); assert.equal(w.status, "changed-on-disk"); assert.equal(w.source, "theirs"); assert.equal(await readFile(f, "utf8"), "theirs");
  assert.equal((await write(f, "mine", null)).status, "saved"); await rm(f); assert.equal((await read(f)).status, "missing");
});
test("Windows line endings and a byte order mark survive, other encodings are refused", async () => {
  await writeFile(at("w.tex"), "\ufeffa\r\nb\r\n"); const f = await share(at("w.tex")), r = await read(f); assert.equal(r.source, "a\nb\n"); await write(f, "a\nc\nb\n", r.revision.hash); assert.equal(await readFile(f, "utf8"), "\ufeffa\r\nc\r\nb\r\n");
  const old = Buffer.from([0x63, 0xe9]); await writeFile(at("latin1.tex"), old); const g = await share(at("latin1.tex")); assert.equal((await read(g)).status, "failed"); assert.equal((await write(g, "x", null)).status, "failed"); assert.deepEqual(await readFile(g), old);
});
test("a new file is created, a missing folder is an error", async () => { const f = await share(at("new.tex")); assert.match((await read(f)).source, /tikzpicture/); await assert.rejects(share(at("no/such.tex")), /no such folder/); await assert.rejects(share(dir), /not a file/); });
test("\\input reads the figure's own folder, but only for that figure", async () => {
  await mkdir(at("parts"), { recursive: true }); await writeFile(at("parts/macros.tex"), "\\newcommand{\\mine}{\\draw (0,0) circle (1);}\n"); await writeFile(at("main.tex"), PIC); const f = await share(at("main.tex"));
  const s = "\\documentclass[tikz]{standalone}\n\\input{parts/macros}\n\\begin{document}\n\\begin{tikzpicture}\n\\mine\n\\end{tikzpicture}\n\\end{document}";
  const r = await compile(s, 1, undefined, "code", folderOf(f)); assert.equal(r.ok, true, JSON.stringify(r.errors)); assert.equal((await compile(s)).ok, false);
});
test("TeX cannot read personal files, by any of its ways to read", { skip: !boxed }, async () => {
  await writeFile(path.join(secret, "s.tex"), "SECRET"); await writeFile(path.join(secret, "s.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  const f = path.join(secret, "s.tex").replaceAll("\\", "/"), leaks = [], doc = (b) => `\\documentclass{standalone}\\usepackage{graphicx}\\begin{document}${b}x\\end{document}`;
  for (const [how, b] of [["input", `\\input{${f}}`], ["openin", `\\openin5=${f} \\ifeof5 \\errmessage{blocked}\\fi`], ["filedump", `\\edef\\z{\\pdffiledump offset 0 length 6{${f}}}\\ifx\\z\\empty\\errmessage{blocked}\\fi`], ["graphics", `\\includegraphics{${f.replace(/tex$/, "png")}}`]]) if ((await compile(doc(b))).ok) leaks.push(how);
  assert.deepEqual(leaks, []);
});
test("TeX cannot write outside the job or run a shell, sandbox or not", async () => {
  const mark = path.join(dir, "escape.txt").replaceAll("\\", "/").replaceAll(" ", "_"); await mkdir(path.dirname(mark), { recursive: true });
  const r = await compile(`\\documentclass{standalone}\\begin{document}\\immediate\\write18{echo x > ${mark}}\\immediate\\openout5=${mark} \\immediate\\write5{x}\\immediate\\closeout5 x\\end{document}`);
  assert.ok(r.ok || r.errors.length); assert.equal(existsSync(mark), false); await rm(path.dirname(mark), { recursive: true, force: true, maxRetries: 5 });
});
test("Lua in the sandbox cannot read personal files, write elsewhere, see the environment or the network", { skip: !boxed ? `no sandbox: ${sandbox.why}` : !lualatex ? "no LuaLaTeX" : false }, async () => {
  const file = path.join(secret, "s.tex"), mark = path.join(tmpdir(), `tikzdesk-escape-${process.pid}`); await writeFile(file, "SECRET"); process.env.TIKZDESK_TEST_KEY = "key";
  const r = await compile(`\\documentclass{standalone}\n\\usepackage{luacode}\n\\begin{document}\n\\begin{luacode*}\nif io.open("${file}","r") then error("LEAK read") end\nlocal g=io.open("${mark}","w") if g then g:write("x") g:close() end\nif os.getenv("TIKZDESK_TEST_KEY") then error("LEAK env") end\nlocal h=os.execute and os.execute("id") if h==0 or h==true then error("LEAK shell") end\nlocal ok,s=pcall(require,"socket") if ok then local c=s.tcp() c:settimeout(1) if c:connect("127.0.0.1",${await listening()}) then error("LEAK net") end end\n\\end{luacode*}\nx\\end{document}`);
  assert.equal(r.ok, true, JSON.stringify(r.errors)); assert.equal(existsSync(mark), false);
});
test("without a sandbox LuaLaTeX is refused", { skip: sandbox.kind !== "none" }, async () => { const r = await compile("% !TeX program = lualatex\n\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}"); assert.equal(r.ok, false); assert.match(r.errors[0].message, /sandbox/); });
async function listening() { const net = await import("node:net"), s = net.createServer().listen(0, "127.0.0.1"); await new Promise((x) => s.once("listening", x)); after(() => s.close()); return s.address().port; }
