import { readFileSync, readdirSync, statSync, type Dirent } from "node:fs";
import { resolve, sep } from "node:path";

/**
 * 工作區全文搜尋（agent 工具 search）：關鍵字/regex 掃檔案，回 "檔:行: 內容"。
 * 不依賴 ripgrep（macOS 預設沒有）——用 fs 走訪，限制掃描量避免卡死。
 * 跳過 .git/node_modules/dist 等、二進位檔、超大檔與點檔（.env）。
 */

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "release",
  "build",
  ".khuimeng",
  "__pycache__",
  ".next",
  "coverage",
]);
const MAX_FILES = 3000;
const MAX_MATCHES = 60;
const MAX_LINE = 220;
const MAX_FILE_BYTES = 512 * 1024;

export function searchWorkspace(root: string, pattern: string, sub = "."): string {
  if (!pattern) return "錯誤：search 需要 pattern（關鍵字或簡易 regex）";
  const rootAbs = resolve(root);
  const base = resolve(rootAbs, sub || ".");
  if (base !== rootAbs && !base.startsWith(rootAbs + sep)) {
    throw new Error(`路徑跳脫工作區: ${sub}`);
  }

  let re: RegExp;
  try {
    re = new RegExp(pattern, "i");
  } catch {
    re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }

  const hits: { file: string; line: number; text: string }[] = [];
  let scanned = 0;

  const walk = (dir: string): void => {
    if (hits.length >= MAX_MATCHES || scanned >= MAX_FILES) return;
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (hits.length >= MAX_MATCHES || scanned >= MAX_FILES) return;
      const name = e.name;
      if (name.startsWith(".")) continue; // 點檔（含 .env）
      const p = resolve(dir, name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(p);
        continue;
      }
      if (!e.isFile()) continue;
      let size = 0;
      try {
        size = statSync(p).size;
      } catch {
        continue;
      }
      if (size > MAX_FILE_BYTES) continue;
      let buf: Buffer;
      try {
        buf = readFileSync(p);
      } catch {
        continue;
      }
      if (buf.includes(0)) continue; // 二進位
      scanned += 1;
      const rel = p.slice(rootAbs.length + 1);
      const lines = buf.toString("utf-8").split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? "";
        if (re.test(line)) {
          hits.push({ file: rel, line: i + 1, text: line.trim().slice(0, MAX_LINE) });
          if (hits.length >= MAX_MATCHES) return;
        }
      }
    }
  };

  walk(base);
  if (hits.length === 0) {
    return `（無符合「${pattern}」；已掃描 ${scanned} 檔）`;
  }
  return [
    `搜尋「${pattern}」（${hits.length} 筆，掃描 ${scanned} 檔；上限 ${MAX_MATCHES} 筆）`,
    ...hits.map((h) => `${h.file}:${h.line}: ${h.text}`),
  ].join("\n");
}
