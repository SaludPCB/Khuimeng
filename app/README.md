# Khuimeng Harness — 桌面板（Electron）

> 命名：**Khuimeng Harness**——三角色報告治理的 agent 桌面工作台。
> 套件名維持 `khuimeng`。

> ZCode 式的 agentic 桌面工程台，引擎直接重用上一層 `src/` 的報告管道——`src/` 零改動。
> **此資料夾尚未進 git**（依規劃先本地驗證，穩定後再決定是否收編進版控）。

```bash
cd app
npm install
npm run dev -- --mock   # mock 模式（免 API key，建議第一次先跑這個）
npm run dev             # real 模式（讀上層 .env 的 API key）
npm start                     # 正式啟動：開啟 release/Khuimeng Harness.app（選單列顯示 Khuimeng Harness，不是 Electron）
```

## 架構

```
┌─ Electron ──────────────────────────────────────────────────┐
│  Renderer（React + Vite，深色三窗格）                          │
│   左：session 列表＋席位座位表＋權限模式                       │
│   中：對話流（跟 Coder 多輪）＋指令建議＋報告 Markdown 卡       │
│   右：工具卡片首頁（dsh 式）：工作區文件／終端機／治理／報告／沙箱 │
│        ▲ contextBridge（typed EngineBridge，無 nodeIntegration）│
│  Main（Node）                                                │
│   EngineHost ── 實作 src/tui/commands 的 TuiContext 介面       │
│     ├─ executeCommand()  ←  /viewer /tester /task /undo /retry…│
│     ├─ ReportPipeline    ←  /task 全自動管道＋熔斷              │
│     ├─ ApprovalGate      ←  ask/semi/auto 權限門               │
│     ├─ sessions/sandbox  ←  續跑、worktree 沙箱                │
│     └─ PtyManager        ←  node-pty 真互動終端機（xterm 前端）  │
└──────────────────────────────────────────────────────────────┘
```

## 關鍵設計：TuiContext 轉接層

上一層 TUI 的 `executeCommand(ctx, input)` 依賴一個純介面 `TuiContext`
（messages / chat / emit / busy / askApproval / beginRun / exit…）。
app 的 `main/engine.ts` 直接**實作這個介面**，把三個互動點換成桌面板形態：

| TUI 的實作 | app 的實作 | 語義不變 |
|---|---|---|
| Ink 畫面重繪 `emit()` | IPC `messages` 事件整包推送 | 訊息流 |
| `y/a/n` 鍵盤確認 | `approval` 事件 → modal 按鈕 resolve Promise | 權限門 ask/semi/auto |
| ESC `abort()` | `interrupt()` → 同一個 AbortController | 中斷執行 |

因此**所有指令語義免費移植**：`/viewer` `/tester` `/task --sandbox` `/model`
`/provider` `/mode` `/undo` `/retry` `/worktree` `/sessions` `/resume` `/rename`
`/seats` `/reports` `/clear` `/ask` `/help`——與 `khuimeng tui` 完全一致，
包括 mock 模式、報告落盤 `reports/pipeline/`、session 存檔 `reports/sessions/`。

治理紅線也照舊：中間欄跟 **Coder 席**對話；Viewer/Tester 以**報告卡**
（verdict 徽章＋Markdown 本文）出現在流裡——報告是唯一流通物，不是聊天訊息。

## 目錄

```
app/
├── main/
│   ├── index.ts        # Electron 入口：視窗、IPC 註冊、安全紅線（禁導航）
│   ├── engine.ts       # EngineHost：TuiContext 轉接 + 事件推送 + 報告/沙箱 API
│   ├── pty.ts          # node-pty 管理器（真互動終端機；緩衝重放、獨立生命週期）
│   └── preload.ts      # contextBridge：只 expose 型別化 EngineBridge
├── shared/protocol.ts  # main ↔ renderer 通訊協定（唯一線上格式）
├── renderer/src/
│   ├── App.tsx         # 事件訂閱 + 三窗格佈局 + 全域 ESC 語義
│   ├── Markdown.tsx    # 極簡 Markdown 渲染（純 React 元素，無 XSS 面）
│   └── components/     # Sidebar / ChatStream / Composer / RightPanel /
│                       # StatusBar / ApprovalModal / Modals
└── scripts/
    ├── dev.mjs         # esbuild watch（重啟 electron）+ vite HMR，單腳本免 concurrently
    └── build-main.mjs  # main+preload 打包（引擎整包進 main.cjs，electron 外部化）
```

## 權限與安全

