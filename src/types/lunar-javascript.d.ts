/**
 * lunar-javascript（6tail）沒有附型別；這裡只宣告本專案用到的介面。
 * 需要更多曆法 API 時再擴充。
 */
declare module "lunar-javascript" {
  export interface SolarLike {
    getYear(): number;
    getMonth(): number;
    getDay(): number;
    /** 0=週日 … 6=週六 */
    getWeek(): number;
  }

  export interface LunarLike {
    getSolar(): SolarLike;
  }

  export const Lunar: {
    fromYmd(year: number, month: number, day: number): LunarLike;
  };
}
