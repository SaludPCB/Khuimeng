import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { stringify } from "yaml";
import { createProvider, type ProviderRegistry } from "../llm/factory";
import { patchSeatInYaml, type SeatConfig, type SeatsConfig } from "../agent/seat-loader";
import { parseRoleMarkdown } from "../agent/role-loader";
import { BaseAgent } from "../agent/base-agent";
import {
  normalizeReport,
  parseReport,
  ROLES,
  VERDICT_DOMAINS,
  ReportPipeline,
  type PipelineRole,
  type ReportFrontmatter,
} from "../pipeline/report-pipeline";
import { roleReports } from "../pipeline/watcher";
import { getLang, resolveRoleFile, t } from "../i18n";
import {
  createSandbox,
  isGitRepo,
  listSandboxes,
  mergeSandbox,
  pruneSandbox,
  rollback as sandboxRollback,
  sandboxDiff,
} from "../tools/sandbox";
import {
  ApprovalGate,
  type ApprovalMode,
  type ApprovalRequest,
  type AskFn,
} from "../tools/approval";
import { makeFileTools } from "../tools/file-tools";
import { NATIVE_TOOLS, runAgentLoop } from "../tools/agent-loop";
import { loadSkills, renderSkillsPrompt, skillsForRole } from "../agent/skills";
import { timeLine } from "../agent/time-context";
import {
  isValidSessionName,
  listSessions,
  loadSession,
  renameSessionFile,
  saveSession,
  stripTransientMessages,
} from "./sessions";

// ── 訊息模型 ──────────────────────────────────────────────────

export type MessageKind = "user" | "coder" | "viewer" | "tester" | "system" | "error" | "task";

export interface TuiMessage {
  kind: MessageKind;
  text: string;
  /** 附加摘要行（如 verdict／報告檔名） */
  meta?: string;
  /** 系統訊息的穩定標籤（如 workspaceSwitched）——載入歷史時據此濾掉暫態訊息 */
  tag?: string;
  /** 這則回覆由哪個席位模型產生（角色回覆才有；舊存檔沒有記錄） */
  model?: string;
}

export type SpeakerRole = "user" | "coder" | "viewer" | "tester";

export interface ChatTurn {
  role: SpeakerRole;
  content: string;
  /** 這句提問當時問誰（retry 重送用；舊 session 未存則視為 coder） */
  to?: PipelineRole;
  /** 這則回覆由哪個席位模型產生（只有角色回覆有；舊存檔沒有記錄） */
  model?: string;
}

function speakerLabel(role: SpeakerRole): string {
  if (role === "user") return t("digestBoss");
  return role.charAt(0).toUpperCase() + role.slice(1);
}

/** 以目標角色視角組 transcript：自己的舊發言=assistant，其他人帶名牌當輸入 */
export function buildTranscriptFor(
  chat: ChatTurn[],
  target: PipelineRole,
): { role: "user" | "assistant"; content: string }[] {
  return chat.map((turn) => {
    if (turn.role === target) {
      return { role: "assistant" as const, content: turn.content };
    }
    if (turn.role === "user") {
      return { role: "user" as const, content: turn.content };
    }
    return { role: "user" as const, content: `[${speakerLabel(turn.role)}] ${turn.content}` };
  });
}

// ── 指令解析（純函式） ────────────────────────────────────────

export type Command =
  | { type: "chat"; text: string }
  | { type: "ask"; role: string; text: string }
  | { type: "help" }
  | { type: "viewer" }
  | { type: "tester" }
  | { type: "task"; text: string }
  | { type: "model"; role: string; model: string }
  | { type: "provider"; role: string; provider: string; baseUrl?: string }
  | { type: "skills" }
  | { type: "sessions" }
  | { type: "resume"; name: string }
  | { type: "mode"; mode: string }
  | { type: "undo"; n?: number }
  | { type: "retry" }
  | { type: "worktree"; args: string[] }
  | { type: "rollback"; n?: number }
  | { type: "rename"; name: string }
  | { type: "seats" }
  | { type: "reports" }
  | { type: "clear" }
  | { type: "exit" }
  | { type: "unknown"; name: string };

