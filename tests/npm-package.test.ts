import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const run = (cmd: string, args: string[]) =>
  execFileSync(cmd, args, { cwd: root, encoding: "utf8" });

// npm publish 在使用者本機執行：工作目錄裡沒進 git 的設定檔（例如 configs/providers.json）
// 若落在 package.json 的 files 範圍內，會被一起發佈給所有人。
it("npm 套件只包含 git 追蹤的檔案，configs 只發 seats.yaml", () => {
  const [pack] = JSON.parse(run("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"]));
  const packed: string[] = pack.files.map((f: { path: string }) => f.path);
  const tracked = new Set(run("git", ["ls-files", "-z"]).split("\0"));

  expect(packed.filter((p) => !tracked.has(p))).toEqual([]);
  expect(packed.filter((p) => p.startsWith("configs/"))).toEqual(["configs/seats.yaml"]);
}, 60_000);
