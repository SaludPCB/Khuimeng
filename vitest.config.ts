import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // 測試斷言以繁中字串寫成——固定語系，避免隨系統 locale 飄移
    setupFiles: ["tests/setup.ts"],
    // 只掃 tests/：根目錄可能有指向外部（例如 iCloud）的符號連結，
    // 掃整個專案會卡在權限詢問或雲端下載
    include: ["tests/**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", ".khuimeng/**", "legacy/**", "app/release/**"],
  },
});
