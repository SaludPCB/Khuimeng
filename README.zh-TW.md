# 三體動工（Khuimeng Harness）

[English](./README.md)

[![CI](https://github.com/SaludPCB/Khuimeng/actions/workflows/ci.yml/badge.svg)](https://github.com/SaludPCB/Khuimeng/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/SaludPCB/Khuimeng)](https://github.com/SaludPCB/Khuimeng/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-support-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/saludpcb)

> **代理不聊天，只交報告。**
> 一個模型寫程式、*另一家*模型審查、第三個跑測試——
> 兩道關卡都放行才交付。

**Khuimeng Harness（三體動工）**是 macOS（Apple Silicon）桌面 AI 工程台（Electron）：
三個 AI 席位——**Coder → Viewer → Tester**——以結構化 Markdown 報告協作，
**雙門檻**（Viewer `approve` ＋ Tester `pass`）都放行才交付。

![三體動工 v0.2.2 桌面版實機演示：Coder 經權限門寫出並執行 node verify.js → Viewer 跨模型審查 → Tester 獨立執行驗證並全數通過](./docs/demo-desktop.gif)

## 📐 為什麼：`9.11` 與 `9.2` 哪個大

小模型在這題經常翻車——Nemotron 3.5 Bolt E4B 實測 20 次全答 `9.11 > 9.2`（版本號反射：`11 > 2`）。
以下是 app 的真實畫面（Coder 為 550B 的 Nemotron 3 Ultra）——先問，再要求驗證：

![Coder 回答 9.11 與 9.2](./docs/screenshots/911-coder-answer.png)

接著要求「真的驗證」——Coder 以工具呼叫寫出腳本並執行：

![工具驗證：write_file verify.js、run node verify.js](./docs/screenshots/911-tool-verification.png)

兩個重點：

1. **判定不是「感覺」，是執行**——🔧 工具步驟（`write_file`、`run node verify.js`）是真實的
   程序活動，答案引用的是腳本的實際輸出。
2. **當模型真的翻車時**（把 Coder 綁到小模型 Bolt E4B，實測 20 次全答錯；
   550B 的 Coder 在真實 session 裡也翻過一次），
   **另一個模型家族**的 Viewer 席位會抓住它退回——這就是跨模型異質性的意義。
   隨時可用 `/viewer` 召喚審查，兩道關卡都放行才交付。

預設席位配置將寫作與審查刻意拆到**不同模型家族**（每席皆可在設定頁或 `configs/seats.yaml`
路由到任意供應商：NVIDIA NIM、OpenAI、Anthropic、Google、DeepSeek，或任何 OpenAI 相容端點——含本地 LM Studio／Ollama）。
「一個模型改自己的作業」就是錯誤溜過去的方式；預設跨模型分工能把同源盲點攔在交付之前。

## 🖥 桌面版（macOS — Apple Silicon）

從 [**Releases**](https://github.com/SaludPCB/Khuimeng/releases/latest) 下載 `.dmg`，
把 App 拖進「應用程式」。
預先打包檔僅提供 **macOS（Apple Silicon）**。CLI／TUI 在 Linux 有 CI 測試；Windows 與從原始碼建置桌面版尚未測試，歡迎 PR。

**第一次開啟（無簽章版）。** App 只有 ad-hoc 簽章、沒有 Apple 公證——這是免費、
靠抖內支持的專案，沒有 Apple 開發者帳號。macOS 第一次會擋下並顯示「無法驗證
開發者」，這是正常的：

1. 打開「系統設定」→「隱私權與安全性」
2. 往下找到「安全性」，在 Khuimeng Harness 旁邊按「仍要打開」
3. 輸入密碼，再開一次 App

**每次安裝新版本都要重做一次**（每個下載檔都會重新被隔離）。不要關閉 Gatekeeper
全域設定。若系統說 App「已損毀」，請先比對 Release 頁面 `SHA256SUMS.txt` 的校驗碼。
DMG 裡也有一份 `FIRST-RUN.txt` 寫著同樣的步驟。

- **三席位管道**：雙門檻、報告歷史、熔斷轉人工（`max_iterations: 3`）
- **真工具**：native tool calling，8 個內建工具，全部經三段權限門（詢問/半自動/全自動），限定在工作資料夾內：
  `read_file` `write_file` `list_files` `search`（工作區全文搜尋）
  `run_command`（指令前綴白名單：npm / vitest / node / tsc / python / cargo / go / git …；盡力擋下常見行內執行、命令串接與路徑逃逸技巧（best-effort），真正的防線是權限門與工作區目錄，而非黑名單或作業系統層級隔離）
  `calendar`（農曆節日換算——不再說「我無法知道日期」）
  `web_search` ＋ `fetch_url`（即時網頁，基本 SSRF 檢查）
- **右欄可分割**：工作區檔案瀏覽、真互動終端機（node-pty，每 pane 一顆）、雙門檻狀態，並排作業
- **自帶 key**：每席獨立供應商與模型，設定頁熱切換並自動寫回 `configs/seats.yaml`；
  本地模型開箱即用（LM Studio `http://127.0.0.1:1234/v1`、Ollama `http://127.0.0.1:11434/v1`）
- **淺色/深色/跟隨系統**、會話字號可調、中英雙語
- **Session 依專案自動存檔**；多專案側欄＋巢狀 session 列表

## ⌨️ TUI / CLI（npm 套件）

同一條管道也有終端機版（註：npm 套件目前為 `0.1.0`，比桌面版舊）：

```bash
npm install -g khuimeng
khuimeng --mock "寫一個 add(a, b) 函式"   # 免 API key 跑完整條管道
khuimeng tui                              # 互動終端機
```

CLI 和 TUI 會將管道報告存到啟動 Khuimeng 時的工作目錄下的 `./reports/pipeline`。
在同一個目錄執行 `khuimeng watch tester --once` 即可查看最新的 Tester 報告。
若要自訂目錄，請在執行管道和 `watch` 時指定相同的 `--reports-dir <路徑>`。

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
cd app && npm start                             # 建置＋啟動 app（顯示為「Khuimeng Harness」）
cd app && npm run dev                           # 開發迴圈（熱重載；視窗會叫做 Electron）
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
