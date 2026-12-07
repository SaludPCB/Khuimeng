#!/usr/bin/env bash
# 產生 Khuimeng Harness 的 lo-fi 風 icon：
#   A. 深夜霧光（冷）：深藍黑顆粒底＋三顆霧光球繞軌道＋輕掃描線
#   B. 夕陽 Lo-Fi（暖）：橘紫漸層＋雜訊＋軌道剪影
#   C. 復古 CRT：像素化「三」＋青綠螢光＋掃描線
# 產出 release/icons/{a,b,c}.png（1024px），由 bundle-macos.sh 選一個轉 icns。
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="release/icons"
mkdir -p "$OUT"

SVG_A='
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
  <defs>
    <radialGradient id="bg" cx="35%" cy="30%">
      <stop offset="0%" stop-color="#232838"/>
      <stop offset="55%" stop-color="#171a26"/>
      <stop offset="100%" stop-color="#0d0f16"/>
    </radialGradient>
    <radialGradient id="glow1" cx="50%" cy="50%">
      <stop offset="0%" stop-color="#9d8cff" stop-opacity=".9"/>
      <stop offset="100%" stop-color="#9d8cff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow2" cx="50%" cy="50%">
      <stop offset="0%" stop-color="#7ab4ff" stop-opacity=".9"/>
      <stop offset="100%" stop-color="#7ab4ff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow3" cx="50%" cy="50%">
      <stop offset="0%" stop-color="#ffb757" stop-opacity=".9"/>
      <stop offset="100%" stop-color="#ffb757" stop-opacity="0"/>
    </radialGradient>
    <filter id="grain">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.06 0"/>
      <feComposite operator="over" in2="SourceGraphic"/>
    </filter>
    <filter id="vignette">
      <feGaussianBlur stdDeviation="8"/>
    </filter>
  </defs>
  <rect x="0" y="0" width="1024" height="1024" rx="224" fill="url(#bg)"/>
  <g filter="url(#grain)">
    <circle cx="512" cy="540" r="290" fill="none" stroke="#8a93b8" stroke-opacity="0.55" stroke-width="7" stroke-dasharray="6 18"/>
    <circle cx="512" cy="540" r="196" fill="none" stroke="#8a93b8" stroke-opacity="0.32" stroke-width="5" stroke-dasharray="4 14"/>
    <circle cx="816" cy="330" r="150" fill="url(#glow1)"/>
    <circle cx="816" cy="330" r="64" fill="#b3a4ff"/>
    <circle cx="816" cy="330" r="58" fill="#cfc6ff"/>
    <circle cx="222" cy="640" r="130" fill="url(#glow2)"/>
    <circle cx="222" cy="640" r="54" fill="#7ab4ff"/>
    <circle cx="222" cy="640" r="48" fill="#a9d0ff"/>
    <circle cx="512" cy="872" r="120" fill="url(#glow3)"/>
    <circle cx="512" cy="872" r="46" fill="#ffb757"/>
    <circle cx="512" cy="872" r="40" fill="#ffd6a0"/>
    <g stroke="#3a4158" stroke-opacity="0.9" stroke-width="6">
      <line x1="256" y1="700" x2="380" y2="660"/>
      <line x1="560" y1="820" x2="680" y2="770"/>
    </g>
    <g fill="#e8ecff" opacity="0.8">
      <circle cx="180" cy="220" r="4"/><circle cx="260" cy="160" r="3"/><circle cx="700" cy="150" r="4"/>
      <circle cx="840" cy="620" r="3"/><circle cx="300" cy="920" r="3"/><circle cx="900" cy="860" r="4"/>
    </g>
    <g opacity="0.12">
      <rect x="0" y="0" width="1024" height="3" fill="#ffffff"/>
      <rect x="0" y="6" width="1024" height="3" fill="#ffffff"/>
      <rect x="0" y="12" width="1024" height="3" fill="#ffffff"/>
    </g>
  </g>
</svg>'

SVG_B='
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
  <defs>
    <linearGradient id="sunset" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#2a2140"/>
      <stop offset="45%" stop-color="#7a3d6b"/>
      <stop offset="72%" stop-color="#e0705a"/>
      <stop offset="100%" stop-color="#f2b263"/>
    </linearGradient>
    <radialGradient id="sun" cx="50%" cy="50%">
      <stop offset="0%" stop-color="#ffe3a3"/>
      <stop offset="70%" stop-color="#ffab5e"/>
      <stop offset="100%" stop-color="#ffab5e" stop-opacity="0"/>
    </radialGradient>
    <filter id="noiseB">
      <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.09 0"/>
      <feComposite operator="over" in2="SourceGraphic"/>
    </filter>
  </defs>
  <rect width="1024" height="1024" rx="224" fill="url(#sunset)"/>
  <g filter="url(#noiseB)">
    <circle cx="512" cy="600" r="230" fill="url(#sun)"/>
    <circle cx="512" cy="600" r="118" fill="#ffdf9e"/>
    <rect x="0" y="712" width="1024" height="14" fill="#3a2440" opacity="0.85"/>
    <rect x="120" y="744" width="1024" height="14" fill="#3a2440" opacity="0.7"/>
    <rect x="0" y="778" width="1024" height="14" fill="#3a2440" opacity="0.55"/>
    <ellipse cx="512" cy="880" rx="420" ry="26" fill="#2a1a34" opacity="0.85"/>
    <circle cx="512" cy="600" r="330" fill="none" stroke="#ffd9a3" stroke-opacity="0.5" stroke-width="6" stroke-dasharray="5 16"/>
    <circle cx="758" cy="368" r="40" fill="#ffe9c4"/>
    <circle cx="242" cy="440" r="30" fill="#ffce9e"/>
    <g fill="#ffe3b3" opacity="0.9">
      <circle cx="150" cy="180" r="4"/><circle cx="880" cy="220" r="3"/><circle cx="760" cy="120" r="3"/><circle cx="330" cy="130" r="4"/>
    </g>
    <g opacity="0.1">
      <rect x="0" y="0" width="1024" height="3" fill="#ffffff"/>
      <rect x="0" y="8" width="1024" height="3" fill="#ffffff"/>
    </g>
  </g>