export function parseCommand(input: string): Command {
  const text = input.trim();
  if (!text) return { type: "unknown", name: "" };
  if (!text.startsWith("/")) return { type: "chat", text };
  const [name, ...rest] = text.split(/\s+/);
  const arg = rest.join(" ");
  switch (name) {
    case "/ask": {
      const [role, ...msg] = rest;
      return { type: "ask", role: role ?? "", text: msg.join(" ") };
    }
    case "/help":
      return { type: "help" };
    case "/viewer":
      return { type: "viewer" };
    case "/tester":
      return { type: "tester" };
    case "/task":
      return { type: "task", text: arg };
    case "/model": {
      const [role, model] = rest;
      return { type: "model", role: role ?? "", model: model ?? "" };
    }
    case "/provider": {
      const [role, provider, ...base] = rest;
      return {
        type: "provider",
        role: role ?? "",
        provider: provider ?? "",
        baseUrl: base.join(" ") || undefined,
      };
    }
    case "/undo": {
      const n = Number(arg);
      return { type: "undo", n: arg && Number.isInteger(n) && n > 0 ? n : undefined };
    }
    case "/retry":
      return { type: "retry" };
    case "/mode":
      return { type: "mode", mode: arg };
    case "/worktree":
      return { type: "worktree", args: rest };
    case "/rollback": {
      const n = Number(arg);
      return { type: "rollback", n: arg && Number.isInteger(n) ? n : undefined };
    }
    case "/skills":
      return { type: "skills" };
    case "/sessions":
      return { type: "sessions" };
    case "/resume":
      return { type: "resume", name: arg };
    case "/rename":
      return { type: "rename", name: arg };
    case "/seats":
      return { type: "seats" };
    case "/reports":
      return { type: "reports" };
    case "/clear":
      return { type: "clear" };
    case "/exit":
    case "/quit":
      return { type: "exit" };
    default:
      return { type: "unknown", name: name ?? "" };
  }
}

export const HELP_TEXT: string = t("tuiHelp");

// ── 執行環境（TUI 注入） ──────────────────────────────────────

export interface TuiContext {
  mock: boolean;
  seats: SeatsConfig;
  registry?: ProviderRegistry;
  agentsDir: string;
  reportsDir: string;
  sessionsDir: string;
  /** 目前 session 名（自動存檔於 sessionsDir/<name>.json） */
  session: { name: string };
  repoRoot: string;
  /** 行動權限模式（所有工具呼叫的門；含一般聊天） */
  approvalMode: ApprovalMode;
  /** 當前工作區（聊天模式的工具根目錄；未提供時用 repoRoot） */
  workspace?: string;
  /** 互動詢問（App 注入；ask/semi 模式顯示 y/a/n 確認） */
  askApproval?: (detail: string) => Promise<"yes" | "always" | "no">;
  /** 本輪執行的取消控制器（App 注入；ESC 觸發 abort） */
  beginRun?: () => AbortSignal;
  endRun?: () => void;
  messages: TuiMessage[];
  /** 對話歷史（user/coder），供 Coder 上下文與 viewer/tester 審查來源 */
  chat: ChatTurn[];
  /** 觸發重繪 */
  emit(): void;
  /** 顯示忙碌狀態（角色名或 null） */
  busy(role: string | null): void;
  exit(): void;
}

function isAbort(e: unknown): boolean {
  return (e as { name?: string })?.name === "AbortError";
}

function say(
  ctx: TuiContext,
  kind: MessageKind,
  text: string,
  meta?: string,
  model?: string,
): void {
  ctx.messages.push({ kind, text, meta, ...(model ? { model } : {}) });
  ctx.emit();
}

