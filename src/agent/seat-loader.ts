import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import type { ProviderName } from "../llm/types";
import { t } from "../i18n";

export interface SeatConfig {
  provider: ProviderName;
  model: string;
  reasoning_mode?: string;
  system_prompt_file?: string;
  /** 覆寫供應商預設端點（OpenAI 相容廠商：Groq／Together／OpenRouter／Ollama…） */
  base_url?: string;
}

export interface PipelineConfig {
  mode: string; // "report_chain"
  max_iterations: number; // 退回重做上限，超限熔斷轉人工
  consensus_threshold?: number | null;
}

export interface SeatsConfig {
  seats: Record<string, SeatConfig>;
  pipeline: PipelineConfig;
  fallback: SeatConfig;
}

export function loadSeats(configPath = "configs/seats.yaml"): SeatsConfig {
  const file = readFileSync(resolve(configPath), "utf-8");
  const config = parse(file) as SeatsConfig;
  if (!config.seats || typeof config.seats !== "object") {
    throw new Error(t("seatNoSeats", { path: configPath }));
  }
  if (
    !config.pipeline ||
    config.pipeline.mode !== "report_chain" ||
    typeof config.pipeline.max_iterations !== "number"
  ) {
    throw new Error(t("seatNoPipeline", { path: configPath }));
  }
  return config;
}

/**
 * 把席位變更（model／provider／base_url）寫回 seats.yaml——**行級修改、保留註解**。
 * `/model`、`/provider` 熱切換原本只改記憶體，重啟就回到檔案裡的舊值；
 * 這裡讓「換模型」變成永久生效（設定頁與指令都走同一條路）。
 */
export function patchSeatInYaml(
  configPath: string,
  role: string,
  patch: { provider?: string; model?: string; base_url?: string },
): void {
  const file = resolve(configPath);
  let lines: string[];
  try {
    lines = readFileSync(file, "utf-8").split("\n");
  } catch {
    return; // 沒有 seats.yaml 就不硬寫
  }

  // 1) 找 `seats:` 區塊，再找 role 那一行（縮排任意）
  const seatsIdx = lines.findIndex((l) => /^seats:\s*$/.test(l));
  if (seatsIdx < 0) return;
  let roleIdx = -1;
  let roleIndent = 0;
  for (let i = seatsIdx + 1; i < lines.length; i++) {
    const m = /^(\s+)([A-Za-z_][\w-]*):\s*(?:#.*)?$/.exec(lines[i] ?? "");
    if (!m) continue;
    const indent = m[1]?.length ?? 0;
    if (indent === 0) break; // 回到頂層＝seats 區塊結束
    if (m[2] === role) {
      roleIdx = i;
      roleIndent = indent;
      break;
    }
  }
  if (roleIdx < 0) return;

  // 2) 該席位屬性區塊的結尾（下一個縮排 <= roleIndent 的 key）
  let end = lines.length;
  for (let i = roleIdx + 1; i < lines.length; i++) {
    const m = /^(\s*)([A-Za-z_][\w-]*):/.exec(lines[i] ?? "");
    if (m && (m[1]?.length ?? 0) <= roleIndent) {
      end = i;
      break;
    }
  }
  const propIndent = " ".repeat(roleIndent + 2);

  const setProp = (key: string, value: string) => {
    const keyRe = new RegExp(`^\\s*${key}:`);
    for (let i = roleIdx + 1; i < end; i++) {
      const line = lines[i] ?? "";
      if (keyRe.test(line)) {
        // 保留行尾註解（例如模型的實測備註）
        const comment = line.match(/\s+#\s*.*$/)?.[0] ?? "";
        lines[i] = `${propIndent}${key}: ${value}${comment}`;
        return;
      }
    }
    lines.splice(end, 0, `${propIndent}${key}: ${value}`);
    end += 1;
  };

  if (patch.provider) setProp("provider", patch.provider);
  if (patch.model) setProp("model", patch.model);
  if (patch.base_url) setProp("base_url", patch.base_url);

  try {
    writeFileSync(file, lines.join("\n"), "utf-8");
  } catch {
    // 寫不進去（唯讀等）不阻斷切換
  }
}
