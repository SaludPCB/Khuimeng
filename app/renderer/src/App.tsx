import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bridge } from "./bridge";
import { setUiLang, ui } from "./ui-i18n";
import type {
  ApprovalMode,
  EngineEvent,
  ReportMeta,
  ReportContent,
  SessionSummary,
  UiLang,
  WireMessage,
  WireSeat,
} from "../../shared/protocol";
import { ChatStream } from "./components/ChatStream";
import { Composer } from "./components/Composer";
import { Sidebar } from "./components/Sidebar";
import { RightPanel } from "./components/RightPanel";
import { Header } from "./components/Header";
import { HelpModal } from "./components/Modals";
import { SettingsModal } from "./components/SettingsModal";
import { StatusBar } from "./components/StatusBar";
import { XIcon } from "./components/Icons";
import { shortModel } from "./model-name";
import type { RightIntent } from "./components/RightPanel";

import { ApprovalModal, DiffModal, ReportViewer } from "./components/Modals";

export interface StatusState {
  cwd: string;
  mock: boolean;
  lang: string;
  sessionName: string;
  mode: ApprovalMode;
  seats: WireSeat[];
  version: string;
  wsList: string[];
  /** 重開的舊對話上次由別的模型回答時＝當時的模型（提示用） */
  sessionModel?: string;
}

