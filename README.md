# tikzdesk

Edit TikZ figures as code and by mouse, side by side, with the picture your own LaTeX makes one key away.

![Code on the left, the figure on the right](apps/tikzdesk/images/edit.png)

It runs on your computer, uses the LaTeX you already have, and opens in your browser. No account, no upload, no cloud.

- **Code and mouse, both ways.** Drag a node and the coordinate in the code changes; your formatting and comments stay.
- **Your LaTeX has the last word.** Every change is also compiled with pdfLaTeX or LuaLaTeX. The status line says whether the quick preview and the compiled picture agree, and `diff` shows where they don't.
- **Errors in plain words, with a fix.** Missing `;`, misspelled option, forgotten package: tikzdesk tries the usual repairs, compiles each one, and shows what would change. Nothing changes until you press `apply`.
- **Works on your files.** `tikzdesk figure.tex` opens the file and saves back to it. It notices when your other editor changes it.
- **Image to TikZ** (optional). With a vision model of your choice, turn a screenshot, PDF or photo of a figure into TikZ that compiles.

Almost everything you do with the mouse here is [TikZ Editor](https://github.com/DominikPeters/tikz-editor) by Dominik Peters, which
tikzdesk is a fork of. If you want a polished app that needs no LaTeX installation, [use that](https://tikz.dev/editor). tikzdesk adds
the local compiler and the comparison with it, the fixes, image to TikZ, and a plain one-page layout.

## Install

You need [Node.js](https://nodejs.org) 20 or newer, a LaTeX installation (TeX Live, MacTeX or MiKTeX) and `pdftocairo`:

| | |
|---|---|
| macOS | `brew install poppler` |
| Debian, Ubuntu | `sudo apt install poppler-utils bubblewrap` |
| Windows | `choco install poppler` |

Then

    curl -fLO https://github.com/silverdavi/tikzdesk/releases/latest/download/tikzdesk.tgz
    npm install -g ./tikzdesk.tgz
    tikzdesk figure.tex

In Windows PowerShell, write `curl.exe` instead of `curl`. `tikzdesk --check` shows which LaTeX it found. `tikzdesk --help` lists the rest. It is early software: keep your figures in version control.

## Use

| | |
|---|---|
| `edit` | the instant preview, redrawn on every keystroke and drag |
| `tex` | the compiled picture, made 0.45 s after you stop; `pdf` and `svg` download this one. `Cmd+Enter` / `Ctrl+Enter` switches |
| `diff` | where the two disagree, in red |

- A bare `tikzpicture` is enough, no preamble needed. TikZ libraries and common packages you forgot are loaded for you; in a full document, click the `+` line to write them into the code.
- `\input` and `\includegraphics` find files next to the figure when it was opened from the command line.
- `% !TeX program = lualatex` picks the engine. Code that needs LuaLaTeX gets it by itself.

![A suggested fix for two errors on one line](apps/tikzdesk/images/fix.png)

### Limits
- The preview only knows definitions in the same file. Colours and macros from an `\input` or your own `.sty` show up in `tex`, not in `edit`.
- Some patterns, dashes and CMYK colours look slightly different in the preview. `circuitikz` and `tikzcd` can be edited as code only.
- The comparison is a warning light, not a proof: on the 300 figures it was tuned on (judged by an AI model, not by people) it caught 113 of 115 clearly wrong previews, and also flagged 28 of 168 good ones.
- One figure at a time: it is not meant for compiling a whole thesis.

## Image to TikZ

Press `img`, or paste or drop an image, select a part if you like, and press `convert`. tikzdesk asks the model for several versions, compiles
each, sends errors back once, and sorts the versions by likeness to the original.

It needs a model that can see images, behind an OpenAI-style API:

    TIKZDESK_MODEL_URL=http://127.0.0.1:11434/v1  TIKZDESK_MODEL=<name>  tikzdesk      # Ollama
    TIKZDESK_MODEL_URL=http://127.0.0.1:1234/v1   TIKZDESK_MODEL=<name>  tikzdesk      # LM Studio
    TIKZDESK_MODEL_URL=http://127.0.0.1:8000/v1                          tikzdesk      # vLLM

A hosted service works the same way with `TIKZDESK_MODEL_KEY`. Your image, or your code if you press `ask the model`, then goes to that service, and it may charge you. Nothing is sent to a model unless you press one of those two buttons.

**How good is it?** The model matters most. All numbers here are for Qwen3.8-27B (FP8) on vLLM, which needs a big GPU; I have not measured small models, or tried Ollama, LM Studio or hosted services for real.
Of 80 test images (60 TikZ figures in four image qualities, 20 figures from papers), 79 gave at least one version that compiles, and the first version took about 13 s.
On [DreamSim](https://dreamsim-nights.github.io/) likeness the version shown first scored 0.858; [DeTikZify](https://github.com/potamides/DeTikZify) v2.5 scored 0.701 on the same images, with one try against our four.
Expect a good starting point, not a finished figure.

**And the fixes?** On 125 real figures broken on purpose in one place, the built-in repairs brought back exactly the original picture 109 times, and the same model 112 times; 124 were restored by one or the other. A fix that compiles can still differ from what you meant, so read it.

## Safety

Figures are programs, so be careful with ones from strangers. TeX always runs without a shell, with a time limit and in a temporary folder. How much more is locked depends on the system:

| | |
|---|---|
| macOS | `sandbox-exec`: no network, no access to your files except TeX and the figure's folder |
| Linux | the same with [bubblewrap](https://github.com/containers/bubblewrap), if it is installed and allowed |
| Windows, or no sandbox | pdfLaTeX only, with TeX's own limits: a figure cannot run commands or change your files, but **it can read them**, as in any other TeX editor. LuaLaTeX can also change them, so it is refused unless you add `--no-sandbox` |

Ubuntu 24.04 blocks bubblewrap by default; `tikzdesk --check` tells you. The server answers only pages from your own computer, and can open only the files you named.

## Develop

    git clone https://github.com/silverdavi/tikzdesk && cd tikzdesk
    npm ci
    npm run dev:tikzdesk        # http://localhost:5188
    npm test -w tikzdesk        # needs LaTeX and Node 24

The code of tikzdesk is in [`apps/tikzdesk`](apps/tikzdesk): `server/` compiles, repairs and talks to the model, `src/` is the page. The rest is TikZ Editor
with one small hook in `packages/app/src/ui/App.tsx`, so that its updates can be merged; its own README is [here](README-tikz-editor.md). Problems with drawing or the
quick preview usually belong [upstream](https://github.com/DominikPeters/tikz-editor/issues) (check first that they also happen at tikz.dev/editor).

Bug reports are most useful with the figure, the output of `tikzdesk --check`, and what you expected. Most of the code in `apps/tikzdesk` was written with Claude, an AI model.

MIT licence, like TikZ Editor. Fonts and libraries inside the package are listed in its `THIRD-PARTY.txt`.