- `contextIsolation: true`、`nodeIntegration: false`，renderer 只拿得到
  `window.khuimeng` 的型別化方法
- CSP 限制 `default-src 'self'`；`will-navigate`／`window.open` 全擋
- 讀報告／沙箱操作都在 main 侧做檔名白名單校驗（防路徑跳脫）
- 引擎本身的權限矩陣照舊：Coder 可寫可跑、Tester 禁寫可跑測試、Viewer 禁寫禁跑

## Roadmap（對應 app 規劃）

- [x] **M0** 事件層：以 `TuiContext` 注入點（emit/ask/beginRun）當事件源，core 零改動
- [x] **M1** Electron 殼：對話流、session 列表、seats 熱切換（TUI 功能 1:1 移植）
- [x] **M2** 治理可視化：雙門檻徽章、報告檢視器、verdict 卡、權限 modal、沙箱 diff/merge/prune/rollback
- [x] **M2.5** dsh 式右欄：工具卡片首頁＋**真互動終端機**（node-pty + xterm，zsh、
      cwd 跟著當前工作區；右欄關掉再開不斷線、輸出緩衝重放）＋工作區文件瀏覽
- [ ] **M3** 打包發行：electron-builder + notarization + auto-update + tray 通知
      （`KHUIMENG_ROOT` 環境變數已預留給打包後的資源定位）

## 已知限制

- mock／real 在啟動時決定（`--mock` 旗標或 `KHUIMENG_MOCK=1`），執行中不可切換——與 CLI 語義一致
- main 的打包用 esbuild 把上層 `src/` 整包進 `dist/main/index.cjs`；`agents/`、
  `configs/`、`skills/`、`reports/` 仍即時讀上層 repo（引擎資源根＝`KHUIMENG_ROOT`
  或自動上溯三層）
- 生產打包（M3）時需把 `agents/ configs/ skills/` 一併塞進 app resources

## 開發與測試

```bash
npm run typecheck          # node + web 兩套 tsconfig
npm run build              # dist/main + dist/renderer
npm run e2e                # 無頭端到端：隱藏視窗＋真實 preload/IPC＋23 項 DOM 斷言
node_modules/.bin/tsx scripts/smoke.mts   # 引擎無頭煙霧測試（mock 全鏈，不含 UI）
npm run clean
```

e2e 驗證鏈（`main/e2e.ts`）：bridge 注入 → 歡迎訊息渲染 → Coder 對話 →
`/viewer` 報告卡 → `/task` 全管道交付 → verdict 徽章 → session 列表 →
**權限 modal 雙向橋接**（main ask → 彈窗按鈕 → promise resolve）→ 報告檢視 →
ESC 關閉 → 版面約束回歸 → **session 刪除** → **真互動終端機**（xterm 掛載＋
pty 往返：`echo $(…)` 的輸出只有 zsh 真執行才會出現）。與正式入口共用 `main/ipc.ts` 的 IPC 接線。

> node-pty 是原生模組：換 Electron 版本後要跑
> `npx @electron/rebuild -f -w node-pty`（跟 Electron 的 NODE_MODULE_VERSION 對齊）。

## 桌面啟動器（雙擊即開）

```bash
node scripts/make-launcher.mjs   # 產生 ~/Desktop/Khuimeng.app（需先 npm run build）
```

建立一個極小的原生 .app bundle：一支 clang 編譯的執行檔（chdir → exec 專案內 Electron）
＋ Info.plist，ad-hoc 重簽後雙擊即開（生產模式、real 模式、自動續跑上次 session）。

> 註：**不要**用「克隆 Electron.app 再改 Info.plist」的做法——Electron 內建 framework
> 無法重簽（`unsealed contents ... embedded framework`），Apple Silicon 會直接拒絕啟動。

**改完 code 後重跑此腳本**，啟動器才會帶到新版。

## 已知環境坑（本機實測）

- `npm install` 後若出現 `Electron failed to install correctly` 或啟動報
  `Library not loaded: Electron Framework`：是 @electron/get 的解壓器在本環境
  解 zip 殘缺（僅 256K、缺 Frameworks）。快取裡的 zip 本身是完整的（96M），
  手動解壓即可修復：
  ```bash
  Z=$(find ~/Library/Caches/electron -name "electron-v*-darwin-arm64.zip" | head -1)
  rm -rf node_modules/electron/dist && mkdir -p node_modules/electron/dist
  ditto -x -k "$Z" node_modules/electron/dist
  printf 'Electron.app/Contents/MacOS/Electron' > node_modules/electron/path.txt
  ```
