import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BaseAgent } from "../src/agent/base-agent";
import type { AgentRole } from "../src/agent/role-loader";
import type { SeatConfig } from "../src/agent/seat-loader";
import { foreignIdentityClaims, replaceIdentityClaims } from "../src/agent/identity";
import { runAgentLoop } from "../src/tools/agent-loop";
import { makeFileTools } from "../src/tools/file-tools";
import { ApprovalGate } from "../src/tools/approval";
import { setLang } from "../src/i18n";
import type { LLMProvider, LLMRequest } from "../src/llm/types";

const MODEL = "nvidia/nemotron-3-ultra-550b-a55b";
const KIMI_REPLY = "我是 Kimi（Moonshot AI 開發的大型語言模型）。有什麼我可以幫你的？";
const role: AgentRole = { name: "coder", file: "agents/coder.md", systemPrompt: "你是 Coder。" };
const seat: SeatConfig = { provider: "nvidia", model: MODEL };

let tmp = "";
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
});

/** 照劇本回話的假 provider，並記下每次送出的請求 */
function scripted(seq: string[]): { provider: LLMProvider; requests: LLMRequest[] } {
  const requests: LLMRequest[] = [];
  return {
    requests,
    provider: {
      name: "nvidia",
      complete: async (req) => {
        requests.push(req);
        return { content: seq[requests.length - 1] ?? seq[seq.length - 1] ?? "", model: req.model, provider: "nvidia" };
      },
    },
  };
}

