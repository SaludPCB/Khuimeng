import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { dialog, shell, type BrowserWindow } from "electron";
// ── 引擎：直接 import 上一層 src/（零改動重用） ──
import { loadSeats, type SeatsConfig } from "../../src/agent/seat-loader";
import { createProvider, type ProviderRegistry } from "../../src/llm/factory";
import type { ProviderName } from "../../src/llm/types";
import {
  executeCommand,
  type ChatTurn,
  type TuiContext,
  type TuiMessage,
} from "../../src/tui/commands";
import {
  lastCoderModel,
  loadSession,
  modelHintState,
  newSessionName,
  saveSession,
  stripTransientMessages,
} from "../../src/tui/sessions";
import { parseReport } from "../../src/pipeline/report-pipeline";
import {
  isGitRepo,
  listSandboxes,
  mergeSandbox,
  pruneSandbox,
  rollback,
  sandboxDiff,
} from "../../src/tools/sandbox";
import { getLang, setLang as setEngineLang, t } from "../../src/i18n";
import { loadEnvIfPresent } from "../../src/dotenv-lite";
import { PtyManager } from "./pty";
import {
  keyStorageMode,
  openVault,
  sealRecord,
  type KeyCipher,
  type KeyStorage,
  type StoredRecord,
} from "./key-vault";
import type {
  ApprovalAnswer,
  EngineEvent,
  ReportContent,
  ReportMeta,
  SandboxSummary,
  SessionSummary,
  WireMessage,
  WireSeat,
} from "../shared/protocol";

export const APP_VERSION = "0.2.3"; // 顯示名「三體 Khuimeng Harness」；套件名維持 khuimeng（IP 商標考量）
const ROLES = ["coder", "viewer", "tester"] as const;

/**
 * EngineHost：把上一層 TUI 的 TuiContext 介面「實作」成 Electron 的引擎殼。
 *
 * 關鍵設計——三個注入點全部來自 TUI 既有介面，src/ 一行不改：
 *   1. log 類事件 → ctx.emit() 把 messages 陣列整包推給 renderer（TUI 的 emit 同義）
 *   2. 權限詢問  → ctx.askApproval() 把 y/a/n 換成 IPC modal（Promise 由 renderer 按鈕 resolve）
 *   3. 中斷      → ctx.beginRun()/endRun() 的 AbortController，ESC 對應 interrupt()
 *
 * 所有 / 指令語義（/viewer /tester /task /model /provider /mode /undo /retry
 * /worktree /sessions /resume /rename /seats /reports /clear…）由 executeCommand
 * 原樣提供——renderer 只是把指令列送進來。
 */
export class EngineHost implements TuiContext {
  readonly mock: boolean;
  readonly seats: SeatsConfig;
  registry?: ProviderRegistry;
  /** 供應商設定覆寫（configs/providers.json）：apiKey/baseUrl/自訂模型目錄 */
  private providerSettings: Record<
    string,
    { apiKey?: string; baseUrl?: string; models?: string[] }
  > = {};
  /** providers.json 檔案裡的樣子（key 可能是密文）；存檔時其他家原樣寫回 */
  private providerStored: Record<string, StoredRecord> = {};
  /** 有密文但解不開的供應商（例如鑰匙圈詢問時按了拒絕） */
  private unreadableKeys: string[] = [];
  /** API key 加密器（打包版＝safeStorage／macOS 鑰匙圈）；null＝明文保存 */
  private readonly keyCipher: KeyCipher | null;
  private readonly providersFile: string;
  /** App 偏好（configs/app.json）：權限模式等跨重啟設定 */
  private readonly prefsFile: string;

  /** 贊助連結：configs/app.json 的 donateUrl 優先；未設定用預設 ko-fi 頁 */
  getDonateUrl(): string | null {
    try {
      if (existsSync(this.prefsFile)) {
        const j = JSON.parse(readFileSync(this.prefsFile, "utf-8")) as { donateUrl?: string };
        if (typeof j.donateUrl === "string" && j.donateUrl.startsWith("https://")) {
          return j.donateUrl;
        }
      }
    } catch {
      // 忽略
    }
    return "https://ko-fi.com/saludpcb";
  }

