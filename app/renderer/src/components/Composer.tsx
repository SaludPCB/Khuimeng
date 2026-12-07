import { useEffect, useRef, useState } from "react";
import type { ApprovalMode } from "../../../shared/protocol";
import { bridge } from "../bridge";
import { ui, type UiKey } from "../ui-i18n";
import { ArrowUpIcon, ChevronDownIcon, ShieldIcon } from "./Icons";
import { MODEL_CATALOG } from "./SeatCard";

// 說明文字走 ui-i18n（cmd* key）——介面切 English 時跟著換
export const COMMANDS: { cmd: string; descKey: UiKey }[] = [
  { cmd: "/viewer", descKey: "cmdViewer" },
  { cmd: "/tester", descKey: "cmdTester" },
  { cmd: "/task ", descKey: "cmdTask" },
  { cmd: "/ask ", descKey: "cmdAsk" },
  { cmd: "/model ", descKey: "cmdModel" },
  { cmd: "/provider ", descKey: "cmdProvider" },
  { cmd: "/mode ", descKey: "cmdMode" },
  { cmd: "/undo", descKey: "cmdUndo" },
  { cmd: "/retry", descKey: "cmdRetry" },
  { cmd: "/worktree ", descKey: "cmdWorktree" },
  { cmd: "/rollback ", descKey: "cmdRollback" },
  { cmd: "/skills", descKey: "cmdSkills" },
  { cmd: "/sessions", descKey: "cmdSessions" },
  { cmd: "/resume ", descKey: "cmdResume" },
  { cmd: "/rename ", descKey: "cmdRename" },
  { cmd: "/seats", descKey: "cmdSeats" },
  { cmd: "/reports", descKey: "cmdReports" },
  { cmd: "/clear", descKey: "cmdClear" },
  { cmd: "/help", descKey: "cmdHelp" },
  { cmd: "/exit", descKey: "cmdExit" },
];

/**
 * 撰寫模式（ZCode 式一體框內的左側徽章）：
 *   chat   → 原文送給 Coder 對話
 *   viewer → 有字＝/ask viewer <字>（會診）；留空 Enter＝/viewer（正式審查報告）
 *   tester → 有字＝/ask tester <字>（會診）；留空 Enter＝/tester（正式驗收報告）
 *   task   → /task <字>（可勾沙箱）
 * 斜線指令永遠原樣送出，不受模式影響。
 */
type ComposerMode = "chat" | "viewer" | "tester" | "task";

const MODES: {
  id: ComposerMode;
  letter: string;
  label: string;
  hotkey: string;
  digit: string;
  hintKey: UiKey;
}[] = [
  { id: "chat", letter: "C", label: "Coder", hotkey: "⌘1", digit: "1", hintKey: "hintChat" },
  { id: "viewer", letter: "V", label: "Viewer", hotkey: "⌘2", digit: "2", hintKey: "hintViewer" },
  { id: "tester", letter: "T", label: "Tester", hotkey: "⌘3", digit: "3", hintKey: "hintTester" },
  { id: "task", letter: "P", label: "Pipeline", hotkey: "⌘4", digit: "4", hintKey: "hintTask" },
];

