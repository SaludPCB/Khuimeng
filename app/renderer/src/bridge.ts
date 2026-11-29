import type { EngineBridge } from "../../shared/protocol";

declare global {
  interface Window {
    khuimeng: EngineBridge;
  }
}

/** preload contextBridge 注入的型別化橋接 */
export const bridge = (): EngineBridge => window.khuimeng;
