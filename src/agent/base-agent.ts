import type {
  ChatMessage,
  LLMProvider,
  LLMResponse,
  ToolDefinition,
} from "../llm/types";
import type { AgentRole } from "./role-loader";
import type { SeatConfig } from "./seat-loader";
import { t } from "../i18n";
import { timeContext } from "./time-context";

export class BaseAgent {
  readonly name: string;
  readonly role: AgentRole;
  readonly seat: SeatConfig;
  private readonly provider: LLMProvider;

  constructor(opts: {
    name: string;
    role: AgentRole;
    seat: SeatConfig;
    provider: LLMProvider;
  }) {
    this.name = opts.name;
    this.role = opts.role;
    this.seat = opts.seat;
    this.provider = opts.provider;
  }

  get model(): string {
    return this.seat.model;
  }

  get providerName(): string {
    return this.seat.provider;
  }

  /** provider 是否支援 native tool calling（不支援時走上層的文字協議） */
  get supportsTools(): boolean {
    return this.provider.supportsTools === true;
  }

  /**
   * 系統提示詞＝時間＋身分＋角色（＋skills）。
   * 身分行寫明這個席位實際使用的模型：不講，模型就會憑訓練分布亂猜自己的身分
   * （實測 Nemotron 3 Ultra 550B 在角色提示詞下 4/4 自稱 Kimi，換個提示詞又自稱 GLM）。
   */
  private systemMessage(): ChatMessage {
    return {
      role: "system",
      content: [
        timeContext(),
        t("identityLine", { model: this.seat.model, provider: this.seat.provider, role: this.name }),
        this.role.systemPrompt,
      ].join("\n\n"),
    };
  }

  /**
   * native tool calling 回合：送 tools schema，模型回傳結構化 tool_calls。
   * system prompt（時間＋身分＋角色＋skills）照舊在每次呼叫時注入。
   */
  async speakNative(
    messages: ChatMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
  ): Promise<LLMResponse> {
    return this.provider.complete({
      model: this.seat.model,
      messages: [this.systemMessage(), ...messages],
      temperature: 0.7,
      maxTokens: 32000,
      signal,
      tools,
    });
  }

  async speak(
    transcript: { role: "user" | "assistant"; content: string }[],
    signal?: AbortSignal,
  ): Promise<string> {
    const messages = [this.systemMessage(), ...transcript];
    const res = await this.provider.complete({
      model: this.seat.model,
      messages,
      temperature: 0.7,
      // 報告型輸出量大；思考型模型的思考也計入額度（實測複雜任務思考可達 ~49k 字元），
      // 給足 32000 避免正文被擠掉（NIM 實測兩模型皆接受）
      maxTokens: 32000,
      signal,
    });
    return res.content;
  }
}