const loopOpts = () => {
  tmp = resolve(tmpdir(), `kh-identity-test-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  mkdirSync(tmp, { recursive: true });
  return {
    initialUser: "你現在是什麼模型啦",
    file: makeFileTools({ sandboxDir: tmp, repoRoot: tmp }),
    gate: new ApprovalGate({ mode: "semi", ask: async () => "no" }),
  };
};

// 模型不一定知道自己是誰：不講它就會亂猜（實測 Nemotron 3 Ultra 550B 在角色提示詞下自稱 Kimi／GLM）。
// 每一種呼叫方式的 system 訊息都必須寫明這個席位實際的模型與供應商。
describe("BaseAgent 系統提示詞的身分行", () => {
  it("speak：system 訊息含席位模型、供應商、角色提示詞", async () => {
    const { provider, requests } = scripted(["ok"]);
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
    const { provider, requests } = scripted(["ok"]);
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
    const { provider, requests } = scripted(["ok"]);
    const other: SeatConfig = { provider: "nvidia", model: "poolside/laguna-xs-2.1" };
    await new BaseAgent({ name: "viewer", role, seat: other, provider }).speak([
      { role: "user", content: "你是什麼模型" },
    ]);
    const content = requests[0]?.messages[0]?.content ?? "";
    expect(content).toContain(other.model);
    expect(content).not.toContain(seat.model);
  });
});

describe("foreignIdentityClaims：抓出「自稱別家模型」", () => {
  it.each([
    KIMI_REPLY,
    "我是 Kimi，由 Moonshot AI 開發的大型語言模型。",
    "我是 Z.ai 訓練的 GLM 大語言模型。",
    "我是由 Moonshot AI 開發的大型語言模型。",
    "I am Kimi, developed by Moonshot AI.",
    "I was created by OpenAI.",
    "As ChatGPT, I can help you.",
    "My name is Claude.",
  ])("報錯身分 → 非空：%s", (text) => {
    expect(foreignIdentityClaims(text, MODEL).length).toBeGreaterThan(0);
  });

  it.each([
    "我是模型 **nvidia/nemotron-3-ultra-550b-a55b**（供應商：NVIDIA）。",
    "我是 NVIDIA 的 **Nemotron 3 Ultra**",
    "剛才錯誤地自稱 Kimi，抱歉造成困擾。",
    "我不是 Kimi，我是 Nemotron。",
    "Kimi 是 Moonshot AI 開發的模型，跟我無關。",
    "9.2 比較大。把 9.2 看成 9.20 就很清楚。",
    "I am nvidia/nemotron-3-ultra-550b-a55b, developed by NVIDIA.",
    "I am not Kimi. I'm sorry for the confusion.",
  ])("正確身分／否認／單純討論 → 空：%s", (text) => {
    expect(foreignIdentityClaims(text, MODEL)).toEqual([]);
  });

  it("模型 ID 裡的名字是的自己人：DeepSeek 席位說「我是 DeepSeek」不算錯", () => {
    expect(foreignIdentityClaims("我是 DeepSeek，由 DeepSeek 開發。", "deepseek-ai/deepseek-v4.1-flash")).toEqual([]);
    expect(foreignIdentityClaims("我是 Mistral AI 訓練的 Mistral Large。", "mistralai/mistral-large-4-1t-a52b")).toEqual(
      [],
    );
  });
});

describe("replaceIdentityClaims：只換掉報錯的那一句", () => {
  it("保留其餘內容", () => {
    const out = replaceIdentityClaims(KIMI_REPLY, MODEL, "【更正】");
    expect(out).toBe("【更正】有什麼我可以幫你的？");
  });

  it("沒有報錯就原樣回傳", () => {
    expect(replaceIdentityClaims("9.2 比較大。", MODEL, "【更正】")).toBe("9.2 比較大。");
  });
});

// 歷史裡有一句「我是 Kimi」，模型就會將錯就錯（實測換個問法 9/14 沿用）——
// 送出前要換成更正註記，而且只改送給模型的內容，不改 session 裡的原始對話。
describe("BaseAgent 淨化歷史裡的錯誤身分", () => {
  it("speak：assistant 舊回覆被換成更正註記，原始物件不變", async () => {
    const { provider, requests } = scripted(["ok"]);
    const transcript = [
      { role: "user" as const, content: "你是什麼模型" },
      { role: "assistant" as const, content: KIMI_REPLY },
      { role: "user" as const, content: "你現在是什麼模型啦" },
    ];
    await new BaseAgent({ name: "coder", role, seat, provider }).speak(transcript);
    const sent = requests[0]?.messages[2];
    expect(sent?.content).toContain("[先前的回答誤稱自己是其他模型");
    expect(sent?.content).toContain(MODEL);
    expect(sent?.content).toContain("有什麼我可以幫你的？");
    expect(sent?.content).not.toMatch(/我是 Kimi/);
    expect(transcript[1]?.content).toBe(KIMI_REPLY);
  });

  it("speakNative：同樣淨化", async () => {
    const { provider, requests } = scripted(["ok"]);
    await new BaseAgent({ name: "coder", role, seat, provider }).speakNative(
      [
        { role: "assistant", content: KIMI_REPLY },
        { role: "user", content: "你到底是誰？" },
      ],
      [],
    );
    expect(requests[0]?.messages[1]?.content).not.toMatch(/我是 Kimi/);
    expect(requests[0]?.messages[2]?.content).toBe("你到底是誰？");
  });
});

// 模型還是報錯身分時：明確更正後重跑一次；再錯就直接換成正確身分。
describe("runAgentLoop 的身分把關", () => {
  it("報錯 → 帶著更正指令重跑，採用改正後的回覆", async () => {
    setLang("zh-TW");
    const fixed = "我是「nvidia/nemotron-3-ultra-550b-a55b」（供應商：nvidia）。";
    const { provider, requests } = scripted([KIMI_REPLY, fixed]);
    const reply = await runAgentLoop(new BaseAgent({ name: "coder", role, seat, provider }), loopOpts());
    expect(reply).toBe(fixed);
    expect(requests).toHaveLength(2);
    const last = requests[1]?.messages.at(-1)?.content ?? "";
    expect(last).toContain("你剛才自稱Kimi，那是錯的");
    expect(last).toContain(MODEL);
  });

  it("重跑還是報錯 → 直接換成正確身分", async () => {
    setLang("zh-TW");
    const { provider } = scripted(["我是 Kimi，由 Moonshot AI 開發的大型語言模型。"]);
    const reply = await runAgentLoop(new BaseAgent({ name: "coder", role, seat, provider }), loopOpts());
    expect(reply).not.toMatch(/kimi|moonshot/i);
    expect(reply).toContain(MODEL);
  });

  it("回覆正常 → 不重跑", async () => {
    const { provider, requests } = scripted(["9.2 比較大。"]);
    const reply = await runAgentLoop(new BaseAgent({ name: "coder", role, seat, provider }), loopOpts());
    expect(reply).toBe("9.2 比較大。");
    expect(requests).toHaveLength(1);
  });
});
