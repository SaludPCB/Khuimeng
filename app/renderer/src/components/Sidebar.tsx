import { useEffect, useMemo, useState } from "react";
import type { SessionSummary } from "../../../shared/protocol";
import { bridge } from "../bridge";
import { ui } from "../ui-i18n";
import {
  ChevronRightIcon,
  CoffeeIcon,
  FolderIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  TrashIcon,
} from "./Icons";

function timeAgo(iso: string): string {
  // ZCode 式相對時間：5分 / 13小時 / 26天（超過 30 天顯示日期）
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 60) return ui("timeMin", { n: Math.max(1, mins) });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return ui("timeHour", { n: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return ui("timeDay", { n: days });
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 側欄（dsh 對齊——session 巢狀掛在專案下）：
 *   ＋ 新 session → 搜尋 → 專案群組（可展開 ▼）→ 子層「新 session ⌘N」＋該專案的 session 列。
 * 當前工作區自動展開；點專案名＝切換工作區；hover 專案列出現 ＋（在該專案開新 session）。
 */
export function Sidebar({
  wsSessions,
  sessionName,
  workspaces,
  workspace,
  collapsed,
  disabled,
  onNewSession,
  onNewSessionIn,
  onOpenSessionIn,
  onOpenSettings,
  onToggleCollapse,
  onAddProject,
  onSwitchWorkspace,
}: {
  wsSessions: Record<string, SessionSummary[]>;
  sessionName: string;
  workspaces: string[];
  workspace: string;
  collapsed: boolean;
  disabled: boolean;
  onNewSession: () => void;
  onNewSessionIn: (w: string) => void;
  onOpenSessionIn: (w: string, name: string) => void;
  onOpenSettings: () => void;
  onToggleCollapse: () => void;
  onAddProject: () => void;
  onSwitchWorkspace: (w: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [manual, setManual] = useState<Record<string, boolean>>({});
  const [donateUrl, setDonateUrl] = useState<string | null>(null);

  // 贊助連結（configs/app.json donateUrl；預設 ko-fi）
  useEffect(() => {
    bridge()
      .getDonateUrl()
      .then(setDonateUrl)
      .catch(() => setDonateUrl(null));
  }, []);

  const openDonate = () => {
    if (donateUrl) void bridge().openExternal(donateUrl);
  };

  const q = search.trim().toLowerCase();
  // 每個專案過濾後的 session 列表（搜尋跨專案比對名稱＋預覽）
  const groups = useMemo(() => {
    const out: Record<string, SessionSummary[]> = {};
    for (const w of workspaces) {
      const list = wsSessions[w] ?? [];
      out[w] = q
        ? list.filter(
            (s) => s.name.toLowerCase().includes(q) || (s.preview ?? "").toLowerCase().includes(q),
          )
        : list;
    }
    return out;
  }, [workspaces, wsSessions, q]);

  const isOpen = (w: string): boolean => q.length > 0 || (manual[w] ?? w === workspace);
  const toggle = (w: string): void =>
    setManual((m) => ({ ...m, [w]: !(m[w] ?? w === workspace) }));

  if (collapsed) {
    // 56px icon rail（dsh：SIDEBAR_COLLAPSED）
    return (
      <aside className="sidebar rail">
        <button type="button" className="rail-btn" title={ui("expand")} onClick={onToggleCollapse}>
          <ChevronRightIcon size={14} />
        </button>
        <button type="button" className="rail-btn" title={ui("newSessionTitle")} onClick={onNewSession} disabled={disabled}>
          <PlusIcon size={14} />
        </button>
        <div className="rail-spacer" />
        <button type="button" className="rail-btn" title={ui("donateTitle")} onClick={openDonate}>
          <CoffeeIcon size={15} />
        </button>
        <button type="button" className="rail-btn" title={ui("settings")} onClick={onOpenSettings}>
          <SettingsIcon size={15} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-logo">
        <span className="logo-mark">三體動工</span>
        <span className="logo-text">Khuimeng Harness</span>
        <button
          type="button"
          className="icon-btn"
          title={ui("collapse")}
          onClick={onToggleCollapse}
        >
          <ChevronRightIcon size={12} />
        </button>
      </div>

      {/* ZCode/dsh 對齊：頂部「＋ 新 session」＝在當前工作區開新 session（⌘N） */}
      <button
        type="button"
        className="new-session-btn"
        onClick={onNewSession}
        disabled={disabled}
        title={ui("newSessionTitle")}
      >
        <PlusIcon size={14} />
        {ui("newSession")}
        <span className="kbd">⌘N</span>
      </button>

      {/* 搜尋：跨專案比對 session 名稱＋第一句預覽 */}
      <div className="session-search">
        <SearchIcon size={12} />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={ui("searchPh")}
          spellCheck={false}
        />
      </div>

      <div className="side-title">
        <span className="side-title-label">{ui("projectsLabel")}</span>
        <button
          type="button"
          className="icon-btn"
          title={ui("addProject")}
          onClick={onAddProject}
          disabled={disabled}
        >
          <PlusIcon size={13} />
        </button>
      </div>
      <div className="workspace-list">
        {workspaces.length === 0 ? (
          <div className="side-empty">{ui("noProjects")}</div>
        ) : (
          workspaces.map((w) => {
            const name = w.split("/").pop() ?? w;
            const active = w === workspace;
            const open = isOpen(w);
            const list = groups[w] ?? [];
            // 搜尋中：沒有符合 session 的專案整組藏起來
            if (q.length > 0 && list.length === 0) return null;
            return (
              <div key={w} className="ws-group">
                <div className={`ws-item ${active ? "active" : ""}`}>
                  <button
                    type="button"
                    className="ws-caret"
                    title={open ? ui("collapse") : ui("expand")}
                    onClick={() => toggle(w)}
                  >
                    {open ? "▾" : "▸"}
                  </button>
                  <button
                    type="button"
                    className="ws-main"
                    title={w}
                    onClick={() => onSwitchWorkspace(w)}
                  >
                    <FolderIcon size={13} />
                    <span className="ws-name">{name}</span>
                  </button>
                  <button
                    type="button"
                    className="ws-add"
                    title={ui("addSessionHere")}
                    disabled={disabled}
                    onClick={() => onNewSessionIn(w)}
                  >
                    <PlusIcon size={12} />
                  </button>
                </div>
                {open && (
                  <div className="ws-children">
                    {/* dsh 對齊：專案下的「新会话 ⌘N」子列 */}
                    <button
                      type="button"
                      className="ws-new"
                      disabled={disabled}
                      onClick={() => onNewSessionIn(w)}
                    >
                      <PlusIcon size={12} />
                      {ui("newSession")}
                      <span className="kbd">⌘N</span>
                    </button>
                    {list.map((s) => (
                      <div
                        key={s.name}
                        className={`session-item nested ${s.name === sessionName ? "active" : ""}`}
                      >
                        <button
                          type="button"
                          className="session-item-main"
                          disabled={disabled}
                          onClick={() => onOpenSessionIn(w, s.name)}
                          title={ui("sessionTurnsTitle", { name: s.name, turns: s.turns })}
                        >
                          <span className="session-item-row">
                            {/* ZCode 式任務名：第一句話當標題；空 session 顯示「新 session」 */}
                            <span className="session-item-name">
                              {s.preview || ui("newSession")}
                            </span>
                            <span className="session-item-meta">
                              <span className="session-item-turns">{ui("turnsShort", { n: s.turns })}</span>
                              <span className="session-item-time">{timeAgo(s.updatedAt)}</span>
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="session-item-del"
                          title={ui("sessionDelTitle", { name: s.name, turns: s.turns })}
                          disabled={disabled}
                          onClick={() => {
                            if (confirm(ui("delConfirm", { name: s.name, turns: s.turns }))) {
                              void bridge().deleteSession(s.name);
                            }
                          }}
                        >
                          <TrashIcon size={12} />
                        </button>
                      </div>
                    ))}
                    {!active && list.length === 0 && (
                      <div className="side-empty">{ui("noSessions")}</div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* ZCode 對齊：底部列——設定齒輪 */}
      <div className="sidebar-footer">
        <span className="sidebar-footer-spacer" />
        <button type="button" className="icon-btn" title={ui("donateTitle")} onClick={openDonate}>
          <CoffeeIcon size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={ui("settings")}
          onClick={onOpenSettings}
        >
          <SettingsIcon size={15} />
        </button>
      </div>
    </aside>
  );
}