</svg>'

SVG_C='
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
  <defs>
    <radialGradient id="crt" cx="50%" cy="45%">
      <stop offset="0%" stop-color="#0f2b30"/>
      <stop offset="100%" stop-color="#081012"/>
    </radialGradient>
    <filter id="phos">
      <feGaussianBlur stdDeviation="10" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <clipPath id="crtclip"><rect x="0" y="0" width="1024" height="1024" rx="224"/></clipPath>
    <filter id="noiseC">
      <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0 0 0 0 0.4  0 0 0 0 1  0 0 0 0 0.9  0 0 0 0.08 0"/>
      <feComposite operator="over" in2="SourceGraphic"/>
    </filter>
  </defs>
  <rect width="1024" height="1024" rx="224" fill="url(#crt)"/>
  <g filter="url(#noiseC)">
    <g filter="url(#phos)" fill="none" stroke="#5ef2c8" stroke-width="58" stroke-linecap="round">
      <path d="M 250 330 H 774"/>
      <path d="M 250 512 H 774"/>
      <path d="M 250 694 H 774"/>
    </g>
    
    <g clip-path="url(#crtclip)" stroke="#0a1618" stroke-width="5" opacity="0.9">
      <line x1="0" y1="120" x2="1024" y2="120"/><line x1="0" y1="160" x2="1024" y2="160"/>
      <line x1="0" y1="200" x2="1024" y2="200"/><line x1="0" y1="240" x2="1024" y2="240"/>
      <line x1="0" y1="560" x2="1024" y2="560"/><line x1="0" y1="600" x2="1024" y2="600"/>
      <line x1="0" y1="640" x2="1024" y2="640"/><line x1="0" y1="680" x2="1024" y2="680"/>
      <line x1="0" y1="880" x2="1024" y2="880"/><line x1="0" y1="920" x2="1024" y2="920"/>
    </g>
  </g>
</svg>'

render() { # render <name> <svg>
  printf '%s' "$2" | sed 's/^ *//' > "/tmp/icon-$1.svg"
  # 用 Chromium（Electron 本身）或 rsvg 把 SVG 轉 PNG——優先 rsvg-convert，退回 qlmanage
  if command -v rsvg-convert >/dev/null 2>&1; then
    rsvg-convert -w 1024 -h 1024 "/tmp/icon-$1.svg" -o "$OUT/$1.png"
  else
    osascript -e "use framework \"AppKit\"
use scripting additions
set svg to current application's NSString's stringWithContentsOfFile:\"/tmp/icon-$1.svg\" encoding:(current application's NSUTF8StringEncoding) |error|:(missing value)
" >/dev/null 2>&1 || true
    # rsvg 沒有就用 Electron headless 渲染（app 自己的依賴就夠）
    node - <<'NODE'
const { chromium } = (() => { try { return require("playwright"); } catch { return {}; } })();
NODE
    true
  fi
}

render a "$SVG_A" || true
render b "$SVG_B" || true
render c "$SVG_C" || true

# rsvg 不可用時：用 Electron 渲染（本 repo 一定有）
if [ ! -s "$OUT/a.png" ]; then
  echo "rsvg-convert 不可用，改用 Electron 渲染…"
  cat > /tmp/icon-render.mjs <<'NODE'
import { chromium } from "playwright";
const fs = await import("node:fs");
for (const name of ["a", "b", "c"]) {
  const svg = fs.readFileSync(`/tmp/icon-${name}.svg`, "utf8");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  await page.setContent(`<body style="margin:0">${svg}</body>`);
  await page.screenshot({ path: `release/icons/${name}.png`, clip: { x: 0, y: 0, width: 1024, height: 1024 } });
  await browser.close();
  console.log(`rendered release/icons/${name}.png`);
}
NODE
  # playwright 若不存在，用 electron + webContents 截圖
  if [ -d node_modules/playwright ] || [ -d node_modules/@playwright ]; then
    (cd app && node /tmp/icon-render.mjs)
  else
    cat > /tmp/icon-render-elec.cjs <<'NODE'
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
// 輸出目錄由外層帶入（不寫死絕對路徑）
const outDir = process.env.ICONS_OUT;
app.whenReady().then(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  for (const name of ["a", "b", "c"]) {
    const svg = fs.readFileSync(`/tmp/icon-${name}.svg`, "utf8");
    const win = new BrowserWindow({ show: false, width: 1024, height: 1024, webPreferences: { offscreen: true } });
    await win.loadURL("data:text/html,<body style='margin:0'>" + encodeURIComponent(svg) + "</body>");
    await new Promise((r) => setTimeout(r, 300));
    const img = await win.webContents.capturePage();
    fs.writeFileSync(`${outDir}/${name}.png`, img.toPNG());
    win.destroy();
    console.log(`rendered ${name}.png`);
  }
  app.quit();
});
NODE
    ICONS_OUT="$PWD/$OUT" npx electron /tmp/icon-render-elec.cjs
  fi
fi

ls -la "$OUT"/*.png 2>/dev/null && echo "ICONS_OK" || echo "ICONS_FAILED"
