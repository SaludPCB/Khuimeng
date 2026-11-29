import type { ChatMessage, LLMProvider, LLMRequest, LLMResponse, ProviderName } from "../types";
import { withRetry } from "../retry";

export class OpenAIProvider implements LLMProvider {
  readonly name: ProviderName = "openai";
  readonly supportsTools = true;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://api.openai.com/v1",
  ) {}

  async complete(req: LLMRequest): Promise<LLMResponse> {
    const res = await withRetry(async () => {
      const r = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: req.model,
          messages: req.messages,
          temperature: req.temperature ?? 0.7,
          max_tokens: req.maxTokens,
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
      if (!r.ok) {
        throw new Error(`OpenAI API error ${r.status}: ${await r.text()}`);
      }
      return r.json() as Promise<{
        choices?: {
          message?: {
            content?: string;
            tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
          };
        }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      }>;
    });

    const message = res.choices?.[0]?.message;
    const toolCalls = (message?.tool_calls ?? [])
      .filter((tc) => tc.function?.name)
      .map((tc, i) => ({
        id: tc.id ?? `call_${i}`,
        name: tc.function!.name!,
        arguments: tc.function?.arguments ?? "{}",
      }));
    return {
      content: message?.content ?? "",
      model: req.model,
      provider: this.name,
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      usage: {
        inputTokens: res.usage?.prompt_tokens,
        outputTokens: res.usage?.completion_tokens,
      },
    };
  }
}

export function isOpenAIProvider(p: LLMProvider): p is OpenAIProvider {
  return p.name === "openai";
}

export type { ProviderName };