import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import type { ChatTurn, TuiContext, TuiMessage } from "./commands";

/** TUI session：對話（chat）與畫面訊息（messages）打包存 JSON，支援跨次續跑 */
export interface SessionData {
  version: 1;
  name: string;
  createdAt: string;
  updatedAt: string;
  chat: ChatTurn[];
  messages: TuiMessage[];
}

export interface SessionSummary {
  name: string;
  updatedAt: string;
  turns: number;
}

/** 合法名稱：1-32 字，中英文/數字/底線/連字號（防路徑跳脫） */
export function isValidSessionName(name: string): boolean {
  return /^[\w\u4e00-\u9fff][\w\u4e00-\u9fff-]{0,31}$/.test(name);
}

/** 自動命名：session-YYYYMMDD-HHMMSS */
export function newSessionName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `session-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

export function sessionFile(sessionsDir: string, name: string): string {
  return resolve(sessionsDir, `${name}.json`);
}

export function saveSession(ctx: TuiContext): void {
  mkdirSync(ctx.sessionsDir, { recursive: true });
  const file = sessionFile(ctx.sessionsDir, ctx.session.name);
  const now = new Date().toISOString();
  let createdAt = now;
  try {
    const prev = JSON.parse(readFileSync(file, "utf-8")) as SessionData;
    createdAt = prev.createdAt ?? now;
  } catch {
    // 首次存檔或舊檔壞——使用 now
  }
  const data: SessionData = {
    version: 1,
    name: ctx.session.name,
    createdAt,
    updatedAt: now,
    chat: ctx.chat,
    messages: ctx.messages,
  };
  writeFileSync(file, JSON.stringify(data, null, 2), "utf-8");
}

export function loadSession(sessionsDir: string, name: string): SessionData | null {
  try {
    const data = JSON.parse(
      readFileSync(sessionFile(sessionsDir, name), "utf-8"),
    ) as SessionData;
    if (!Array.isArray(data.chat) || !Array.isArray(data.messages)) return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * 這個 session 最後一次由 Coder 回覆時所用的席位模型。
 * 功能上線前的舊存檔沒有記錄 → undefined（無從得知，也就不提示）。
 */
export function lastCoderModel(chat: ChatTurn[]): string | undefined {
  for (let i = chat.length - 1; i >= 0; i--) {
    const turn = chat[i];
    if (turn?.role === "coder") return turn.model;
  }
  return undefined;
}

/**
 * 「這個對話先前使用別的模型」提示的狀態機（純函式）。
 *   remembered：重開既有 session 時記下的「當時的模型」
 *   lastModel：session 裡最後一則 Coder 回覆的模型
 *   coderModel：Coder 席位目前的模型
 * session 有新的 Coder 回覆（lastModel 追上 coderModel）就忘掉——重開舊對話才提示，
 * 使用者在同一個對話裡自己切換模型時不囉嗦。回傳新的 remembered 與要顯示的先前模型。
 */
export function modelHintState(input: {
  remembered: string | undefined;
  lastModel: string | undefined;
  coderModel: string | undefined;
}): { remembered: string | undefined; sessionModel?: string } {
  if (input.lastModel === undefined) return { remembered: undefined };
  if (input.remembered === undefined) return { remembered: undefined };
  if (input.lastModel === input.coderModel) return { remembered: undefined };
  return { remembered: input.remembered, sessionModel: input.remembered };
}

/** 暫態系統訊息的 tag——每次操作重新產生、或只是即時活動紀錄，不應留在歷史裡 */
const TRANSIENT_TAGS = new Set(["workspaceSwitched", "autoResumed", "toolStep"]);
/** 舊版存檔沒有 tag——用文字前綴相容過濾（中英兩語＋工具步驟） */
const TRANSIENT_PREFIXES = [
  "已切換工作區：",
  "Workspace switched:",
  "已自動續跑",
  "Auto-resumed",
  "🔧 ",
];

/**
 * 濾掉「暫態」系統訊息後再灌回畫面。
 * 這類訊息每次操作都會重新產生（切換工作區的「已切換工作區：…」、啟動時的「已自動續跑…」），
 * 若隨 session 存檔又原樣載回，會在歷史裡不斷累積重複——載入時統一剝掉。
 * 辨識方式：tag 標記（新存檔）＋舊版無 tag 的文字前綴（相容既有 session 檔）。
 */
export function stripTransientMessages(messages: TuiMessage[]): TuiMessage[] {
  return messages.filter((m) => {
    if (m.kind !== "system") return true;
    if (m.tag && TRANSIENT_TAGS.has(m.tag)) return false;
    return !TRANSIENT_PREFIXES.some((p) => m.text.startsWith(p));
  });
}

export function listSessions(sessionsDir: string): SessionSummary[] {
  let files: string[] = [];
  try {
    files = readdirSync(sessionsDir);
  } catch {
    return [];
  }
  const out: SessionSummary[] = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    try {
      const data = JSON.parse(
        readFileSync(resolve(sessionsDir, f), "utf-8"),
      ) as SessionData;
      out.push({
        name: data.name ?? f.replace(/\.json$/, ""),
        updatedAt: data.updatedAt ?? "",
        turns: Math.floor((data.chat?.length ?? 0) / 2),
      });
    } catch {
      // 壞檔略過
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function renameSessionFile(
  sessionsDir: string,
  from: string,
  to: string,
): void {
  const src = sessionFile(sessionsDir, from);
  if (existsSync(src)) renameSync(src, sessionFile(sessionsDir, to));
}