export function App() {
  const [messages, setMessages] = useState<WireMessage[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [approval, setApproval] = useState<{ id: string; detail: string } | null>(null);
  const [status, setStatus] = useState<StatusState | null>(null);
  const [reports, setReports] = useState<ReportMeta[]>([]);
  const [sessions, setSessions] = useState<Record<string, SessionSummary[]>>({});
  const [reportView, setReportView] = useState<ReportContent | null>(null);
  const [diffView, setDiffView] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  // 舊對話的模型提示被關掉時記下「session＋模型」組合——同一組合不再囉嗦，換對話或換模型才重新出現
  const [dismissedHint, setDismissedHint] = useState("");
  // 外觀（dsh 對齊：淺色／深色／跟隨系統）＋會話字號
  const [theme, setTheme] = useState<"light" | "dark" | "system">(
    () => (localStorage.getItem("khuimeng.theme") as "light" | "dark" | "system") || "system",
  );
  const [chatFont, setChatFont] = useState(
    () => Number(localStorage.getItem("khuimeng.chatFont")) || 14,
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = theme === "system" ? (mq.matches ? "dark" : "light") : theme;
      document.documentElement.dataset.theme = resolved;
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.setProperty("--chat-font-size", `${chatFont}px`);
    localStorage.setItem("khuimeng.chatFont", String(chatFont));
  }, [chatFont]);

  const send = useCallback((text: string) => {
    void bridge().input(text);
  }, []);

  useEffect(() => {
    const off = bridge().onEvent((e: EngineEvent) => {
      switch (e.type) {
        case "messages":
          setMessages(e.messages);
          break;
        case "busy":
          setBusy(e.role);
          break;
        case "approval":
          setApproval({ id: e.id, detail: e.detail });
          break;
        case "status":
          setUiLang(e.lang as UiLang); // 先同步 UI 字串語言，再觸發重繪
          document.title = ui("appName"); // 視窗標題跟隨語言（三體動工／Khuimeng Harness）
          setStatus({
            cwd: e.cwd,
            mock: e.mock,
            lang: e.lang,
            sessionName: e.sessionName,
            mode: e.mode,
            seats: e.seats,
            wsList: e.wsList,
            version: e.version,
            sessionModel: e.sessionModel,
          });
          break;
        case "reports":
          setReports(e.reports);
          break;
        case "sessions":
          setSessions(e.byWorkspace);
          break;
      }
    });
    void bridge().init();
    // 還原上次選擇的介面語言（localStorage），引擎訊息同步切換
    const saved = localStorage.getItem("khuimeng.lang");
    if (saved === "en" || saved === "zh-TW") void bridge().setLang(saved);
    return off;
  }, []);

  // ⌘,（macOS 標準設定快速鍵）開啟設定頁
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        setShowSettings(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 原生 app menu 的「設定 ⌘,」（main process 推播 menu:settings 過來）
  useEffect(() => bridge().onMenuSettings(() => setShowSettings(true)), []);
  // 原生 app menu 的「說明 ⌘?」（main process 推播 menu:help 過來）
  useEffect(() => bridge().onMenuHelp(() => setShowHelp(true)), []);

  // ⌘P＝工作區文件、⌘`＝終端機（dsh 對齊）：開右欄並在當前 pane 切到該工具
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === "p" || e.key === "P") {
        e.preventDefault();
        setRbOpen(true);
        setRbIntent({ view: "files", n: ++intentSeq.current });
      } else if (e.key === "`") {
        e.preventDefault();
        setRbOpen(true);
        setRbIntent({ view: "term", n: ++intentSeq.current });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 全域 ESC：關檢視 modal → 回拒權限 → 中斷執行（與 TUI 的 ESC 語義同階）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (reportView) {
        setReportView(null);
        return;
      }
      if (diffView) {
        setDiffView(null);
        return;
      }
      if (showSettings) {
        setShowSettings(false);
        return;
      }
      if (showHelp) {
        setShowHelp(false);
        return;
      }
      if (approval) {
        void bridge().approvalAnswer(approval.id, "no");
        setApproval(null);
        return;
      }
      if (busy) void bridge().interrupt();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [approval, busy, reportView, diffView, showSettings, showHelp]);

  const answer = useCallback(
    (a: "yes" | "always" | "no") => {
      setApproval((cur) => {
        if (cur) void bridge().approvalAnswer(cur.id, a);
        return null;
      });
    },
    [],
  );

  const openReport = useCallback((file: string) => {
    bridge()
      .readReport(file)
      .then(setReportView)
      .catch((e: Error) => alert(e.message));
  }, []);

  const openDiff = useCallback((id: string) => {
    bridge()
      .sandboxDiff(id)
      .then(setDiffView)
      .catch((e: Error) => alert(e.message));
  }, []);

  const deleteReport = useCallback((file: string) => {
    if (!confirm(ui("delReportConfirm", { file }))) return;
    bridge()
      .deleteReport(file)
      .catch((e: Error) => alert(e.message));
  }, []);

  // ── 三欄佈局（deepseek-harness ui-layout columns.ts 契約移植，Apache-2.0） ──
  // 縮窗順序：右欄先縮 → 右欄消失 → 中間才低於 CENTER_MIN；側欄永不讓步（可收成 rail）。
  const CENTER_MIN = 400;
  const SB_MIN = 264, SB_MAX = 420, SB_DEFAULT = 280, SB_RAIL = 56;
  const RB_MIN = 300, RB_MAX_RATIO = 0.7, RB_DEFAULT_RATIO = 0.45;
  /** 視窗低於此寬 → 側欄自動收成 rail（dsh SIDEBAR_AUTO_COLLAPSE） */
  const SB_AUTO_COLLAPSE = 1024;

  const [sbPref, setSbPref] = useState(
    () => Number(localStorage.getItem("khuimeng.sbW")) || SB_DEFAULT,
  );
  const [sbCollapsed, setSbCollapsed] = useState(() => window.innerWidth < 1024);
  // 右欄預設關閉——對話優先（ChatGPT/Claude 式）；右緣把手或 ⌘P/⌘` 直接開
  const [rbOpen, setRbOpen] = useState(false);
  const [rbPref, setRbPref] = useState(
    () => Number(localStorage.getItem("khuimeng.rpW")) || 420,
  );
  // 右欄分割（dsh 式雙 pane）——分割時右欄加寬，兩個 pane 各自 ≥320
  const [rbSplit, setRbSplit] = useState(false);
  const [rbIntent, setRbIntent] = useState<RightIntent | null>(null);
  const intentSeq = useRef(0);
  const [frameW, setFrameW] = useState(() => window.innerWidth);

  useEffect(() => {
    const onResize = () => setFrameW(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 自動收合：視窗跨過 1024 邊界時側欄自動收成 rail／展開（dsh 行為）
  const prevW = useRef(frameW);
  useEffect(() => {
    const crossed = (prevW.current < SB_AUTO_COLLAPSE) !== (frameW < SB_AUTO_COLLAPSE);
    prevW.current = frameW;
    if (crossed) setSbCollapsed(frameW < SB_AUTO_COLLAPSE);
  }, [frameW]);

  // dsh computeColumns：右欄先縮到 RB_MIN，再縮到 0；center 保 400
  const { sbW, rbW } = useMemo(() => {
    const s = sbCollapsed
      ? SB_RAIL
      : Math.min(SB_MAX, Math.max(SB_MIN, sbPref));
    const avail = frameW - s - CENTER_MIN;
    let rb = 0;
    if (rbOpen && avail >= RB_MIN) {
      let want = Math.max(RB_MIN, Math.round(Math.min(rbPref, frameW * RB_MAX_RATIO)));
      if (rbSplit) {
        // 雙 pane：至少 640（各 320），最多 960；仍受 max 比例與可用寬限制
        want = Math.max(want, Math.min(Math.round(frameW * 0.66), 960));
      }
      rb = Math.min(avail, want);
    }
    return { sbW: s, rbW: rb };
  }, [frameW, sbPref, sbCollapsed, rbOpen, rbPref, rbSplit]);

  const startResize = useCallback(
    (side: "sb" | "rp") => (e: React.PointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = side === "sb" ? sbPref : rbPref;
      const min = side === "sb" ? SB_MIN : RB_MIN;
      const max = side === "sb" ? SB_MAX : Math.round(window.innerWidth * RB_MAX_RATIO);
      const onMove = (ev: PointerEvent) => {
        const delta = side === "sb" ? ev.clientX - startX : startX - ev.clientX;
        const next = Math.min(max, Math.max(min, startW + delta));
        if (side === "sb") setSbPref(next);
        else {
          setRbPref(next);
          setRbOpen(true);
        }
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        document.documentElement.classList.remove("col-resizing");
        localStorage.setItem(
          side === "sb" ? "khuimeng.sbW" : "khuimeng.rpW",
          String(side === "sb" ? sbPref : rbPref),
        );
      };
      document.documentElement.classList.add("col-resizing");
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [sbPref, rbPref],
  );

  if (!status) {
    return <div className="boot">{ui("booting")}</div>;
  }

  // ZCode 式標題：視窗標題列顯示「第一句話」內容標題（找不到才退回技術名）
  const curList = sessions[status.cwd] ?? [];
  const sessionTitle =
    curList.find((s) => s.name === status.sessionName)?.preview || status.sessionName;

  const coderModel = status.seats[0]?.model ?? "";
  const seatModels: Record<string, string> = Object.fromEntries(
    status.seats.map((s) => [s.role, s.model]),
  );
  // 舊對話提示：重開的 session 上次由別的模型回答 → 提示＋一鍵切回（不自動切換，由使用者決定）
  const hintKey = status.sessionModel ? `${status.sessionName}:${status.sessionModel}:${coderModel}` : "";
  const modelHint =
    status.sessionModel && status.sessionModel !== coderModel && dismissedHint !== hintKey
      ? status.sessionModel
      : undefined;

  return (
    <div className="shell">
      <div
        className={`app ${sbCollapsed ? "rail" : ""}`}
        style={{ "--sb-w": `${sbW}px`, "--rp-w": `${rbW}px` } as React.CSSProperties}
      >
          <Header
          sessionName={sessionTitle}
          coderModel={coderModel}
          rbOpen={rbOpen}
          onTogglePanel={() => setRbOpen((v) => !v)}
          onOpenSettings={() => setShowSettings(true)}
          onReveal={() => void bridge().revealReports()}
          onOpenHelp={() => setShowHelp(true)}
        />
        <Sidebar
          wsSessions={sessions}
          sessionName={status.sessionName}
          workspaces={status.wsList}
          workspace={status.cwd}
          collapsed={sbCollapsed}
          disabled={busy !== null || approval !== null}
          onNewSession={() => void bridge().newSession()}
          onNewSessionIn={(w) => void bridge().newSessionInWorkspace(w)}
          onOpenSessionIn={(w, name) => void bridge().openSessionInWorkspace(w, name)}
          onOpenSettings={() => setShowSettings(true)}
          onAddProject={() => void bridge().addWorkspace()}
          onSwitchWorkspace={(w) => void bridge().switchWorkspace(w)}
          onToggleCollapse={() => setSbCollapsed((v) => !v)}
        />
        {sbW > SB_RAIL + 1 && (
          <div className="splitter splitter-l" onPointerDown={startResize("sb")} title={ui("dragSidebar")} />
        )}
        <main className="center">
          <ChatStream
            messages={messages}
            busy={busy}
            waitingApproval={approval !== null}
            seatModels={seatModels}
            onOpenReport={openReport}
          />
          {modelHint && (
            <div className="model-hint" role="status">
              <span className="model-hint-text">
                {ui("modelHint", { old: shortModel(modelHint), cur: shortModel(coderModel) })}
              </span>
              <button
                type="button"
                className="model-hint-switch"
                title={modelHint}
                onClick={() => send(`/model coder ${modelHint}`)}
              >
                {ui("modelHintSwitch", { old: shortModel(modelHint) })}
              </button>
              <button
                type="button"
                className="icon-btn"
                title={ui("modelHintClose")}
                aria-label={ui("modelHintClose")}
                onClick={() => setDismissedHint(hintKey)}
              >
                <XIcon size={12} />
              </button>
            </div>
          )}
          <Composer
            busy={busy}
            approvalMode={status.mode}
            onSetMode={(m) => send(`/mode ${m}`)}
            coderModel={coderModel}
            coderProvider={status.seats[0]?.provider ?? "nvidia"}
            onSend={send}
            onInterrupt={() => void bridge().interrupt()}
          />
        </main>
        {rbW > 0 && (
          <>
            <div className="splitter splitter-r" onPointerDown={startResize("rp")} title={ui("dragRightPanel")} />
            <RightPanel
              reports={reports}
              disabled={busy !== null || approval !== null}
              workspace={status.cwd}
              sessionName={status.sessionName}
              onClose={() => setRbOpen(false)}
              onOpenReport={openReport}
              onDeleteReport={deleteReport}
              onOpenDiff={openDiff}
              onSplitChange={setRbSplit}
              intent={rbIntent}
            />
          </>
        )}
        {rbW === 0 && (
          <button
            type="button"
            className="rightbar-reopen"
            onClick={() => setRbOpen(true)}
            title={ui("tabGovernance")}
          >
            ‹
          </button>
        )}
        <StatusBar status={status} />
        {approval && <ApprovalModal detail={approval.detail} onAnswer={answer} />}
        {reportView && <ReportViewer content={reportView} onClose={() => setReportView(null)} />}
        {diffView && <DiffModal text={diffView} onClose={() => setDiffView(null)} />}
        {showSettings && (
          <SettingsModal
            seats={status.seats}
            lang={status.lang as UiLang}
            mode={status.mode}
            theme={theme}
            chatFont={chatFont}
            sessionName={status.sessionName}
            version={status.version}
            onClose={() => setShowSettings(false)}
            onCommand={send}
            onSetLang={(l) => {
              localStorage.setItem("khuimeng.lang", l);
              setUiLang(l);
              void bridge().setLang(l);
            }}
            onSetTheme={(t) => {
              localStorage.setItem("khuimeng.theme", t);
              setTheme(t);
            }}
            onSetChatFont={setChatFont}
          />
        )}
        {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
      </div>
    </div>
  );
}
