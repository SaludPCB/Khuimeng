import { spawn as ptySpawn, type IPty } from "node-pty";
import { existsSync } from "node:fs";

/**
 * Pty 管理器（ZCode/dsh 對齊：真互動終端機）。
 * - 每個終端機一個 pty（zsh，cwd＝當前工作區）
 * - 輸出緩衝保留，panel 關閉再開時重放
 * - pty 生命週期獨立於 UI（右欄關了 terminal 還活著）
 */
export class PtyManager {
  private ptys = new Map<string, { pty: IPty; buf: string }>();
  onData: ((id: string, data: string) => void) | null = null;
  onExit: ((id: string, code: number) => void) | null = null;

  create(id: string, cwd: string, cols = 80, rows = 24): void {
    if (this.ptys.has(id)) return;
    if (!existsSync(cwd)) return;
    const pty = ptySpawn("zsh", [], {
      name: "xterm-256color",
      cols,
      rows,
      cwd,
      env: process.env as { [k: string]: string },
    });
    const entry = { pty, buf: "" };
    this.ptys.set(id, entry);
    pty.onData((d) => {
      entry.buf = (entry.buf + d).slice(-200_000);
      this.onData?.(id, d);
    });
    pty.onExit(({ exitCode }) => {
      this.ptys.delete(id);
      this.onExit?.(id, exitCode);
    });
  }

  write(id: string, data: string): void {
    this.ptys.get(id)?.pty.write(data);
  }

  resize(id: string, cols: number, rows: number): void {
    try {
      this.ptys.get(id)?.pty.resize(cols, rows);
    } catch {
      // 已退出
    }
  }

  /** 關閉終端機（殼程式收到 EOF/掛斷後自行退出，onExit 清理） */
  kill(id: string): void {
    try {
      this.ptys.get(id)?.pty.kill();
    } catch {
      // 已退出
    }
  }

  /** 重放緩衝（panel 重開/頁面重載時把歷史灌回 xterm） */
  replay(id: string): string {
    return this.ptys.get(id)?.buf ?? "";
  }

  alive(id: string): boolean {
    return this.ptys.has(id);
  }
}
