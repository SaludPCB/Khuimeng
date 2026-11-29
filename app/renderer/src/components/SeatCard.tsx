import { useCallback, useEffect, useState } from "react";
import type { WireSeat } from "../../../shared/protocol";
import { bridge } from "../bridge";
import { ui } from "../ui-i18n";

export const PROVIDERS = ["nvidia", "openai", "anthropic", "google", "deepseek"] as const;

export const ROLE_META: Record<WireSeat["role"], { letter: string; label: string }> = {
  coder: { letter: "C", label: "Coder" },
  viewer: { letter: "V", label: "Viewer" },
  tester: { letter: "T", label: "Tester" },
};

/** 實測驗證過的模型清單（2026-11-20 對 NIM catalog 逐顆測試） */
export const MODEL_CATALOG: { id: string; note: string }[] = [
  { id: "nvidia/nemotron-3-ultra-550b-a55b", note: "聰明・對話品質佳" },
  { id: "poolside/laguna-xs-2.1", note: "程式碼・快・審查格式乾淨" },
  { id: "nvidia/nemotron-3.5-super-vl-120b-a12b", note: "快・中文論述完整" },
  { id: "nvidia/nemotron-3.5-lightning-30b-a3b", note: "快" },
  { id: "mistralai/mistral-large-4-1t-a52b", note: "強但慢（思考型）" },
  { id: "meta/muse-glimmer-30b", note: "慢（思考型）" },
  { id: "nvidia/nemotron-3.5-bolt-e4b", note: "小快・演示用（會答錯 9.11>9.2）" },
];

type ConnStatus = "unknown" | "connected" | "disconnected";

/** 席位連線狀態 hook（main process 用真 key 打推理請求；紅燈 30 秒自動重試） */
export function useSeatConnection(role: WireSeat["role"]) {
  const [status, setStatus] = useState<ConnStatus>("unknown");
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      setStatus(await bridge().checkSeatConnection(role));
    } catch {
      setStatus("disconnected");
    } finally {
      setChecking(false);
    }
  }, [role]);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(() => {
    if (status !== "disconnected" || checking) return;
    const t = setTimeout(() => void check(), 30_000);
    return () => clearTimeout(t);
  }, [status, checking, check]);

  return { status, checking, check };
}
