import { describe, expect, it } from "vitest";
import { ApprovalGate, roleGate, type ApprovalMode, type AskFn } from "../src/tools/approval";

const write = { op: "write_file", detail: "write_file x.txt" } as const;
const run = { op: "run_command", detail: "run npm test" } as const;
const read = { op: "read_file", detail: "read_file x.txt" } as const;

/** 一律同意的使用者：用來證明「被拒」來自角色紅線，不是使用者按了拒絕 */
const yes: AskFn = async () => "yes";
const MODES: ApprovalMode[] = ["ask", "semi", "auto"];

describe("ApprovalGate deny：角色紅線先於模式", () => {
  it("deny 的操作在 auto 模式也拒絕", async () => {
    const g = new ApprovalGate({ mode: "auto", ask: yes, deny: ["write_file"] });
    expect(await g.decide(write)).toBe(false);
    expect(await g.decide(run)).toBe(true);
  });

  it("使用者先前選過「always」也不能解除 deny", async () => {
    const always: AskFn = async () => "always";
    const g = new ApprovalGate({ mode: "ask", ask: always, deny: ["write_file"] });
    expect(await g.decide(write)).toBe(false);
    expect(await g.decide(write)).toBe(false);
  });
});

describe("roleGate：三席權限矩陣", () => {
  it.each(MODES)("tester 在 %s 模式不能寫檔（回歸：auto 曾被繞過）", async (mode) => {
    expect(await roleGate("tester", mode, yes).decide(write)).toBe(false);
  });

  it("tester 可讀可跑", async () => {
    expect(await roleGate("tester", "auto", yes).decide(run)).toBe(true);
    expect(await roleGate("tester", "semi", yes).decide(run)).toBe(true);
    expect(await roleGate("tester", "semi", yes).decide(read)).toBe(true);
  });

  it("tester 沒有詢問管道（批次）→ 執行 fail-closed", async () => {
    expect(await roleGate("tester", "semi").decide(run)).toBe(false);
  });

  it.each(MODES)("viewer 在 %s 模式唯讀：不能寫、不能跑", async (mode) => {
    const g = roleGate("viewer", mode, yes);
    expect(await g.decide(write)).toBe(false);
    expect(await g.decide(run)).toBe(false);
    expect(await g.decide(read)).toBe(true);
  });

  it("coder 依模式：auto 可寫；semi 寫入要問", async () => {
    expect(await roleGate("coder", "auto").decide(write)).toBe(true);
    const asked: string[] = [];
    const g = roleGate("coder", "semi", async (r) => {
      asked.push(r.op);
      return "yes";
    });
    expect(await g.decide(write)).toBe(true);
    expect(asked).toEqual(["write_file"]);
  });
});
