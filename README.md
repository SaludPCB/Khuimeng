# Khuimeng Harness

[中文說明](./README.zh-TW.md)

[![CI](https://github.com/SaludPCB/Khuimeng/actions/workflows/ci.yml/badge.svg)](https://github.com/SaludPCB/Khuimeng/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/SaludPCB/Khuimeng)](https://github.com/SaludPCB/Khuimeng/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/saludpcb)

> **Agents don't chat. They file reports.**
> One model writes the code, a *different* model reviews it, a third runs the tests —
> and nothing ships until both gates say yes.

**Khuimeng Harness** is a desktop AI engineering workbench (macOS Apple Silicon, Electron):
three AI seats — **Coder → Viewer → Tester** — collaborate through structured Markdown reports,
cross-verified with a **dual gate** (Viewer `approve` + Tester `pass`) before anything is delivered.

![Khuimeng Harness v0.2.2 desktop demo: Coder writes and runs verify.js behind permission gates, Viewer reviews, Tester independently runs node verify.js and passes](./docs/demo-desktop.gif)

## 📐 Why: the `9.11` vs `9.2` case

Small models flip on `9.11` vs `9.2` surprisingly often — Nemotron 3.5 Bolt E4B answered
`9.11 > 9.2` 20 out of 20 times in our runs (a version-number reflex: `11 > 2`).
Here is a real session from the app, with the 550B-parameter Coder (Nemotron 3 Ultra) —
ask, then demand proof:

![Coder answers 9.11 vs 9.2](./docs/screenshots/911-coder-answer.png)

Then ask it to *actually verify* — Coder writes the script and runs it **as a tool call**:

![Tool verification: write_file verify.js, run node verify.js](./docs/screenshots/911-tool-verification.png)

Two things to notice:

1. **Verdicts are backed by execution, not vibes** — the 🔧 tool steps (`write_file`,
   `run node verify.js`) are real process activity, and the answer quotes the actual
   script output.
2. **When the model *does* flip** — route the Coder seat to the small Bolt E4B and it
   keeps answering `9.11 > 9.2`; even the 550B Coder has flipped in a real session —
   the **Viewer seat from a different model family** catches it and sends it back.
   That's the whole point of cross-model heterogeneity. Summon a review anytime
   (`/viewer`), and nothing ships until both gates say yes.

The default seat map splits roles across **different model families** (you can route each seat to any
provider: NVIDIA NIM, OpenAI, Anthropic, Google, DeepSeek, or any OpenAI-compatible
endpoint — including local LM Studio / Ollama). One model grading its own homework is
how errors slip through; splitting write and review across different models by default
catches blind spots before delivery.

## 🖥 Desktop app (macOS — Apple Silicon)

Download the `.dmg` from [**Releases**](https://github.com/SaludPCB/Khuimeng/releases/latest)
and drag the app into Applications.
Prebuilt binaries: **macOS (Apple Silicon) only**. The CLI/TUI is tested on Linux in CI;
Windows and desktop source builds are untested — PRs welcome.

**First launch (unsigned build).** The app is ad-hoc signed, not notarized by Apple —
this is a free, donation-funded project without an Apple Developer account. macOS will
block the first launch with *“Apple could not verify…”*. That is expected:

1. Open **System Settings → Privacy & Security**
2. Scroll to Security and click **Open Anyway** next to *Khuimeng Harness*
3. Enter your password, then open the app again

Repeat this **every time you install a new version** (each download is quarantined
again). Don't disable Gatekeeper globally. If macOS says the app *is damaged*, check
your download against `SHA256SUMS.txt` on the release page. The same steps ship inside
the DMG as `FIRST-RUN.txt`.

- **Three-seat pipeline** with dual gate, report history, and circuit breaker
  (`max_iterations: 3` → escalates to a human)
- **Real tool use** — native tool calling with 8 built-in tools, all behind a
  3-tier permission gate (ask / semi / auto), scoped to the workspace folder:
  `read_file` `write_file` `list_files` `search` (workspace full-text)
  `run_command` (prefix allowlist: npm / vitest / node / tsc / python / cargo / go / git …; blocks common inline-eval, chaining, and path-escape tricks on a best-effort basis; the real boundary is the approval gate and workspace cwd, not a blocklist or OS container)
  `calendar` (lunar-festival dates, no more "I can't know the date")
  `web_search` + `fetch_url` (live web, basic SSRF checks)
- **Split right panel** — browse workspace files, run real interactive terminals
  (node-pty, one per pane), review the dual-gate status, all side by side
- **Bring your own key** — per-seat provider & model, hot-swappable from Settings,
  persisted to `configs/seats.yaml`; local models supported out of the box
  (LM Studio `http://127.0.0.1:1234/v1`, Ollama `http://127.0.0.1:11434/v1`)
- **Light / dark / system** appearance, adjustable chat font, bilingual UI (zh-TW / en)
- **Sessions** auto-saved per project; multi-project sidebar with nested session lists

## ⌨️ TUI / CLI（npm package）

The same pipeline also ships as a terminal app (note: the npm package is currently at `0.1.0` and lags behind the desktop app):

```bash
npm install -g khuimeng
khuimeng --mock "write an add(a, b) function"   # full pipeline, no API key
khuimeng tui                                    # interactive terminal UI
```

The CLI and TUI save pipeline reports in `./reports/pipeline` under the directory
where you start Khuimeng. Run `khuimeng watch tester --once` there to see the latest
Tester report. To use another directory, pass the same `--reports-dir <path>` to
the pipeline and `watch` commands.

![TUI demo](./docs/demo.gif)

Pipeline mode reports exit codes: `0` delivered | `1` circuit_break | `2` validation error.

## Architecture

```
task ──▶ Coder ──[report]──▶ Viewer ──[review]──▶ Tester ──[acceptance]
           ▲                   │ approve                  │ pass
           └─── request_changes / blocked (retry, max 3, then circuit-break to human)
```

- **Reports as the interface**: agents never talk to each other directly — they exchange
  structured Markdown reports (five-field YAML frontmatter protocol)
- **Locked verdict domains**: Coder `na` / Viewer `approve`·`request_changes` /
  Tester `pass`·`blocked` — out-of-domain verdicts rejected at parse time (fail-closed)
- **Sandbox**: `--sandbox` runs Coder in a git worktree — main tree untouched;
  checkpoints per round, `rollback` restores
- **Skills**: drop `skills/<name>/SKILL.md` to teach the team new tricks
  (injected into matching roles' system prompts)

## Seat swapping

Seats are sockets — edit `configs/seats.yaml` (or hot-swap in Settings; both persist):

```yaml
seats:
  coder:
    provider: nvidia            # or openai / local / …
    model: meta/llama-3.3-70b-instruct
    base_url: https://api.groq.com/openai/v1   # any OpenAI-compatible endpoint
```

## For developers

```bash
npm install && cd app && npm install
cd app && npm start                             # build + launch the app (shown as "Khuimeng Harness")
cd app && npm run dev                           # dev loop with hot reload (window is named "Electron")
cd app && npm run e2e                            # headless end-to-end suite
npm test                                         # vitest (protocol · seats · tools)
bash app/scripts/bundle-macos.sh                 # package Khuimeng Harness.app
```

```
Khuimeng/
├── app/                     # Electron desktop shell (main / preload / renderer)
├── agents/*.md              # role definitions = system prompts (zh-TW + .en.md)
├── configs/seats.yaml       # seat map + pipeline settings
├── src/
│   ├── llm/                 # providers (OpenAI-compatible streaming, native tools)
│   ├── agent/               # BaseAgent + role/seat loading + skills
│   ├── pipeline/            # report engine (validate · route · gates · breaker)
│   ├── tools/               # agent loop · file tools · shell · search · fetch · calendar
│   └── tui/                 # Ink TUI (chat + slash commands)
├── tests/                   # vitest
└── skills/                  # role skills (SKILL.md)
```

## License

MIT — and if it saves you time,
[☕ buy me a coffee](https://ko-fi.com/saludpcb).
