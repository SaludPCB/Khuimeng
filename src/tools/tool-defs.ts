import type { ToolDefinition } from "../llm/types";

/**
 * native tool calling 的工具 schema（OpenAI 相容）。
 * 名稱與 agent-loop 的 ApprovalOp 一一對應——兩個入口（native／文字協議）共用同一組執行器與權限門。
 */
export const NATIVE_TOOLS: ToolDefinition[] = [
  {
    name: "read_file",
    description:
      "讀取工作區內的文字檔（單檔上限 256KB）。路徑相對於工作區；禁 .env 與 node_modules。",
    parameters: {
      type: "object",
      properties: { path: { type: "string", description: "相對路徑，例如 src/index.ts" } },
      required: ["path"],
    },
  },
  {
    name: "list_files",
    description: "列出工作區某個目錄的檔案與子目錄。",
    parameters: {
      type: "object",
      properties: { path: { type: "string", description: "相對路徑，預設 ." } },
    },
  },
  {
    name: "write_file",
    description:
      "在工作區寫入檔案（單檔上限 1MB；需要權限核准）。path 相對於工作區。",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "相對路徑" },
        content: { type: "string", description: "完整檔案內容" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "run_command",
    description:
      "執行白名單指令驗證（npm test / npm run / npx vitest / node <file> / tsc / git status|diff|log / ls / cat）。禁 ; | && $() 反引號與絕對路徑。",
    parameters: {
      type: "object",
      properties: { cmd: { type: "string", description: "完整指令，例如 npm test" } },
      required: ["cmd"],
    },
  },
  {
    name: "search",
    description:
      "在工作區全文搜尋（關鍵字或簡易 regex），回傳「檔:行: 內容」。找檔案／符號時先用它。",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "關鍵字或簡易 regex（不含空白）" },
        path: { type: "string", description: "搜尋子目錄，預設 ." },
      },
      required: ["pattern"],
    },
  },
  {
    name: "calendar",
    description: "農曆節日換算：回傳指定年份的農曆新年、除夕、中秋的西曆日期。",
    parameters: {
      type: "object",
      properties: { year: { type: "integer", description: "西元年，例如 2027；省略＝今年" } },
    },
  },
  {
    name: "fetch_url",
    description:
      "抓取公開網頁並轉成純文字（只允許 http/https；封鎖本機與內網；需要權限核准）。",
    parameters: {
      type: "object",
      properties: { url: { type: "string", description: "完整網址，例如 https://example.com" } },
      required: ["url"],
    },
  },
  {
    name: "web_search",
    description:
      "網頁搜尋：輸入查詢字串，回傳標題／摘要／網址清單。需要即時資訊（新聞、版本、價格、事件）時先用它，再視需要用 fetch_url 讀全文。",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "搜尋字串，例如 2027 春節連假" } },
      required: ["query"],
    },
  },
];
