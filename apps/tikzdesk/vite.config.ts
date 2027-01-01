import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { harfbuzzWasm } from "../harfbuzz-wasm-plugin";
import { texFontChunks } from "../tex-font-chunks";
import { api } from "./server/api.mjs";

const compileApi: Plugin = { name: "studio-compile", configureServer(s) { s.middlewares.use((q, r, n) => { void api(q, r, n); }); } };
const from = (p: string) => path.resolve(__dirname, "../../packages", p);

export default defineConfig({
  plugins: [react(), harfbuzzWasm(), compileApi],
  publicDir: from("app/public"),
  server: { host: "127.0.0.1", port: 5188, strictPort: true },
  define: { "import.meta.env.TIKZ_EDITOR_VERSION": JSON.stringify("studio") },
  worker: { format: "es", plugins: () => [harfbuzzWasm()], rollupOptions: { output: { generatedCode: "es2015", manualChunks: texFontChunks } } },
  build: { rollupOptions: { external: ["node:fs/promises"], output: { manualChunks: texFontChunks } } },
  optimizeDeps: { exclude: ["mathlive"] },
  resolve: { alias: {
    "@desk/app": from("app/src"),
    "@tikz-editor/core": from("core/src"),
    "@tikz-editor/lang-tikz": from("lang-tikz/src/index.ts"),
    "@tikz-editor/lezer-tex": from("lezer-tex/src/index.ts"),
    "@tikz-editor/lezer-tikz": from("lezer-tikz/src/index.ts")
  } }
});
