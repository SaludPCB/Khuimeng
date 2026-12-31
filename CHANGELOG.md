# Changelog

Versions v0.2.0 to v0.2.2 were desktop app releases only (`app/package.json`); the npm CLI package (`package.json`) stayed at 0.1.0. From v0.2.3 on, the desktop app and the npm package share one version number. The npm package is published only when the CLI changes, so some numbers are skipped on npm.

## v0.2.3 — 2026-12-29

- npm package `khuimeng` goes from 0.1.0 to 0.2.3, matching the desktop app. It picks up the CLI-side changes from v0.2.0 to v0.2.3: native tool calling with the `search`, `fetch_url`, `web_search` and calendar tools, the expanded `run_command` allowlist, each seat being told which model it is, the stricter tool permissions and allowlist from v0.2.2, the `fetch_url` DNS-rebinding fix, and reports in the working directory (#5)
- API keys saved in Settings are now encrypted with the macOS Keychain (Electron `safeStorage`). Keys left in plain text by older versions are migrated automatically on first launch. If the Keychain is unavailable, keys stay in plain text and Settings says so. `providers.json` is now written with owner-only permissions (0600)
- `fetch_url` now checks every IP address a hostname resolves to, inside the lookup used for the actual connection, so a public name that resolves to a private address (DNS rebinding) is refused. It also blocks IPv4-mapped IPv6, `fc00::/7`, `fe80::/10`, NAT64/6to4 forms of private IPv4, `100.64.0.0/10`, and `localhost.` / `*.localhost`. Response bodies are capped while streaming instead of after download
- Settings no longer claims that API keys load only from `.env` and need a restart; saved keys take effect immediately
- English fold hint says "1 more line" instead of "1 more lines"
- CLI: pipeline reports and `khuimeng watch` now default to `reports/pipeline` in the current working directory instead of the package folder, so `npx` users can find them; `--reports-dir` still overrides it ([#5](https://github.com/SaludPCB/Khuimeng/pull/5))
- GitHub Actions: `actions/checkout@v7`, `actions/setup-node@v7`, `softprops/action-gh-release@v3` (Node 24 runtime)

## v0.2.2 — 2026-12-23

- Desktop app finds `node`, `npm` and other Homebrew/nvm tools when launched from the Dock or Finder (reads the login shell's PATH)
- API keys saved in Settings are loaded at startup; previously the first send failed and saving one provider could wipe the others
- Tool permissions: Tester can never write files and Viewer is read-only in every approval mode; the command allowlist blocks more inline-eval, chaining, expansion and path-escape forms (best-effort, not an OS sandbox)
- README: desktop demo GIF, Apple Silicon note

## v0.2.1 — 2026-12-08

- Packaged app runs from its bundle and keeps writable data (settings, sessions, reports) in the user data folder
- First-run Gatekeeper guidance (`FIRST-RUN.txt`) and `SHA256SUMS.txt` with each release
- Help, slash-command hints and the menu bar follow the UI language
- Each conversation remembers which model it used; each seat is told which model it actually is
- Donate button (Ko-fi by default, configurable via `configs/app.json`)

## v0.2.0 — 2026-11-29

- Desktop app (Electron, macOS Apple Silicon) with native tool calling and `search`, `fetch_url`, `web_search` and calendar tools
- GitHub Actions release workflow: tag → build → DMG/zip → GitHub Release
- Expanded `run_command` allowlist (python, make, cargo, go, dotnet and more)

## v0.1.0 — first public release

- Report-driven pipeline: Coder → Viewer → Tester exchanging Markdown reports (five-field YAML frontmatter), fail-closed verdict domains
- Dual gate (Viewer `approve` + Tester `pass`) and circuit breaker (`max_iterations: 3`, then escalate to a human)
- True multi-LLM seats via `configs/seats.yaml` (NVIDIA NIM, OpenAI, Anthropic, Google, DeepSeek, any OpenAI-compatible `base_url`)
- Git-worktree sandbox with checkpoints/rollback; plain-text tool protocol with a command whitelist and permission matrix
- Interactive Ink TUI (`/viewer`, `/tester`, `/task`, `/ask`, `/model`, `/provider`, sessions, undo/retry)
- Skills system (`skills/<name>/SKILL.md`, per-role injection)
- Mock mode (no API key), bilingual UI (`--lang en | zh-TW`)
- `npx khuimeng` entry (runs TypeScript via tsx, no build step); role files now resolve relative to the install root instead of cwd
