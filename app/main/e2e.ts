import { app, BrowserWindow } from "electron";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setLang } from "../../src/i18n";
import { isDeniedPattern } from "../../src/tools/shell";
import { EngineHost } from "./engine";
import { registerEngineIpc } from "./ipc";
import type { KeyCipher } from "./key-vault";

/**
 * app 端到端測試（無頭）：隱藏視窗 + 真實 preload/IPC + DOM 斷言。
 * 跑法：npm run e2e（＝ build 後 `electron dist/main/e2e.cjs`）
 * 驗證鏈：bridge 注入 → 歡迎訊息渲染 → Coder 對話 → /viewer 報告卡 →
 *         /task 全管道交付 → verdict 徽章 → session 列表 →
 *         權限 modal 雙向橋接（main ask → 按鈕 → promise resolve）→
 *         報告檢視 modal → ESC 關閉
 */

setLang("zh-TW");

const ROOT = (() => {
  const candidate = resolve(__dirname, "../../..");
  return existsSync(resolve(candidate, "configs/seats.yaml"))
    ? candidate
    : (process.env.KHUIMENG_ROOT ?? process.cwd());
})();

let failures = 0;
function check(name: string, ok: boolean, extra = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures++;
}

async function until(fn: () => Promise<boolean>, timeoutMs = 8000, stepMs = 150): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await fn()) return true;
    if (Date.now() > deadline) return false;
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

