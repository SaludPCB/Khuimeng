/**
 * npm start 的啟動步驟（建置已由 package.json 的 build 先跑過）：
 *   macOS → 開啟 release/Khuimeng Harness.app；還沒打包就先包一次。
 *           直接 `electron .` 的本體是 Electron.app，選單列／Dock 只會顯示「Electron」
 *           （app.setName 改不到這裡）——正式名稱一定得從 .app 啟動。
 *   其他平台 → 退回 electron .。
 * 這個 repo 的開發模式 Electron 已經在跑時，單一實例鎖只會把舊視窗帶到前面
 * （看起來還是 Electron）——明講並以非零結束，不默默成功。
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const bundle = `${appRoot}release/Khuimeng Harness.app`;
const devElectron = `${appRoot}node_modules/electron/dist/Electron.app/Contents/MacOS/Electron`;

function run(cmd, args) {
  return spawnSync(cmd, args, { cwd: appRoot, stdio: "inherit" }).status ?? 1;
}

if (process.platform !== "darwin") process.exit(run("npx", ["electron", "."]));

if (!existsSync(bundle) && run("bash", ["scripts/bundle-macos.sh"]) !== 0) {
  console.error("\n打包失敗——改用 electron . 啟動（選單列會顯示 Electron）");
}

if (existsSync(bundle)) {
  const running = spawnSync("pgrep", ["-f", devElectron]).stdout?.toString().trim() ?? "";
  if (running) {
    const pids = running.split("\n").join(" ");
    console.error(`\n注意：這個專案的開發模式 Electron 已在執行（PID ${pids}）。`);
    console.error("單一實例鎖會讓正式版只把舊視窗帶到前面——選單列仍是 Electron。");
    console.error(`先關掉它再啟動：kill ${pids}`);
    process.exit(1);
  }
  process.exit(run("open", [bundle]));
}

process.exit(run("npx", ["electron", "."]));
