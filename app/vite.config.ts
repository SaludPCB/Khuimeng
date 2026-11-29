import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));

// renderer 建置設定：root=renderer，產物輸出 dist/renderer（Electron 生產模式載入）
export default defineConfig({
  root: `${here}renderer`,
  // 生產模式以 file:// 載入，資源路徑必須相對
  base: "./",
  plugins: [react()],
  build: {
    outDir: `${here}dist/renderer`,
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