// ── 代理建構（席位＋快取，/model 後失效） ──────────────────────

const agentCache = new Map<string, BaseAgent>();

function buildAgent(ctx: TuiContext, role: PipelineRole): BaseAgent | null {
  const seat = ctx.seats.seats[role] as SeatConfig | undefined;
  if (!seat) return null;
  const key = `${role}:${seat.provider}:${seat.model}:${seat.base_url ?? ""}`;
  const cached = agentCache.get(key);
  if (cached) return cached;
  const provider = seat.base_url
    ? createProvider(seat.provider, undefined, seat.base_url)
    : ctx.registry?.get(seat.provider);
  if (!provider) return null;
  const raw = readFileSync(resolveRoleFile(resolve(ctx.agentsDir, `${role}.md`)), "utf-8");
  const parsedRole = parseRoleMarkdown(raw, role);
  const skills = skillsForRole(loadSkills(resolve(ctx.repoRoot, "skills")), role);
  const agent = new BaseAgent({
    name: role,
    role: {
      ...parsedRole,
      systemPrompt: parsedRole.systemPrompt + renderSkillsPrompt(skills),
    },
    seat,
    provider,
  });
  agentCache.set(key, agent);
  return agent;
}

export function invalidateAgentCache(): void {
  agentCache.clear();
}

/**
 * 任何對話都是真 agent：聊天與召喚都走 agent-loop（工具＋權限門）。
 * 權限矩陣與管道一致：coder 可寫可跑、tester 可讀可跑禁寫、viewer 唯讀。
 * 根目錄＝當前工作區（ctx.workspace），write/run 一律經 approval 門。
 */
function chatTools(ctx: TuiContext, role: PipelineRole) {
  const cwd = resolve(ctx.workspace ?? ctx.repoRoot);
  const file = makeFileTools({ sandboxDir: cwd, repoRoot: cwd });
  const ask: AskFn | undefined = ctx.askApproval
    ? async (req: ApprovalRequest) => ctx.askApproval!(req.detail)
    : undefined;
  let gate: ApprovalGate;
  if (role === "coder") {
    gate = new ApprovalGate({ mode: ctx.approvalMode, ask });
  } else if (role === "tester") {
    // tester：禁寫、可跑（跑的門隨 approval）
    const filterAsk: AskFn = ask
      ? async (req) => (req.op === "write_file" ? "no" : ask(req))
      : async () => "no";
    gate = new ApprovalGate(
      ctx.approvalMode === "auto"
        ? { mode: "auto", ask: filterAsk }
        : { mode: "semi", ask: filterAsk },
    );
  } else {
    // viewer：唯讀審查——寫入/執行一律拒絕
    gate = new ApprovalGate({ mode: "semi", ask: async () => "no" });
  }
  return {
    file,
    gate,
    runCwd: role === "viewer" ? undefined : cwd,
    searchRoot: cwd,
    maxSteps: role === "viewer" ? 16 : 28,
  };
}

/** 工具步驟即時顯示（tag=transient：載入歷史時剝掉，不污染 session） */
function logToolStep(ctx: TuiContext, desc: string): void {
  ctx.messages.push({ kind: "system", text: `🔧 ${desc}`, tag: "toolStep" });
  ctx.emit();
}

/** 聊天收尾指令：自然語言回答，不要輸出報告 frontmatter */
const CHAT_FINAL_INSTRUCTION =
  "請依結果繼續（可再呼叫工具）。全部完成後，用自然語言直接回答使用者——不要輸出 --- frontmatter 報告格式。";

/** 角色名解析：全名或簡寫（cai/vai/tai，大小寫不拘）→ PipelineRole；非法回 null */
export function normalizeRole(input: string): PipelineRole | null {
  const v = input.trim().toLowerCase();
  if (v === "coder" || v === "cai") return "coder";
  if (v === "viewer" || v === "vai") return "viewer";
  if (v === "tester" || v === "tai") return "tester";
  return null;
}

