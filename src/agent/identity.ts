/**
 * 模型報錯自己身分（自稱 Kimi／GLM／ChatGPT…）的偵測與更正。
 * 席位設定的模型就是事實來源——任何「我是＜別家模型＞」都是錯的。兩處使用：
 *   1. 歷史（BaseAgent）：別讓模型看到「自己曾經這樣說」而將錯就錯
 *      （實測：歷史裡有一句「我是 Kimi」，換個問法 9/14 沿用；換掉那句之後 40/40 正確）
 *   2. 最終回覆（runAgentLoop）：報錯就明確更正後重跑一次，再錯就直接換成正確身分
 */

/** 別家模型的名稱群：同群是同一個身分的別名 */
const FOREIGN_GROUPS: string[][] = [
  ["kimi", "moonshot", "月之暗面"],
  ["glm", "zhipu", "智譜", "z.ai"],
  ["chatgpt", "openai", "gpt"],
  ["claude", "anthropic"],
  ["gemini"],
  ["deepseek"],
  ["qwen", "通義千問", "通义千问"],
  ["llama"],
  ["gemma"],
  ["grok"],
  ["mistral"],
  ["copilot"],
  ["doubao", "豆包"],
];

/** 只報公司不報模型名的說法：「我是由 Moonshot 開發的大型語言模型」 */
const FOREIGN_COMPANIES = [
  "moonshot",
  "月之暗面",
  "openai",
  "anthropic",
  "google",
  "deepmind",
  "zhipu",
  "智譜",
  "z.ai",
  "deepseek",
  "alibaba",
  "阿里巴巴",
  "阿里",
  "xai",
  "microsoft",
  "微軟",
  "mistral",
  "meta",
];

/** 子句裡出現這些詞＝在否認或更正（「我不是 Kimi」「剛才自稱 Kimi 是錯的」），不算報錯 */
const CORRECTION_CUES =
  /不是|並非|並不|不對|錯的|錯誤|有誤|誤稱|更正|抱歉|先前|之前|剛才|其實|\b(not|never|wrong|incorrect|mistake|previously|earlier|sorry|apolog)\b/i;

const DEV_VERB_ZH = "開發|訓練|打造|創建|研制|研製|推出";
const DEV_VERB_EN = "developed|created|made|trained|built|powered|based";

/** 這個席位「不該自稱」的模型名與公司名（出現在模型 ID 裡的是自己人，排除） */
function foreignNames(model: string): { names: string[]; companies: string[] } {
  const id = model.toLowerCase();
  const own = (n: string): boolean => id.includes(n.toLowerCase());
  return {
    names: FOREIGN_GROUPS.filter((g) => !g.some(own)).flat(),
    companies: FOREIGN_COMPANIES.filter((c) => !own(c)),
  };
}

/** 子句裡的自稱：「我是／我叫／我是 X 開發的 ＋ 名稱」，名稱前只能是簡短修飾 */
function selfClaimsBefore(prefix: string): boolean {
  const zh = new RegExp(
    `我(?:就|正|真的)?(?:是|叫|為)\\s*[「"“']?\\s*(?:[^，。！？\\n]{0,20}?(?:${DEV_VERB_ZH})的\\s*)?(?:一[個款種]?\\s*)?[「"“']?\\s*$`,
  );
  const en = new RegExp(
    `\\bI\\s*(?:'m|am)\\s+(?:an?\\s+|the\\s+)?[「"“']?\\s*(?:[^,.;!?]{0,24}?\\b(?:${DEV_VERB_EN})\\s+(?:by|on)\\s+[\\w.\\s]+?\\s+)?[「"“']?\\s*$`,
    "i",
  );
  return zh.test(prefix) || en.test(prefix);
}

/**
 * 文句裡模型把自己說成「別家模型」的名稱（空陣列＝沒有報錯身分）。
 * 只抓第一人稱的自稱句；單純討論別家模型（「Kimi 是 Moonshot 開發的」）不算。
 */
export function foreignIdentityClaims(text: string, model: string): string[] {
  const { names, companies } = foreignNames(model);
  const found: string[] = [];
  const by: string[] = [];
  const push = (list: string[], s: string | undefined): void => {
    if (s && !list.includes(s)) list.push(s);
  };
  if (names.length === 0 && companies.length === 0) return found;

  // 「As Kimi, I …」「my name is Kimi」：跨子句的句型，對整句比對
  const alt = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  if (alt && !CORRECTION_CUES.test(text)) {
    const asOrNamed = new RegExp(
      `\\bas\\s+(${alt})\\b[^.!?]{0,40}\\bI\\b|\\bmy\\s+(?:name|model)\\s+is\\s*[「"“']?\\s*(${alt})\\b`,
      "i",
    );
    const m = asOrNamed.exec(text);
    if (m) push(found, m[1] ?? m[2]);
  }

  const companyAlt = companies.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  for (const clause of text.split(/[，,。！？!?\n；;]/)) {
    if (CORRECTION_CUES.test(clause)) continue;
    for (const n of names) {
      const re = new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      for (let m = re.exec(clause); m; m = re.exec(clause)) {
        if (selfClaimsBefore(clause.slice(0, m.index))) {
          push(found, m[0]);
          break;
        }
      }
    }
    if (companyAlt) {
      const zhBy = new RegExp(
        `我(?:就|正)?(?:是|由)\\s*(?:由)?[^，。！？\\n]{0,14}?(${companyAlt})[^，。！？\\n]{0,14}?(?:${DEV_VERB_ZH})`,
        "i",
      );
      const enBy = new RegExp(
        `\\bI\\s*(?:'m|am|was)\\s+[^,.;!?]{0,40}?\\b(?:${DEV_VERB_EN})\\s+(?:by|on)\\s+(${companyAlt})\\b`,
        "i",
      );
      const m = zhBy.exec(clause) ?? enBy.exec(clause);
      if (m) push(by, m[1]);
    }
  }
  // 有報出模型名就以模型名為準；只報公司（「由 Moonshot 開發」）才用公司名
  return [...found, ...(found.length > 0 ? [] : by)];
}

/** 把報錯身分的句子換掉（一句一句判斷，其餘內容原樣保留） */
export function replaceIdentityClaims(text: string, model: string, replacement: string): string {
  const pieces: string[] = text.match(/[^。！？!?\n]+[。！？!?]?|\n+/g) ?? [text];
  return pieces.map((p) => (foreignIdentityClaims(p, model).length > 0 ? replacement : p)).join("");
}
