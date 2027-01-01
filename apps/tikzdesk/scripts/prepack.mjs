// Before `npm pack`: put the licence and the notices of everything in the built page next to it.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
const root = new URL("../../../", import.meta.url), here = new URL("../", import.meta.url);
const t = JSON.parse(readFileSync(new URL("packages/app/src/acknowledgements/third-party.generated.json", root), "utf8")), rule = "=".repeat(78);
const entry = (e) => `${rule}\n${e.name}${e.version ? ` ${e.version}` : ""}  (${e.license})\n${rule}\n\n${(e.text ?? []).map((x) => typeof x === "number" ? t.texts[x] : x).join("\n\n")}\n`;
writeFileSync(new URL("THIRD-PARTY.txt", here), [
  "tikzdesk contains the software, fonts and texts below.\n",
  `${rule}\nExcerpts from the PGF/TikZ manual (the help shown in the code editor)\n${rule}\n\nCopyright by Till Tantau, Henri Menke, Christian Feuersänger and the other authors of the manual.\nLPPL 1.3c or later, or GNU Free Documentation License 1.2 or later. Shortened and converted to HTML.\nSource: https://github.com/pgf-tikz/pgf\nLPPL: https://www.latex-project.org/lppl/lppl-1-3c/\n`,
  ...t.fonts.map(entry), ...t.npm.map(entry)
].join("\n"));
copyFileSync(new URL("LICENSE", root), new URL("LICENSE", here));
