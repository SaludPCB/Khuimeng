import { app, BrowserWindow, Menu, safeStorage, shell, type MenuItemConstructorOptions } from "electron";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { basename, resolve } from "node:path";
import { getLang, setLang } from "../../src/i18n";
import { applyLoginShellPath } from "../../src/tools/login-path";
import { APP_VERSION, EngineHost } from "./engine";
import { registerEngineIpc } from "./ipc";
import type { KeyCipher } from "./key-vault";

// 從 Dock／Finder 開啟時 PATH 只有 /usr/bin:/bin:/usr/sbin:/sbin，Homebrew／nvm 的
// node、npm、npx、tsc 都找不到——在任何工具或終端機啟動前，先補上登入 shell 的 PATH
applyLoginShellPath();

// 裸 Electron 執行時 app 名稱預設是 "Electron"——先改名，
// 選單列／About 面板／Dock 都會顯示 Khuimeng Harness（正式 bundle 的 Info.plist 亦同）
app.setName("Khuimeng Harness");

/** 原生選單「說明 → 回報問題」：公開 repo 的 issues */
const ISSUES_URL = "https://github.com/SaludPCB/Khuimeng/issues";

/**
 * 原生選單列字串：跟著介面語言走。role 的預設 label 吃的是「系統語言」，不會跟著
 * app 內的語言切換，所以每個 item 的 label 都明寫（行為／快速鍵仍由 role 提供）。
 */
const MENU_STRINGS = {
  "zh-TW": {
    about: "關於 Khuimeng Harness",
    settings: "設定…",
    hide: "隱藏 Khuimeng Harness",
    hideOthers: "隱藏其他",
    unhide: "顯示全部",
    quit: "結束 Khuimeng Harness",
    file: "檔案",
    newSession: "新增 Session",
    close: "關閉視窗",
    edit: "編輯",
    undo: "還原",
    redo: "重做",
    cut: "剪下",
    copy: "拷貝",
    paste: "貼上",
    selectAll: "全選",
    view: "顯示方式",
    reload: "重新載入",
    devtools: "切換開發人員工具",
    actualSize: "實際大小",
    zoomIn: "放大",
    zoomOut: "縮小",
    fullscreen: "切換全螢幕",
    window: "視窗",
    minimize: "縮到最小",
    zoom: "縮放",
    front: "將此程式的視窗移至最前方",
    help: "說明",
    helpApp: "Khuimeng Harness 說明",
    reportIssue: "回報問題",
  },
  en: {
    about: "About Khuimeng Harness",
    settings: "Settings…",
    hide: "Hide Khuimeng Harness",
    hideOthers: "Hide Others",
    unhide: "Show All",
    quit: "Quit Khuimeng Harness",
    file: "File",
    newSession: "New Session",
    close: "Close Window",
    edit: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    selectAll: "Select All",
    view: "View",
    reload: "Reload",
    devtools: "Toggle Developer Tools",
    actualSize: "Actual Size",
    zoomIn: "Zoom In",
    zoomOut: "Zoom Out",
    fullscreen: "Toggle Full Screen",
    window: "Window",
    minimize: "Minimize",
    zoom: "Zoom",
    front: "Bring All to Front",
    help: "Help",
    helpApp: "Khuimeng Harness Help",
    reportIssue: "Report an Issue",
  },
} as const;

/** 版本號與狀態列一致（engine 的 APP_VERSION），不用 package.json 的套件版本 */
function appVersion(): string {
  return APP_VERSION;
}

// 引擎資源根：開發模式 dist/main/index.cjs 往上三層＝repo 根；
// 打包或搬移時可用 KHUIMENG_ROOT 覆寫（M3 打包時一併處理資源載入）。
function engineRoot(): string {
  // 打包版（bundle-macos.sh 產的 .app）：程式是複製進 Resources/app 的，內容不可寫
  // ——寫了會讓簽章失效，而且更新版本時會被覆蓋。設定／報告一律放 userData。
  if (app.isPackaged) return packagedDataRoot();
  const candidate = resolve(__dirname, "../../..");
  if (existsSync(resolve(candidate, "configs/seats.yaml"))) return candidate;
  return process.env.KHUIMENG_ROOT ?? process.cwd();
}

