import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import type { ApprovalAnswer, ReportContent } from "../../../shared/protocol";
import { Markdown } from "../Markdown";
import { ui, type UiKey } from "../ui-i18n";

/**
 * 原生 <dialog> 外殼（modern-web-guidance：dialog／light-dismiss-a-dialog／animate-to-from-top-layer）
 *
 * showModal() 自帶：top-layer、背景 inert、焦點陷阱、Esc 關閉——
 * 指南明令「不要」手刻 role="dialog"、aria-modal、focus trap、Esc handler。
 * lightDismiss=true 時：新 Chromium 用 closedby="any"，舊版用指南的
 * pointerdown+pointerup 皆在框外才關的 fallback（避免拖曳選字誤關）。
 * 進場動畫走 @starting-style + transition-behavior: allow-discrete + overlay（見 styles.css）。
 */
export function useModalDialog(): React.RefObject<HTMLDialogElement | null> {
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return ref;
}

const supportsClosedBy = "closedBy" in HTMLDialogElement.prototype;

export function ModalShell({
  title,
  onClose,
  children,
  lightDismiss = true,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  lightDismiss?: boolean;
}) {
  const ref = useModalDialog();
  const titleId = useId();

  // closedby 未支援時的 light dismiss fallback（指南提供的 pointerdown/up 模式）
  useEffect(() => {
    const el = ref.current;
    if (!el || !lightDismiss || supportsClosedBy) return;
    let pressedOutside = false;
    const outside = (e: PointerEvent): boolean => {
      // 測指標位置而非 event.target：dialog 自己的 padding 和子元素間隙也是 target
      const r = el.getBoundingClientRect();
      return (
        e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
      );
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) el.close();
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
    };
  }, [lightDismiss, ref]);

  return (
    <dialog
      ref={ref}
      className="modal-card"
      aria-labelledby={titleId}
      onClose={onClose}
      {...(lightDismiss && supportsClosedBy ? { closedby: "any" } : {})}
    >
      <div className="modal-head">
        <span id={titleId} className="modal-title">
          {title}
        </span>
        <button type="button" className="icon-btn" autoFocus onClick={onClose} title={ui("closeTitle")}>
          ✕
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

/** 報告全文檢視：frontmatter 摘要列 + Markdown 本文（light dismiss） */
export function ReportViewer({
  content,
  onClose,
}: {
  content: ReportContent;
  onClose: () => void;
}) {
  const { fm, body } = content;
  return (
    <ModalShell title={`${content.file}`} onClose={onClose}>
      <div className="fm-row">
        <span className={`role-tag role-${fm.role}`}>{fm.role}</span>
        <span className={`verdict-chip ${verdictClass(fm.verdict)}`}>{fm.verdict}</span>
        <span className="fm-chip">iteration {fm.iteration}</span>
        <span className="fm-chip">depends_on: [{fm.depends_on.join(", ") || "—"}]</span>
        <span className="fm-chip">target_files: [{fm.target_files.join(", ") || "—"}]</span>
      </div>
      <Markdown text={body} />
    </ModalShell>
  );
}

export function DiffModal({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <ModalShell
      title={ui("diffTitle", { n: text.split("\n").length })}
      onClose={onClose}
    >
      <pre className="diff-view">{text}</pre>
    </ModalShell>
  );
}

/**
 * 權限詢問 modal：TUI 的 y/a/n 三鍵變三顆按鈕。
 * 不做 light dismiss（誤點背景不該放行）；ESC／任何關閉路徑一律視為「拒絕」，
 * 保證引擎的 askApproval Promise 必被 resolve（fail-closed，與 TUI 語義一致）。
 * autofocus 放在安全動作（拒絕）——指南對破壞性確認的要求。
 */
export function ApprovalModal({
  detail,
  onAnswer,
}: {
  detail: string;
  onAnswer: (a: ApprovalAnswer) => void;
}) {
  const ref = useModalDialog();
  const answered = useRef(false);
  const titleId = useId();

  const answer = (a: ApprovalAnswer) => {
    answered.current = true;
    onAnswer(a);
  };

  return (
    <dialog
      ref={ref}
      className="approval-card"
      aria-labelledby={titleId}
      onClose={() => {
        if (!answered.current) answer("no");
      }}
    >
      <h2 id={titleId} className="approval-title">
        {ui("approvalTitle")}
      </h2>
      <pre className="approval-detail">{detail}</pre>
      <div className="approval-actions">
        <button type="button" className="btn primary" onClick={() => answer("yes")}>
          {ui("allowOnce")}
        </button>
        <button type="button" className="btn" onClick={() => answer("always")}>
          {ui("allowAlways")}
        </button>
        <button type="button" className="btn danger" autoFocus onClick={() => answer("no")}>
          {ui("deny")}
        </button>
      </div>
    </dialog>
  );
}

function verdictClass(v: string): string {
  if (v === "approve" || v === "pass") return "v-green";
  if (v === "request_changes" || v === "blocked") return "v-red";
  return "v-gray";
}

/** 說明視窗：指令清單＋快速鍵 */
export function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <ModalShell title={ui("helpTitle")} onClose={onClose}>
      <div className="help-grid">
        {([
          ["⌘1-4", "helpModes"],
          ["Enter", "helpSend"],
          ["⌘,", "helpSettings"],
          ["ESC", "helpEsc"],
          ["↑↓", "helpHistory"],
        ] as [string, UiKey][]).map(([k, key]) => (
          <div key={k} className="help-row">
            <code>{k}</code>
            <span>{ui(key)}</span>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}
