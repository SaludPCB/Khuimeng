import type { LLMProvider, LLMRequest, LLMResponse, ProviderName, ToolCall } from "../types";
import { withRetry } from "../retry";
import { t } from "../../i18n";

export interface OpenAICompatOptions {
  name: ProviderName;
  apiKey: string;
  baseUrl: string;
}

/**
 * 通用 OpenAI 相容協議供應商。
 * NVIDIA NIM、Groq、Together、OpenRouter、Mistral、千問 DashScope（相容模式）、
 * 本地 Ollama／vLLM 等皆走 /chat/completions 同構協議——換廠商只需換 baseUrl 與 key。
 * 採 SSE 串流：NIM 等閘道對非串流長請求有 ~5 分鐘連線天花板，串流可邊生成邊保持連線。
 * 支援 native tool calling（tools/tool_calls）；模型不支援時由上層 fallback 文字協議。
 */
export class OpenAICompatProvider implements LLMProvider {
  readonly name: ProviderName;
  readonly supportsTools = true;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(opts: OpenAICompatOptions) {
    this.name = opts.name;
    this.apiKey = opts.apiKey;
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
  }

  async complete(req: LLMRequest): Promise<LLMResponse> {
    const { content, toolCalls } = await withRetry(() => this.completeStream(req));
    return {
      content,
      model: req.model,
      provider: this.name,
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
    };
  }

  private async completeStream(
    req: LLMRequest,
  ): Promise<{ content: string; toolCalls: ToolCall[] }> {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      signal: req.signal,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        model: req.model,
        messages: req.messages,
        temperature: req.temperature ?? 0.7,
        max_tokens: req.maxTokens,
        stream: true,
        ...(req.tools?.length
          ? {
              tools: req.tools.map((tool) => ({
                type: "function",
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.parameters,
                },
              })),
              tool_choice: "auto",
            }
          : {}),
      }),
    });
    if (!res.ok) {
      throw new Error(`${this.name} API error ${res.status}: ${await res.text()}`);
    }
    if (!res.body) {
      throw new Error(`${this.name} 回應缺少串流本體`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let content = "";
    let reasoningChars = 0;
    // native tool calls：SSE 分片累積（依 index）
    const toolAcc = new Map<number, { id: string; name: string; args: string }>();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const s = line.trim();
        if (!s.startsWith("data:")) continue;
        const payload = s.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const j = JSON.parse(payload) as {
            choices?: {
              delta?: {
                content?: string;
                reasoning_content?: string;
                tool_calls?: {
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }[];
              };
            }[];
          };
          const delta = j.choices?.[0]?.delta;
          if (typeof delta?.content === "string") content += delta.content;
          if (typeof delta?.reasoning_content === "string") {
            reasoningChars += delta.reasoning_content.length;
          }
          for (const tc of delta?.tool_calls ?? []) {
            const i = tc.index ?? 0;
            const cur = toolAcc.get(i) ?? { id: "", name: "", args: "" };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.name += tc.function.name;
            if (tc.function?.arguments) cur.args += tc.function.arguments;
            toolAcc.set(i, cur);
          }
        } catch {
          // 忽略無法解析的 SSE 塊
        }
      }
    }
    const toolCalls: ToolCall[] = [...toolAcc.entries()]
      .sort((a, b) => a[0] - b[0])
      .filter(([, v]) => v.name)
      .map(([i, v]) => ({ id: v.id || `call_${i}`, name: v.name, arguments: v.args || "{}" }));

    if (!content && toolCalls.length === 0) {
      throw new Error(
        t("streamNoContent", { name: this.name }) +
          (reasoningChars > 0
            ? t("streamThinkBurn", {
                chars: reasoningChars,
                max: req.maxTokens ?? "default",
              })
            : ""),
      );
    }
    return { content, toolCalls };
  }
}
