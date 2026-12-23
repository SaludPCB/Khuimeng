import { exec } from "node:child_process";
import { promisify } from "node:util";

/**
 * Shell 手（P2-2）：沙箱目錄內的白名單指令執行。
 * 三道欄杆：deny 樣式表（連問都不問）→ 白名單前綴 → 權限門（y/a/n）；
 * 再加逾時與輸出截斷防失控。工作目錄鎖死在沙箱。
 */

const execAsync = promisify(exec);

/** 白名單前綴（對齊測試/建置/唯讀查詢場景；不含互動式或網路寫入類） */
const ALLOW_PREFIXES: readonly string[] = [
  "npm test",
  "npm run typecheck",
  "npm run",
  "npx vitest",
  "npx tsc",
  "node",
  "tsc",
  "git status",
  "git diff",
  "git log",
  "ls",
  "cat",
  // 語言／建置工具（2026-11-29 擴充：上架後非 Node 專案也能驗證）
  "python",
  "python3",
  "pip list",
  "pip3 list",
  "make",
  "cmake",
  "cargo test",
  "cargo build",
  "cargo check",
  "go test",
  "go vet",
  "go build",
  "java -jar",
  "javac",
  "dotnet test",
  "dotnet build",
  "wc",
  "head",
  "tail",
  "grep",
  "find .",
  "echo",
];

/**
 * 危險樣式（自動拒絕，不進入詢問）——參考 opencode policy / Hermes 危險清單。
 * P0 封堵（安全審視 2026-10-25 實測漏洞）：
 *   - 行內程式碼（node/npx/tsx -e/--eval）：等於任意代碼執行，繞過一切圍欄
 *   - 特殊符號（; | & ` 與 $(…)）：命令串接/替換注入
 *   - 路徑逃逸（../ 與絕對路徑參數、~/）：指令參數不受 cwd 圍欄保護
 * v0.2.2 補強：
 *   - python -c（含 python3、-Ic 這類合併旗標、-c"..." 黏著寫法）與 node -p/--print：同屬行內程式碼
 *   - 換行字元：sh 會把換行當成指令分隔，「白名單指令＋換行＋任意指令」可繞過白名單
 *   - shell 展開：$VAR／${…}／$'…'、~user、{a,b}、here-doc（<<）、process substitution
 *     ——都能在執行前變出 -c 或工作區外的絕對路徑
 *   - 絕對路徑也擋 = < > { , 後面的寫法（--file=/x、>/x、{/x,}）
 *   - find 的 -exec／-delete 這類動作旗標：等於執行任意指令或大量刪檔
 *   - 比對時同時檢查「去掉引號與反斜線」的版本：shell 會先拿掉它們再執行，
 *     "-c"、-\c、cat "/etc/hosts" 這類寫法才不會溜過
 * 注意：這是盡力而為的黑名單，不是作業系統層級的隔離；真正的防線是權限門＋工作區範圍。
 */
const DENY_PATTERNS: readonly RegExp[] = [
  /\b(node|npx|tsx)\b[^|;&`]*\s(-e|--eval)(\s|$)/,
  /\bnode\b[^|;&`]*\s(-[A-Za-z]*[ep][A-Za-z]*|--eval|--print)(=|\s|$)/,
  /\bpython[\d.]*\b(?:\s+(?:-[WX]\s*\S+|--?[A-Za-z][\w-]*))*\s+-[A-Za-z]*c/,
  /[;|&`\n\r]|\$\(/,
  /\$[A-Za-z_{('"]/,
  /<<|[<>]\(/,
  /\{[^}\s]*,[^}\s]*\}/,
  /\bfind\b.*\s-(exec|execdir|ok|okdir|delete|fprint0?|fprintf|fls)\b/,
  /\.\./,
  /(^|[\s=])~/,
  /(^|[\s=<>{,])\//,
  /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|--recursive)/i,
  /\bsudo\b/i,
  /\bshutdown\b|\breboot\b/i,
  /\bmkfs(\.\w+)?\b/i,
  /\bdd\s+if=/i,
  /:\(\)\s*\{.*\}\s*;/, // fork bomb
  /\b(curl|wget)\b[^|]*\|\s*(ba|z|da)?sh\b/i, // 管線下載直執行
  />\s*\/dev\/sd[a-z]/i,
  /\bchmod\s+777\s+\/(?!tmp|var\/folders)\S/i,
  /[>]{1,2}\s*\/(etc|System|Library|usr\/bin|Windows)\b/i,
  /\bgit\s+push\b[^\n]*(-f\b|--force|--force-with-lease)/i,
];

export function isAllowedCommand(cmd: string): boolean {
  const trimmed = cmd.trim();
  return ALLOW_PREFIXES.some((p) => trimmed === p || trimmed.startsWith(`${p} `));
}

/** shell 執行前會拿掉的引號與反斜線：比對時兩個版本都檢查 */
function stripShellQuoting(cmd: string): string {
  return cmd.replace(/["'\\]/g, "");
}

export function isDeniedPattern(cmd: string): boolean {
  const unquoted = stripShellQuoting(cmd);
  return DENY_PATTERNS.some((re) => re.test(cmd) || re.test(unquoted));
}

export interface RunOptions {
  cwd: string;
  timeoutMs?: number;
  maxOutputChars?: number;
}

export interface RunResult {
  ok: boolean;
  exitCode: number | null;
  output: string;
  timedOut: boolean;
}

/** 執行（呼叫前應已通過 isDeniedPattern/isAllowedCommand/權限門） */
export async function runShell(
  cmd: string,
  opts: RunOptions,
): Promise<RunResult> {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const maxOut = opts.maxOutputChars ?? 8192;
  try {
    const { stdout, stderr } = await execAsync(cmd, {
      cwd: opts.cwd,
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      killSignal: "SIGKILL",
    });
    const output = truncate(`${stdout}${stderr ? `\n[stderr]\n${stderr}` : ""}`, maxOut);
    return { ok: true, exitCode: 0, output, timedOut: false };
  } catch (e) {
    const err = e as {
      killed?: boolean;
      signal?: string;
      code?: number | string;
      stdout?: string;
      stderr?: string;
      message: string;
    };
    if (err.killed || err.signal === "SIGKILL") {
      return {
        ok: false,
        exitCode: null,
        output: `逾時（${timeoutMs}ms 上限，已強制終止）`,
        timedOut: true,
      };
    }
    const output = truncate(
      `${err.stdout ?? ""}${err.stderr ? `\n[stderr]\n${err.stderr}` : `\n${err.message}`}`,
      maxOut,
    );
    return {
      ok: false,
      exitCode: typeof err.code === "number" ? err.code : null,
      output,
      timedOut: false,
    };
  }
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…（輸出截斷，共 ${text.length} 字元）`;
}
