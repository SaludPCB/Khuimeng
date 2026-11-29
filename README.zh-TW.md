# Khuimeng Harness（三體動工）

[English](./README.md)

[![CI](https://github.com/SaludPCB/Khuimeng/actions/workflows/ci.yml/badge.svg)](https://github.com/SaludPCB/Khuimeng/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/SaludPCB/Khuimeng)](https://github.com/SaludPCB/Khuimeng/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/saludpcb)

> **代理不聊天，只交報告。**
> 一個模型寫程式、*另一家*模型審查、第三個跑測試——
> 兩道關卡都放行才交付。

**Khuimeng Harness（三體動工）**是 macOS 桌面 AI 工程台（Electron）：
三個 AI 席位——**Coder → Viewer → Tester**——以結構化 Markdown 報告協作，
**雙門檻**（Viewer `approve` ＋ Tester `pass`）都放行才交付。

## 📐 為什麼：`9.11` 與 `9.2` 哪個大

小模型在這題經常翻車（版本號反射：`11 > 2`）。以下是 app 裡的真實對話：

```
你：9.11 和 9.2 哪一個大
Coder（4B 小模型）：9.2 比較大。
  比較方式：把小數位對齊看
  • 9.2 = 9.20　• 9.11 = 9.11
  十位、個位都一樣，看十分位：2 > 1，所以 9.2 > 9.11。

你：對嗎
Viewer（另一個模型家族）：是的，Coder 的回答正確。
  審查報告：判定 approve · 被審查內容：數值比較「9.11 與 9.2 哪一個大」

你：你可以測看看嗎
Tester：寫了 tmp-verify.mjs 並真的執行：
  const a = 9.2, b = 9.11;
  console.log(a > b ? '9.2 larger' : '9.11 larger');   // → 9.2 larger
  驗收報告：verdict pass（經實測/數值對齊驗證，9.2 > 9.11 成立）
```

兩個重點：

1. **判定不是「感覺」，是執行**——Tester 不是嘴上說正確，而是寫腳本、真的跑、回報實際輸出。
2. **當小模型真的翻車時**（同一顆 4B 在我們的測試裡三次全答 `9.11 > 9.2`），
   **另一個模型家族**的 Viewer 會抓住它退回——這就是跨模型異質性的意義。

三個席位刻意綁**不同模型家族**（每席可路由到任意供應商：NVIDIA NIM、OpenAI、
Anthropic、Google、DeepSeek，或任何 OpenAI 相容端點——含本地 LM Studio／Ollama）。
「一個模型改自己的作業」就是錯誤溜過去的方式；在這裡結構上不可能發生。

## 🖥 桌面版（macOS）

從 [**Releases**](https://github.com/SaludPCB/Khuimeng/releases/latest) 下載——
把 `.app` 拖進應用程式即可。尚未有簽章伺服器：首次啟動請**右鍵 → 打開**
（無簽章開源軟體的標準流程）。

- **三席位管道**：雙門檻、報告歷史、熔斷轉人工（`max_iterations: 3`）
- **真工具**：native tool calling，8 個內建工具，全部經三段權限門（詢問/半自動/全自動）與沙箱：
  `read_file` `write_file` `list_files` `search`（工作區全文搜尋）
  `run_command`（白名單：npm / vitest / node / tsc / python / cargo / go / git …）
  `calendar`（農曆節日換算——不再說「我無法知道日期」）
  `web_search` ＋ `fetch_url`（即時網頁，SSRF 防護）
- **右欄可分割**：工作區檔案瀏覽、真互動終端機（node-pty，每 pane 一顆）、雙門檻狀態，並排作業
- **自帶 key**：每席獨立供應商與模型，設定頁熱切換並自動寫回 `configs/seats.yaml`；
  本地模型開箱即用（LM Studio `http://127.0.0.1:1234/v1`、Ollama `http://127.0.0.1:11434/v1`）
- **淺色/深色/跟隨系統**、會話字號可調、中英雙語
- **Session 依專案自動存檔**；多專案側欄＋巢狀 session 列表

## ⌨️ TUI / CLI（npm 套件）

同一條管道也有終端機版：

```bash
npm install -g khuimeng
khuimeng --mock "寫一個 add(a, b) 函式"   # 免 API key 跑完整條管道
khuimeng tui                              # 互動終端機
```

![TUI demo](./docs/demo.gif)

管道模式結束碼：`0` 交付 | `1` 熔斷 | `2` 參數錯誤。

## 架構

```
task ──▶ Coder ──[report]──▶ Viewer ──[review]──▶ Tester ──[acceptance]
           ▲                   │ approve                  │ pass
           └─── request_changes / blocked（退回重做，上限 3 次，熔斷轉人工）
```

- **報告即介面**：代理之間不對話、不共享記憶，只交結構化 Markdown 報告（五欄 frontmatter）
- **判定值域鎖死**：Coder `na`／Viewer `approve`、`request_changes`／Tester `pass`、`blocked`
- **沙箱**：`--sandbox` 讓 Coder 在 git worktree 裡動手——主工作樹不動；每輪 checkpoint、可 rollback
- **Skills**：放 `skills/<name>/SKILL.md` 教團隊新招（注入對應角色的 system prompt）

## 席位替換

席位是插座——改 `configs/seats.yaml`（或在設定頁熱切換；兩者都會持久化）：

```yaml
seats:
  coder:
    provider: nvidia            # 或 openai / local / …
    model: meta/llama-3.3-70b-instruct
    base_url: https://api.groq.com/openai/v1   # 任何 OpenAI 相容端點
```

## 給開發者

```bash
npm install && cd app && npm install
cd app && npm run build && npx electron .        # 從原始碼跑桌面版
cd app && npm run e2e                            # 無頭端到端測試
npm test                                         # vitest（協議·席位·工具）
bash app/scripts/bundle-macos.sh                 # 打包 Khuimeng Harness.app
```

```
Khuimeng/
├── app/                     # Electron 桌面殼（main / preload / renderer）
├── agents/*.md              # 角色定義＝system prompt（zh-TW + .en.md）
├── configs/seats.yaml       # 席位表＋管道設定
├── src/
│   ├── llm/                 # 供應商（OpenAI 相容串流、native tools）
│   ├── agent/               # BaseAgent＋角色/席位載入＋skills
│   ├── pipeline/            # 報告引擎（驗證·路由·門檻·熔斷）
│   ├── tools/               # agent loop·檔案工具·shell·search·fetch·calendar
│   └── tui/                 # Ink TUI（對話＋斜線指令）
├── tests/                   # vitest
└── skills/                  # 角色技能（SKILL.md）
```

## 授權

MIT——如果它幫你省了時間，
[☕ 請我一杯咖啡](https://ko-fi.com/saludpcb)。