/** 供應商對應的環境變數（/provider 提示用；local＝本地端點，不需 key） */
export const PROVIDER_ENV: Record<string, string> = {
  nvidia: "NVIDIA_API_KEY",
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  local: "",
};

// ── 報告徵求（單棒觸發：viewer／tester） ──────────────────────

function nextIteration(ctx: TuiContext, role: PipelineRole): number {
  return roleReports(ctx.reportsDir, role).length + 1;
}

function reportInstruction(role: PipelineRole, iteration: number): string {
  return t("reportInstruction", {
    role,
    iteration,
    domain: VERDICT_DOMAINS[role].join("/"),
  });
}

/** 對話上下文摘要（供 viewer/tester 當審查來源），截最後 12 輪 */
export function transcriptDigest(chat: ChatTurn[], keep = 12): string {
  const slice = chat.slice(-keep * 2);
  const sep = getLang() === "en" ? ": " : "：";
  return slice
    .map((turn) => `${speakerLabel(turn.role)}${sep}${turn.content}`)
    .join("\n\n");
}

function persistReport(
  ctx: TuiContext,
  role: PipelineRole,
  fm: ReportFrontmatter,
  body: string,
): string {
  mkdirSync(ctx.reportsDir, { recursive: true });
  const file = resolve(
    ctx.reportsDir,
    `${role}_${String(fm.iteration).padStart(2, "0")}_tui-chat_tui.md`,
  );
  // 標記產生此報告的 session，供 app 報告分頁按 session 篩選
  const fmOut: ReportFrontmatter = { ...fm, session: ctx.session.name };
  writeFileSync(file, `---\n${stringify(fmOut)}---\n\n${body}\n`, "utf-8");
  return file.split("/").pop() ?? file;
}

const MOCK_VIEWER_REPORT = `---
role: viewer
iteration: 1
depends_on: []
target_files: []
verdict: approve
---

# Viewer 審查報告（mock）

## 風險清單
1. mock 模式模擬審查：無阻塞風險。

## 判定
verdict: approve（模擬）。`;

const MOCK_TESTER_REPORT = `---
role: tester
iteration: 1
depends_on: []
target_files: []
verdict: pass
---

# Tester 驗收報告（mock）

## 實測記錄（模擬數字）
- mock 模式模擬驗收：3/3 通過（模擬）。

## 判定
verdict: pass（模擬）。`;

/** 顯示用的報告預覽（截尾 N 行） */
export function reportPreview(body: string, keep = 28): string {
  const lines = body.trim().split("\n");
  if (lines.length <= keep) return body.trim();
  return `${lines.slice(0, keep).join("\n")}\n…（後續 ${lines.length - keep} 行見報告檔）`;
}

async function summonRole(ctx: TuiContext, role: "viewer" | "tester"): Promise<void> {
  const digest = transcriptDigest(ctx.chat);
  if (!digest) {
    say(ctx, "error", t("noChatYet", { role }));
    return;
  }
  const iteration = nextIteration(ctx, role);
  ctx.busy(role);
  const signal = ctx.beginRun?.();
  try {
    let fm: ReportFrontmatter;
    let body: string;
    if (ctx.mock) {
      const md = role === "viewer" ? MOCK_VIEWER_REPORT : MOCK_TESTER_REPORT;
      ({ fm, body } = parseReport(md));
      fm = { ...fm, iteration };
    } else {
      const agent = buildAgent(ctx, role);
      if (!agent) {
        say(ctx, "error", t("seatUnavailable", { role }));
        return;
      }
      // 召喚也是 agent：viewer 唯讀、tester 可讀可跑（禁寫），工具呼叫全部走權限門
      const tools = chatTools(ctx, role);
      const raw = await runAgentLoop(agent, {
        initialUser: `以下是任務對話紀錄（審查對象＝Coder 的最新產出）：\n\n${digest}\n\n${reportInstruction(role, iteration)}\n\n${t("toolSpec")}`,
        file: tools.file,
        gate: tools.gate,
        runCwd: tools.runCwd,
        searchRoot: tools.searchRoot,
        maxSteps: tools.maxSteps,
        nativeTools: NATIVE_TOOLS,
        signal,
        onTool: (desc) => logToolStep(ctx, desc),
      });
      const md = normalizeReport(raw) ?? raw;
      ({ fm, body } = parseReport(md));
      if (fm.role !== role) {
        throw new Error(`回覆 role=${fm.role} 與預期 ${role} 不符`);
      }
    }
    const file = persistReport(ctx, role, fm, body);
    say(
      ctx,
      role,
      reportPreview(body),
      t("metaVerdict", { verdict: fm.verdict, n: fm.iteration, file }),
    );
  } catch (e) {
    say(ctx, "error", isAbort(e) ? t("aborted") : t("reportFail", { role, msg: (e as Error).message }));
  } finally {
    ctx.endRun?.();
    ctx.busy(null);
  }
}

