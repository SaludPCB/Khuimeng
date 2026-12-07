/**
 * Khuimeng Harness 桌面啟動器產生器（一條龍）：
 *   node scripts/make-launcher.mjs
 *
 * 為什麼不用「克隆 Electron.app」的做法：Electron 內建的 framework
 * （Electron Framework / Mantle / Squirrel…）在現代 macOS 上無法重簽，
 * 一改 Info.plist 簽章就壞 → Apple Silicon 直接拒絕啟動。
 *
 * 做法：建立一個「極小 .app bundle」——一支 clang 編的原生執行檔
 * （chdir → exec 專案內 Electron）＋ Info.plist ＋ 自製三體 icon（.icns）。
 * 內容單純，ad-hoc 重簽一定成功，雙擊即開。
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const electronBin = resolve(
  appRoot,
  "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
);
const target = resolve(process.env.HOME ?? ".", "Desktop/Khuimeng.app");
const iconTmp = resolve(appRoot, "dist/icon");

for (const [label, p] of [
  ["Electron 執行檔", electronBin],
  ["clang", "/usr/bin/clang"],
  ["sips", "/usr/bin/sips"],
  ["iconutil", "/usr/bin/iconutil"],
]) {
  if (!existsSync(p)) {
    console.error(`找不到 ${label}：${p}${label === "clang" ? "（xcode-select --install）" : ""}`);
    process.exit(1);
  }
}
if (!existsSync(resolve(appRoot, "dist/main/index.cjs"))) {
  console.error("找不到 dist/main/index.cjs——先跑 npm run build");
  process.exit(1);
}

// 1. 乾淨的 bundle 骨架
// 先關掉執行中的舊實例——bundle 重建時若 app 還開著，實例會因檔案被抽走而崩潰
// 注意：啟動器 execv 後進程路徑是 node_modules 裡的 Electron（不含 .app 名），pattern 要比對真實路徑
for (const pat of ["Khuimeng/app/node_modules/electron/dist", "Desktop/Khuimeng.app", "Desktop/三體動工.app"]) {
  try {
    execSync(`pkill -f "${pat}"`, { stdio: "ignore" });
  } catch {
    // 沒有執行中的實例
  }
}
execSync("sleep 1", { stdio: "ignore" });
rmSync(target, { recursive: true, force: true });
rmSync(iconTmp, { recursive: true, force: true });
mkdirSync(resolve(target, "Contents/MacOS"), { recursive: true });
mkdirSync(resolve(target, "Contents/Resources"), { recursive: true });
mkdirSync(resolve(iconTmp, "icon.iconset"), { recursive: true });

// 2. Info.plist（CFBundleIconFile 不可少——沒有它系統不讀 app.icns）
writeFileSync(
  resolve(target, "Contents/Info.plist"),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Khuimeng Harness</string>
  <key>CFBundleDisplayName</key><string>Khuimeng Harness</string>
  <key>CFBundleIdentifier</key><string>dev.khuimeng.harness</string>
  <key>CFBundleExecutable</key><string>khuimeng-launcher</string>
  <key>CFBundleIconFile</key><string>app.icns</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.2.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`,
);

// 3. icon：來源與 bundle-macos.sh 同一張（assets/icons/<variant>.png，預設 d）——launcher 的
//    app.icns、release bundle 的 khuimeng.icns、執行期的 dock-icon.png 才會是同一張圖。
//    來源圖不存在時，才退回底下內附的星空三體 SVG（夜空＋三顆柔光星球——無文字、極簡、柔和色）
const iconSource = resolve(appRoot, `assets/icons/${process.env.ICON_VARIANT ?? "d"}.png`);
const iconSvg = resolve(iconTmp, "icon.svg");
const iconSet = resolve(iconTmp, "icon.iconset");
const iconBase = existsSync(iconSource) ? iconSource : iconSvg;
const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="sky" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#1c2030"/>
      <stop offset="60%" stop-color="#181b28"/>
      <stop offset="100%" stop-color="#12141f"/>
    </linearGradient>
    <radialGradient id="glow1" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#d8c8e8"/>
      <stop offset="55%" stop-color="#b9a3d4"/>
      <stop offset="100%" stop-color="#b9a3d4" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow2" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#a8ccc4"/>
      <stop offset="55%" stop-color="#7fae9f"/>
      <stop offset="100%" stop-color="#7fae9f" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow3" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#f2ddc0"/>
      <stop offset="55%" stop-color="#e3bd8e"/>
      <stop offset="100%" stop-color="#e3bd8e" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="moon1" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#cdbbe2"/>
      <stop offset="100%" stop-color="#9d84c0"/>
    </linearGradient>
    <linearGradient id="moon2" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#9cc4bb"/>
      <stop offset="100%" stop-color="#6e9c8e"/>
    </linearGradient>
    <linearGradient id="moon3" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#efd3a3"/>
      <stop offset="100%" stop-color="#d4a96f"/>
    </linearGradient>
  </defs>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="url(#sky)"/>
  <g fill="#e8e4f0">
    <circle cx="180" cy="200" r="3.5" opacity="0.5"/>
    <circle cx="300" cy="130" r="2.5" opacity="0.35"/>
    <circle cx="840" cy="180" r="3" opacity="0.4"/>
    <circle cx="880" cy="420" r="2.5" opacity="0.3"/>
    <circle cx="150" cy="760" r="3" opacity="0.35"/>
    <circle cx="700" cy="880" r="2.5" opacity="0.3"/>
    <circle cx="420" cy="105" r="2" opacity="0.3"/>
    <circle cx="905" cy="700" r="2" opacity="0.35"/>
    <circle cx="120" cy="480" r="2" opacity="0.28"/>
  </g>
  <circle cx="330" cy="360" r="150" fill="url(#glow1)" opacity="0.55"/>
  <circle cx="330" cy="360" r="98" fill="url(#moon1)"/>
  <circle cx="672" cy="560" r="110" fill="url(#glow2)" opacity="0.5"/>
  <circle cx="672" cy="560" r="70" fill="url(#moon2)"/>
  <circle cx="480" cy="742" r="88" fill="url(#glow3)" opacity="0.5"/>
  <circle cx="480" cy="742" r="54" fill="url(#moon3)"/>
  <ellipse cx="512" cy="512" rx="330" ry="330" fill="none" stroke="#8a92b8" stroke-opacity="0.14" stroke-width="2.5" stroke-dasharray="3 9"/>
  </svg>`;
if (iconBase === iconSvg) writeFileSync(iconSvg, fallbackSvg);
for (const [name, size] of [
  ["icon_512x512@2x.png", 1024],
  ["icon_512x512.png", 512],
  ["icon_256x256@2x.png", 512],
  ["icon_256x256.png", 256],
  ["icon_128x128@2x.png", 256],
  ["icon_128x128.png", 128],
  ["icon_32x32@2x.png", 64],
  ["icon_32x32.png", 32],
  ["icon_16x16@2x.png", 32],
  ["icon_16x16.png", 16],
]) {
  execSync(`sips -s format png -z ${size} ${size} "${iconBase}" --out "${resolve(iconSet, name)}"`, {
    stdio: "ignore",
  });
}
execSync(
  `iconutil -c icns "${iconSet}" -o "${resolve(target, "Contents/Resources/app.icns")}"`,
  { stdio: "inherit" },
);

// 3.1 同一張圖再出一份 PNG — Electron 執行期用 app.dock.setIcon() 設到 Dock
//     （execv 啟動後 Dock tile 屬於 Electron.app，Info.plist 的 icns 吃不到）
const assetsDir = resolve(appRoot, "assets");
mkdirSync(assetsDir, { recursive: true });
execSync(
  `cp "${resolve(iconSet, "icon_512x512.png")}" "${resolve(assetsDir, "dock-icon.png")}"`,
  { stdio: "ignore" },
);

// 4. 原生啟動器：chdir 到 app 目錄 → exec 專案內 Electron
const launcherC = resolve(appRoot, "dist/launcher.c");
const launcherBin = resolve(target, "Contents/MacOS/khuimeng-launcher");
writeFileSync(
  launcherC,
  `// Khuimeng Harness 啟動器（make-launcher.mjs 產生）
#include <unistd.h>
#include <stdio.h>
#define APP_DIR ${JSON.stringify(appRoot)}
#define ELECTRON_BIN ${JSON.stringify(electronBin)}
int main(void) {
  if (chdir(APP_DIR) != 0) { perror("chdir"); return 1; }
  char *argv[] = { (char *)ELECTRON_BIN, ".", NULL };
  execv(ELECTRON_BIN, argv);
  perror("execv");
  return 1;
}
`,
);
execSync(`clang -O2 -o "${launcherBin}" "${launcherC}"`, { stdio: "inherit" });

// 5. ad-hoc 重簽（bundle 內容單純，必然成功）＋清隔離屬性
execSync(`codesign --force --sign - "${target}"`, { stdio: "inherit" });
try {
  execSync(`xattr -cr "${target}"`, { stdio: "ignore" });
} catch {
  // 沒有屬性可清也無妨
}
rmSync(iconTmp, { recursive: true, force: true });

console.log(`已建立桌面啟動器：${target}`);
console.log(`Icon 來源：${iconBase}（與 release bundle 同一張）`);