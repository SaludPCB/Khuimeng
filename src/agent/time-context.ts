/**
 * 目前時間上下文：LLM 沒有內建時鐘，訓練資料也有截止日——
 * 每次呼叫前把「現在時間」注入 prompt，模型才答得出今天幾號/星期幾。
 * 用系統時區（Intl 預設），時間格式固定 zh-TW、24 小時制。
 * 放在 system prompt 最前面、並直接寫出答案句，小模型才不會套用「我沒有即時資訊」的反射。
 */
export function timeContext(now: Date = new Date()): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const fmt = new Intl.DateTimeFormat("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: tz,
  });
  const parts = fmt.formatToParts(now);
  const get = (t: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === t)?.value ?? "";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  const week = get("weekday");
  const time = `${get("hour")}:${get("minute")}`;
  return [
    `【系統時間】今天是 ${date}（${week}），現在時間 ${time}，時區 ${tz}。`,
    "遇到日期、星期、時間相關的問題，直接以上面的答案回答（例如「今天是 2026-11-24 星期一」），不要回答你沒有即時時間資訊。",
  ].join("\n");
}

/** 單行版（塞進 user 訊息開頭用） */
export function timeLine(now: Date = new Date()): string {
  return timeContext(now).split("\n")[0] ?? "";
}
