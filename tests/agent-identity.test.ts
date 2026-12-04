import { describe, expect, it } from "vitest";
import { BaseAgent } from "../src/agent/base-agent";
import type { AgentRole } from "../src/agent/role-loader";
import type { SeatConfig } from "../src/agent/seat-loader";
import type { LLMProvider, LLMRequest } from "../src/llm/types";

/** 假 provider：攔下送出的請求，回固定內容 */
function captureProvider(): { provider: LLMProvider; requests: LLMRequest[] } {
  const requests: LLMRequest[] = [];
  return {
    requests,
    provider: {
      name: "nvidia",
      supportsTools: true,
      complete: async (req) => {
        requests.push(req);
        return { content: "ok", model: req.model, provider: "nvidia" };
      },
    },
  };
}

const role: AgentRole = { name: "coder", file: "agents/coder.md", systemPrompt: "你是 Coder。" };
const seat: SeatConfig = { provider: "nvidia", model: "nvidia/nemotron-3-ultra-550b-a55b" };

// 模型不一定知道自己是誰：不講它就會亂猜（實測 Nemotron 3 Ultra 550B 在角色提示詞下自稱 Kimi／GLM）。
// 每一種呼叫方式的 system 訊息都必須寫明這個席位實際的模型與供應商。
describe("BaseAgent 系統提示詞的身分行", () => {
  it("speak：system 訊息含席位模型、供應商、角色提示詞", async () => {
    const { provider, requests } = captureProvider();
    await new BaseAgent({ name: "coder", role, seat, provider }).speak([
      { role: "user", content: "你是什麼模型" },
    ]);
    const system = requests[0]?.messages[0];
    expect(system?.role).toBe("system");
    expect(system?.content).toContain(seat.model);
    expect(system?.content).toMatch(/(供應商：|provider: )nvidia/);
    expect(system?.content).toContain(role.systemPrompt);
  });

  it("speakNative：system 訊息同樣帶身分行", async () => {
    const { provider, requests } = captureProvider();
    await new BaseAgent({ name: "coder", role, seat, provider }).speakNative(
      [{ role: "user", content: "你是什麼模型" }],
      [],
    );
    const system = requests[0]?.messages[0];
    expect(system?.role).toBe("system");
    expect(system?.content).toContain(seat.model);
    expect(system?.content).toMatch(/(供應商：|provider: )nvidia/);
  });

  it("身分行跟著席位走：換模型就寫新模型", async () => {
    const { provider, requests } = captureProvider();
    const other: SeatConfig = { provider: "nvidia", model: "poolside/laguna-xs-2.1" };
    await new BaseAgent({ name: "viewer", role, seat: other, provider }).speak([
      { role: "user", content: "你是什麼模型" },
    ]);
    const content = requests[0]?.messages[0]?.content ?? "";
    expect(content).toContain(other.model);
    expect(content).not.toContain(seat.model);
  });
});
