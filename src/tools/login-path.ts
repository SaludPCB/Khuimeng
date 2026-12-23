import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter } from "node:path";

/**
 * 從 Dock／Finder 開啟的 macOS App 只拿到 launchd 的最小 PATH
 * （/usr/bin:/bin:/usr/sbin:/sbin），Homebrew／nvm 裝的 node、npm、npx、tsc 都找不到。
 * 啟動時向使用者的登入 shell 要一次 PATH，併回 process.env.PATH，
 * 之後 run_command 與內建終端機才找得到和使用者終端機一樣的指令。
 */

const MARK = "__KHUIMENG_PATH__";

/** 登入 shell 讀不到時的保底目錄（只加入實際存在的） */
export const FALLBACK_PATH_DIRS: readonly string[] = [
  "/opt/homebrew/bin",
  "/opt/homebrew/sbin",
  "/usr/local/bin",
];

/** 從 shell 輸出取出夾在標記之間的 PATH；shell 設定檔印出的雜訊會被略過 */
export function parseMarkedPath(output: string): string | null {
  const start = output.indexOf(MARK);
  if (start < 0) return null;
  const end = output.indexOf(MARK, start + MARK.length);
  if (end < 0) return null;
  const value = output.slice(start + MARK.length, end).trim();
  return value || null;
}

/** 依序合併多段 PATH：保留第一次出現的順序、去重、略過空字串 */
export function mergePath(...parts: (string | null | undefined)[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    for (const raw of part.split(delimiter)) {
      const dir = raw.trim();
      if (!dir || seen.has(dir)) continue;
      seen.add(dir);
      out.push(dir);
    }
  }
  return out.join(delimiter);
}

export interface LoginShellOptions {
  /** 預設 $SHELL，沒有則 /bin/zsh */
  shell?: string;
  /** 預設 4000ms；設定檔卡住時寧可放棄，也不能讓 App 開不起來 */
  timeoutMs?: number;
}

/** 以互動式登入 shell（-ilc）讀 PATH，才吃得到 .zshrc 裡的 nvm／Homebrew 設定；失敗回 null */
export function readLoginShellPath(opts: LoginShellOptions = {}): string | null {
  const shell = opts.shell ?? process.env.SHELL ?? "/bin/zsh";
  try {
    const out = execFileSync(shell, ["-ilc", `printf '%s%s%s' '${MARK}' "$PATH" '${MARK}'`], {
      encoding: "utf8",
      timeout: opts.timeoutMs ?? 4000,
      stdio: ["ignore", "pipe", "ignore"],
      // oh-my-zsh 的自動更新提示會等鍵盤輸入——關掉，避免卡到逾時
      env: { ...process.env, DISABLE_AUTO_UPDATE: "true" },
    });
    return parseMarkedPath(out);
  } catch {
    return null;
  }
}

export interface ApplyResult {
  /** 套用後的 PATH */
  path: string;
  /** 是否成功讀到登入 shell 的 PATH */
  fromLoginShell: boolean;
}

/**
 * 合併順序：登入 shell PATH → 目前 PATH → 存在的保底目錄。
 * Windows 不處理（GUI 程式本來就繼承使用者 PATH）。
 */
export function applyLoginShellPath(
  env: NodeJS.ProcessEnv = process.env,
  opts: LoginShellOptions = {},
): ApplyResult {
  if (process.platform === "win32") return { path: env.PATH ?? "", fromLoginShell: false };
  const login = readLoginShellPath(opts);
  const fallback = FALLBACK_PATH_DIRS.filter((d) => existsSync(d)).join(delimiter);
  const path = mergePath(login, env.PATH, fallback);
  env.PATH = path;
  return { path, fromLoginShell: login !== null };
}
