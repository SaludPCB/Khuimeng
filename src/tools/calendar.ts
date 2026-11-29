import { Lunar } from "lunar-javascript";

/** 農曆日期 → 公曆字串（含星期） */
function solarText(s: {
  getYear(): number;
  getMonth(): number;
  getDay(): number;
  getWeek(): number;
}): string {
  const week = "日一二三四五六"[s.getWeek()] ?? "?";
  return `${s.getYear()}-${String(s.getMonth()).padStart(2, "0")}-${String(
    s.getDay(),
  ).padStart(2, "0")}（星期${week}）`;
}

/**
 * 農曆節日換算（agent 工具 calendar）：
 * 正月初一＝農曆新年、前一晚＝除夕、八月十五＝中秋。
 * 用 lunar-javascript（6tail）做曆法換算——ICU 的 Chinese calendar 會有一日誤差（2027 實測錯）。
 */
export function lunarFestivals(year: number): string {
  const cny = Lunar.fromYmd(year, 1, 1).getSolar();
  const eveDate = new Date(cny.getYear(), cny.getMonth() - 1, cny.getDay() - 1);
  const eve = `${eveDate.getFullYear()}-${String(eveDate.getMonth() + 1).padStart(
    2,
    "0",
  )}-${String(eveDate.getDate()).padStart(2, "0")}（星期${
    "日一二三四五六"[eveDate.getDay()] ?? "?"
  }）`;
  const mid = Lunar.fromYmd(year, 8, 15).getSolar();
  return [
    `${year} 年農曆節日：`,
    `· 農曆新年（正月初一）：${solarText(cny)}`,
    `· 除夕（前一晚）：${eve}`,
    `· 中秋（八月十五）：${solarText(mid)}`,
  ].join("\n");
}