// ── 對話（Coder） ─────────────────────────────────────────────

async function chatWithRole(ctx: TuiContext, role: PipelineRole, text: string): Promise<void> {
  ctx.chat.push({ role: "user", content: text, to: role });
  say(ctx, "user", text);
  ctx.busy(role);
  const signal = ctx.beginRun?.();
  try {
    let reply: string;
    // 這則回覆由哪個席位模型產生——記下來，舊對話才知道當時是誰說的
    let usedModel: string | undefined;
    if (ctx.mock) {
      reply = t("mockRoleReply", { role, text: text.slice(0, 60) });
    } else {
      const agent = buildAgent(ctx, role);
      if (!agent) {
        say(ctx, "error", t("seatUnavailable", { role }));
        return;
      }
      // 一句話也要是真 agent：歷史＋本次問題進 agent-loop，可用檔案/指令工具
      const transcript = buildTranscriptFor(ctx.chat, role);
      const last = transcript[transcript.length - 1];
      const tools = chatTools(ctx, role);
      reply = await runAgentLoop(agent, {
        history: transcript.slice(0, -1),
        // 時間同時塞進 user 訊息開頭——小模型對 user turn 的遵從度最高
        initialUser: `${timeLine()}\n\n${
          last?.role === "user" ? last.content : text
        }\n\n${t("toolSpec")}\n\n若不需要工具就直接回答；需要查證或動手時再用工具。`,
        file: tools.file,
        gate: tools.gate,
        runCwd: tools.runCwd,
        searchRoot: tools.searchRoot,
        maxSteps: tools.maxSteps,
        nativeTools: NATIVE_TOOLS,
        signal,
        onTool: (desc) => logToolStep(ctx, desc),
        finalInstruction: CHAT_FINAL_INSTRUCTION,
      });
      usedModel = agent.model;
    }
    ctx.chat.push({ role, content: reply, ...(usedModel ? { model: usedModel } : {}) });
    say(ctx, role, reply, undefined, usedModel);
  } catch (e) {
    say(ctx, "error", isAbort(e) ? t("aborted") : t("coderFail", { msg: (e as Error).message }));
  } finally {
    ctx.endRun?.();
    ctx.busy(null);
  }
}

// ── 全自動管道（/task） ────────────────────────────────────────

