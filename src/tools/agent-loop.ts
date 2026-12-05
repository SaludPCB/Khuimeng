import type { BaseAgent } from "../agent/base-agent";
import type { ChatMessage, ToolDefinition } from "../llm/types";
import type { ApprovalGate, ApprovalOp } from "./approval";
import type { FileTools } from "./file-tools";
import { isAllowedCommand, isDeniedPattern, runShell } from "./shell";
import { lunarFestivals } from "./calendar";
import { searchWorkspace } from "./search";
import { fetchUrl } from "./fetch-url";
import { webSearch } from "./web-search";
import { foreignIdentityClaims, replaceIdentityClaims } from "../agent/identity";
import { t } from "../i18n";

export { NATIVE_TOOLS } from "./tool-defs";

/**
 * 代理工具循環：LLM 以純文字工具協定呼叫檔案手，引擎執行→回饋→續跑，直到最終報告。
 * 協定（不依賴 function-calling，任何模型可用）：
 *   <<<TOOL write_file path=cube.html
 *   …完整檔案內容…
 *   TOOL>>>
 *   <<<TOOL read_file path=src/index.ts
 *   TOOL>>>
 *   <<<TOOL list_files path=.
 *   TOOL>>>
 */

export interface ToolCall {
  op: ApprovalOp;
  path: string;
  content: string;
  /** run_command 用：整行指令 */
  cmd: string;
  /** calendar 用：年份（省略＝今年） */
  year?: number;
  /** search 用：關鍵字／簡易 regex */
  pattern?: string;
  /** fetch_url 用：網址 */
  url?: string;
  /** web_search 用：查詢字串（可含空格） */
  query?: string;
}

export interface AgentLoopOptions {
  /** 第一棒 user 訊息（含工具規格說明） */
  initialUser: string;
  /** 既有對話歷史（聊天模式用：先前的輪次，最後一則＝本次問題時放 initialUser） */
  history?: { role: "user" | "assistant"; content: string }[];
  /** 檔案手（寫手或唯讀版由呼叫端組裝） */
  file: FileTools;
  gate: ApprovalGate;
  maxSteps?: number;
  /** 工具事件旁聽（log 用） */
  onTool?: (desc: string) => void;
  /** 中途取消（ESC） */
  signal?: AbortSignal;
  /** run_command 的執行目錄（沙箱）；未提供則 run 直接拒絕 */
  runCwd?: string;
  /** search 的根目錄（工作區／沙箱）；未提供則 search 直接拒絕 */
  searchRoot?: string;
  /** 工具結果回饋後要模型怎麼收尾（預設：輸出 frontmatter 報告；聊天模式改成自然語言） */
  finalInstruction?: string;
  /** native tool calling 的 schema；提供且 provider 支援時走結構化工具呼叫（否則文字協議） */
  nativeTools?: ToolDefinition[];
}

/** 解析回覆中的工具區塊（純函式）：run 的 cmd= 吃整行（可含空格） */
export function parseToolBlocks(reply: string): ToolCall[] {
  const calls: ToolCall[] = [];
  const re = /<<<TOOL (\w+)([^\n]*)\r?\n([\s\S]*?)\r?\n?TOOL>>>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(reply)) !== null) {
    // 協定關鍵字 run 對應內部 op run_command
    const op = (m[1] === "run" ? "run_command" : m[1]) as ApprovalOp;
    if (
      op !== "write_file" &&
      op !== "read_file" &&
      op !== "list_files" &&
      op !== "run_command" &&
      op !== "calendar" &&
      op !== "search" &&
      op !== "fetch_url" &&
      op !== "web_search"
    ) {
      continue;
    }
    const params = m[2] ?? "";
    const pathMatch = /(?:^|\s)path=([^\s]+)/.exec(params);
    const cmdMatch = /(?:^|\s)cmd=(.+)$/.exec(params.trim());
    const yearMatch = /(?:^|\s)year=(\d{4})/.exec(params);
    const patternMatch = /(?:^|\s)pattern=(.+?)(?=\s+\w+=|$)/.exec(params.trim());
    const urlMatch = /(?:^|\s)url=(\S+)/.exec(params);
    const queryMatch = /(?:^|\s)query=(.+)$/.exec(params.trim());
    calls.push({
      op,
      path: pathMatch?.[1] ?? ".",
      cmd: (cmdMatch?.[1] ?? "").trim(),
      content: (m[3] ?? "").trim(),
      year: yearMatch ? Number(yearMatch[1]) : undefined,
      pattern: patternMatch ? patternMatch[1]?.trim() : undefined,
      url: urlMatch?.[1],
      query: queryMatch?.[1]?.trim(),
    });
  }
  return calls;
}

