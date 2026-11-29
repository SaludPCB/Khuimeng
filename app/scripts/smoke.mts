// gen2 引擎無頭煙霧測試：mock 模式跑 對話 → /viewer → /task 全鏈
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { EngineHost } from "../main/engine";

const root = resolve(import.meta.dirname, "../..");
const engine = new EngineHost({ root, mock: true, onExit: () => {} });

await engine.handleInput("幫我寫一個 add(a, b) 函式"); // 跟 Coder 對話（mock 回覆）
await engine.handleInput("/viewer"); // 召喚 Viewer（mock 報告）
await engine.handleInput("/task mock煙霧測試"); // 全自動管道（mock 全鏈）

const kinds = engine.messages.map((m) => m.kind);
console.log("message kinds:", kinds.join(","));
console.log("chat turns:", engine.chat.length);
console.log("session:", engine.session.name);
console.log("--- 最後 4 則訊息 ---");
for (const m of engine.messages.slice(-4)) {
  console.log(
    `[${m.kind}] ${(m.text.length > 90 ? m.text.slice(0, 90) + "…" : m.text).replace(/\n/g, " ⏎ ")}`,
  );
}
const viewerFiles = readdirSync(resolve(root, "reports/pipeline"))
  .filter((f) => f.startsWith("viewer_") && f.endsWith("_tui.md"))
  .sort();
const r = engine.readReport(viewerFiles[viewerFiles.length - 1]);
console.log("readReport OK:", r.fm.role, r.fm.verdict, `it${r.fm.iteration}`);
console.log("SMOKE_PASS");
process.exit(0);
