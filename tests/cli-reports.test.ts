import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const cli = fileURLToPath(new URL("../bin/khuimeng.mjs", import.meta.url));

it.each([
  { dir: "reports/pipeline", flags: [] },
  { dir: "custom reports", flags: ["--reports-dir", "custom reports"] },
])("從套件外執行 CLI 與 watch 時共用工作目錄下的 $dir", ({ dir, flags }) => {
  const cwd = mkdtempSync(join(tmpdir(), "khuimeng-cli-"));
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });
  try {
    run("--mock", ...flags, "report location");
    const files = readdirSync(join(cwd, dir));
    expect(files).toHaveLength(5);
    const tester = files.find((file) => file.startsWith("tester_"));
    expect(tester).toBeDefined();
    expect(run("watch", "tester", "--once", ...flags)).toContain(tester);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