export function Composer({
  busy,
  approvalMode,
  onSetMode,
  coderModel,
  coderProvider,
  onSend,
  onInterrupt,
}: {
  busy: string | null;
  approvalMode: ApprovalMode;
  onSetMode: (m: ApprovalMode) => void;
  coderModel: string;
  coderProvider: string;
  onSend: (text: string) => void;
  onInterrupt: () => void;
}) {
  const [value, setValue] = useState("");
  const [mode, setMode] = useState<ComposerMode>("chat");
  const [sandbox, setSandbox] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [coderModels, setCoderModels] = useState<string[]>([]);
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Coder 的模型下拉：內建目錄 ∪ 供應商已存目錄 ∪ 當前模型（選擇後送 /model coder）
  useEffect(() => {
    bridge()
      .getProviderSettings()
      .then((d) => {
        const set = new Set<string>();
        if (coderProvider === "nvidia") MODEL_CATALOG.forEach((m) => set.add(m.id));
        (d.providers[coderProvider]?.models ?? []).forEach((m) => set.add(m));
        if (coderModel) set.add(coderModel);
        setCoderModels([...set]);
      })
      .catch(() => setCoderModels(coderModel ? [coderModel] : []));
  }, [coderProvider, coderModel]);

  // 自動長高（ZCode 式：文字區在上、工具列在框內底部）
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.max(56, Math.min(ta.scrollHeight, 200))}px`;
  }, [value]);

  // ⌘1-4（ctrl 亦通）切換撰寫模式
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const m = MODES.find((x) => x.digit === e.key);
      if (m) {
        e.preventDefault();
        setMode(m.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const suggestions = value.startsWith("/")
    ? COMMANDS.filter((c) => c.cmd.startsWith(value.trim()) && value.trim() !== c.cmd.trim())
    : [];

  const canSubmit =
    !busy &&
    (mode === "viewer" || mode === "tester"
      ? true
      : value.trim().length > 0);

  const submit = () => {
    const text = value.trim();
    if (busy) return;
    // 斜線指令永遠原樣送出——不受撰寫模式影響
    if (text.startsWith("/")) {
      onSend(text);
    } else if (mode === "task") {
      if (!text) return;
      onSend(sandbox ? `/task ${text} --sandbox` : `/task ${text}`);
    } else if (mode === "viewer") {
      onSend(text ? `/ask viewer ${text}` : "/viewer");
    } else if (mode === "tester") {
      onSend(text ? `/ask tester ${text}` : "/tester");
    } else {
      if (!text) return;
      onSend(text);
    }
    setHistory((h) => (h[h.length - 1] === text ? h : [...h, text]));
    setHistoryIdx(-1);
    setValue("");
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
      return;
    }
    if (e.key === "Tab" && suggestions.length > 0) {
      e.preventDefault();
      setValue(suggestions[0].cmd);
      return;
    }
    if (e.key === "ArrowUp" && history.length > 0) {
      e.preventDefault();
      const next = historyIdx < 0 ? history.length - 1 : Math.max(0, historyIdx - 1);
      setHistoryIdx(next);
      setValue(history[next] ?? "");
      return;
    }
    if (e.key === "ArrowDown" && historyIdx >= 0) {
      e.preventDefault();
      const next = historyIdx + 1;
      if (next >= history.length) {
        setHistoryIdx(-1);
        setValue("");
      } else {
        setHistoryIdx(next);
        setValue(history[next] ?? "");
      }
    }
  };

  const currentHint = ui(MODES.find((m) => m.id === mode)?.hintKey ?? "hintChat");

  return (
    <div className="composer">
      {suggestions.length > 0 && (
        <div className="suggest">
          {suggestions.map((c) => (
            <button
              key={c.cmd}
              type="button"
              className="suggest-item"
              onClick={() => setValue(c.cmd)}
            >
              <code>{c.cmd.trim()}</code>
              <span>{ui(c.descKey)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="composer-box">
        <textarea
          ref={taRef}
          value={value}
          rows={1}
          placeholder={busy ? ui("busyPlaceholder") : currentHint}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          spellCheck={false}
        />
        <div className="composer-toolbar">
          <div className="toolbar-left">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`mode-chip mode-${m.id} ${mode === m.id ? "mode-on" : ""}`}
                onClick={() => setMode(m.id)}
                title={`${m.label}（${m.hotkey}）`}
              >
                <span className={`mode-badge mb-${m.id}`}>{m.letter}</span>
              </button>
            ))}
            {/* 工具權限下拉（ZCode 對齊：框內左下、盾牌 icon＋狀態色）
                select 透明覆蓋整塊——點盾牌、文字或箭頭都會打開原生選單 */}
            <span className={`perm-wrap perm-${approvalMode}`} title={ui("permTitle")}>
              <ShieldIcon size={13} />
              <span className="perm-label">
                {approvalMode === "ask"
                  ? ui("permAsk")
                  : approvalMode === "semi"
                    ? ui("permSemi")
                    : ui("permAuto")}
              </span>
              <ChevronDownIcon size={11} />
              <select
                className="perm-select"
                value={approvalMode}
                disabled={busy !== null}
                onChange={(e) => onSetMode(e.target.value as ApprovalMode)}
                aria-label={ui("permTitle")}
              >
                <option value="ask">{ui("permAsk")}</option>
                <option value="semi">{ui("permSemi")}</option>
                <option value="auto">{ui("permAuto")}</option>
              </select>
            </span>
            {mode === "task" && (
              <label className="sandbox-toggle" title={ui("sandboxTitle")}>
                <input
                  type="checkbox"
                  checked={sandbox}
                  onChange={(e) => setSandbox(e.target.checked)}
                />
                {ui("sandboxToggle")}
              </label>
            )}
          </div>
          <div className="toolbar-right">
            <select
              className="composer-model"
              value={coderModel}
              disabled={busy !== null}
              title={ui("modelPickTitle", { model: coderModel })}
              onChange={(e) => {
                const m = e.target.value;
                if (m && m !== coderModel) onSend(`/model coder ${m}`);
              }}
            >
              {(coderModels.includes(coderModel) ? coderModels : [coderModel, ...coderModels]).map(
                (m) => (
                  <option key={m} value={m}>
                    {m.split("/").pop()}
                  </option>
                ),
              )}
            </select>
            {busy ? (
              <button
                type="button"
                className="send-circle stop"
                onClick={onInterrupt}
                title={ui("stopTitle")}
              >
                <span className="stop-square" />
              </button>
            ) : (
              <button
                type="button"
                className="send-circle"
                onClick={submit}
                disabled={!canSubmit}
                title={ui("sendTitle")}
              >
                <ArrowUpIcon size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