function runTool(
  call: ToolCall,
  file: FileTools,
  gate: ApprovalGate,
  opts: { runCwd?: string; searchRoot?: string },
  onTool?: (desc: string) => void,
): Promise<string> {
  return (async () => {
    const detail =
      call.op === "run_command"
        ? `run ${call.cmd}`
        : call.op === "calendar"
          ? `calendar ${call.year ?? new Date().getFullYear()} 年（農曆節日換算）`
          : call.op === "search"
            ? `search ${call.pattern ?? ""}${call.path !== "." ? ` in ${call.path}` : ""}`
            : call.op === "fetch_url"
              ? `fetch ${call.url ?? ""}`
              : call.op === "web_search"
                ? `web_search ${call.query ?? ""}`
                : `${call.op} ${call.path}`;
    onTool?.(detail);
    if (call.op === "run_command" && isDeniedPattern(call.cmd)) {
      return "已拒絕（危險指令樣式：此類指令一律禁止，不進入詢問）";
    }
    const allowed = await gate.decide({ op: call.op, detail });
    if (!allowed) return `已拒絕（權限模式未允許 ${call.op}）`;
    try {
      switch (call.op) {
        case "write_file": {
          if (!call.path || call.path === ".") return "錯誤：write_file 需要 path";
          const r = file.write(call.path, `${call.content}\n`);
          return `ok：已寫入 ${r.path}（${r.bytes} bytes）`;
        }
        case "read_file":
          return file.read(call.path);
        case "list_files":
          return file.list(call.path || ".");
        case "run_command": {
          if (!call.cmd) return "錯誤：run 需要 cmd（如 <<<TOOL run cmd=npm test）";
          if (!opts.runCwd) return "錯誤：本回合未啟用指令執行（無沙箱目錄）";
          if (!isAllowedCommand(call.cmd)) {
            return `錯誤：指令不在白名單：${call.cmd}（白名單：npm test / npm run / npx vitest / node / tsc / git status|diff|log / ls / cat）`;
          }
          const r = await runShell(call.cmd, { cwd: opts.runCwd });
          return `[exit ${r.exitCode ?? "?"}${r.timedOut ? " · 逾時" : ""}]\n${r.output}`;
        }
        case "calendar":
          // 農曆/節日換算（lunar-javascript；ICU 的 Chinese calendar 有一日誤差）
          return lunarFestivals(call.year ?? new Date().getFullYear());
        case "search":
          if (!opts.searchRoot) return "錯誤：本回合未指定搜尋根目錄";
          return searchWorkspace(opts.searchRoot, call.pattern ?? "", call.path);
        case "fetch_url":
          if (!call.url) return "錯誤：fetch_url 需要 url（例如 <<<TOOL fetch_url url=https://…）";
          return await fetchUrl(call.url);
        case "web_search":
          return await webSearch(call.query ?? "");
      }
    } catch (e) {
      return `錯誤：${(e as Error).message}`;
    }
  })();
}

/**
 * 跑代理循環：回覆含工具區塊→執行→結果以 user 訊息回饋→再問；
 * 不含工具區塊＝最終答案（應為 --- frontmatter 報告），原樣返回。
 */
/** 判斷錯誤是否為「模型／端點不支援 tools」——用來 fallback 文字協議 */
function isToolsUnsupported(e: unknown): boolean {
  const msg = (e as Error)?.message ?? "";
  if (!/tool/i.test(msg)) return false;
  return /(400|404|422|unsupported|not support|invalid|unknown)/i.test(msg);
}

/** native tool calls → 內部 ToolCall（共用同一組執行器與權限門） */
function toolCallFromNative(name: string, rawArgs: string): ToolCall | null {
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(rawArgs || "{}") as Record<string, unknown>;
  } catch {
    return null;
  }
  const allowed: ApprovalOp[] = [
    "write_file",
    "read_file",
    "list_files",
    "run_command",
    "calendar",
    "search",
    "fetch_url",
    "web_search",
  ];
  if (!allowed.includes(name as ApprovalOp)) return null;
  return {
    op: name as ApprovalOp,
    path: typeof args.path === "string" ? args.path : ".",
    content: typeof args.content === "string" ? args.content : "",
    cmd: typeof args.cmd === "string" ? args.cmd : "",
  year: typeof args.year === "number" ? args.year : undefined,
  pattern: typeof args.pattern === "string" ? args.pattern : undefined,
  url: typeof args.url === "string" ? args.url : undefined,
  query: typeof args.query === "string" ? args.query : undefined,
};
}