  /** 開外部連結（只允許公開 https；Donate／文件連結共用） */
  openExternal(url: string): void {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new Error(`非法網址：${url}`);
    }
    if (u.protocol !== "https:") throw new Error("只允許 https:// 連結");
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || /^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\./.test(h)) {
      throw new Error("禁止開啟本機/內網連結");
    }
    void import("electron").then(({ shell }) => shell.openExternal(u.href));
  }
  /** 工作區（專案）：session／報告／沙箱跟著它走；agents/seats 固定在 Khuimeng 本體 */
  /** 當前工作區（TuiContext.workspace：聊天模式的工具根目錄） */
  workspace = "";
  private workspaces: string[] = [];
  private workspaceFile = "";
  readonly agentsDir: string;
  // 由 constructor 的 loadWorkspaces() → applyWorkspace() 指派（TS 看不進方法呼叫，故用斷言）
  reportsDir!: string;
  sessionsDir!: string;
  readonly repoRoot: string;
  readonly session: { name: string };
  approvalMode: "ask" | "semi" | "auto" = "ask";
  readonly messages: TuiMessage[] = [];
  readonly chat: ChatTurn[] = [];
  /** 重開既有 session 時記下「它上次由哪個模型回答」——與目前 Coder 不同就提示（不自動切換） */
  private resumedWithModel: string | undefined;

  private win: BrowserWindow | null = null;
  private busyRole: string | null = null;
  private abortRef: AbortController | null = null;
  private readonly onExit: () => void;
  /** 真互動終端機（node-pty）：pty 生命週期獨立於右欄 UI */
  private readonly pty = new PtyManager();
  private readonly approvalWaiters = new Map<string, (a: ApprovalAnswer) => void>();
  /** 席位連線檢測的串行佇列（避免同時轟端點互相擠壓） */
  private checkQueue: Promise<unknown> = Promise.resolve();

  constructor(opts: { root: string; mock: boolean; onExit: () => void; keyCipher?: KeyCipher | null }) {
    this.mock = opts.mock;
    this.repoRoot = opts.root;
    this.keyCipher = opts.keyCipher ?? null;
    // 專案 .env 自動載入（已 export 的環境變數優先），與 cli.ts 同義
    loadEnvIfPresent(resolve(this.repoRoot, ".env"));
    this.seats = loadSeats(resolve(this.repoRoot, "configs/seats.yaml"));
    this.providersFile = resolve(this.repoRoot, "configs/providers.json");
    this.prefsFile = resolve(this.repoRoot, "configs/app.json");
    // 權限模式（ask/semi/auto）跨重啟保留
    this.loadPrefs();
    // e2e 可用 KHUIMENG_WORKSPACES_FILE 導到隔離檔，避免污染真實的專案清單
    this.workspaceFile = process.env.KHUIMENG_WORKSPACES_FILE
      ? resolve(process.env.KHUIMENG_WORKSPACES_FILE)
      : resolve(this.repoRoot, "reports/workspaces.json");
    this.loadWorkspaces();
    // 設定面板存的 API key／baseUrl：一定要在建 registry 前讀進來。
    // 打包版沒有 .env，key 只在這個檔——漏讀會讓啟動後第一次送出「供應商不可用」，
    // 而且之後在設定面板存任一家，會用空白的記憶體設定把其他家的 key 整檔覆蓋掉
    this.loadProviderSettings();
    if (!this.mock) this.rebuildRegistry();
    this.agentsDir = resolve(this.repoRoot, "agents");
    this.session = { name: this.uniqueSessionName() };
    this.onExit = opts.onExit;
    // pty 輸出直送 renderer（獨立頻道，不與 engine:event 混流）
    this.pty.onData = (id, d) => this.win?.webContents.send("pty:data", id, d);
    this.pty.onExit = (id, code) => this.win?.webContents.send("pty:exit", id, code);
    this.welcome();
    this.autoResumeLatest();
  }

  attachWindow(win: BrowserWindow | null): void {
    this.win = win;
  }

  // ── TuiContext 注入點 ────────────────────────────────────────

  /** TUI 的 emit 同義：整包 messages 推給 renderer（新陣列參考觸發渲染） */
  emit(): void {
    this.send({ type: "messages", messages: [...this.messages] as WireMessage[] });
  }

  busy(role: string | null): void {
    this.busyRole = role;
    this.send({ type: "busy", role });
  }

  exit(): void {
    this.onExit();
  }

  /** 權限詢問 → renderer 彈 modal；按鈕回應經 approvalAnswer() resolve */
  askApproval(detail: string): Promise<"yes" | "always" | "no"> {
    return new Promise((resolvePromise) => {
      const id = randomUUID();
      this.approvalWaiters.set(id, (a) => resolvePromise(a));
      this.send({ type: "approval", id, detail });
    });
  }

  beginRun(): AbortSignal {
    this.abortRef = new AbortController();
    return this.abortRef.signal;
  }

  endRun(): void {
    this.abortRef = null;
  }

  // ── renderer 呼叫面 ──────────────────────────────────────────

  init(): void {
    this.emit();
    this.pushStatus();
    this.pushReports();
    this.pushSessions();
  }

  /** 送入一列輸入（語義與 TUI 的 Enter 完全一致） */
  async handleInput(text: string): Promise<void> {
    const line = text.trim();
    if (!line) return;
    if (this.approvalWaiters.size > 0) {
      this.sys(t("sysPermPending"));
      return;
    }
    if (this.busyRole) {
      this.sys(t("sysBusy"));
      return;
    }
    // /resume 同名 session：靜默略過——連點列表不洗版、不灌「已續跑」訊息
    if (line.startsWith("/resume")) {
      const target = line.slice("/resume".length).trim();
      if (!target || target === this.session.name) return;
    }
    const modeBefore = this.approvalMode;
    try {
      await executeCommand(this, line);
    } catch (e) {
      this.messages.push({ kind: "error", text: `${(e as Error).message}` });
      this.emit();
    } finally {
      // /mode 切換 → 寫回 configs/app.json（重啟後保留）
      if (!this.mock && this.approvalMode !== modeBefore) this.savePrefs();
      // 續跑不存檔：載入的內容本來就在磁碟上——避免點列表洗動時間戳、打亂排序
      if (!line.startsWith("/resume")) {
        try {
          saveSession(this);
        } catch {
          // session 存檔失敗不阻斷
        }
      } else {
        this.noteResumedModel();
      }
      this.pushStatus();
      this.pushReports();
      this.pushSessions();
    }
  }

  interrupt(): void {
    this.abortRef?.abort();
  }

  approvalAnswer(id: string, answer: ApprovalAnswer): void {
    const waiter = this.approvalWaiters.get(id);
    if (waiter) {
      this.approvalWaiters.delete(id);
      waiter(answer);
    }
  }

  /** 在 Finder 顯示報告資料夾 */
  revealReports(): void {
    mkdirSync(this.reportsDir, { recursive: true });
    shell.showItemInFolder(this.reportsDir);
  }

  /** 切換介面語言：引擎訊息（t()）與 status.lang 同步，UI 由 status 驅動重繪 */
  setLang(lang: "zh-TW" | "en"): void {
    setEngineLang(lang);
    this.pushStatus();
  }

  /** 開新 session：清空對話與畫面、自動重新命名（/clear + 改名的複合） */
  newSession(): void {
    if (this.busyRole || this.approvalWaiters.size > 0) {
      this.sys(t("sysNoNewSession"));
      return;
    }
    this.chat.length = 0;
    this.messages.length = 0;
    // 先改名再開場——歡迎詞裡的「目前 session」不能寫舊名
    this.session.name = this.uniqueSessionName();
    this.welcome();
    try {
      saveSession(this);
    } catch {
      // 存檔失敗不阻斷
    }
    this.emit();
    this.pushStatus();
    this.pushSessions();
  }

  /** ZCode 對齊：在指定專案下開新 session（側欄專案列 hover ＋） */
  async newSessionInWorkspace(path: string): Promise<void> {
    if (path !== this.workspace) {
      try {
        await this.switchWorkspace(path);
      } catch (e) {
        this.sys((e as Error).message);
        return;
      }
    }
    this.newSession();
  }

  /** dsh 對齊：點專案下巢狀的 session——切到該專案並開啟那一個 */
  async openSessionInWorkspace(path: string, name: string): Promise<void> {
    if (path !== this.workspace) {
      try {
        await this.switchWorkspace(path);
      } catch (e) {
        this.sys((e as Error).message);
        return;
      }
    }
    if (name !== this.session.name) {
      await this.handleInput(`/resume ${name}`);
    }
  }

  /**
   * 刪除 session（對齊 ZCode：列表 hover 顯示刪除鈕）。
   * 刪到「當前 session」→ 引擎自動開新的，不留空殼。
   */
  deleteSession(name: string): { deleted: boolean; wasCurrent: boolean } {
    if (this.busyRole || this.approvalWaiters.size > 0) {
      throw new Error(t("sysBusyNoDelete"));
    }
    if (!/^[\w\u4e00-\u9fff][\w\u4e00-\u9fff._-]*$/.test(name) || name.includes("..")) {
      throw new Error(t("errBadSessionName", { name }));
    }
    const wasCurrent = name === this.session.name;
    const file = resolve(this.sessionsDir, `${name}.json`);
    if (!existsSync(file)) return { deleted: false, wasCurrent };
    // 不直接砍檔——移到 sessions-trash/（可手動救回），避免誤刪無法復原
    const trashDir = resolve(this.sessionsDir, "..", "sessions-trash");
    mkdirSync(trashDir, { recursive: true });
    const stamped = `${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    try {
      renameSync(file, resolve(trashDir, stamped));
    } catch {
      // 改名失敗（跨裝置等）才退回直接刪除
      rmSync(file);
    }
    if (wasCurrent) {
      // 刪掉當前 session → 直接開新的（清空對話、自動命名）
      this.chat.length = 0;
      this.messages.length = 0;
      this.welcome();
      this.session.name = this.uniqueSessionName();
      try {
        saveSession(this);
      } catch {
        // 存檔失敗不阻斷
      }
      this.emit();
    }
    this.pushSessions();
    this.pushStatus();
    return { deleted: true, wasCurrent };
  }

  /** 刪除報告：移到 pipeline-trash（可救回），列表即時更新 */
  deleteReport(file: string): void {
    if (!/^[\w\u4e00-\u9fff][\w\u4e00-\u9fff._-]*\.md$/.test(file) || file.includes("..")) {
      throw new Error(`非法報告檔名：${file}`);
    }
    const path = resolve(this.reportsDir, file);
    if (!existsSync(path)) return;
    const trashDir = resolve(this.reportsDir, "..", "pipeline-trash");
    mkdirSync(trashDir, { recursive: true });
    const stamped = `${file.replace(/\.md$/, "")}-${new Date().toISOString().replace(/[:.]/g, "-")}.md`;
    try {
      renameSync(path, resolve(trashDir, stamped));
    } catch {
      // 跨裝置等改名失敗才直接刪
      rmSync(path);
    }
    this.pushReports();
  }

  readReport(file: string): ReportContent {
    if (!/^[\w\u4e00-\u9fff][\w\u4e00-\u9fff._-]*$/.test(file) || file.includes("..")) {
      throw new Error(`非法報告檔名：${file}`);
    }
    const path = resolve(this.reportsDir, file);
    const parsed = parseReport(readFileSync(path, "utf-8"));
    return {
      file,
      fm: {
        role: parsed.fm.role,
        iteration: parsed.fm.iteration,
        depends_on: parsed.fm.depends_on,
        target_files: parsed.fm.target_files,
        verdict: parsed.fm.verdict,
        session: parsed.fm.session,
      },
      body: parsed.body,
    };
  }

  /**
   * 檢查席位「真的能不能用」：直接對模型發一次最小推理請求，看 HTTP 狀態。
   *
   * 為什麼不用 provider.complete()：它規定「正文不能為空」，但思考型模型
   * （nemotron/glm/step 等）會把少量 token 全燒在 reasoning_content 上、正文為空，
   * 於是明明 200 OK 也被判成失敗 → 三顆燈全紅的假故障。
   * 這裡只看 HTTP：200＝模型活著能推理；410/404＝模型下架；其餘＝端點問題。
   */
  async checkSeatConnection(
    role: "coder" | "viewer" | "tester",
  ): Promise<"connected" | "disconnected" | "unknown"> {
    // 串行化：三席位同時轟同一端點會互相擠壓（429/timeout）→ 排隊一個一個測
    const run = () => this.probeSeat(role);
    const next = this.checkQueue.then(run, run);
    this.checkQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async probeSeat(
    role: "coder" | "viewer" | "tester",
  ): Promise<"connected" | "disconnected" | "unknown"> {
    const seat = this.seats.seats[role] as any;
    if (!seat) return "unknown";
    if (this.mock) return "connected";

    // OpenAI 相容協議（nvidia/openai/deepseek/base_url）走原生 fetch 探測
    const base = seat.base_url
      ? String(seat.base_url).replace(/\/+$/, "")
      : this.getDefaultBaseUrl(seat.provider);
    const key = this.getProviderApiKey(seat.provider);
    // local＝本地端點（LM Studio 等），不要求 key
    const allowed = key || seat.provider === "local";

    if (base && allowed) {
      const probe = async (): Promise<"connected" | "disconnected" | "retry"> => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 40_000);
        try {
          const res = await fetch(`${base}/chat/completions`, {
            method: "POST",
            signal: ctrl.signal,
            headers: {
              ...(key ? { Authorization: `Bearer ${key}` } : {}),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: seat.model,
              messages: [{ role: "user", content: "ping" }],
              max_tokens: 1,
              temperature: 0,
              stream: false,
            }),
          });
          if (res.ok) return "connected"; // 200＝模型真的能推理（正文可能為空，無妨）
          if (res.status === 429 || res.status >= 500) return "retry"; // 端點抽風
          return "disconnected"; // 400/404/410：模型不存在或已下架
        } catch {
          return "retry"; // 網路錯誤/超時
        } finally {
          clearTimeout(timer);
        }
      };

      const first = await probe();
      if (first !== "retry") return first;
      await new Promise((r) => setTimeout(r, 2000));
      const second = await probe();
      return second === "retry" ? "disconnected" : second;
    }

    // 其他協議（anthropic/google）：沒有 key 或無端點 → 未知
    return key ? "unknown" : "unknown";
  }

  /** provider 預設 API base（不含 /models 等路徑） */
  private getDefaultBaseUrl(provider: string): string | null {
    switch (provider) {
      case "nvidia":
        return "https://integrate.api.nvidia.com/v1";
      case "openai":
        return "https://api.openai.com/v1";
      case "deepseek":
        return "https://api.deepseek.com/v1";
      // 本地模型預設接 LM Studio（Ollama 可設 http://127.0.0.1:11434/v1）
      case "local":
        return "http://127.0.0.1:1234/v1";
      default:
        return null;
    }
  }

  // ── 供應商設定（dsh 式：providers.json 持久化＋熱重建） ──

  /** App 偏好（configs/app.json）：目前只有權限模式 */
  private loadPrefs(): void {
    try {
      if (existsSync(this.prefsFile)) {
        const j = JSON.parse(readFileSync(this.prefsFile, "utf-8")) as { approvalMode?: string };
        if (j.approvalMode === "ask" || j.approvalMode === "semi" || j.approvalMode === "auto") {
          this.approvalMode = j.approvalMode;
        }
      }
    } catch {
      // 壞檔忽略（回預設 ask）
    }
  }

  private savePrefs(): void {
    try {
      mkdirSync(resolve(this.repoRoot, "configs"), { recursive: true });
      writeFileSync(
        this.prefsFile,
        JSON.stringify({ approvalMode: this.approvalMode }, null, 2),
        "utf-8",
      );
    } catch {
      // 寫不進去不阻斷
    }
  }

  private loadProviderSettings(): void {
    try {
      if (existsSync(this.providersFile)) {
        const opened = openVault(JSON.parse(readFileSync(this.providersFile, "utf-8")), this.keyCipher);
        this.providerSettings = opened.view;
        this.providerStored = opened.stored;
        this.unreadableKeys = opened.unreadable;
        // 舊版明文 key 自動改存密文；沒變動也把檔案權限收緊成只有自己能讀
        if (opened.changed) this.writeProvidersFile();
        else this.tightenProvidersFile();
      }
    } catch {
      // 壞檔忽略，回到 env 預設
    }
  }

  /** 寫 providers.json：只有自己能讀寫（0600） */
  private writeProvidersFile(): void {
    mkdirSync(resolve(this.repoRoot, "configs"), { recursive: true });
    writeFileSync(this.providersFile, JSON.stringify(this.providerStored, null, 2), {
      encoding: "utf-8",
      mode: 0o600,
    });
    this.tightenProvidersFile();
  }

  private tightenProvidersFile(): void {
    try {
      // writeFileSync 的 mode 只在新建檔案時生效，既有檔案要另外 chmod
      chmodSync(this.providersFile, 0o600);
    } catch {
      // 權限改不了不阻斷
    }
  }

  getProviderSettings(): {
    providers: Record<string, { apiKey?: string; baseUrl?: string; models?: string[] }>;
    envKeys: Record<string, boolean>;
    keyStorage: KeyStorage;
    plaintextKeys: string[];
    unreadableKeys: string[];
  } {
    return {
      providers: this.providerSettings,
      envKeys: this.providerKeyStatus(),
      keyStorage: keyStorageMode(this.keyCipher),
      plaintextKeys: Object.keys(this.providerStored).filter((p) => Boolean(this.providerStored[p]?.apiKey)),
      unreadableKeys: [...this.unreadableKeys],
    };
  }

  saveProviderSettings(
    provider: string,
    data: { apiKey?: string; baseUrl?: string; models?: string[] },
  ): void {
    const sealed = sealRecord(
      data,
      this.keyCipher,
      this.providerStored[provider],
      this.unreadableKeys.includes(provider),
    );
    if (Object.keys(sealed).length === 0) {
      delete this.providerStored[provider];
      delete this.providerSettings[provider];
      this.unreadableKeys = this.unreadableKeys.filter((p) => p !== provider);
    } else {
      this.providerStored[provider] = sealed;
      const clean: { apiKey?: string; baseUrl?: string; models?: string[] } = {};
      if (data.apiKey) clean.apiKey = data.apiKey;
      if (sealed.baseUrl) clean.baseUrl = sealed.baseUrl;
      if (sealed.models) clean.models = sealed.models;
      this.providerSettings[provider] = clean;
      // 重新填了 key 就不再算「解不開」；沒填而保留舊密文的維持原狀
      if (data.apiKey) this.unreadableKeys = this.unreadableKeys.filter((p) => p !== provider);
    }
    this.writeProvidersFile();
    if (!this.mock) this.rebuildRegistry();
  }

  /** 用覆寫設定重建 provider registry（熱生效：chat/pipeline 下一次呼叫就用新 key/baseUrl） */
  private rebuildRegistry(): void {
    const map = new Map<ProviderName, import("../../src/llm/types").LLMProvider>();
    for (const name of ["openai", "anthropic", "google", "deepseek", "nvidia", "local"] as ProviderName[]) {
      const o = this.providerSettings[name];
      const p = createProvider(name, o?.apiKey, o?.baseUrl);
      if (p) map.set(name, p);
    }
    this.registry = { get: (n) => map.get(n), all: () => [...map.values()] };
  }

  /** 拉供應商的可用模型清單（GET /models） */
  async getAvailableModels(provider: string): Promise<string[]> {
    if (this.mock) return [];
    const o = this.providerSettings[provider];
    const base = o?.baseUrl ?? this.getDefaultBaseUrl(provider);
    const key = o?.apiKey ?? this.getProviderApiKey(provider);
    // local＝本地端點，不要求 key
    if (!base || (!key && provider !== "local")) return [];
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20_000);
    try {
      const res = await fetch(`${base}/models`, {
        signal: ctrl.signal,
        headers: key ? { Authorization: `Bearer ${key}` } : {},
      });
      if (!res.ok) return [];
      const j = (await res.json()) as { data?: { id?: string }[] };
      return (j.data ?? [])
        .map((m) => m.id ?? "")
        .filter(Boolean)
        .sort();
    } catch {
      return [];
    } finally {
      clearTimeout(t);
    }
  }

  revealProviders(): void {
    mkdirSync(resolve(this.repoRoot, "configs"), { recursive: true });
    if (!existsSync(this.providersFile)) {
      writeFileSync(this.providersFile, "{}", { encoding: "utf-8", mode: 0o600 });
    }
    shell.showItemInFolder(this.providersFile);
  }

  // ── 工作區（ZCode/dsh 對齊：專案區塊） ──

  private loadWorkspaces(): void {
    this.workspace = this.repoRoot;
    try {
      if (existsSync(this.workspaceFile)) {
        const j = JSON.parse(readFileSync(this.workspaceFile, "utf-8")) as {
          list?: string[];
          current?: string;
        };
        this.workspaces = (j.list ?? []).filter((w) => existsSync(w));
        if (j.current && existsSync(j.current)) this.workspace = j.current;
      }
    } catch {
      // 壞檔回預設
    }
    this.applyWorkspace();
  }

  /** 不撞檔的 session 名：時間戳是秒級——同一秒連開兩個會把同名舊 session 覆寫掉 */
  private uniqueSessionName(): string {
    let name = newSessionName();
    for (let i = 2; existsSync(resolve(this.sessionsDir, `${name}.json`)); i++) {
      name = `${newSessionName()}-${i}`;
    }
    return name;
  }

  private applyWorkspace(): void {
    // e2e／測試可用 KHUIMENG_REPORTS_DIR 覆寫，避免報告寫進真實 repo
    if (process.env.KHUIMENG_REPORTS_DIR) {
      this.reportsDir = resolve(process.env.KHUIMENG_REPORTS_DIR);
    } else if (this.workspace === this.repoRoot) {
      // Khuimeng 本體：沿用既有 reports/ 路徑（舊資料相容）
      this.reportsDir = resolve(this.workspace, "reports/pipeline");
    } else {
      // 其他專案：資料收在隱藏 .khuimeng/（不污染專案根目錄；同 Claude Code 的 .claude/ 慣例）
      this.reportsDir = resolve(this.workspace, ".khuimeng/reports/pipeline");
    }
    this.sessionsDir = this.sessionsDirFor(this.workspace);
  }

  /** 每個工作區的 session 目錄（dsh：sessions 跟著專案走）。
   *  本體＝reports/sessions（e2e 可用 KHUIMENG_SESSIONS_DIR 導到隔離目錄）；
   *  其他專案＝隱藏 .khuimeng/sessions。 */
  private sessionsDirFor(w: string): string {
    if (w === this.repoRoot) {
      return process.env.KHUIMENG_SESSIONS_DIR
        ? resolve(process.env.KHUIMENG_SESSIONS_DIR)
        : resolve(w, "reports/sessions");
    }
    return resolve(w, ".khuimeng/sessions");
  }

  private persistWorkspaces(): void {
    mkdirSync(resolve(this.repoRoot, "reports"), { recursive: true });
    writeFileSync(
      this.workspaceFile,
      JSON.stringify({ list: this.workspaces, current: this.workspace }, null, 2),
      "utf-8",
    );
  }

  getWorkspaceState(): { list: string[]; current: string } {
    // Khuimeng 本體（預設專案）永遠在清單裡——加入其他專案後也切得回去
    return {
      list: Array.from(new Set([this.repoRoot, this.workspace, ...this.workspaces])),
      current: this.workspace,
    };
  }

  /** 用系統資料夾選擇器加入專案並切換過去 */
  async addWorkspace(): Promise<string | null> {
    if (!this.win) return null;
    const res = await dialog.showOpenDialog(this.win, {
      properties: ["openDirectory", "createDirectory"],
      title: t("addProject"),
    });
    const path = res.filePaths[0];
    if (!path) return null;
    if (!this.workspaces.includes(path)) this.workspaces.push(path);
    this.persistWorkspaces();
    await this.switchWorkspace(path);
    return path;
  }

  async switchWorkspace(path: string): Promise<void> {
    if (this.busyRole || this.approvalWaiters.size > 0) {
      throw new Error(t("sysBusy"));
    }
    if (!existsSync(path)) throw new Error(t("errWorkspaceMissing", { path }));
    // 先存當前 session（避免切換洗掉）
    try {
      saveSession(this);
    } catch {
      // 忽略
    }
    this.workspace = path;
    this.applyWorkspace();
    if (!this.workspaces.includes(path)) {
      this.workspaces.push(path);
      this.persistWorkspaces();
    }
    // 載入「這個工作區」最近的 session——專案之間的對話互不混雜（ZCode/dsh 行為）
    const latest = this.scanSessions().find((s) => s.turns > 0);
    this.chat.length = 0;
    this.messages.length = 0;
    if (latest) {
      const data = loadSession(this.sessionsDir, latest.name);
      if (data && data.chat.length > 0) {
        this.chat.push(...data.chat);
        this.noteResumedModel();
        // 濾掉舊的「已切換工作區」暫態訊息——下面會補一條新的，不濾會累積重複
        this.messages.push(...stripTransientMessages(data.messages));
        this.session.name = data.name;
        this.sys(t("workspaceSwitched", { path }), "workspaceSwitched");
      } else {
        this.session.name = this.uniqueSessionName();
        this.welcome();
        this.sys(t("workspaceSwitched", { path }), "workspaceSwitched");
      }
    } else {
      this.session.name = this.uniqueSessionName();
      this.welcome();
      this.sys(t("workspaceSwitched", { path }), "workspaceSwitched");
    }
    this.emit();
    this.pushStatus();
    this.pushReports();
    this.pushSessions();
  }

  // ── 工作區檔案瀏覽／終端機（ZCode/dsh 對齊：右欄檔案＋指令） ──

  /** 防跳脫：解析後必須落在工作區內 */
  private safeWorkspacePath(sub: string): string {
    const root = resolve(this.workspace);
    const target = resolve(root, sub || ".");
    if (!target.startsWith(root)) {
      throw new Error(t("errPathEscape"));
    }
    return target;
  }

  listWorkspaceFiles(sub = ""): { name: string; type: "dir" | "file"; size: number }[] {
    const dir = this.safeWorkspacePath(sub);
    const out: { name: string; type: "dir" | "file"; size: number }[] = [];
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue; // 隱藏檔不列（.khuimeng/.git 不吵）
      let size = 0;
      if (!e.isDirectory()) {
        try {
          size = statSync(resolve(dir, e.name)).size;
        } catch {
          // 讀不到大小就列 0
        }
      }
      out.push({ name: e.name, type: e.isDirectory() ? "dir" : "file", size });
    }
    out.sort((a, b) =>
      a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1,
    );
    return out;
  }

  readWorkspaceFile(sub: string): { name: string; content: string; truncated: boolean } {
    const f = this.safeWorkspacePath(sub);
    const st = statSync(f);
    if (st.isDirectory()) throw new Error(t("errIsDir"));
    const buf = readFileSync(f);
    if (buf.includes(0)) throw new Error(t("errBinary"));
    const limit = 300_000;
    const truncated = buf.length > limit;
    const content =
      buf.subarray(0, limit).toString("utf-8") + (truncated ? "\n…（內容已截斷）" : "");
    return { name: f.split("/").pop() ?? f, content, truncated };
  }

  /** 在工作區執行指令（bash；60 秒逾時；危險樣式直接拒絕） */
  runWorkspaceCommand(
    cmd: string,
  ): Promise<{ output: string; code: number }> {
    const deny = [
      /rm\s+-rf\s+\/(?!\w)/,
      /\bsudo\b/,
      /mkfs/,
      /\bdd\s+if=/,
      /\b(shutdown|reboot)\b/,
      /:\(\)\s*\{.*\};\s*:/,
      /curl[^|]*\|\s*(ba)?sh/,
      />\s*\/dev\/sd/,
    ];
    for (const re of deny) {
      if (re.test(cmd)) throw new Error(t("cmdDenied"));
    }
    return new Promise((resolveP) => {
      const child = spawn("bash", ["-lc", cmd], {
        cwd: this.workspace,
        timeout: 60_000,
        env: { ...process.env },
      });
      let out = "";
      child.stdout?.on("data", (d) => (out += String(d)));
      child.stderr?.on("data", (d) => (out += String(d)));
      const finish = (code: number) => {
        if (out.length > 8000) out = out.slice(0, 8000) + "\n…（輸出已截斷）";
        resolveP({ output: out, code });
      };
      child.on("close", (code) => finish(code ?? 0));
      child.on("error", () => finish(-1));
    });
  }

  // ── 真互動終端機（ZCode/dsh 對齊：node-pty + xterm） ─────────

  /** 開新 pty（zsh，cwd＝當前工作區）；同 id 已存在則只調整尺寸不重開 */
  ptyCreate(id: string, cols: number, rows: number): void {
    if (!this.pty.alive(id)) {
      this.pty.create(id, this.workspace || this.repoRoot, cols, rows);
    } else {
      this.pty.resize(id, cols, rows);
    }
  }

  ptyWrite(id: string, data: string): void {
    this.pty.write(id, data);
  }

  ptyResize(id: string, cols: number, rows: number): void {
    this.pty.resize(id, cols, rows);
  }

  /** 重放緩衝（panel 重開/頁面重載時把歷史灌回 xterm） */
  ptyReplay(id: string): string {
    return this.pty.replay(id);
  }

  ptyAlive(id: string): boolean {
    return this.pty.alive(id);
  }

  ptyKill(id: string): void {
    this.pty.kill(id);
  }

  /** 各供應商的 API key 是否已設定（設定頁「模型」分頁顯示用） */
  providerKeyStatus(): Record<string, boolean> {
    const envMap: Record<string, string> = {
      nvidia: "NVIDIA_API_KEY",
      openai: "OPENAI_API_KEY",
      anthropic: "ANTHROPIC_API_KEY",
      google: "GOOGLE_API_KEY",
      deepseek: "DEEPSEEK_API_KEY",
    };
    const out: Record<string, boolean> = {};
    for (const [p, env] of Object.entries(envMap)) {
      out[p] = Boolean(process.env[env]);
    }
    // 本地端點不需 key——有設定 baseUrl 或走預設 LM Studio 即視為可用
    out.local = true;
    return out;
  }

  private getProviderApiKey(provider: string): string | null {
    const envMap: Record<string, string> = {
      nvidia: "NVIDIA_API_KEY",
      openai: "OPENAI_API_KEY",
      anthropic: "ANTHROPIC_API_KEY",
      google: "GOOGLE_API_KEY",
      deepseek: "DEEPSEEK_API_KEY",
    };
    return process.env[envMap[provider]] ?? null;
  }

  // ── 沙箱（右欄「沙箱」分頁；語義與 /worktree 一致，結果回對話流） ──

  sandboxList(): SandboxSummary[] {
    if (!isGitRepo(this.workspace)) return [];
    return listSandboxes(this.workspace).map((s) => ({
      id: s.id,
      branch: s.branch,
      dir: s.dir,
      checkpoints: s.checkpoints,
      dirty: s.dirty,
    }));
  }

  sandboxDiff(id: string): string {
    this.guardIdle();
    this.guardSandboxId(id);
    return sandboxDiff(this.workspace, id);
  }

  sandboxMerge(id: string): string {
    this.guardIdle();
    this.guardSandboxId(id);
    const out = mergeSandbox(this.workspace, id);
    this.sys(out);
    return out;
  }

  sandboxPrune(id: string): void {
    this.guardIdle();
    this.guardSandboxId(id);
    pruneSandbox(this.workspace, id);
    this.sys(t("sysSandboxCleared", { id }));
  }

  sandboxRollback(): void {
    this.guardIdle();
    const newest = listSandboxes(this.workspace)[0];
    if (!newest) throw new Error(t("errNoSessions"));
    rollback(this.workspace, newest.id, 1);
    this.sys(t("sysSandboxRolledBack", { id: newest.id }));
  }

  // ── 內部 ─────────────────────────────────────────────────────

  /**
   * 掃 session 目錄：回傳全部 session 摘要（含對話開頭預覽），依最後活動排序。
   * 只顯示/續跑「有實際對話」的——空的測試殼不進列表，
   * 也不會因為被點過就洗動排序（排序鍵＝真的有講話的最後時間）。
   */
  private scanSessions(dir: string = this.sessionsDir): SessionSummary[] {
    let files: string[] = [];
    try {
      files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    } catch {
      return [];
    }
    const out: SessionSummary[] = [];
    for (const f of files) {
      try {
        // 從「傳入的 dir」讀——掃其他專案時不能誤用當前 sessionsDir，否則全被當壞檔跳過
        const data = JSON.parse(readFileSync(resolve(dir, f), "utf-8")) as {
          name?: string;
          updatedAt?: string;
          chat?: { role: string; content: string }[];
        };
        const chat = Array.isArray(data.chat) ? data.chat : [];
        const firstUser = chat.find((t) => t.role === "user");
        out.push({
          name: data.name ?? f.replace(/\.json$/, ""),
          updatedAt: data.updatedAt ?? "",
          turns: Math.floor(chat.length / 2),
          preview: firstUser
            ? firstUser.content.replace(/\s+/g, " ").trim().slice(0, 36)
            : "",
        });
      } catch {
        // 壞檔略過
      }
    }
    out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return out;
  }

  /** 啟動時自動續跑最近一次有內容的 session（學 ZCode 的「回來繼續」體驗） */
  private autoResumeLatest(): void {
    try {
      const summary = this.scanSessions().find((s) => s.turns > 0);
      if (!summary) return;
      const data = loadSession(this.sessionsDir, summary.name);
      if (!data || data.chat.length === 0) return; // 空session不續，維持全新開場
      this.chat.length = 0;
      this.chat.push(...data.chat);
      this.noteResumedModel();
      this.messages.length = 0;
      this.messages.push(...stripTransientMessages(data.messages));
      this.session.name = data.name;
      this.messages.push({
        kind: "system",
        text: t("sysAutoResumed", { name: data.name }),
        tag: "autoResumed",
      });
    } catch {
      // 自動續跑失敗不擋啟動（維持全新 session）
    }
  }

  private welcome(): void {
    this.messages.push({
      kind: "system",
      text: this.mock ? t("tuiWelcomeMock") : t("tuiWelcome"),
    });
    this.messages.push({
      kind: "system",
      text: t("sessionCurrent", { name: this.session.name }),
    });
  }

  private sys(text: string, tag?: string): void {
    this.messages.push({ kind: "system", text, tag });
    this.emit();
  }

  private guardIdle(): void {
    if (this.busyRole || this.approvalWaiters.size > 0) {
      throw new Error("有任務在跑，結束後再操作沙箱。");
    }
  }

  private guardSandboxId(id: string): void {
    if (!/^[\w][\w.-]*$/.test(id) || id.includes("..")) {
      throw new Error(`非法沙箱 id：${id}`);
    }
  }

  private pushStatus(): void {
    const seats: WireSeat[] = ROLES.map((role) => {
      const s = this.seats.seats[role];
      return {
        role,
        provider: s?.provider ?? "?",
        model: s?.model ?? "?",
        ...(s?.base_url ? { baseUrl: s.base_url } : {}),
      };
    });
    // 提示狀態機：session 有新的 Coder 回覆就忘掉先前模型；與目前 Coder 不同才帶 sessionModel
    const hint = modelHintState({
      remembered: this.resumedWithModel,
      lastModel: lastCoderModel(this.chat),
      coderModel: this.seats.seats.coder?.model,
    });
    this.resumedWithModel = hint.remembered;
    this.send({
      type: "status",
      cwd: this.workspace,
      mock: this.mock,
      lang: getLang(),
      sessionName: this.session.name,
      mode: this.approvalMode,
      seats,
      // 本體（Khuimeng）永遠在清單裡——「不屬於專案」的 session 才有地方去
      wsList: this.getWorkspaceState().list,
      version: APP_VERSION,
      // 重開的舊對話上次由「別的模型」回答 → 帶上當時的模型，畫面提示可一鍵切回（不自動切換）
      ...(hint.sessionModel ? { sessionModel: hint.sessionModel } : {}),
    });
  }

  /** 載入既有 session 後呼叫：記住它上次由哪個模型回答（舊存檔沒記錄 → undefined） */
  private noteResumedModel(): void {
    this.resumedWithModel = lastCoderModel(this.chat);
  }

  /** 掃報告目錄 → 治理徽章與報告清單的資料源（解析失敗的檔略過） */
  private pushReports(): void {
    let files: string[] = [];
    try {
      files = readdirSync(this.reportsDir).filter((f) => f.endsWith(".md"));
    } catch {
      // 目錄尚不存在
    }
    const metas: ReportMeta[] = [];
    for (const f of files) {
      try {
        const path = resolve(this.reportsDir, f);
        const { fm } = parseReport(readFileSync(path, "utf-8"));
        metas.push({
          file: f,
          role: fm.role,
          verdict: fm.verdict,
          iteration: fm.iteration,
          updatedAt: statSync(path).mtime.toISOString(),
          session: fm.session,
        });
      } catch {
        // 壞檔略過
      }
    }
    metas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    this.send({ type: "reports", reports: metas.slice(0, 30) });
  }

  private pushSessions(): void {
    // 空殼不進列表（點來點去不洗排序）；例外是「當前」session——
    // 即使空殼也要出現，不然「＋ 新 session」按下去側欄毫無動靜
    const emptyCurrent = (): SessionSummary => ({
      name: this.session.name,
      updatedAt: new Date().toISOString(),
      turns: 0,
      preview: "",
    });
    const sessions: SessionSummary[] = this.scanSessions().filter((s) => s.turns > 0);
    if (!sessions.some((s) => s.name === this.session.name)) {
      sessions.unshift(emptyCurrent());
    }

    // dsh 對齊：每個專案自己的 session 列表（側欄巢狀掛在專案下）
    const byWorkspace: Record<string, SessionSummary[]> = {};
    for (const w of this.getWorkspaceState().list) {
      const list = this.scanSessions(this.sessionsDirFor(w)).filter((s) => s.turns > 0);
      if (w === this.workspace && !list.some((s) => s.name === this.session.name)) {
        list.unshift(emptyCurrent());
      }
      byWorkspace[w] = list;
    }
    this.send({ type: "sessions", sessions, byWorkspace });
  }

  private send(event: EngineEvent): void {
    if (!this.win || this.win.isDestroyed()) return;
    this.win.webContents.send("engine:event", event);
  }
}

/** 供 main/index.ts 在無 UI 測試時驗證引擎（mock 全鏈） */
export function createEngine(opts: {
  root: string;
  mock: boolean;
  onExit: () => void;
}): EngineHost {
  return new EngineHost(opts);
}
