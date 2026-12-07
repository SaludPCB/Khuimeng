import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from "electron";
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { setLang } from "../../src/i18n";
import { APP_VERSION, EngineHost } from "./engine";
import { registerEngineIpc } from "./ipc";

// 裸 Electron 執行時 app 名稱預設是 "Electron"——先改名，
// 選單列／About 面板／Dock 都會顯示 Khuimeng Harness（正式 bundle 的 Info.plist 亦同）
app.setName("Khuimeng Harness");

/** 版本號與狀態列一致（engine 的 APP_VERSION），不用 package.json 的套件版本 */
function appVersion(): string {
  return APP_VERSION;
}

// 引擎資源根：開發模式 dist/main/index.cjs 往上三層＝repo 根；
// 打包或搬移時可用 KHUIMENG_ROOT 覆寫（M3 打包時一併處理資源載入）。
function engineRoot(): string {
  const candidate = resolve(__dirname, "../../..");
  if (existsSync(resolve(candidate, "configs/seats.yaml"))) return candidate;
  return process.env.KHUIMENG_ROOT ?? process.cwd();
}

const ROOT = engineRoot();
const MOCK = process.env.KHUIMENG_MOCK === "1";
// 桌面版預設繁中介面（之後可在設定面板擴充）
setLang("zh-TW");

let win: BrowserWindow | null = null;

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
  });
  engine.attachWindow(win);
  registerEngineIpc(engine);

  // ⌘N＝新 session（dsh 對齊）：覆蓋 Electron 預設選單的「New Window」
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "Khuimeng Harness",
        submenu: [
          { role: "about" },
          { type: "separator" },
          // macOS 慣例 ⌘, 設定——選單在 main process，推播 menu:settings 給 renderer 開 modal
          {
            label: "設定",
            accelerator: "CmdOrCtrl+,",
            click: () => win?.webContents.send("menu:settings"),
          },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      {
        label: "File",
        submenu: [
          { label: "新 session", accelerator: "CmdOrCtrl+N", click: () => engine.newSession() },
          { type: "separator" },
          { role: "close" },
        ],
      },
      {
        label: "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "toggleDevTools" },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      },
      { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "front" }] },
    ] satisfies MenuItemConstructorOptions[]),
  );

  win.on("closed", () => {
    engine.attachWindow(null);
    win = null;
  });
});

app.on("window-all-closed", () => app.quit());