async function runTask(ctx: TuiContext, taskInput: string): Promise<void> {
  const sandbox = taskInput.includes("--sandbox");
  const task = taskInput.replace(/\s*--sandbox\s*/g, " ").trim();
  if (!task) {
    say(ctx, "error", t("taskUsage"));
    return;
  }
  ctx.busy("task");
  const signal = ctx.beginRun?.();
  say(ctx, "task", t("taskStart", { task }));
  try {
    const pipeline = new ReportPipeline({
      seats: ctx.seats,
      registry: ctx.registry,
      mock: ctx.mock,
      agentsDir: ctx.agentsDir,
      reportsDir: ctx.reportsDir,
      signature: "tui",
      sessionName: ctx.session.name,
      sandbox,
      repoRoot: ctx.repoRoot,
      approval: sandbox
        ? {
            mode: ctx.approvalMode,
            ask: ctx.askApproval
              ? async (req) => ctx.askApproval!(req.detail)
              : undefined,
          }
        : undefined,
      signal,
      log: (line) => say(ctx, "task", line),
    });
    const result = await pipeline.run(task);
    say(
      ctx,
      "system",
      result.status === "delivered" ? t("taskDelivered") : t("taskCircuit"),
    );
  } catch (e) {
    say(ctx, "error", isAbort(e) ? t("aborted") : t("pipelineFail", { msg: (e as Error).message }));
  } finally {
    ctx.endRun?.();
    ctx.busy(null);
  }
}

// ── 指令分派 ──────────────────────────────────────────────────

