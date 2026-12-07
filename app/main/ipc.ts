import { ipcMain } from "electron";
import type { EngineHost } from "./engine";
import type { ApprovalAnswer } from "../shared/protocol";

/**
 * engine ↔ renderer 的 IPC 註冊（index.ts 與 e2e 共用，
 * 讓正式入口與測試入口走完全相同的接線）。
 * hooks.onLangChanged：介面語言切換後的收尾（index.ts 拿來重建原生選單列）。
 */
export function registerEngineIpc(
  engine: EngineHost,
  hooks: { onLangChanged?: () => void } = {},
): void {
  const handle = (channel: string, fn: (...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, async (_e, ...args: unknown[]) => fn(...args));
  };

  handle("engine:init", () => engine.init());
  handle("engine:input", (text) => engine.handleInput(String(text)));
  handle("engine:interrupt", () => engine.interrupt());
  handle("engine:approval-answer", (id, answer) =>
    engine.approvalAnswer(String(id), answer as ApprovalAnswer),
  );
  handle("engine:new-session", () => engine.newSession());
  handle("engine:new-session-in", (path) => engine.newSessionInWorkspace(String(path)));
  handle("engine:open-session-in", (path, name) =>
    engine.openSessionInWorkspace(String(path), String(name)),
  );
  handle("engine:delete-session", (name) => engine.deleteSession(String(name)));
  handle("engine:read-report", (file) => engine.readReport(String(file)));
  handle("engine:delete-report", (file) => engine.deleteReport(String(file)));
  handle("engine:sandbox-list", () => engine.sandboxList());
  handle("engine:sandbox-diff", (id) => engine.sandboxDiff(String(id)));
  handle("engine:sandbox-merge", (id) => engine.sandboxMerge(String(id)));
  handle("engine:sandbox-prune", (id) => engine.sandboxPrune(String(id)));
  handle("engine:sandbox-rollback", () => engine.sandboxRollback());
  handle("engine:check-seat-connection", (role) =>
    engine.checkSeatConnection(role as "coder" | "viewer" | "tester"),
  );
  handle("engine:set-lang", (lang) => {
    engine.setLang(lang as "zh-TW" | "en");
    hooks.onLangChanged?.();
  });
  handle("engine:provider-key-status", () => engine.providerKeyStatus());
  handle("engine:reveal-reports", () => engine.revealReports());
  handle("engine:provider-settings", () => engine.getProviderSettings());
  handle("engine:save-provider-settings", (provider, data) =>
    engine.saveProviderSettings(String(provider), data as { apiKey?: string; baseUrl?: string; models?: string[] }),
  );
  handle("engine:available-models", (provider) => engine.getAvailableModels(String(provider)));
  handle("engine:reveal-providers", () => engine.revealProviders());
  handle("engine:donate-url", () => engine.getDonateUrl());
  handle("engine:open-external", (url) => engine.openExternal(String(url)));
  handle("engine:workspaces", () => engine.getWorkspaceState());
  handle("engine:add-workspace", () => engine.addWorkspace());
  handle("engine:switch-workspace", (path) => engine.switchWorkspace(String(path)));
  handle("engine:list-files", (sub) => engine.listWorkspaceFiles(sub ? String(sub) : ""));
  handle("engine:read-file", (sub) => engine.readWorkspaceFile(String(sub)));
  handle("engine:run-cmd", (cmd) => engine.runWorkspaceCommand(String(cmd)));
  // 真互動終端機（node-pty；多終端機，輸出走 pty:data / pty:exit 推播頻道）
  handle("engine:pty-create", (id, cols, rows) =>
    engine.ptyCreate(String(id), Number(cols), Number(rows)),
  );
  handle("engine:pty-write", (id, data) => engine.ptyWrite(String(id), String(data)));
  handle("engine:pty-resize", (id, cols, rows) =>
    engine.ptyResize(String(id), Number(cols), Number(rows)),
  );
  handle("engine:pty-replay", (id) => engine.ptyReplay(String(id)));
  handle("engine:pty-alive", (id) => engine.ptyAlive(String(id)));
  handle("engine:pty-kill", (id) => engine.ptyKill(String(id)));
}
