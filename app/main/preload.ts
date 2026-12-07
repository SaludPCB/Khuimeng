import { contextBridge, ipcRenderer, IpcRendererEvent } from "electron";
import type { ApprovalAnswer, EngineBridge, EngineEvent } from "../shared/protocol";

/**
 * contextBridge 橋接：renderer 只看到型別化的 EngineBridge，
 * 沒有 nodeIntegration、沒有任意 IPC——攻擊面最小化。
 */
const bridge: EngineBridge = {
  onEvent(cb: (e: EngineEvent) => void) {
    const listener = (_e: IpcRendererEvent, event: EngineEvent) => cb(event);
    ipcRenderer.on("engine:event", listener);
    return () => ipcRenderer.removeListener("engine:event", listener);
  },
  onMenuSettings(cb: () => void) {
    const listener = () => cb();
    ipcRenderer.on("menu:settings", listener);
    return () => ipcRenderer.removeListener("menu:settings", listener);
  },
  onMenuHelp(cb: () => void) {
    const listener = () => cb();
    ipcRenderer.on("menu:help", listener);
    return () => ipcRenderer.removeListener("menu:help", listener);
  },
  init: () => ipcRenderer.invoke("engine:init"),
  input: (text: string) => ipcRenderer.invoke("engine:input", text),
  interrupt: () => ipcRenderer.invoke("engine:interrupt"),
  approvalAnswer: (id: string, answer: ApprovalAnswer) =>
    ipcRenderer.invoke("engine:approval-answer", id, answer),
  newSession: () => ipcRenderer.invoke("engine:new-session"),
  newSessionInWorkspace: (path: string) => ipcRenderer.invoke("engine:new-session-in", path),
  openSessionInWorkspace: (path: string, name: string) =>
    ipcRenderer.invoke("engine:open-session-in", path, name),
  deleteSession: (name: string) => ipcRenderer.invoke("engine:delete-session", name),
  readReport: (file: string) => ipcRenderer.invoke("engine:read-report", file),
  deleteReport: (file: string) => ipcRenderer.invoke("engine:delete-report", file),
  getDonateUrl: () => ipcRenderer.invoke("engine:donate-url"),
  openExternal: (url: string) => ipcRenderer.invoke("engine:open-external", url),
  sandboxList: () => ipcRenderer.invoke("engine:sandbox-list"),
  sandboxDiff: (id: string) => ipcRenderer.invoke("engine:sandbox-diff", id),
  sandboxMerge: (id: string) => ipcRenderer.invoke("engine:sandbox-merge", id),
  sandboxPrune: (id: string) => ipcRenderer.invoke("engine:sandbox-prune", id),
  sandboxRollback: () => ipcRenderer.invoke("engine:sandbox-rollback"),
  setLang: (lang: "zh-TW" | "en") => ipcRenderer.invoke("engine:set-lang", lang),
  revealReports: () => ipcRenderer.invoke("engine:reveal-reports"),
  getProviderSettings: () => ipcRenderer.invoke("engine:provider-settings"),
  saveProviderSettings: (provider: string, data: { apiKey?: string; baseUrl?: string; models?: string[] }) =>
    ipcRenderer.invoke("engine:save-provider-settings", provider, data),
  getAvailableModels: (provider: string) => ipcRenderer.invoke("engine:available-models", provider),
  revealProviders: () => ipcRenderer.invoke("engine:reveal-providers"),
  getWorkspaces: () => ipcRenderer.invoke("engine:workspaces"),
  addWorkspace: () => ipcRenderer.invoke("engine:add-workspace"),
  switchWorkspace: (path: string) => ipcRenderer.invoke("engine:switch-workspace", path),
  listWorkspaceFiles: (sub?: string) => ipcRenderer.invoke("engine:list-files", sub),
  readWorkspaceFile: (sub: string) => ipcRenderer.invoke("engine:read-file", sub),
  runWorkspaceCommand: (cmd: string) => ipcRenderer.invoke("engine:run-cmd", cmd),
  ptyCreate: (id: string, cols: number, rows: number) =>
    ipcRenderer.invoke("engine:pty-create", id, cols, rows),
  ptyWrite: (id: string, data: string) => ipcRenderer.invoke("engine:pty-write", id, data),
  ptyResize: (id: string, cols: number, rows: number) =>
    ipcRenderer.invoke("engine:pty-resize", id, cols, rows),
  ptyReplay: (id: string) => ipcRenderer.invoke("engine:pty-replay", id),
  ptyAlive: (id: string) => ipcRenderer.invoke("engine:pty-alive", id),
  ptyKill: (id: string) => ipcRenderer.invoke("engine:pty-kill", id),
  onPtyData(cb: (id: string, data: string) => void) {
    const listener = (_e: IpcRendererEvent, id: string, data: string) => cb(id, data);
    ipcRenderer.on("pty:data", listener);
    return () => ipcRenderer.removeListener("pty:data", listener);
  },
  onPtyExit(cb: (id: string, code: number) => void) {
    const listener = (_e: IpcRendererEvent, id: string, code: number) => cb(id, code);
    ipcRenderer.on("pty:exit", listener);
    return () => ipcRenderer.removeListener("pty:exit", listener);
  },
  providerKeyStatus: () => ipcRenderer.invoke("engine:provider-key-status"),
  checkSeatConnection: (role: "coder" | "viewer" | "tester") =>
    ipcRenderer.invoke("engine:check-seat-connection", role),
};

contextBridge.exposeInMainWorld("khuimeng", bridge);
