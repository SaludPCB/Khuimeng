import * as esbuild from "esbuild";

/** main + preload 一次打包：引擎（上一層 src/）整包進 main.cjs，electron 外部化 */
await esbuild.build({
  entryPoints: ["main/index.ts", "main/preload.ts", "main/e2e.ts"],
  outdir: "dist/main",
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["electron", "node-pty"],
  sourcemap: true,
  logLevel: "info",
});
