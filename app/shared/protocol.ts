/**
 * app 通訊協定（main ↔ renderer）
 *
 * 設計原則：main process 的 EngineHost 實作上一層 src/tui/commands 的 TuiContext，
 * 因此引擎零改動；此檔定義「線上格式」——renderer 只依賴這裡的型別，
 * 不直接 import 上一層 src（結構相容，轉接處直接賦值）。
 */

export type MessageKind =
  | "user"
  | "coder"
  | "viewer"
  | "tester"
  | "system"
  | "error"
  | "task";

export interface WireMessage {
  kind: MessageKind;
  text: string;
  meta?: string;
  /** 系統訊息的穩定標籤（如 workspaceSwitched）——載入歷史時據此濾掉暫態訊息 */
  tag?: string;
  /** 這則回覆由哪個席位模型產生（角色回覆才有；舊存檔沒有記錄） */
  model?: string;
}

export type ApprovalMode = "ask" | "semi" | "auto";
export type ApprovalAnswer = "yes" | "always" | "no";
export type UiLang = "zh-TW" | "en";

export type SeatRole = "coder" | "viewer" | "tester";

export interface WireSeat {
  role: SeatRole;
  provider: string;
  model: string;
  baseUrl?: string;
}

export interface ReportMeta {
  /** 報告檔名（不含路徑；讀取時也用檔名，防路徑跳脫） */
  file: string;
  role: string;
  verdict: string;
  iteration: number;
  updatedAt: string;
  /** 產生此報告的 session 名（新報告才有；舊報告/CLI 產生的無此欄） */
  session?: string;
}

export interface SessionSummary {
  name: string;
  updatedAt: string;
  turns: number;
  /** 第一句使用者訊息開頭（當標題預覽，讓人認得出哪個是哪個） */
  preview?: string;
}

export interface SandboxSummary {
  id: string;
  branch: string;
  dir: string;
  checkpoints: number;
  dirty: boolean;
}

export interface ReportFrontmatterWire {
  role: string;
  iteration: number;
  depends_on: string[];
  target_files: string[];
  verdict: string;
  /** 產生此報告的 session 名（新報告才有） */
  session?: string;
}

export interface ReportContent {
  file: string;
  fm: ReportFrontmatterWire;
  body: string;
}

/** main → renderer 事件流（EngineHost emit 的全部內容） */
export type EngineEvent =
  | { type: "messages"; messages: WireMessage[] }
  | { type: "busy"; role: string | null }
  | { type: "approval"; id: string; detail: string }
  | {
      type: "status";
      cwd: string;
      mock: boolean;
      lang: string;
      sessionName: string;
      mode: ApprovalMode;
      seats: WireSeat[];
      version: string;
      wsList: string[];
      /** 重開的舊對話上次由「別的模型」回答時，帶上當時的模型（畫面提示用；不自動切換） */
      sessionModel?: string;
    }
  | { type: "reports"; reports: ReportMeta[] }
  | {
      type: "sessions";
      sessions: SessionSummary[];
      /** dsh 巢狀：每個專案自己的 session 列表（側欄掛在專案下） */
      byWorkspace: Record<string, SessionSummary[]>;
    };