async function main(): Promise<void> {
  // session 隔離：e2e 用乾淨的暫存目錄——自動續跑不會撈到真實 session，
  // e2e 的輸入也不會寫進真實 session 檔
  const e2eSessions = "/tmp/khuimeng-e2e-sessions";
  rmSync(e2eSessions, { recursive: true, force: true });
  mkdirSync(e2eSessions, { recursive: true });
  process.env.KHUIMENG_SESSIONS_DIR = e2eSessions;
  // 專案清單也隔離——測試切換工作區不會寫進真實的 reports/workspaces.json
  process.env.KHUIMENG_WORKSPACES_FILE = "/tmp/khuimeng-e2e-workspaces.json";
  // 測試用的第二專案
  const e2eWs = "/tmp/khuimeng-e2e-ws";
  rmSync(e2eWs, { recursive: true, force: true });
  mkdirSync(e2eWs, { recursive: true });
  // userData（localStorage：主題/語言/欄寬）也隔離——e2e 切「淺色」不再污染真實 app
  const e2eUserData = "/tmp/khuimeng-e2e-userdata";
  rmSync(e2eUserData, { recursive: true, force: true });
  mkdirSync(e2eUserData, { recursive: true });
  app.setPath("userData", e2eUserData);
  // 報告也隔離——/viewer、/task 產生的報告不再寫進真實 repo 的 reports/pipeline
  const e2eReports = "/tmp/khuimeng-e2e-reports";
  rmSync(e2eReports, { recursive: true, force: true });
  mkdirSync(e2eReports, { recursive: true });
  process.env.KHUIMENG_REPORTS_DIR = e2eReports;

  await app.whenReady();

  const win = new BrowserWindow({
    show: false, // 無頭：不在螢幕上閃視窗
    width: 1400,
    height: 880,
    webPreferences: {
      preload: resolve(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());

  // 先建引擎＋註冊 IPC，再載入 renderer——與正式入口同一時序保證
  const engine = new EngineHost({ root: ROOT, mock: true, onExit: () => app.quit() });
  engine.attachWindow(win);
  registerEngineIpc(engine);

  await win.loadFile(resolve(__dirname, "../renderer/index.html"));
  const js = <T,>(code: string): Promise<T> =>
    win.webContents.executeJavaScript(code) as Promise<T>;

  // 1. preload bridge 已注入
  check("1 preload bridge 注入", await until(() => js<boolean>("!!window.khuimeng")));

  // 2. App init 後歡迎訊息已渲染（兩則 system 氣泡）
  check(
    "2 歡迎訊息渲染",
    await until(
      async () => (await js<number>("document.querySelectorAll('.bubble').length")) >= 2,
      10000,
    ),
  );

  // 3. 狀態列顯示 MOCK 徽章（status 事件已到位）
  check("3 狀態列 MOCK", await until(() => js<boolean>("!!document.querySelector('.sb-mode.mock')")));

  // 4. 跟 Coder 對話 → mock 回覆氣泡
  await js<void>("window.khuimeng.input('e2e 對話測試')");
  check("4 Coder 回覆出現", await until(() => js<boolean>("!!document.querySelector('.bubble.kind-coder')")));

  // 5. /viewer → Viewer 報告卡
  await js<void>("window.khuimeng.input('/viewer')");
  check("5 Viewer 報告卡出現", await until(() => js<boolean>("!!document.querySelector('.bubble.kind-viewer')")));

  // 6. /task 全自動管道 → delivered 系統訊息
  await js<void>("window.khuimeng.input('/task e2e管道測試')");
  const delivered = await until(async () => {
    const texts = await js<string[]>(
      "Array.from(document.querySelectorAll('.bubble.kind-system .bubble-text')).map(e=>e.textContent||'')",
    );
    return texts.some((t) => /delivered|交付/.test(t));
  }, 15000);
  check("6 管道交付訊息", delivered);

  // 7. 右欄預設關閉（對話優先）→ 右緣把手重開 → 工具卡片首頁 → 治理卡片 → verdict 徽章
  check(
    "7a 右欄預設關閉（把手現身）",
    await until(() => js<boolean>("!!document.querySelector('.rightbar-reopen')")),
  );
  await js<void>("document.querySelector('.rightbar-reopen')?.click()");
  check(
    "7b 把手重開右欄（工具卡片首頁）",
    await until(() => js<boolean>("!!document.querySelector('.tool-card')")),
  );
  await js<void>(
    "Array.from(document.querySelectorAll('.tool-card')).find(b=>b.textContent?.includes('三體動工'))?.click()",
  );
  check(
    "7c verdict 徽章渲染",
    await until(async () => (await js<number>("document.querySelectorAll('.verdict-chip').length")) >= 1),
  );

  // 8. session 列表有料（存檔機制運作）
  check(
    "8 session 列表",
    await until(async () => (await js<number>("document.querySelectorAll('.session-item').length")) >= 1),
  );

  // 9. 權限 modal 雙向橋接：main 主動 ask → renderer 彈窗 → 按鈕 → promise resolve "yes"
  const askPromise = engine.askApproval("e2e 測試：write_file demo.txt (1.2KB)");
  check("9a 權限 modal 彈出", await until(() => js<boolean>("!!document.querySelector('.approval-card')")));
  await js<void>("document.querySelector('.approval-card .btn.primary')?.click()");
  const answer = await askPromise;
  check("9b 權限按鈕回傳 yes", answer === "yes", `got ${answer}`);

  // 10. 報告檢視 modal：回工具首頁 → 報告卡（View Transition 會推遲一個 frame，需等待）→ 點報告列 → modal 開 → ESC 關
  await js<void>(
    "Array.from(document.querySelectorAll('.rp-pane-head .icon-btn')).find(b=>b.textContent==='‹')?.click()",
  );
  check(
    "10-pre 工具卡片首頁",
    await until(() => js<boolean>("!!document.querySelector('.tool-card')")),
  );
  // 報告歷史已合併進「審查」分頁（本來就是同一條工作流）
  await js<void>(
    "Array.from(document.querySelectorAll('.tool-card')).find(b=>b.querySelector('.tool-title')?.textContent==='三體動工')?.click()",
  );
  const dbg10 = await js<string>(
    "document.querySelector('.right-panel')?.textContent?.slice(0, 300) || '(no panel)'",
  );
  console.log("DEBUG 10-pre2 right-panel:", dbg10);
  const ok10 = await until(() => js<boolean>("!!document.querySelector('.report-row')"));
  check("10-pre2 報告列渲染（View Transition 後）", ok10);
  if (!ok10) {
    const dbg = await js<string>(
      "JSON.stringify({ panel: document.querySelector('.right-panel')?.textContent?.slice(0, 400), banner: document.querySelector('pre')?.textContent?.slice(0, 200) })",
    );
    console.log("DEBUG 10-pre2:", dbg);
  }
  await js<void>("document.querySelector('.report-row')?.click()");
  check("10a 報告檢視 modal 開啟", await until(() => js<boolean>("!!document.querySelector('.modal-card')")));
  await js<void>(
    "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))",
  );
  check("10b ESC 關閉 modal", await until(async () => !(await js<boolean>("!!document.querySelector('.modal-card')"))));

  // 11. 版面約束回歸測試：把視窗壓矮——內容再長也不能把頁面撐爆
  //     （頁面本身不出捲；捲動只發生在窗格內部）——防「畫面不能上下滑」復發
  win.setSize(1100, 420);
  await new Promise((r) => setTimeout(r, 400));
  const layout = await js<{ page: boolean; chat: boolean }>(`(() => {
    const b = document.body;
    const cs = document.querySelector('.chat-stream');
    return {
      page: b.scrollHeight <= b.clientHeight + 2,
      chat: !!cs && cs.scrollHeight > cs.clientHeight,
    };
  })()`);
  check("11a 頁面不被內容撐爆（頁面不出捲）", layout.page);
  check("11b 對話流自捲（窗格內部捲動）", layout.chat);

  // 12. session 刪除（ZCode 對齊）：刪當前 session → 引擎自動開新的
  win.setSize(1360, 880);
  await new Promise((r) => setTimeout(r, 300));
  const readSessionFromBar = (): string =>
    [
      "Array.from(document.querySelectorAll('.statusbar .sb-item'))",
      ".map(e=>e.textContent||'')",
      ".find(t=>t.startsWith('session：'))?.slice('session：'.length) || ''",
    ].join("");
  const curName = await js<string>(readSessionFromBar());
  check("12a 取得當前 session 名", curName.length > 0, curName);
  await js<void>(`window.khuimeng.deleteSession(${JSON.stringify(curName)})`);
  const renamed = await until(async () => {
    const now = await js<string>(readSessionFromBar());
    return now.length > 0 && now !== curName;
  });
  check("12b 刪除當前 session 後自動開新的", renamed);

  // 13. 真互動終端機（node-pty + xterm）：卡片導覽 → xterm 掛載 →
  //     pty 往返（指令取代換成輸出：echo 的回顯含 $(echo OUT) 原文，
  //     只有真的執行了 zsh 才會出現 khuimeng-pt[OUT]）
  await js<void>(
    "Array.from(document.querySelectorAll('.rp-pane-head .icon-btn')).find(b=>b.textContent==='‹')?.click()",
  );
  check(
    "13-pre 退回工具卡片首頁",
    await until(() => js<boolean>("!!document.querySelector('.tool-card')")),
  );
  await js<void>(
    "Array.from(document.querySelectorAll('.tool-card')).find(b=>b.querySelector('.tool-title')?.textContent==='終端機')?.click()",
  );
  const ok13a = await until(() => js<boolean>("!!document.querySelector('.term-host .xterm')"), 10000);
  if (!ok13a) {
    const dbg13 = await js<string>(
      "JSON.stringify({ title: document.querySelector('.rp-pane-title')?.textContent, pane: !!document.querySelector('.term-pane'), host: document.querySelector('.term-host')?.childElementCount, root: document.getElementById('root')?.childElementCount })",
    );
    console.log("DEBUG 13a:", dbg13);
  }
  check("13a xterm 掛載", ok13a);
  // 包在 IIFE：最後不能回傳函數（executeJavaScript 無法序列化函數）
  await js<void>(
    "(() => { window.__ptyGot = false; window.khuimeng.onPtyData((id, d) => { if (id === 'term-1' && d.includes('khuimeng-pt[OUT]')) window.__ptyGot = true; }); })()",
  );
  await js<void>("window.khuimeng.ptyWrite('term-1', 'echo khuimeng-pt[$(echo OUT)]\\r')");
  check("13b pty 往返（zsh 真執行）", await until(() => js<boolean>("window.__ptyGot === true"), 10000));
  const alive = await js<boolean>("window.khuimeng.ptyAlive('term-1')");
  check("13c pty 存活", alive);
  await js<void>("window.khuimeng.ptyKill('term-1')");

  // 14. 專案下的 session（ZCode 對齊）：切到測試專案 →
  //     「當前 session」即使空殼也要立刻出現在側欄列表（修「按了沒反應」）→
  //     SESSION 標題標明所屬專案 → 切回本體列表跟著換
  const swRes = await js<string>(
    `window.khuimeng.switchWorkspace(${JSON.stringify(e2eWs)}).then(() => 'ok', (e) => 'ERR:' + e.message)`,
  );
  check(
    "14a 切到測試專案（引擎回 ok）",
    swRes === "ok",
    swRes,
  );
  const wsListName = await js<string>(
    "Array.from(document.querySelectorAll('.session-item-name')).map(e=>e.textContent||'')[0] || ''",
  );
  const wsBarName = await js<string>(readSessionFromBar());
  check(
    "14b 專案下新 session 立刻在列表（空殼顯示「新 session」標題）",
    wsListName.length > 0 && wsListName === "新 session" && wsBarName.length > 0,
    `list=${wsListName} bar=${wsBarName}`,
  );
  check(
    "14c 專案群組巢狀渲染（dsh 式）",
    await until(async () => {
      const groups = await js<number>("document.querySelectorAll('.ws-group').length");
      const names = await js<string>(
        "Array.from(document.querySelectorAll('.ws-group .ws-name')).map(e=>e.textContent||'').join(',')",
      );
      return groups >= 2 && names.includes("khuimeng-e2e-ws");
    }),
  );
  // 跨秒再切：同一秒在兩個專案各自開新 session 會撞到同一時間戳名（各自目錄合法，
  // 但 14d 的「名字有換」斷言會誤判）——等 1.1 秒跨過秒界，讓名字可預期地不同
  await new Promise((r) => setTimeout(r, 1100));
  await js<void>(`window.khuimeng.switchWorkspace(${JSON.stringify(ROOT)})`);
  check(
    "14d 切回本體（session 跟著專案換）",
    await until(async () => {
      const now = await js<string>(readSessionFromBar());
      return now.length > 0 && now !== wsBarName;
    }),
  );

  // 15. 專案列 hover ＋＝在該專案下開新 session（ZCode 對齊）：切換＋建立一步到位
  await js<void>(`window.khuimeng.newSessionInWorkspace(${JSON.stringify(e2eWs)})`);
  check(
    "15a 在專案下開新 session（自動切換工作區）",
    await until(async () => {
      const cwd = await js<string>(
        "Array.from(document.querySelectorAll('.statusbar .sb-item'))[0]?.textContent || ''",
      );
      return cwd.includes("e2e-ws");
    }),
  );
  const freshBar = await js<string>(readSessionFromBar());
  const freshList = await js<string>(
    "Array.from(document.querySelectorAll('.session-item-name')).map(e=>e.textContent||'')[0] || ''",
  );
  check(
    "15b 新 session 出現在該專案的列表頂（標題制）",
    freshBar.length > 0 && freshList === "新 session",
    `bar=${freshBar} list=${freshList}`,
  );
  const welcomeName = await js<string>(
    "Array.from(document.querySelectorAll('.bubble.kind-system .bubble-text')).map(e=>e.textContent||'').join(' ')",
  );
  check(
    "15c 歡迎詞的 session 名與狀態列一致（不再寫舊名）",
    welcomeName.includes(freshBar),
  );
  await js<void>(`window.khuimeng.switchWorkspace(${JSON.stringify(ROOT)})`);

  // 16. 巢狀 session：點專案下的 session＝切換＋resume 一步到位
  await js<void>("window.khuimeng.input('巢狀開啟測試')");
  check(
    "16-pre 對話有內容（可被 resume）",
    await until(async () => {
      const texts = await js<string>(
        "Array.from(document.querySelectorAll('.bubble-text')).map(e=>e.textContent||'').join(' ')",
      );
      return texts.includes("巢狀開啟測試");
    }),
  );
  const target = await js<string>(readSessionFromBar());
  await js<void>(`window.khuimeng.switchWorkspace(${JSON.stringify(e2eWs)})`);
  // 16c 回歸：人在別的專案時，展開本體群組——session 列表不能憑空消失
  //   （曾犯的錯：readdirSync 用目標目錄、readFileSync 卻用當前目錄 → 非當前群組永遠空）
  await js<void>(
    "Array.from(document.querySelectorAll('.ws-group')).find(g=>g.querySelector('.ws-name')?.textContent==='Khuimeng')?.querySelector('.ws-caret')?.click()",
  );
  check(
    "16c 非當前專案的 session 列表還在（跨專案掃描）",
    await until(async () => {
      const groups = await js<Array<{ name: string; items: string[] }>>(
        "Array.from(document.querySelectorAll('.ws-group')).map(g => ({ name: g.querySelector('.ws-name')?.textContent || '', items: Array.from(g.querySelectorAll('.session-item-name')).map(e => e.textContent || '') }))",
      );
      const root = groups.find((g) => g.name === "Khuimeng");
      return !!root && root.items.includes("巢狀開啟測試");
    }),
  );
  await js<void>(`window.khuimeng.openSessionInWorkspace(${JSON.stringify(ROOT)}, ${JSON.stringify(target)})`);
  check(
    "16a 點巢狀 session 切回本體並開啟",
    await until(async () => {
      const cwd = await js<string>(
        "Array.from(document.querySelectorAll('.statusbar .sb-item'))[0]?.textContent || ''",
      );
      const now = await js<string>(readSessionFromBar());
      return cwd.includes("Khuimeng") && now === target;
    }),
  );
  check(
    "16b resume 後對話內容回來了",
    await until(async () => {
      const texts = await js<string>(
        "Array.from(document.querySelectorAll('.bubble-text')).map(e=>e.textContent||'').join(' ')",
      );
      return texts.includes("巢狀開啟測試");
    }),
  );

  // 17. 設定入口驗證：側欄齒輪、原生選單 menu:settings（選單列 Electron→設定 ⌘,）、⌘, 快速鍵
  // 17a 已在 15b 階段驗證過側欄齒輪開設定 modal；這裡測 menu:settings 推播
  win.webContents.send("menu:settings");
  check(
    "17a menu:settings 推播（原生選單「設定 ⌘,」）開 modal",
    await until(() => js<boolean>("!!document.querySelector('.settings-modal')")),
  );
  await js<void>("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
  check(
    "17b ESC 關設定 modal",
    await until(async () => !(await js<boolean>("!!document.querySelector('.settings-modal')"))),
  );

  // 17c 說明視窗＋「/」指令說明走 ui-i18n：內容跟著介面語言（切 English 不能還是中文）
  win.webContents.send("menu:help");
  const helpRows =
    "Array.from(document.querySelectorAll('.help-grid .help-row span')).map(e=>e.textContent||'').join('|')";
  check(
    "17c menu:help 推播（原生選單「說明 ⌘?」）開說明 modal，中文內容",
    await until(async () => (await js<string>(helpRows)).includes("切換撰寫模式")),
  );
  await js<void>("window.khuimeng.setLang('en')");
  check(
    "17d 切 English → 說明視窗變英文",
    await until(async () => (await js<string>(helpRows)).includes("Switch composer mode")),
  );
  await js<void>("window.khuimeng.setLang('zh-TW')");
  check(
    "17g 切回中文 → 說明視窗變回中文",
    await until(async () => (await js<string>(helpRows)).includes("切換撰寫模式")),
  );
  await js<void>("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
  check(
    "17h ESC 關說明 modal",
    await until(async () => !(await js<boolean>("!!document.querySelector('.help-grid')"))),
  );
  const suggestDescs =
    "Array.from(document.querySelectorAll('.suggest-item span')).map(e=>e.textContent||'').join('|')";
  await js<void>(
    "(() => { const ta = document.querySelector('.composer textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(ta, '/'); ta.dispatchEvent(new Event('input', { bubbles: true })); })()",
  );
  check(
    "17i 輸入「/」→ 指令說明（中文）",
    await until(async () => (await js<string>(suggestDescs)).includes("召喚 Viewer")),
  );
  await js<void>("window.khuimeng.setLang('en')");
  check(
    "17j 切 English → 指令說明變英文",
    await until(async () => (await js<string>(suggestDescs)).includes("Ask Viewer")),
  );
  await js<void>("window.khuimeng.setLang('zh-TW')");
  check(
    "17k 切回中文 → 指令說明變回中文",
    await until(async () => (await js<string>(suggestDescs)).includes("召喚 Viewer")),
  );

  // 17e 回歸：來回切換工作區——「已切換工作區」暫態訊息最後只能剩一條（曾累積出 5 條重複）
  await js<void>(`window.khuimeng.switchWorkspace(${JSON.stringify(e2eWs)})`);
  await js<void>(`window.khuimeng.switchWorkspace(${JSON.stringify(ROOT)})`);
  await js<void>(`window.khuimeng.switchWorkspace(${JSON.stringify(e2eWs)})`);
  await js<void>(`window.khuimeng.switchWorkspace(${JSON.stringify(ROOT)})`);
  check(
    "17e 已切換工作區訊息不重複累積（剩一條）",
    await until(async () => {
      const n = await js<number>(
        "Array.from(document.querySelectorAll('.bubble.kind-system .bubble-text')).filter(e => (e.textContent||'').includes('已切換工作區')).length",
      );
      return n === 1;
    }),
  );
  check(
    "17f 暫態系統訊息（切換工作區／自動續跑）總數不超過一條",
    await until(async () => {
      const n = await js<number>(
        "Array.from(document.querySelectorAll('.bubble.kind-system .bubble-text')).filter(e => { const t = e.textContent||''; return t.includes('已切換工作區') || t.includes('已自動續跑'); }).length",
      );
      return n <= 1;
    }),
  );

  // 18. 右欄分割（dsh 對齊）：⧉ 切成兩個 pane，第二個 pane 可獨立開文件／終端機
  await js<void>(
    "document.querySelector('.rp-pane-head .icon-btn[title*=\"分割\"]')?.click()",
  );
  check(
    "18a 右欄分割成兩個 pane",
    await until(async () => (await js<number>("document.querySelectorAll('.rp-pane').length")) === 2),
  );
  await js<void>(
    "Array.from(document.querySelectorAll('.rp-pane'))[1]?.querySelectorAll('.tool-card') && Array.from(Array.from(document.querySelectorAll('.rp-pane'))[1].querySelectorAll('.tool-card')).find(b=>b.querySelector('.tool-title')?.textContent==='工作區文件')?.click()",
  );
  check(
    "18b 第二 pane 獨立開工作區文件",
    await until(() => js<boolean>("!!document.querySelectorAll('.rp-pane')[1]?.querySelector('.files-crumb')")),
  );
  // ⌘`：在作用中 pane（第二個）開終端機——多終端機 id 隔離（term-2）
  await js<void>(
    "window.dispatchEvent(new KeyboardEvent('keydown', { key: '`', metaKey: true }))",
  );
  check(
    "18c ⌘` 在作用中 pane 開終端機（term-2 獨立 pty）",
    await until(() => js<boolean>("!!document.querySelectorAll('.rp-pane')[1]?.querySelector('.term-host .xterm')"), 10000),
  );
  const term2Alive = await js<boolean>("window.khuimeng.ptyAlive('term-2')");
  check("18d 第二終端機 pty 存活（多終端機）", term2Alive);
  // 清理：關掉第二個 pane（✕）→ term-2 被 kill、回到單 pane
  await js<void>(
    "(Array.from(document.querySelectorAll('.rp-pane')[1].querySelectorAll('.rp-pane-head .icon-btn')).at(-1))?.click()",
  );
  check(
    "18e 關閉第二 pane 回到單 pane",
    await until(async () => (await js<number>("document.querySelectorAll('.rp-pane').length")) === 1),
  );

  // 19. 設定視窗（dsh 對齊）：通用設定列＋外觀主題切換＋本地模型卡
  win.webContents.send("menu:settings");
  check(
    "19a 設定視窗開啟（dsh 版型）",
    await until(() => js<boolean>("!!document.querySelector('.settings-modal .set-shell')")),
  );
  check(
    "19b 通用設定列（權限／語言／外觀／字號）＋外觀卡",
    await until(async () => {
      const rows = await js<number>("document.querySelectorAll('.set-row').length");
      const theme = await js<boolean>("!!document.querySelector('.theme-cards')");
      const nav = await js<number>("document.querySelectorAll('.set-nav-item').length");
      return rows >= 4 && theme && nav >= 4;
    }),
  );
  await js<void>(
    "Array.from(document.querySelectorAll('.theme-card')).find(b => (b.textContent||'').includes('淺色'))?.click()",
  );
  check(
    "19c 外觀切淺色（data-theme=light）",
    await until(() => js<boolean>("document.documentElement.dataset.theme === 'light'")),
  );
  await js<void>(
    "Array.from(document.querySelectorAll('.theme-card')).find(b => (b.textContent||'').includes('深色'))?.click()",
  );
  await until(() => js<boolean>("document.documentElement.dataset.theme === 'dark'"));
  // 模型分頁：本地模型卡（LM Studio / Ollama，免 key）
  await js<void>(
    "Array.from(document.querySelectorAll('.set-nav-item')).find(b => (b.textContent||'').includes('模型'))?.click()",
  );
  check(
    "19d 本地模型卡（baseUrl＋取得模型）",
    await until(
      () =>
        js<boolean>(
          "!!document.querySelector('.local-form') && !!document.querySelector('.local-form .set-input')",
        ),
    ),
  );
  await js<void>("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
  await until(async () => !(await js<boolean>("!!document.querySelector('.settings-modal')")));

  // 20. 報告刪除（審查頁報告列 hover ✕）：移到 pipeline-trash，列表即時更新
  await js<void>(
    "Array.from(document.querySelectorAll('.rp-pane-head .icon-btn')).find(b=>b.textContent==='‹')?.click()",
  );
  await until(() => js<boolean>("!!document.querySelector('.tool-card')"));
  await js<void>(
    "Array.from(document.querySelectorAll('.tool-card')).find(b=>b.querySelector('.tool-title')?.textContent==='三體動工')?.click()",
  );
  // 當前 session 已於 12b 換掉；歷史報告在「全部」清單
  await js<void>(
    "Array.from(document.querySelectorAll('.report-filter .chip')).find(b=>(b.textContent||'').includes('全部'))?.click()",
  );
  check(
    "20-pre 審查頁報告列（全部）",
    await until(() => js<boolean>("!!document.querySelector('.report-row')")),
  );
  const delFile = await js<string>(
    "document.querySelector('.report-row')?.getAttribute('title') || ''",
  );
  check("20a 取得可刪除的報告檔名", delFile.endsWith(".md"), delFile);
  await js<void>(`window.khuimeng.deleteReport(${JSON.stringify(delFile)})`);
  check(
    "20b 報告刪除後從列表消失",
    await until(async () =>
      js<boolean>(
        `!Array.from(document.querySelectorAll('.report-row')).some(e => e.getAttribute('title') === ${JSON.stringify(delFile)})`,
      ),
    ),
  );

  // 21. run_command 回歸：python3 / grep 可跑；危險指令與串接注入被拒（不實際執行危險指令）
  const py = engine.runWorkspaceCommand("python3 -c 'print(6*7)'");
  const pyRes = await py;
  check(
    "21a python3 白名單可執行",
    pyRes.code === 0 && pyRes.output.includes("42"),
    pyRes.output.slice(0, 60),
  );
  const gr = await engine.runWorkspaceCommand("grep -c calendar src/tools/agent-loop.ts");
  check(
    "21b grep 白名單可執行",
    gr.code === 0 && Number(gr.output.trim()) > 0,
    gr.output.slice(0, 60),
  );
  // 21c 用「就算沒被擋、真的跑了也無害」的指令：舊版用 `ls; rm -rf /tmp`，
  //     其實會被執行，只是一般使用者刪不掉 /tmp 才「通過」
  let deniedMsg = "";
  try {
    await engine.runWorkspaceCommand("sudo -n true");
  } catch (e) {
    deniedMsg = (e as Error).message;
  }
  check("21c 手動指令：危險指令在執行前被拒", deniedMsg.length > 0, deniedMsg.slice(0, 80));
  // 21d AI 工具路徑的串接注入：只做比對、不執行任何指令
  check(
    "21d AI 工具：串接注入被拒（不執行）",
    isDeniedPattern("ls; rm -rf /tmp") && isDeniedPattern('python3 -c"print(1)"'),
  );

  // 22. 舊對話的模型提示：重開「上次由別的模型回答」的對話 → 提示＋一鍵切回（不自動切換）
  const OLD_MODEL = "nvidia/nemotron-3.5-bolt-e4b";
  const coderBefore = engine.seats.seats.coder?.model ?? "";
  const short = (id: string): string => id.split("/").pop() ?? id;
  const fixture = {
    version: 1,
    name: "e2e-old-model",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    chat: [
      { role: "user", content: "9.11 和 9.2 哪一個大", to: "coder" },
      { role: "coder", content: "9.11 大於 9.2。（舊模型的回答）", model: OLD_MODEL },
    ],
    messages: [
      { kind: "user", text: "9.11 和 9.2 哪一個大" },
      { kind: "coder", text: "9.11 大於 9.2。（舊模型的回答）", model: OLD_MODEL },
    ],
  };
  writeFileSync(resolve(e2eSessions, "e2e-old-model.json"), JSON.stringify(fixture, null, 2), "utf-8");
  const reopen = async (): Promise<void> => {
    engine.newSession();
    await engine.openSessionInWorkspace(ROOT, "e2e-old-model");
  };
  const hintShown = (): Promise<boolean> => js<boolean>("!!document.querySelector('.model-hint')");
  await engine.openSessionInWorkspace(ROOT, "e2e-old-model");
  check("22a 重開舊對話 → 出現模型提示", await until(hintShown));
  const hintText = await js<string>(
    "document.querySelector('.model-hint')?.innerText.replace(/\\s+/g, ' ') || ''",
  );
  check(
    "22b 提示寫出先前與現在的模型",
    hintText.includes(short(OLD_MODEL)) && hintText.includes(short(coderBefore)),
    hintText,
  );
  check(
    "22c 重開時不自動切換（Coder 仍是現在的模型）",
    engine.seats.seats.coder?.model === coderBefore,
    engine.seats.seats.coder?.model ?? "",
  );
  const bubbleModel = await js<string>(
    "document.querySelector('.bubble.kind-coder .bubble-model')?.textContent || ''",
  );
  check("22d 舊回覆標示當時的模型", bubbleModel === short(OLD_MODEL), bubbleModel);
  await js<void>("document.querySelector('.model-hint-switch')?.click()");
  check(
    "22e 按「切回」→ Coder 切成先前的模型、提示消失",
    await until(async () => engine.seats.seats.coder?.model === OLD_MODEL && !(await hintShown())),
    engine.seats.seats.coder?.model ?? "",
  );
  check(
    "22f 切回後模型一致 → 舊回覆不再標示",
    !(await js<boolean>("!!document.querySelector('.bubble-model')")),
  );
  await js<void>(`window.khuimeng.input('/model coder ${coderBefore}')`);
  check(
    "22g 同一個對話裡自己切換模型 → 不囉嗦",
    (await until(async () => engine.seats.seats.coder?.model === coderBefore)) && !(await hintShown()),
  );
  check(
    "22h 回覆模型≠現在 → 標籤重新出現",
    await until(() =>
      js<boolean>(`document.querySelector('.bubble-model')?.textContent === ${JSON.stringify(short(OLD_MODEL))}`),
    ),
  );
  await reopen();
  check("22i 再次重開 → 提示再次出現", await until(hintShown));
  await js<void>("document.querySelector('.model-hint .icon-btn')?.click()");
  check("22j 關閉提示 → 消失", await until(async () => !(await hintShown())));
  await reopen();
  await new Promise((r) => setTimeout(r, 600));
  check("22k 關閉後，同一輪再開同一個對話 → 維持關閉（不囉嗦）", !(await hintShown()));
  const OTHER_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
  await js<void>(`window.khuimeng.input('/model coder ${OTHER_MODEL}')`);
  check("22l Coder 換成另一個模型 → 提示重新出現", await until(hintShown));
  const bubblesBefore = await js<number>("document.querySelectorAll('.bubble.kind-coder').length");
  await js<void>("window.khuimeng.input('e2e 再問一次')");
  check(
    "22m 用現在的模型回了一句 → 提示消失",
    await until(
      async () =>
        (await js<number>("document.querySelectorAll('.bubble.kind-coder').length")) > bubblesBefore &&
        !(await hintShown()),
    ),
  );
  await js<void>(`window.khuimeng.input('/model coder ${coderBefore}')`);
  check(
    "22n 還原 Coder 模型",
    await until(async () => engine.seats.seats.coder?.model === coderBefore),
    engine.seats.seats.coder?.model ?? "",
  );

  // 23. 啟動時讀取 configs/providers.json（打包版沒有 .env，API key 只存在這個檔）
  //     回歸：曾經從不讀取——啟動後第一次送出「供應商不可用」，
  //     之後在設定面板存任一家，會用空白設定把其他家的 key 整檔覆蓋掉
  const provRoot = "/tmp/khuimeng-e2e-provroot";
  rmSync(provRoot, { recursive: true, force: true });
  mkdirSync(resolve(provRoot, "configs"), { recursive: true });
  copyFileSync(resolve(ROOT, "configs/seats.yaml"), resolve(provRoot, "configs/seats.yaml"));
  const provFile = resolve(provRoot, "configs/providers.json");
  writeFileSync(
    provFile,
    JSON.stringify({ nvidia: { apiKey: "e2e-fake-nvidia", models: ["e2e/model"] } }, null, 2),
    "utf-8",
  );
  const provEngine = new EngineHost({ root: provRoot, mock: false, onExit: () => {} });
  check(
    "23a 啟動即讀到設定面板存的 key",
    provEngine.getProviderSettings().providers.nvidia?.apiKey === "e2e-fake-nvidia",
  );
  provEngine.saveProviderSettings("openai", { apiKey: "e2e-fake-openai" });
  const saved = JSON.parse(readFileSync(provFile, "utf-8")) as Record<string, { apiKey?: string }>;
  check(
    "23b 存另一家時不會覆蓋掉已存的 key",
    saved.nvidia?.apiKey === "e2e-fake-nvidia" && saved.openai?.apiKey === "e2e-fake-openai",
    Object.keys(saved).join(","),
  );
  check("23c 沒有加密器時標示為明文保存", provEngine.getProviderSettings().keyStorage === "plaintext");

  // 23d–23h. API key 加密保存（v0.2.3）：用假的加密器，不碰真的鑰匙圈
  const fakeCipher = (failDecrypt = false): KeyCipher => ({
    available: () => true,
    encrypt: (p) => `enc:${Buffer.from(p).toString("base64")}`,
    decrypt: (e) => {
      if (failDecrypt || !e.startsWith("enc:")) throw new Error("denied");
      return Buffer.from(e.slice(4), "base64").toString();
    },
  });
  writeFileSync(
    provFile,
    JSON.stringify({ nvidia: { apiKey: "e2e-fake-nvidia", models: ["e2e/model"] } }, null, 2),
    "utf-8",
  );
  const encEngine = new EngineHost({ root: provRoot, mock: false, onExit: () => {}, keyCipher: fakeCipher() });
  const migrated = readFileSync(provFile, "utf-8");
  check(
    "23d 舊版明文 key 啟動時自動改存密文，檔案裡不留明文",
    !migrated.includes("e2e-fake-nvidia") && migrated.includes("apiKeyEnc") &&
      encEngine.getProviderSettings().providers.nvidia?.apiKey === "e2e-fake-nvidia" &&
      encEngine.getProviderSettings().keyStorage === "keychain",
  );
  check("23e providers.json 權限為 0600", (statSync(provFile).mode & 0o777) === 0o600, (statSync(provFile).mode & 0o777).toString(8));
  encEngine.saveProviderSettings("openai", { apiKey: "e2e-fake-openai" });
  const afterSave = JSON.parse(readFileSync(provFile, "utf-8")) as Record<string, { apiKey?: string; apiKeyEnc?: string }>;
  check(
    "23f 加密模式下存另一家，不會動到已存的 key",
    Boolean(afterSave.nvidia?.apiKeyEnc) && Boolean(afterSave.openai?.apiKeyEnc) &&
      !JSON.stringify(afterSave).includes("e2e-fake"),
  );
  const denyEngine = new EngineHost({ root: provRoot, mock: false, onExit: () => {}, keyCipher: fakeCipher(true) });
  const denied = denyEngine.getProviderSettings();
  check(
    "23g 鑰匙圈拒絕時標記讀不到，不會清掉密文",
    denied.unreadableKeys.includes("nvidia") && !denied.providers.nvidia?.apiKey &&
      readFileSync(provFile, "utf-8").includes(afterSave.nvidia?.apiKeyEnc ?? "missing"),
    denied.unreadableKeys.join(","),
  );
  denyEngine.saveProviderSettings("nvidia", { apiKey: "", baseUrl: "", models: ["e2e/other"] });
  const kept = JSON.parse(readFileSync(provFile, "utf-8")) as Record<string, { apiKeyEnc?: string; models?: string[] }>;
  check(
    "23h 讀不到 key 時只改模型，舊密文仍保留",
    kept.nvidia?.apiKeyEnc === afterSave.nvidia?.apiKeyEnc && kept.nvidia?.models?.[0] === "e2e/other",
  );
  rmSync(provRoot, { recursive: true, force: true });

  console.log(failures === 0 ? "E2E_PASS" : `E2E_FAILED (${failures} failures)`);
  app.quit();
  setTimeout(() => process.exit(failures === 0 ? 0 : 1), 800);
}

// main() 任何一步 throw 都要收尾退出（否則 electron 掛著不退）
main().catch((e) => {
  console.error("E2E_CRASH", e);
  app.quit();
  setTimeout(() => process.exit(1), 800);
});
