import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyLoginShellPath,
  mergePath,
  parseMarkedPath,
  readLoginShellPath,
} from "../src/tools/login-path";

/** 假的 shell：不管參數，先印雜訊再印指定內容 */
function fakeShell(body: string): string {
  const dir = mkdtempSync(join(tmpdir(), "km-shell-"));
  const file = join(dir, "fake-shell");
  writeFileSync(file, `#!/bin/sh\n${body}\n`, "utf-8");
  chmodSync(file, 0o755);
  return file;
}

describe("登入 shell PATH（Dock 啟動找不到 node）", () => {
  it("parseMarkedPath 略過 shell 設定檔印出的雜訊", () => {
    expect(
      parseMarkedPath("Welcome!\n__KHUIMENG_PATH__/opt/homebrew/bin:/usr/bin__KHUIMENG_PATH__\nbye"),
    ).toBe("/opt/homebrew/bin:/usr/bin");
    expect(parseMarkedPath("no markers here")).toBeNull();
    expect(parseMarkedPath("__KHUIMENG_PATH____KHUIMENG_PATH__")).toBeNull();
  });

  it("mergePath 依序合併、去重、略過空值", () => {
    expect(mergePath("/a:/b", null, "/b:/c:", undefined, "/a")).toBe("/a:/b:/c");
  });

  it("readLoginShellPath 從 shell 輸出讀出 PATH", () => {
    const sh = fakeShell(`echo "motd noise"\nprintf '__KHUIMENG_PATH__/fake/node/bin:/usr/bin__KHUIMENG_PATH__'`);
    expect(readLoginShellPath({ shell: sh })).toBe("/fake/node/bin:/usr/bin");
  });

  it("shell 卡住 → 逾時放棄回 null，不讓 App 開不起來", () => {
    const sh = fakeShell("sleep 5");
    const t0 = Date.now();
    expect(readLoginShellPath({ shell: sh, timeoutMs: 200 })).toBeNull();
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("applyLoginShellPath：登入 shell 的目錄排在 Dock 最小 PATH 前面", () => {
    const sh = fakeShell(`printf '__KHUIMENG_PATH__/fake/node/bin:/usr/bin__KHUIMENG_PATH__'`);
    const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };
    const r = applyLoginShellPath(env, { shell: sh });
    expect(r.fromLoginShell).toBe(true);
    expect(env.PATH?.split(":").slice(0, 5)).toEqual([
      "/fake/node/bin",
      "/usr/bin",
      "/bin",
      "/usr/sbin",
      "/sbin",
    ]);
  });

  it("applyLoginShellPath：shell 讀不到 → 保留原 PATH，不清空", () => {
    const sh = fakeShell("exit 1");
    const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin" };
    const r = applyLoginShellPath(env, { shell: sh });
    expect(r.fromLoginShell).toBe(false);
    expect(env.PATH?.startsWith("/usr/bin:/bin")).toBe(true);
  });
});