/** 打包版的可寫資料根：首次啟動把 bundle 內的 defaults/ 播種到 userData，
 *  之後 configs（模型席位、API key）、sessions、reports 都在那裡讀寫。
 *  已存在的檔案不覆蓋——升級新版不會把使用者的設定洗掉。 */
function packagedDataRoot(): string {
  const dataRoot = app.getPath("userData");
  const defaults = resolve(__dirname, "../../defaults");
  for (const name of ["configs", "agents", "skills"]) {
    seedDirIfMissing(resolve(defaults, name), resolve(dataRoot, name));
  }
  return dataRoot;
}

function seedDirIfMissing(from: string, to: string): void {
  if (!existsSync(from)) return;
  mkdirSync(to, { recursive: true });
  for (const ent of readdirSync(from, { withFileTypes: true })) {
    const src = resolve(from, ent.name);
    const dst = resolve(to, ent.name);
    if (existsSync(dst)) continue;
    if (ent.isDirectory()) seedDirIfMissing(src, dst);
    else if (ent.isFile()) copyFileSync(src, dst);
  }
}

const ROOT = engineRoot();
const MOCK = process.env.KHUIMENG_MOCK === "1";
// 桌面版預設繁中介面（之後可在設定面板擴充）
setLang("zh-TW");

let win: BrowserWindow | null = null;

function buildMenu(newSession: () => void): ReturnType<typeof Menu.buildFromTemplate> {
  const m = MENU_STRINGS[getLang()];
  return Menu.buildFromTemplate([
    {
      label: "Khuimeng Harness",
      submenu: [
        { role: "about", label: m.about },
        { type: "separator" },
        // macOS 慣例 ⌘, 設定——選單在 main process，推播 menu:settings 給 renderer 開 modal
        {
          label: m.settings,
          accelerator: "CmdOrCtrl+,",
          click: () => win?.webContents.send("menu:settings"),
        },
        { type: "separator" },
        { role: "hide", label: m.hide },
        { role: "hideOthers", label: m.hideOthers },
        { role: "unhide", label: m.unhide },
        { type: "separator" },
        { role: "quit", label: m.quit },
      ],
    },
    {
      label: m.file,
      submenu: [
        { label: m.newSession, accelerator: "CmdOrCtrl+N", click: newSession },
        { type: "separator" },
        { role: "close", label: m.close },
      ],
    },
    {
      label: m.edit,
      submenu: [
        { role: "undo", label: m.undo },
        { role: "redo", label: m.redo },
        { type: "separator" },
        { role: "cut", label: m.cut },
        { role: "copy", label: m.copy },
        { role: "paste", label: m.paste },
        { role: "selectAll", label: m.selectAll },
      ],
    },
    {
      label: m.view,
      submenu: [
        { role: "reload", label: m.reload },
        { role: "toggleDevTools", label: m.devtools },
        { type: "separator" },
        { role: "resetZoom", label: m.actualSize },
        { role: "zoomIn", label: m.zoomIn },
        { role: "zoomOut", label: m.zoomOut },
        { type: "separator" },
        { role: "togglefullscreen", label: m.fullscreen },
      ],
    },
    {
      label: m.window,
      submenu: [
        { role: "minimize", label: m.minimize },
        { role: "zoom", label: m.zoom },
        { role: "front", label: m.front },
      ],
    },
    {
      label: m.help,
      submenu: [
        // 同 header 的「?」按鈕：推播 menu:help 給 renderer 開說明 modal
        {
          label: m.helpApp,
          accelerator: "CmdOrCtrl+?",
          click: () => win?.webContents.send("menu:help"),
        },
        { label: m.reportIssue, click: () => void shell.openExternal(ISSUES_URL) },
      ],
    },
  ] satisfies MenuItemConstructorOptions[]);
}

