import { useEffect, useRef, useState } from "react";
import type { WireMessage } from "../../../shared/protocol";
import { Markdown } from "../Markdown";
import { shortModel } from "../model-name";
import { ChevronDownIcon, ChevronRightIcon } from "./Icons";
import { ui } from "../ui-i18n";

function label(kind: WireMessage["kind"]): string {
  switch (kind) {
    case "user": return ui("you");
    case "system": return ui("system");
    case "error": return ui("error");
    case "task": return ui("task");
    default: return kind.charAt(0).toUpperCase() + kind.slice(1);
  }
}

/** 去掉引擎訊息自帶的 ▶ 前綴（改用可點擊的 chevron） */
const cleanLog = (s: string): string => s.replace(/^▶\s*/, "");

function Bubble({
  m,
  seatModels,
  onOpenReport,
}: {
  m: WireMessage;
  /** 各席位目前的模型——回覆的模型跟現在的不同才標示（舊對話看得出哪句是誰說的） */
  seatModels: Record<string, string>;
  onOpenReport: (file: string) => void;
}) {
  const rich = m.kind === "coder" || m.kind === "viewer" || m.kind === "tester";
  const otherModel = m.model && m.model !== seatModels[m.kind] ? m.model : undefined;
  // meta 內含報告檔名（如「已存 viewer_108_tui-chat_tui.md」）→ 整列變可點，開全文檢視
  const reportFile = m.meta?.match(/([\w\u4e00-\u9fff][\w\u4e00-\u9fff._-]*\.md)/)?.[1];
  return (
    <div className={`bubble kind-${m.kind}`}>
      <div className="bubble-head">
        <span className="bubble-label">{label(m.kind)}</span>
        {otherModel && (
          <span className="bubble-model" title={ui("msgModelTitle", { model: otherModel })}>
            {shortModel(otherModel)}
          </span>
        )}
        {m.meta &&
          (reportFile ? (
            <button
              type="button"
              className="bubble-meta link"
              onClick={() => onOpenReport(reportFile)}
              title={ui("openReportTitle")}
            >
              {m.meta}
            </button>
          ) : (
            <span className="bubble-meta">{m.meta}</span>
          ))}
      </div>
      {rich ? <Markdown text={m.text} /> : <div className="bubble-text">{m.text}</div>}
    </div>
  );
}

/** 連續的管道日誌聚成一個可展開/收合的群組（點標題列切換）；日誌內的 .md 檔名可點擊開報告 */
function PipelineGroup({
  logs,
  onOpenReport,
}: {
  logs: WireMessage[];
  onOpenReport: (file: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const last = cleanLog(logs[logs.length - 1]?.text ?? "");
  // 把文字中的 *.md 檔名拆出來做成可點擊連結
  const renderLine = (text: string, keyBase: string) => {
    const parts = text.split(/([\w\u4e00-\u9fff][\w\u4e00-\u9fff._-]*\.md)/g);
    return parts.map((p, i) =>
      /\.md$/.test(p) ? (
        <button
          key={`${keyBase}-${i}`}
          type="button"
          className="log-file"
          onClick={() => onOpenReport(p)}
          title={ui("openReportTitle")}
        >
          {p}
        </button>
      ) : (
        <span key={`${keyBase}-${i}`}>{p}</span>
      ),
    );
  };
  return (
    <div className={`pipeline-group ${open ? "open" : ""}`}>
      <button
        type="button"
        className="pipeline-head"
        onClick={() => setOpen((o) => !o)}
        title={open ? ui("collapseLog") : ui("expandLog")}
        aria-expanded={open}
      >
        <span className="pipeline-chev">
          {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
        </span>
        <span className="pipeline-title">{ui("pipelineLog")}</span>
        <span className="pipeline-count">{ui("logsCount", { n: logs.length })}</span>
        {!open && <span className="pipeline-last">{last}</span>}
      </button>
      {open && (
        <div className="pipeline-body">
          {logs.map((m, i) => (
            <div key={i} className="pipeline-line">
              {renderLine(cleanLog(m.text), `l${i}`)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type Item =
  | { type: "msg"; m: WireMessage }
  | { type: "pipeline"; logs: WireMessage[] };

/** 把訊息序列整理成渲染項目：連續的管道日誌併成一組 */
function buildItems(messages: WireMessage[]): Item[] {
  const items: Item[] = [];
  let buf: WireMessage[] = [];
  const flush = () => {
    if (buf.length > 0) {
      items.push({ type: "pipeline", logs: buf });
      buf = [];
    }
  };
  for (const m of messages) {
    if (m.kind === "task") {
      buf.push(m);
    } else {
      flush();
      items.push({ type: "msg", m });
    }
  }
  flush();
  return items;
}

export function ChatStream({
  messages,
  busy,
  waitingApproval,
  seatModels,
  onOpenReport,
}: {
  messages: WireMessage[];
  busy: string | null;
  waitingApproval: boolean;
  seatModels: Record<string, string>;
  onOpenReport: (file: string) => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // 貼底跟隨：使用者捲離底部（回頭看歷史）就不再自動拉回；按「最新」或捲回底部才恢復
  const [stick, setStick] = useState(true);
  const stickRef = useRef(true);

  const onScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stickRef.current = near;
    if (near !== stick) setStick(near);
  };

  useEffect(() => {
    if (!stickRef.current) return;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy, waitingApproval]);

  const jumpBottom = () => {
    stickRef.current = true;
    setStick(true);
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  };

  const busyLabel = busy === "task" ? ui("task") : (busy ?? "");
  const items = buildItems(messages);

  return (
    <div className="chat-stream-wrap">
      <div className="chat-stream" ref={containerRef} onScroll={onScroll}>
        {items.map((it, i) =>
          it.type === "pipeline" ? (
            <PipelineGroup key={i} logs={it.logs} onOpenReport={onOpenReport} />
          ) : (
            <Bubble key={i} m={it.m} seatModels={seatModels} onOpenReport={onOpenReport} />
          ),
        )}
        {/* 權限詢問等待中時不顯示轉圈（modal 已占住注意力） */}
        {busy && !waitingApproval ? (
          <div className="spinner">
            <span className="spinner-dot">⠋</span> {busyLabel || "Engine"} {ui("working")}
          </div>
        ) : null}
        <div ref={endRef} />
      </div>
      {!stick && (
        <button type="button" className="jump-bottom" onClick={jumpBottom} title={ui("jumpLatest")}>
          {ui("jumpLatest")}
        </button>
      )}
    </div>
  );
}
