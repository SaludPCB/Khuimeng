import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { lastCoderModel, modelHintState } from "../src/tui/sessions";
import { executeCommand, invalidateAgentCache, type ChatTurn, type TuiContext } from "../src/tui/commands";
import { loadSeats, type SeatConfig, type SeatsConfig } from "../src/agent/seat-loader";
import type { LLMProvider, LLMRequest } from "../src/llm/types";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const OLD = "nvidia/nemotron-3.5-bolt-e4b";
const NOW = "nvidia/nemotron-3-ultra-550b-a55b";
const turn = (role: ChatTurn["role"], model?: string): ChatTurn => ({
  role,
  content: `來自 ${model ?? "未知模型"} 的回覆`,
  ...(model ? { model } : {}),
});

let tmp = "";
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
  invalidateAgentCache();
});

describe("lastCoderModel：對話最後一次由哪個模型回答", () => {
  it("取最後一則 Coder 回覆的模型", () => {
    expect(lastCoderModel([turn("user"), turn("coder", OLD), turn("user"), turn("coder", NOW)])).toBe(NOW);
  });

  it("功能上線前的舊存檔沒有記錄 → undefined", () => {
    expect(lastCoderModel([turn("user"), turn("coder"), turn("user"), turn("coder")])).toBeUndefined();
  });

  it("沒有 Coder 回覆 → undefined", () => {
    expect(lastCoderModel([])).toBeUndefined();
    expect(lastCoderModel([turn("user")])).toBeUndefined();
  });
});

describe("modelHintState：重開舊對話的模型提示", () => {
  it("舊對話用別的模型 → 提示當時的模型", () => {
    expect(modelHintState({ remembered: OLD, lastModel: OLD, coderModel: NOW })).toEqual({
      remembered: OLD,
      sessionModel: OLD,
    });
  });

  it("用現在的模型回了一句之後 → 不再提示", () => {
    expect(modelHintState({ remembered: OLD, lastModel: NOW, coderModel: NOW })).toEqual({ remembered: undefined });
  });

  it("舊對話的模型就是現在的模型 → 不提示", () => {
    expect(modelHintState({ remembered: NOW, lastModel: NOW, coderModel: NOW })).toEqual({ remembered: undefined });
  });

  it("不是重開帶進來的（使用者在同一個對話裡自己切換模型）→ 不囉嗦", () => {
    expect(modelHintState({ remembered: undefined, lastModel: OLD, coderModel: NOW })).toEqual({ remembered: undefined });
  });

  it("對話沒有可判斷的模型記錄 → 清空記憶", () => {
    expect(modelHintState({ remembered: OLD, lastModel: undefined, coderModel: NOW })).toEqual({ remembered: undefined });
  });

  it("按「切回」後（Coder 已是當時的模型）→ 提示消失", () => {
    expect(modelHintState({ remembered: OLD, lastModel: OLD, coderModel: OLD })).toEqual({ remembered: undefined });
  });
});

// 每則回覆都要記下是哪個席位模型說的——舊對話才提示得出來、標得出來。
describe("對話回覆記錄模型", () => {
  function ctxWith(provider: LLMProvider, dir: string, mock = false): TuiContext {
    const seats = loadSeats(resolve(root, "configs/seats.yaml")) as SeatsConfig;
    (seats.seats.coder as SeatConfig).model = NOW;
    return {
      mock,
      seats,
      registry: { get: (name) => (name === "nvidia" ? provider : undefined), all: () => [provider] },
      agentsDir: resolve(root, "agents"),
      reportsDir: dir,
      sessionsDir: dir,
      session: { name: "session-model-test" },
      repoRoot: root,
      approvalMode: "auto",
      workspace: dir,
      messages: [],
      chat: [],
      emit: () => {},
      busy: () => {},
      exit: () => {},
    };
  }

  it("真實模式：chat 與畫面訊息都記下模型", async () => {
    const requests: LLMRequest[] = [];
    const provider: LLMProvider = {
      name: "nvidia",
      complete: async (req) => {
        requests.push(req);
        return { content: "我是 nvidia/nemotron-3-ultra-550b-a55b，請說。", model: req.model, provider: "nvidia" };
      },
    };
    tmp = resolve(tmpdir(), `kh-session-model-${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    const ctx = ctxWith(provider, tmp);
    await executeCommand(ctx, "你是什麼模型");

    expect(requests[0]?.model).toBe(NOW);
    expect(ctx.chat.at(-1)).toMatchObject({ role: "coder", model: NOW });
    expect(ctx.messages.at(-1)).toMatchObject({ kind: "coder", model: NOW });
    expect(lastCoderModel(ctx.chat)).toBe(NOW);
  });

  it("mock 模式沒有模型可言：不寫 model 欄位", async () => {
    tmp = resolve(tmpdir(), `kh-session-model-mock-${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    const ctx = ctxWith({ name: "nvidia", complete: async () => ({ content: "", model: "", provider: "nvidia" }) }, tmp, true);
    await executeCommand(ctx, "你好");
    expect(ctx.chat.at(-1)).not.toHaveProperty("model");
    expect(ctx.messages.at(-1)).not.toHaveProperty("model");
  });
});