/** native tool calling 迴圈：assistant.tool_calls ↔ tool 結果，直到模型不再呼叫工具 */
async function runNativeLoop(agent: BaseAgent, opts: AgentLoopOptions): Promise<string> {
  const maxSteps = opts.maxSteps ?? 24;
  const messages: ChatMessage[] = [
    ...(opts.history ?? []).map((m) => ({ role: m.role, content: m.content }) as ChatMessage),
    { role: "user", content: opts.initialUser },
  ];
  let used = 0;

  for (;;) {
    const res = await agent.speakNative(messages, opts.nativeTools ?? [], opts.signal);
    const calls = res.toolCalls ?? [];
    messages.push({
      role: "assistant",
      content: res.content ?? "",
      ...(calls.length > 0
        ? {
            tool_calls: calls.map((c) => ({
              id: c.id,
              type: "function" as const,
              function: { name: c.name, arguments: c.arguments },
            })),
          }
        : {}),
    });
    if (calls.length === 0) return res.content;

    for (const c of calls) {
      used += 1;
      if (used > maxSteps) {
        throw new Error(`工具呼叫超過上限 ${maxSteps}（防失控熔斷）`);
      }
      const call = toolCallFromNative(c.name, c.arguments);
      const result = call
        ? await runTool(call, opts.file, opts.gate, opts, opts.onTool)
        : `錯誤：未知工具或參數解析失敗（${c.name}）`;
      messages.push({ role: "tool", tool_call_id: c.id, content: result, name: c.name });
    }
    if (opts.finalInstruction) {
      messages.push({ role: "user", content: opts.finalInstruction });
    }
  }
}

export async function runAgentLoop(
  agent: BaseAgent,
  opts: AgentLoopOptions,
): Promise<string> {
  const reply = await runLoop(agent, opts);
  // 模型把自己的身分報成別家：明確更正後重跑一輪；仍出錯就直接換成正確身分
  // （沒有席位資訊的 agent 無從判斷誰是「別家」，不檢查）
  const seat = agent.seat;
  if (!seat) return reply;
  const vars = { model: seat.model, provider: seat.provider, role: agent.name };
  const claims = foreignIdentityClaims(reply, seat.model);
  if (claims.length === 0) return reply;
  const retry = await runLoop(agent, {
    ...opts,
    history: [
      ...(opts.history ?? []),
      { role: "user" as const, content: opts.initialUser },
      { role: "assistant" as const, content: reply },
    ],
    initialUser: t("identityCorrection", { ...vars, claims: claims.join("、") }),
  });
  return replaceIdentityClaims(retry, seat.model, t("identityFixed", vars));
}

async function runLoop(agent: BaseAgent, opts: AgentLoopOptions): Promise<string> {
  // 有 native schema 且 provider 支援 → 結構化工具呼叫；失敗（模型不支援）自動退回文字協議
  if (opts.nativeTools?.length && agent.supportsTools) {
    try {
      return await runNativeLoop(agent, opts);
    } catch (e) {
      if (!isToolsUnsupported(e)) throw e;
    }
  }
  return runTextLoop(agent, opts);
}

async function runTextLoop(agent: BaseAgent, opts: AgentLoopOptions): Promise<string> {
  const maxSteps = opts.maxSteps ?? 24;
  const transcript: { role: "user" | "assistant"; content: string }[] = [
    ...(opts.history ?? []),
    { role: "user", content: opts.initialUser },
  ];
  let used = 0;

  for (;;) {
    const reply = await agent.speak(transcript, opts.signal);
    const calls = parseToolBlocks(reply);
    if (calls.length === 0) return reply;
    transcript.push({ role: "assistant", content: reply });
    const results: string[] = [];
    for (const call of calls) {
      used += 1;
      if (used > maxSteps) {
        throw new Error(`工具呼叫超過上限 ${maxSteps}（防失控熔斷）`);
      }
      results.push(
        await runTool(call, opts.file, opts.gate, opts, opts.onTool),
      );
    }
    transcript.push({
      role: "user",
      content:
        `工具執行結果：\n${results.join("\n---\n")}\n\n` +
        (opts.finalInstruction ??
          `請依結果繼續（可再呼叫工具）。全部完成後，輸出最終報告：第 1 行必須是 ---（不得再有任何工具區塊）。`),
    });
  }
}
