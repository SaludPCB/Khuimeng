import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(root + path, "utf8");

function constVersion(path: string, name: string): string | undefined {
  return read(path).match(new RegExp(`const ${name} = "([^"]+)"`))?.[1];
}

// 桌面 App 和 npm 命令列版共用同一個版號（2026-12-31 定案）。
// 版號寫死在 4 個地方，發版時要一起改，漏改一處這個測試就會失敗。
it("4 個地方的版號一致", () => {
  const versions = {
    "package.json": JSON.parse(read("package.json")).version,
    "bin/cli.ts": constVersion("bin/cli.ts", "VERSION"),
    "app/package.json": JSON.parse(read("app/package.json")).version,
    "app/main/engine.ts": constVersion("app/main/engine.ts", "APP_VERSION"),
  };
  const expected = versions["package.json"];
  expect(expected).toMatch(/^\d+\.\d+\.\d+$/);
  for (const [file, version] of Object.entries(versions)) {
    expect({ file, version }).toEqual({ file, version: expected });
  }
});
