import { useCallback, useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { bridge } from "../bridge";
import { ui } from "../ui-i18n";

/**
 * 真互動終端機（dsh 對齊）：node-pty（main）＋ xterm（renderer）。
 * - pty 生命週期在 main process——右欄關掉再開、甚至頁面重載都會重放緩衝續接
 * - 訂閱 onPtyData 必須先於 ptyReplay，交界資料先緩衝、重放完再灌回，不漏字
 * - ResizeObserver → fit addon → ptyResize（欄列數跟著右欄拖曳即時變化）
 */
export function TermPane({ termId = "main" }: { termId?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const [dead, setDead] = useState(false);
  const [booted, setBooted] = useState(false);

  /** 以當前容器尺寸開（或重開）pty＋xterm */
  const boot = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;
    setDead(false);

    // 重開：清掉舊 xterm 實例
    termRef.current?.dispose();
    const term = new Terminal({
      fontFamily: '"SF Mono", "JetBrains Mono", Menlo, Consolas, monospace',
      fontSize: 12,
      lineHeight: 1.3,
      cursorBlink: true,
      scrollback: 5000,
      convertEol: false,
      theme: {
        background: "#151517",
        foreground: "#e2e3e5",
        cursor: "#7aaaff",
        cursorAccent: "#151517",
        selectionBackground: "#3a3d44",
        black: "#282c3a",
        red: "#d9707e",
        green: "#82c08f",
        yellow: "#dfc184",
        blue: "#8aa8e0",
        magenta: "#c493d9",
        cyan: "#7dd3db",
        white: "#d5d8e0",
        brightBlack: "#5a6072",
        brightRed: "#e8929d",
        brightGreen: "#a2d8ad",
        brightYellow: "#ecd49e",
        brightBlue: "#a6c0ee",
        brightMagenta: "#d6b0e8",
        brightCyan: "#a3e4e8",
        brightWhite: "#f0f2fa",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    term.onData((d) => void bridge().ptyWrite(termId, d));
    termRef.current = term;
    fitRef.current = fit;

    // 1) 先訂閱輸出流（交界資料緩衝）→ 2) 重放歷史 → 3) 灌回交界資料
    const pending: string[] = [];
    const offData = bridge().onPtyData((id, d) => {
      if (id === termId) pending.push(d);
    });
    const offExit = bridge().onPtyExit((id) => {
      if (id === termId) setDead(true);
    });
    const dims = fit.proposeDimensions();

    void (async () => {
      try {
        const alive = await bridge().ptyAlive(termId);
        if (alive) {
          term.write(await bridge().ptyReplay(termId));
        } else {
          await bridge().ptyCreate(termId, dims?.cols ?? 80, dims?.rows ?? 24);
        }
        for (const chunk of pending.splice(0)) term.write(chunk);
        offData();
        offExit();
        // 訂閱之後的輸出直接進 xterm（term 被重開 dispose 後靜默忽略）
        const live = term;
        bridge().onPtyData((id, d) => {
          if (id !== termId) return;
          try {
            live.write(d);
          } catch {
            // 已 dispose
          }
        });
        setBooted(true);
        term.focus();
      } catch (e) {
        term.write(`\r\n! ${(e as Error).message}\r\n`);
        setBooted(true);
      }
    })();
  }, [termId]);

  // 首次掛載：open 之後要等容器有尺寸再 boot（View Transition 期間尺寸為 0）
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ro = new ResizeObserver(() => {
      const fit = fitRef.current;
      if (!fit) return;
      try {
        fit.fit();
        const d = fit.proposeDimensions();
        if (d && d.cols > 0 && d.rows > 0) void bridge().ptyResize(termId, d.cols, d.rows);
      } catch {
        // 容器暫時不可量測
      }
    });
    ro.observe(host);
    // 兩個 frame 後再 boot，讓首次 fit 先跑完（拿到真實欄列數）
    const t = window.setTimeout(boot, 50);
    return () => {
      window.clearTimeout(t);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="term-pane">
      <div className="term-bar">
        <span className="term-dot" />
        <span className="term-cwd">zsh</span>
        <button
          type="button"
          className="icon-btn"
          title={ui("termRestart")}
          disabled={dead}
          onClick={() => {
            void bridge().ptyKill(termId).then(() => window.setTimeout(boot, 200));
          }}
        >
          ⟳
        </button>
      </div>
      <div className="term-host" ref={hostRef} onClick={() => termRef.current?.focus()} />
      {dead && (
        <div className="term-dead">
          <span>{ui("termExited")}</span>
          <button type="button" className="btn primary small" onClick={boot}>
            {ui("termRestart")}
          </button>
        </div>
      )}
      {!booted && <div className="term-booting">…</div>}
    </div>
  );
}
