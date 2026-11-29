export type ProviderName = "openai" | "anthropic" | "google" | "deepseek" | "nvidia" | "local";

/** OpenAI 相容的 tool 描述（native tool calling 用） */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** 模型回傳的結構化工具呼叫 */
export interface ToolCall {
  id: string;
  name: string;
  /** JSON 字串（由模型產生） */
  arguments: string;
}

/**
 * 對話訊息（OpenAI 相容 wire 格式）：
 * - system/user：一般文字
 * - assistant：可帶 tool_calls
 * - tool：工具結果（tool_call_id 對應）
 */
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  name?: string;
}

export interface LLMRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  /** 中途取消（ESC）——傳入 fetch AbortSignal */
  signal?: AbortSignal;
  /** 提供時使用 native tool calling（模型不回工具就照常回文字） */
  tools?: ToolDefinition[];
}

export interface LLMResponse {
  content: string;
  model: string;
  provider: ProviderName;
  /** native tool calling：模型要求執行的工具 */
  toolCalls?: ToolCall[];
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}

export interface LLMProvider {
  readonly name: ProviderName;
  /** 是否支援 native tool calling（不支援的 provider 走文字協議） */
  readonly supportsTools?: boolean;
  complete(req: LLMRequest): Promise<LLMResponse>;
}
