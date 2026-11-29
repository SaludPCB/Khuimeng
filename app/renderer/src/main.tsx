import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
// KaTeX 數學排版樣式（Markdown.tsx 用它渲染 $...$ 與偵測到的數學式）
import "katex/dist/katex.min.css";
import "./styles.css";

// 黑窗終結者：任何未捕捉錯誤都顯示成畫面上的紅色橫幅（不再無聲黑屏）
function showErrorBanner(label: string, text: string): void {
  const el = document.createElement("pre");
  el.style.cssText =
    "position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;background:#3a0d12;" +
    "color:#f7768e;padding:10px 12px;border-radius:8px;font:12px/1.5 Menlo,monospace;" +
    "white-space:pre-wrap;word-break:break-word;max-height:40vh;overflow:auto;";
  el.textContent = `錯誤 — ${label}\n${text}`;
  document.body?.appendChild(el);
}
window.addEventListener("error", (e) => {
  showErrorBanner(
    "Renderer 錯誤",
    `${e.message}${e.filename ? `\n${e.filename}:${e.lineno}` : ""}`,
  );
});
window.addEventListener("unhandledrejection", (e) => {
  showErrorBanner("未處理的 Promise 拒絕", String(e.reason));
});

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