// 單一實例：dev 啟動器與打包版共用 userData——兩個版本同時開會互搶 session/設定
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
}

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1020,
    minHeight: 640,
    backgroundColor: "#151517",
    title: "Khuimeng Harness — 報告管道工程台",
    autoHideMenuBar: true,
    // macOS：隱藏標題列保留紅黃綠燈——自訂 header 畫在 app 內（ZCode 式）
    // vibrancy＝dsh 同款側欄材質（半透明，隨桌布微透）
    ...(process.platform === "darwin"
      ? {
          titleBarStyle: "hiddenInset" as const,
          vibrancy: "sidebar" as const,
          visualEffectState: "active" as const,
        }
      : {}),
    webPreferences: {
      preload: resolve(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  // 桌面代理的安全紅線：不允許導航離開自家內容
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  if (process.env.VITE_DEV_SERVER_URL) {
    const url = process.env.VITE_DEV_SERVER_URL;
    // dev server 重啟/重優化時自動重試載入——不再黑窗（上限 20 次）
    let retries = 0;
    w.webContents.on("did-fail-load", (_e, _code, _desc, _url, isMain) => {
      if (!isMain || retries >= 20) return;
      retries += 1;
      setTimeout(() => void w.loadURL(url), 800);
    });
    void w.loadURL(url);
    if (process.env.KHUIMENG_DEVTOOLS === "1") {
      w.webContents.openDevTools({ mode: "detach" });
    }
  } else {
    void w.loadFile(resolve(__dirname, "../renderer/index.html"));
  }
  return w;
}

/**
 * API key 加密器：macOS 用鑰匙圈（safeStorage）。
 * Linux 若只有 basic_text（寫死的密碼，等於沒加密）就當作不可用，退回明文並在設定面板標示。
 */
function safeStorageCipher(): KeyCipher {
  return {
    available: () =>
      safeStorage.isEncryptionAvailable() &&
      !(process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text"),
    encrypt: (plain) => safeStorage.encryptString(plain).toString("base64"),
    decrypt: (enc) => safeStorage.decryptString(Buffer.from(enc, "base64")),
  };
}

app.whenReady().then(() => {
  // macOS：只有「裸 Electron」執行（開發模式 electron .／舊啟動器 execv）才需要在執行期
  // 指定 Dock icon——那時 Dock tile 屬於 Electron.app，Info.plist 的 icns 不會被採用。
  // 正式 bundle 的 Dock／About 都吃 Info.plist 的 khuimeng.icns；執行期再覆蓋，Dock 就會跟
  // About 對不上（iconPath 只在 Linux／Windows 生效，macOS 的 About 一律顯示 bundle icon）
  const icon = resolve(__dirname, "../../assets/dock-icon.png");
  const hasIcon = existsSync(icon);
  const bareElectron = basename(process.execPath) === "Electron";
  if (process.platform === "darwin" && bareElectron && hasIcon) {
    try {
      app.dock?.setIcon(icon);
    } catch {
      // 某些環境無 dock（CI/headless）——忽略
    }
  }
  // About 面板（app 選單 → About）：名稱／版本／圖示全部換成 Khuimeng
  app.setAboutPanelOptions({
    applicationName: "Khuimeng Harness",
    applicationVersion: appVersion(),
    version: appVersion(),
    copyright: "Khuimeng Harness",
    ...(hasIcon ? { iconPath: icon } : {}),
  });
  win = createWindow();

  const engine = new EngineHost({
    root: ROOT,
    mock: MOCK,
    onExit: () => app.quit(),
    keyCipher: safeStorageCipher(),
  });
  engine.attachWindow(win);

  // 原生選單列：字串跟著介面語言走（切換語言時由 ipc 的 onLangChanged 重建）。
  // ⌘N＝新 session（dsh 對齊）：覆蓋 Electron 預設選單的「New Window」
  const applyMenu = () => Menu.setApplicationMenu(buildMenu(() => engine.newSession()));
  applyMenu();
  registerEngineIpc(engine, { onLangChanged: applyMenu });

  win.on("closed", () => {
    engine.attachWindow(null);
    win = null;
  });
});

app.on("window-all-closed", () => app.quit());
