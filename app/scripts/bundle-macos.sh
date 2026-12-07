#!/usr/bin/env bash
# 把 repo 內的 Electron 包成正式的 Khuimeng Harness.app（macOS）：
#   - 選單列 app 名稱、Dock／CMD-Tab、About 面板都顯示 Khuimeng Harness
#   - 自訂 icns（由 assets/dock-icon.png 產生）
#   - Resources/app 以 symlink 指回本 repo（開發版；要出貨再改成複製＋asar）
# 用法：bash scripts/bundle-macos.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ELECTRON_APP="$APP_DIR/node_modules/electron/dist/Electron.app"
NAME="Khuimeng Harness"
OUT_DIR="$APP_DIR/release"
OUT_APP="$OUT_DIR/$NAME.app"
VERSION="$(sed -n 's/.*APP_VERSION = "\([^"]*\)".*/\1/p' "$APP_DIR/main/engine.ts" | head -1)"
VERSION="${VERSION:-0.1.0}"

[ -d "$ELECTRON_APP" ] || { echo "缺少 $ELECTRON_APP（先 npm install）"; exit 1; }

rm -rf "$OUT_APP"
mkdir -p "$OUT_DIR"
cp -R "$ELECTRON_APP" "$OUT_APP"

# 主執行檔改名（Info.plist 的 CFBundleExecutable 同步改）
mv "$OUT_APP/Contents/MacOS/Electron" "$OUT_APP/Contents/MacOS/$NAME"

# icns：由 1024px PNG 產生 iconset
# 圖來源：app/assets/icons/*.png（a/b/c 是 make-icons.sh 產生的 lo-fi 變體；
# d 是三色腦三角，來源 d.svg）——全部已進版控
# 預設 d（三色腦）；可用 ICON_VARIANT=a|b|c 覆蓋
ICONS_DIR="$APP_DIR/assets/icons"
ICON_PNG="$ICONS_DIR/${ICON_VARIANT:-d}.png"
[ -s "$ICON_PNG" ] || ICON_PNG="$APP_DIR/assets/dock-icon.png"
ICONSET="$(mktemp -d)/khuimeng.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z "$s" "$s" "$ICON_PNG" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z "$((s * 2))" "$((s * 2))" "$ICON_PNG" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
# icns 檔名帶上來源圖的雜湊：圖一換，檔名就變。macOS 的圖示快取（IconServices）
# 是按檔名快取的，名字不變的話 Dock 會一直顯示舊快取，重建 bundle 也刷不掉。
ICON_NAME="khuimeng-$(shasum -a 256 "$ICON_PNG" | cut -c1-8).icns"
iconutil -c icns "$ICONSET" -o "$OUT_APP/Contents/Resources/$ICON_NAME"

# Info.plist：名稱／識別碼／版本／圖示
PLIST="$OUT_APP/Contents/Info.plist"
pb() { # pb <key> <value>：有就 Set，沒有就 Add
  /usr/libexec/PlistBuddy -c "Set :$1 $2" "$PLIST" 2>/dev/null \
    || /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$PLIST" >/dev/null
}
pb CFBundleName "$NAME"
pb CFBundleDisplayName "$NAME"
pb CFBundleExecutable "$NAME"
pb CFBundleIdentifier "dev.khuimeng.harness"
pb CFBundleIconFile "$ICON_NAME"
pb CFBundleShortVersionString "$VERSION"
pb CFBundleVersion "1"
pb NSHumanReadableCopyright "Khuimeng Harness"

# 指向本 repo 的 app（dev bundle）
rm -rf "$OUT_APP/Contents/Resources/app"
ln -s "$APP_DIR" "$OUT_APP/Contents/Resources/app"

# 修改後原簽章失效——ad-hoc 重簽（本機自用；正式出貨改用開發者憑證）
codesign --force --deep --sign - "$OUT_APP" >/dev/null 2>&1 || true

echo "Built: $OUT_APP"