export async function executeCommand(ctx: TuiContext, input: string): Promise<void> {
  const cmd = parseCommand(input);
  switch (cmd.type) {
    case "chat":
      await chatWithRole(ctx, "coder", cmd.text);
      return;
    case "ask": {
      const askRole = normalizeRole(cmd.role);
      if (!askRole || !cmd.text.trim()) {
        say(ctx, "error", t("askUsage"));
        return;
      }
      await chatWithRole(ctx, askRole, cmd.text);
      return;
    }
    case "help":
      say(ctx, "system", HELP_TEXT);
      return;
    case "viewer":
    case "tester":
      await summonRole(ctx, cmd.type);
      return;
    case "task":
      await runTask(ctx, cmd.text);
      return;
    case "model": {
      const modelRole = normalizeRole(cmd.role);
      if (!modelRole) {
        say(ctx, "error", t("modelRoleInvalid"));
        return;
      }
      cmd.role = modelRole;
      if (!cmd.model) {
        say(ctx, "error", t("modelNeedId"));
        return;
      }
      (ctx.seats.seats[cmd.role] as SeatConfig).model = cmd.model;
      // 寫回 seats.yaml——重啟後保留（原本只改記憶體會回舊值）
      if (!ctx.mock) {
        patchSeatInYaml(resolve(ctx.repoRoot, "configs/seats.yaml"), cmd.role, {
          model: cmd.model,
        });
      }
      invalidateAgentCache();
      say(ctx, "system", t("modelSwitched", { role: cmd.role, model: cmd.model }));
      return;
    }
    case "provider": {
      const providerRole = normalizeRole(cmd.role);
      if (!providerRole || !cmd.provider) {
        say(ctx, "error", t("providerUsage"));
        return;
      }
      cmd.role = providerRole;
      // local 的值是空字串（不需 key）——用 in 判定而非 truthiness
      if (!(cmd.provider in PROVIDER_ENV)) {
        say(ctx, "error", t("providerInvalid"));
        return;
      }
      const seat = ctx.seats.seats[cmd.role] as SeatConfig;
      seat.provider = cmd.provider as SeatConfig["provider"];
      if (cmd.baseUrl) seat.base_url = cmd.baseUrl;
      if (!ctx.mock) {
        patchSeatInYaml(resolve(ctx.repoRoot, "configs/seats.yaml"), cmd.role, {
          provider: cmd.provider,
          ...(cmd.baseUrl ? { base_url: cmd.baseUrl } : {}),
        });
      }
      invalidateAgentCache();
      say(
        ctx,
        "system",
        t("providerSwitched", {
          role: cmd.role,
          provider: cmd.provider,
          env: PROVIDER_ENV[cmd.provider] ?? "",
        }),
      );
      return;
    }
    case "undo": {
      const n = cmd.n ?? 1;
      let removed = 0;
      while (ctx.chat.length > 0 && removed < n) {
        const turn = ctx.chat.pop();
        if (turn?.role === "user") removed += 1;
      }
      if (removed === 0) {
        say(ctx, "error", t("undoNothing"));
        return;
      }
      // 畫面同步：從尾端移除對應訊息（連續的對話類；遇到系統/管道類訊息即停）
      while (ctx.messages.length > 0) {
        const last = ctx.messages[ctx.messages.length - 1];
        if (
          last &&
          last.kind !== "user" &&
          last.kind !== "coder" &&
          last.kind !== "viewer" &&
          last.kind !== "tester"
        ) {
          break;
        }
        ctx.messages.pop();
        if (last?.kind === "user") break;
      }
      say(ctx, "system", t("undoDone", { n: removed }));
      return;
    }
    case "retry": {
      // 去掉尾端回覆，取出最後一句提問（含收件人）
      while (ctx.chat.length > 0 && ctx.chat[ctx.chat.length - 1]?.role !== "user") {
        ctx.chat.pop();
      }
      const lastUser = ctx.chat.pop();
      if (!lastUser) {
        say(ctx, "error", t("retryNoMessage"));
        return;
      }
      // 畫面同步：移除到該 [你] 訊息（含）；遇到非對話類訊息即停（舊畫面保留）
      while (ctx.messages.length > 0) {
        const last = ctx.messages[ctx.messages.length - 1];
        if (
          last &&
          last.kind !== "user" &&
          last.kind !== "coder" &&
          last.kind !== "viewer" &&
          last.kind !== "tester"
        ) {
          break;
        }
        ctx.messages.pop();
        if (last?.kind === "user") break;
      }
      say(ctx, "system", t("retryResend"));
      await chatWithRole(ctx, lastUser.to ?? "coder", lastUser.content);
      return;
    }
    case "mode": {
      if (cmd.mode !== "ask" && cmd.mode !== "semi" && cmd.mode !== "auto") {
        say(ctx, "error", t("modeUsage"));
        return;
      }
      ctx.approvalMode = cmd.mode;
      say(ctx, "system", t("modeSwitched", { mode: cmd.mode }));
      return;
    }
    case "worktree": {
      const [sub, id] = cmd.args;
      if (!isGitRepo(ctx.repoRoot)) {
        say(ctx, "error", t("notGitRepo"));
        return;
      }
      try {
        switch (sub ?? "list") {
          case "list": {
            const list = listSandboxes(ctx.repoRoot);
            if (list.length === 0) {
              say(ctx, "system", t("worktreeNone"));
              return;
            }
            say(
              ctx,
              "system",
              list
                .map((sb) =>
                  t("worktreeLine", {
                    id: sb.id,
                    n: sb.checkpoints,
                    dirty: sb.dirty ? t("worktreeDirty") : t("worktreeClean"),
                  }),
                )
                .join("\n"),
            );
            return;
          }
          case "new": {
            const sb = createSandbox(ctx.repoRoot);
            say(ctx, "system", t("sandboxCreated", { id: sb.id, branch: sb.branch, dir: sb.dir }));
            return;
          }
          case "diff": {
            if (!id) {
              say(ctx, "error", t("worktreeUsage"));
              return;
            }
            say(ctx, "system", sandboxDiff(ctx.repoRoot, id));
            return;
          }
          case "merge": {
            if (!id) {
              say(ctx, "error", t("worktreeUsage"));
              return;
            }
            mergeSandbox(ctx.repoRoot, id);
            say(ctx, "system", t("worktreeMerged", { id }));
            return;
          }
          case "prune": {
            if (!id) {
              say(ctx, "error", t("worktreeUsage"));
              return;
            }
            pruneSandbox(ctx.repoRoot, id);
            say(ctx, "system", t("worktreePruned", { id }));
            return;
          }
          default:
            say(ctx, "error", t("worktreeUsage"));
            return;
        }
      } catch (e) {
        say(ctx, "error", (e as Error).message);
        return;
      }
    }
    case "rollback": {
      const list = listSandboxes(ctx.repoRoot);
      const newest = list[0];
      if (!newest) {
        say(ctx, "error", t("worktreeNone"));
        return;
      }
      const n = cmd.n && cmd.n > 0 ? cmd.n : 1;
      try {
        sandboxRollback(ctx.repoRoot, newest.id, n);
        say(ctx, "system", t("rollbackDone", { id: newest.id, n }));
      } catch (e) {
        say(ctx, "error", (e as Error).message);
      }
      return;
    }
    case "skills": {
      const list = loadSkills(resolve(ctx.repoRoot, "skills"));
      if (list.length === 0) {
        say(ctx, "system", t("skillsNone"));
        return;
      }
      say(
        ctx,
        "system",
        list
          .map((sk) =>
            t("skillLine", {
              name: sk.name,
              roles: sk.roles ? sk.roles.join(",") : "*",
              desc: sk.description,
            }),
          )
          .join("\n"),
      );
      return;
    }
    case "sessions": {
      const list = listSessions(ctx.sessionsDir).slice(0, 10);
      if (list.length === 0) {
        say(ctx, "system", t("sessionsNone"));
        return;
      }
      say(
        ctx,
        "system",
        `${t("sessionsTitle")}\n${list
          .map((x) =>
            t("sessionLine", {
              name: x.name,
              turns: x.turns,
              time: x.updatedAt.replace("T", " ").slice(0, 19),
            }),
          )
          .join("\n")}`,
      );
      return;
    }
    case "resume": {
      const name = cmd.name.trim();
      if (!name || !isValidSessionName(name)) {
        say(ctx, "error", t("sessionNameInvalid"));
        return;
      }
      const data = loadSession(ctx.sessionsDir, name);
      if (!data) {
        say(ctx, "error", t("sessionNotFound", { name }));
        return;
      }
      ctx.chat.length = 0;
      ctx.chat.push(...data.chat);
      ctx.messages.length = 0;
      // 濾掉舊的暫態系統訊息（如「已切換工作區」）——每次操作都會重新產生，不濾會累積重複
      ctx.messages.push(...stripTransientMessages(data.messages));
      ctx.session.name = name;
      say(ctx, "system", t("sessionResumed", { name, n: Math.floor(data.chat.length / 2) }));
      return;
    }
    case "rename": {
      const name = cmd.name.trim();
      if (!name || !isValidSessionName(name)) {
        say(ctx, "error", t("sessionNameInvalid"));
        return;
      }
      renameSessionFile(ctx.sessionsDir, ctx.session.name, name);
      ctx.session.name = name;
      saveSession(ctx);
      say(ctx, "system", t("sessionRenamed", { name }));
      return;
    }
    case "seats": {
      const lines = ROLES.map(
        (r) => `  ${r.padEnd(6)} ${ctx.seats.seats[r]?.provider ?? "?"} / ${ctx.seats.seats[r]?.model ?? "?"}`,
      );
      say(ctx, "system", `${t("seatsTitle")}\n${lines.join("\n")}`);
      return;
    }
    case "reports": {
      let files: string[] = [];
      try {
        files = readdirSync(ctx.reportsDir).filter((f) => f.endsWith(".md"));
      } catch {
        // 目錄尚不存在
      }
      if (files.length === 0) {
        say(ctx, "system", t("reportsNone"));
        return;
      }
      const sorted = files.slice().sort((a, b) => b.localeCompare(a)).slice(0, 10);
      say(ctx, "system", `${t("reportsRecent")}\n${sorted.map((f) => `  ${f}`).join("\n")}`);
      return;
    }
    case "clear":
      ctx.chat.length = 0;
      ctx.messages.length = 0;
      say(ctx, "system", t("cleared"));
      return;
    case "exit":
      ctx.exit();
      return;
    case "unknown":
      if (!cmd.name) return;
      say(ctx, "error", t("unknownCmd", { name: cmd.name }));
      return;
  }
}
