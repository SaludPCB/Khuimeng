import { useCallback, useEffect, useRef, useState } from "react";
import { bridge } from "../bridge";
import { ui } from "../ui-i18n";
import { ModalShell } from "./Modals";
import type { ReportMeta, SandboxSummary } from "../../../shared/protocol";
import { FolderIcon, SettingsIcon, TermIcon } from "./Icons";
import { TermPane } from "./TermPane";

type View = "home" | "governance" | "sandbox" | "files" | "term";

interface Pane {
  id: number;
  view: View;
}

/** App 層快速鍵（⌘P 文件／⌘` 終端機）要右欄開到哪個工具 */
export interface RightIntent {
  view: "files" | "term";
  n: number;
}

function VerdictChip({ verdict }: { verdict: string }) {
  const cls =
    verdict === "approve" || verdict === "pass"
      ? "v-green"
      : verdict === "request_changes" || verdict === "blocked"
        ? "v-red"
        : "v-gray";
  return <span className={`verdict-chip ${cls}`}>{verdict}</span>;
}

/** 工作區文件瀏覽（每個 pane 自帶目錄／檔案檢視狀態，可並存） */
function FilesPane({ workspace }: { workspace: string }) {
  const [sub, setSub] = useState("");
  const [entries, setEntries] = useState<{ name: string; type: "dir" | "file"; size: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fileView, setFileView] = useState<{ name: string; content: string; truncated: boolean } | null>(
    null,
  );

  const load = useCallback((dir: string) => {
    setLoading(true);
    setErr(null);
    bridge()
      .listWorkspaceFiles(dir)
      .then((list) => {
        setEntries(list);
        setSub(dir);
      })
      .catch((e: Error) => {
        setEntries([]);
        setErr(e.message);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load("");
  }, [load]);

  const openFile = (name: string) => {
    const path = sub ? sub + "/" + name : name;
    bridge()
      .readWorkspaceFile(path)
      .then(setFileView)
      .catch((e: Error) => setFileView({ name, content: "! " + e.message, truncated: false }));
  };

  return (
    <div className="tab-body">
      <div className="files-crumb">
        <button
          type="button"
          className="prov-btn tiny"
          onClick={() => load(sub ? sub.split("/").slice(0, -1).join("/") : "")}
        >
          ↑ {ui("parentDir")}
        </button>
        <span className="files-path">
          {workspace.split("/").pop()}
          {sub ? "/" + sub : ""}
        </span>
      </div>
      {loading ? (
        <div className="side-empty">…</div>
      ) : err ? (
        <div className="prov-err">{err}</div>
      ) : entries.length === 0 ? (
        <div className="side-empty">{ui("emptyDir")}</div>
      ) : (
        <div className="files-list">
          {entries.map((e) => (
            <button
              key={e.name}
              type="button"
              className="file-row"
              onClick={() =>
                e.type === "dir" ? load(sub ? sub + "/" + e.name : e.name) : openFile(e.name)
              }
              title={e.type === "file" ? e.size + " bytes" : ""}
            >
              <span className="file-ico">{e.type === "dir" ? "▸" : "·"}</span>
              <span className="file-name">{e.name}</span>
              {e.type === "file" && <span className="file-size">{e.size}</span>}
            </button>
          ))}
        </div>
      )}
      {fileView && (
        <ModalShell
          title={"📄 " + fileView.name + (fileView.truncated ? ui("fileTooLargeNote") : "")}
          onClose={() => setFileView(null)}
        >
          <pre className="file-view">{fileView.content}</pre>
        </ModalShell>
      )}
    </div>
  );
}

/** 治理：雙門檻狀態＋審查報告歷史（原「報告」分頁合併進來，少一個重複入口） */
function GovernancePane({
  reports,
  sessionName,
  onOpenReport,
  onDeleteReport,
}: {
  reports: ReportMeta[];
  sessionName: string;
  onOpenReport: (file: string) => void;
  onDeleteReport: (file: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "current">("current");
  const sessionReports = reports.filter((r) => r.session === sessionName);
  const latest = (role: string): ReportMeta | undefined => sessionReports.find((r) => r.role === role);
  const viewer = latest("viewer");
  const tester = latest("tester");
  const dualGate = !viewer && !tester
    ? ui("gateNotYet")
    : viewer?.verdict === "approve" && tester?.verdict === "pass"
      ? ui("gateDelivered")
      : viewer?.verdict === "request_changes" || tester?.verdict === "blocked"
        ? ui("gateChanges")
        : ui("gateWaiting");
  const shown = filter === "current" ? sessionReports : reports;

  return (
    <div className="tab-body">
      <div className={`gate-card gate-${dualGate === ui("gateDelivered") ? "ok" : "wait"}`}>
        <div className="gate-title">{ui("gateTitle")}</div>
        <div className="gate-state">{dualGate}</div>
      </div>
      <div className="governance-row">
        <div className="gov-role">{ui("viewerReview")}</div>
        {viewer ? (
          <button type="button" className="gov-line" onClick={() => onOpenReport(viewer.file)}>
            <VerdictChip verdict={viewer.verdict} />
            <span className="gov-file">it{viewer.iteration} · {viewer.file}</span>
          </button>
        ) : (
          <div className="side-empty">{ui("noViewerReport")}</div>
        )}
      </div>
      <div className="governance-row">
        <div className="gov-role">{ui("testerReview")}</div>
        {tester ? (
          <button type="button" className="gov-line" onClick={() => onOpenReport(tester.file)}>
            <VerdictChip verdict={tester.verdict} />
            <span className="gov-file">it{tester.iteration} · {tester.file}</span>
          </button>
        ) : (
          <div className="side-empty">{ui("noTesterReport")}</div>
        )}
      </div>
      {/* 報告歷史（原「報告」pane）：本 session／全部 */}
      <div className="report-filter">
        <button
          type="button"
          className={`chip ${filter === "current" ? "chip-on" : ""}`}
          onClick={() => setFilter("current")}
        >
          {ui("filterCurrent")}
        </button>
        <button
          type="button"
          className={`chip ${filter === "all" ? "chip-on" : ""}`}
          onClick={() => setFilter("all")}
        >
          {ui("filterAll")}
        </button>
      </div>
      {shown.length === 0 ? (
        <div className="side-empty">
          {filter === "current" ? ui("reportsEmptyCurrent") : ui("reportsEmptyAll")}
        </div>
      ) : (
        shown.map((r) => (
          <div
            key={r.file}
            className="report-row"
            role="button"
            tabIndex={0}
            onClick={() => onOpenReport(r.file)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onOpenReport(r.file);
            }}
            title={r.file}
          >
            <span className={`role-tag role-${r.role}`}>
              {r.role.charAt(0).toUpperCase() + r.role.slice(1)}
            </span>
            <VerdictChip verdict={r.verdict} />
            <span className="report-iter">it{r.iteration}</span>
            <span className="report-time">{r.updatedAt.slice(5, 16)}</span>
            {/* ✕ 收進列內（絕對定位在列的右緣），不再多佔外面一排空白 */}
            <button
              type="button"
              className="report-del"
              title={ui("delReportTitle", { file: r.file })}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteReport(r.file);
              }}
            >
              ✕
            </button>
          </div>
        ))
      )}
      <div className="side-hint">{ui("govHint")}</div>
    </div>
  );
}

/** 沙箱（git worktree）：diff／merge／prune／rollback */
function SandboxPane({
  disabled,
  onOpenDiff,
}: {
  disabled: boolean;
  onOpenDiff: (id: string) => void;
}) {
  const [sandboxes, setSandboxes] = useState<SandboxSummary[]>([]);

  useEffect(() => {
    bridge().sandboxList().then(setSandboxes).catch(() => undefined);
  }, []);

  const doMerge = (id: string) => {
    if (confirm(ui("mergeConfirm", { id }))) {
      bridge()
        .sandboxMerge(id)
        .then((out) => alert(out))
        .catch((e: Error) => alert(e.message));
    }
  };
  const doPrune = (id: string) => {
    if (confirm(ui("pruneConfirm", { id }))) {
      bridge()
        .sandboxPrune(id)
        .catch((e: Error) => alert(e.message));
    }
  };
  const doRollback = () => {
    if (confirm(ui("rollbackConfirm"))) {
      bridge()
        .sandboxRollback()
        .catch((e: Error) => alert(e.message));
    }
  };

  return (
    <div className="tab-body">
      <button type="button" className="btn small" onClick={doRollback} disabled={disabled}>
        {ui("rollbackLast")}
      </button>
      {sandboxes.length === 0 ? (
        <div className="side-empty">{ui("noSandboxes")}</div>
      ) : (
        sandboxes.map((sb) => (
          <div key={sb.id} className="sandbox-row">
            <div className="sandbox-line">
              <code>{sb.id}</code>
              <span className={`dirty-chip ${sb.dirty ? "dirty" : "clean"}`}>
                {sb.dirty ? "dirty" : "clean"}
              </span>
              <span className="sandbox-ckpt">{sb.checkpoints}</span>
            </div>
            <div className="sandbox-actions">
              <button type="button" className="prov-btn tiny" onClick={() => onOpenDiff(sb.id)} disabled={disabled}>
                diff
              </button>
              <button type="button" className="prov-btn tiny" onClick={() => doMerge(sb.id)} disabled={disabled}>
                merge
              </button>
              <button type="button" className="prov-btn tiny danger" onClick={() => doPrune(sb.id)} disabled={disabled}>
                prune
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

/** 工具卡首頁（dsh 對齊：圖示＋標題＋說明＋快捷鍵） */
function ToolCards({ onOpen }: { onOpen: (v: View) => void }) {
  return (
    <div className="tool-cards">
      <button type="button" className="tool-card" onClick={() => onOpen("files")}>
        <span className="tool-ico t-yellow"><FolderIcon size={16} /></span>
        <span className="tool-txt">
          <span className="tool-title">{ui("cardFilesTitle")}</span>
          <span className="tool-desc">{ui("cardFilesDesc")}</span>
        </span>
        <span className="tool-kbd">⌘P</span>
      </button>
      <button type="button" className="tool-card" onClick={() => onOpen("term")}>
        <span className="tool-ico t-green"><TermIcon size={16} /></span>
        <span className="tool-txt">
          <span className="tool-title">{ui("cardTermTitle")}</span>
          <span className="tool-desc">{ui("cardTermDesc")}</span>
        </span>
        <span className="tool-kbd">⌘`</span>
      </button>
      <button type="button" className="tool-card" onClick={() => onOpen("governance")}>
        <span className="tool-ico t-cyan"><SettingsIcon size={16} /></span>
        <span className="tool-txt">
          <span className="tool-title">{ui("cardGovTitle")}</span>
          <span className="tool-desc">{ui("cardGovDesc")}</span>
        </span>
      </button>
      <button type="button" className="tool-card" onClick={() => onOpen("sandbox")}>
        <span className="tool-ico t-blue"><FolderIcon size={16} /></span>
        <span className="tool-txt">
          <span className="tool-title">{ui("cardSandboxTitle")}</span>
          <span className="tool-desc">{ui("cardSandboxDesc")}</span>
        </span>
      </button>
    </div>
  );
}

/**
 * 右欄工作區（dsh 對齊）：可分割成兩個 pane，各自開文件／終端／治理／報告／沙箱。
 * pane 生命週期：✕ 關掉該 pane（最後一個 → 整個右欄收起）；⧉ 分割第二個 pane。
 */
export function RightPanel({
  reports,
  disabled,
  workspace,
  sessionName,
  onClose,
  onOpenReport,
  onDeleteReport,
  onOpenDiff,
  onSplitChange,
  intent,
}: {
  reports: ReportMeta[];
  disabled: boolean;
  workspace: string;
  sessionName: string;
  onClose: () => void;
  onOpenReport: (file: string) => void;
  onDeleteReport: (file: string) => void;
  onOpenDiff: (id: string) => void;
  onSplitChange: (split: boolean) => void;
  intent: RightIntent | null;
}) {
  const [panes, setPanes] = useState<Pane[]>([{ id: 1, view: "home" }]);
  const [activePane, setActivePane] = useState(1);
  const nextId = useRef(2);
  const lastIntent = useRef(0);

  useEffect(() => {
    onSplitChange(panes.length > 1);
  }, [panes.length, onSplitChange]);

  const setView = useCallback((id: number, view: View) => {
    setPanes((ps) => ps.map((p) => (p.id === id ? { ...p, view } : p)));
  }, []);

  // ⌘P／⌘`：App 收到快速鍵後指定在當前 pane 開文件／終端機
  useEffect(() => {
    if (!intent || intent.n === lastIntent.current) return;
    lastIntent.current = intent.n;
    setView(activePane, intent.view);
  }, [intent, activePane, setView]);

  const split = () => {
    if (panes.length >= 2) return;
    const id = nextId.current++;
    setPanes((ps) => [...ps, { id, view: "home" }]);
    setActivePane(id);
  };

  const closePane = (id: number) => {
    const pane = panes.find((p) => p.id === id);
    if (pane?.view === "term") void bridge().ptyKill(`term-${id}`);
    const rest = panes.filter((p) => p.id !== id);
    if (rest.length === 0) {
      onClose();
      return;
    }
    setPanes(rest);
    if (activePane === id) setActivePane(rest[0].id);
  };

  const title = (v: View): string =>
    v === "governance"
      ? ui("tabGovernance")
      : v === "sandbox"
        ? ui("tabSandbox")
        : v === "files"
          ? ui("filesTab")
          : v === "term"
            ? ui("terminalTab")
            : ui("toolsTitle");

  return (
    <aside className={`right-panel${panes.length > 1 ? " split" : ""}`}>
      <div className="rp-panes">
        {panes.map((p) => (
          <section
            key={p.id}
            className={`rp-pane${p.id === activePane ? " active" : ""}`}
            onMouseDown={() => setActivePane(p.id)}
          >
            <div className="rp-pane-head">
              {p.view !== "home" && (
                <button
                  type="button"
                  className="icon-btn"
                  title={ui("backToTools")}
                  onClick={() => setView(p.id, "home")}
                >
                  ‹
                </button>
              )}
              <span className="rp-pane-title">{title(p.view)}</span>
              <span className="rp-pane-spacer" />
              {panes.length < 2 && (
                <button type="button" className="icon-btn" title={ui("splitPane")} onClick={split}>
                  ⧉
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                title={ui("closeTitle")}
                onClick={() => closePane(p.id)}
              >
                ✕
              </button>
            </div>
            <div className="rp-pane-body">
              {p.view === "home" && (
                <div className="tab-body">
                  <ToolCards onOpen={(v) => setView(p.id, v)} />
                </div>
              )}
              {p.view === "files" && <FilesPane workspace={workspace} />}
              {p.view === "term" && <TermPane termId={`term-${p.id}`} />}
              {p.view === "governance" && (
                <GovernancePane
                  reports={reports}
                  sessionName={sessionName}
                  onOpenReport={onOpenReport}
                  onDeleteReport={onDeleteReport}
                />
              )}
              {p.view === "sandbox" && <SandboxPane disabled={disabled} onOpenDiff={onOpenDiff} />}
            </div>
          </section>
        ))}
      </div>
    </aside>
  );
}