/** renderer → main 的呼叫面（preload 依此 expose） */
export interface EngineBridge {
  onEvent(cb: (e: EngineEvent) => void): () => void;
  /** 原生 app menu「設定 ⌘,」觸發（main process 推播 menu:settings） */
  onMenuSettings(cb: () => void): () => void;
  /** 原生 app menu「說明 ⌘?」觸發（main process 推播 menu:help） */
  onMenuHelp(cb: () => void): () => void;
  /** 連線後拉取初始狀態（messages/status/reports/sessions） */
  init(): Promise<void>;
  /** 送出一列輸入（純文字或 / 指令，語義與 TUI 完全一致） */
  input(text: string): Promise<void>;
  /** 中斷當前執行（ESC 對應） */
  interrupt(): Promise<void>;
  /** 回覆權限詢問 */
  approvalAnswer(id: string, answer: ApprovalAnswer): Promise<void>;
  /** 開新 session（清空對話＋自動命名） */
  newSession(): Promise<void>;
  /** 在指定專案下開新 session（側欄專案列 hover ＋；自動切換工作區） */
  newSessionInWorkspace(path: string): Promise<void>;
  /** 開啟指定專案下的某個 session（切換工作區＋resume 一步到位） */
  openSessionInWorkspace(path: string, name: string): Promise<void>;
  /** 刪除 session（刪到當前 session → 引擎自動開新的） */
  deleteSession(name: string): Promise<void>;
  /** 讀取報告全文（依檔名，防跳脫） */
  readReport(file: string): Promise<ReportContent>;
  /** 刪除報告（移到 pipeline-trash，可救回；列表即時更新） */
  deleteReport(file: string): Promise<void>;
  /** 贊助連結（configs/app.json 的 donateUrl；未設定回 null） */
  getDonateUrl(): Promise<string | null>;
  /** 開外部 https 連結（贊助／文件等） */
  openExternal(url: string): Promise<void>;
  /** 檢查席位連線狀態（由 main process 執行，有 API key） */
  checkSeatConnection(role: "coder" | "viewer" | "tester"): Promise<"connected" | "disconnected" | "unknown">;
  sandboxList(): Promise<SandboxSummary[]>;
  sandboxDiff(id: string): Promise<string>;
  sandboxMerge(id: string): Promise<string>;
  sandboxPrune(id: string): Promise<void>;
  sandboxRollback(): Promise<void>;
  /** 切換介面語言（zh-TW | en）——引擎訊息與 UI 同步切換 */
  setLang(lang: "zh-TW" | "en"): Promise<void>;
  /** 在 Finder 顯示報告資料夾 */
  revealReports(): Promise<void>;
  /** 供應商設定（apiKey/baseUrl/模型目錄）＋env key 狀態 */
  getProviderSettings(): Promise<{
    providers: Record<string, { apiKey?: string; baseUrl?: string; models?: string[] }>;
    envKeys: Record<string, boolean>;
    /** 新存的 key 用什麼方式保存：keychain＝macOS 鑰匙圈加密；plaintext＝明文 */
    keyStorage: "keychain" | "plaintext";
    /** 目前以明文存放的供應商 */
    plaintextKeys: string[];
    /** 有密文但解不開的供應商（需重新輸入） */
    unreadableKeys: string[];
  }>;
  /** 保存供應商設定（寫 configs/providers.json＋熱重建 registry） */
  saveProviderSettings(
    provider: string,
    data: { apiKey?: string; baseUrl?: string; models?: string[] },
  ): Promise<void>;
  /** 拉供應商可用模型清單（GET /models） */
  getAvailableModels(provider: string): Promise<string[]>;
  /** 在 Finder 顯示供應商設定檔 */
  revealProviders(): Promise<void>;
  /** 工作區狀態（清單＋當前） */
  getWorkspaces(): Promise<{ list: string[]; current: string }>;
  /** 用系統資料夾選擇器加入專案並切換 */
  addWorkspace(): Promise<string | null>;
  /** 列工作區檔案（子路徑；防跳脫） */
  listWorkspaceFiles(sub?: string): Promise<{ name: string; type: "dir" | "file"; size: number }[]>;
  /** 讀工作區檔案內容（文字檔；300KB 上限） */
  readWorkspaceFile(sub: string): Promise<{ name: string; content: string; truncated: boolean }>;
  /** 在工作區執行指令（bash；60 秒逾時；安全規則） */
  runWorkspaceCommand(cmd: string): Promise<{ output: string; code: number }>;
  // ── 真互動終端機（node-pty；多終端機，id 由右欄分割 pane 決定） ──
  /** 開新 pty（zsh，cwd＝當前工作區）；已存在則只調整尺寸 */
  ptyCreate(id: string, cols: number, rows: number): Promise<void>;
  ptyWrite(id: string, data: string): Promise<void>;
  ptyResize(id: string, cols: number, rows: number): Promise<void>;
  /** 重放輸出緩衝（panel 重開/頁面重載時把歷史灌回 xterm） */
  ptyReplay(id: string): Promise<string>;
  ptyAlive(id: string): Promise<boolean>;
  ptyKill(id: string): Promise<void>;
  /** pty 輸出流（訂閱要先於 ptyReplay，避免漏掉交界資料） */
  onPtyData(cb: (id: string, data: string) => void): () => void;
  /** 程序結束（exit code） */
  onPtyExit(cb: (id: string, code: number) => void): () => void;
  /** 切換工作區（session／報告／沙箱跟著走） */
  switchWorkspace(path: string): Promise<void>;
  /** 各供應商 API key 是否已設定（設定頁「模型」分頁） */
  providerKeyStatus(): Promise<Record<string, boolean>>;
}
