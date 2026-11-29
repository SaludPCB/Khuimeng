/**
 * app 開發流程（單一腳本，免 concurrently）：
 *   1. esbuild watch 打包 main + preload（重建即重啟 Electron）
 *   2. vite dev server 跑 renderer（HMR）
 *   3. vite 就緒後啟動 electron（載入 dev server URL）
 *
 * mock 模式：`npm run dev -- --mock`（等價 KHUIMENG_MOCK=1）
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { createServer } from "vite";

const require = createRequire(import.meta.url);
const electronBin = require("electron"); // electron npm 套件在 node 端導出二進位路徑
const appRoot = fileURLToPath(new URL("..", import.meta.url));

const mockArg = process.argv.includes("--mock") || process.argv.includes("--mock=1");

let electronProc = null;
let viteServer = null;
let viteReady = false;
let shuttingDown = false;

function spawnElectron() {
  const proc = spawn(electronBin, ["."], {
    cwd: appRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      KHUIMENG_MOCK: mockArg ? "1" : process.env.KHUIMENG_MOCK ?? "",
      VITE_DEV_SERVER_URL: viteServer?.resolvedUrls?.local?.[0] ?? "",
    },
  });
  // exit 帶 signal（SIGTERM）＝我們重啟時自己 kill 的——不可連帶殺掉 vite；
  // 只有使用者關窗（code 0、無 signal）或 crash 才結束整組 dev 進程
  proc.on("exit", (code, signal) => {
    if (electronProc === proc) electronProc = null;
    if (!shuttingDown && signal === null) process.exit(code ?? 0);
  });
  electronProc = proc;
}

async function main() {
  const ctx = await esbuild.context({
    entryPoints: ["main/index.ts", "main/preload.ts"],
    outdir: "dist/main",
    outExtension: { ".js": ".cjs" },
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    external: ["electron"],
    sourcemap: true,
    logLevel: "warning",
    plugins: [
      {
        name: "restart-electron",
        setup(build) {
          build.onEnd(() => {
            if (!viteReady || shuttingDown) return;
            if (electronProc) {
              electronProc.kill();
              electronProc = null;
            }
            spawnElectron();
          });
        },
      },
    ],
  });
  await ctx.watch();

  viteServer = await createServer({ cwd: appRoot });
  await viteServer.listen();
  viteReady = true;
  console.log(
    `[app] vite: ${viteServer.resolvedUrls?.local?.[0]} · mock=${mockArg ? "on" : "off"}`,
  );

  spawnElectron();

  const cleanup = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    electronProc?.kill();
    void viteServer?.close();
    void ctx.dispose();
    process.exit(0);
  };
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
}

await main();
