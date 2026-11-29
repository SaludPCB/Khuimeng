/**
 * agent 工具 web_search：兩層供應商——
 *   1. Tavily（.env 有 TAVILY_API_KEY 時；專為 AI agent 設計，品質最佳）
 *   2. DuckDuckGo HTML 版（免 key fallback；不穩定僅作備援）
 * 回傳 "標題 — 摘要 — 網址" 清單；只做查詢，抓全文用 fetch_url。
 */

const TIMEOUT_MS = 15_000;
const MAX_RESULTS = 6;
const SNIPPET_CHARS = 220;

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
}

function clean(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function tavily(query: string, key: string): Promise<WebResult[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, max_results: MAX_RESULTS, search_depth: "basic" }),
    });
    if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
    const j = (await res.json()) as {
      results?: { title?: string; url?: string; content?: string }[];
    };
    return (j.results ?? [])
      .filter((r) => r.url)
      .map((r) => ({
        title: clean(r.title ?? r.url ?? ""),
        url: r.url!,
        snippet: clean(r.content ?? "").slice(0, SNIPPET_CHARS),
      }));
  } finally {
    clearTimeout(timer);
  }
}

/** DDG 需要完整瀏覽器 headers——缺 Origin/Referer/Sec-Fetch 會被 anomaly 偵測攔（HTTP 202 空頁） */
const DDG_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Origin: "https://duckduckgo.com",
  Referer: "https://duckduckgo.com/",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "same-origin",
  "Sec-Fetch-Dest": "document",
};

/** DuckDuckGo HTML 版：解析 result__a 連結與 result__snippet 摘要 */
async function duckduckgo(query: string): Promise<WebResult[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("https://html.duckduckgo.com/html/", {
      method: "POST",
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...DDG_HEADERS,
      },
      body: new URLSearchParams({ q: query }).toString(),
    });
    if (!res.ok) throw new Error(`DuckDuckGo HTTP ${res.status}`);
    const html = await res.text();
    const out: WebResult[] = [];
    const re =
      /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null && out.length < MAX_RESULTS) {
      let url = m[1] ?? "";
      // DDG 包一層轉址：//duckduckgo.com/l/?uddg=<encoded>&rut=…
      const uddg = /[?&]uddg=([^&]+)/.exec(url)?.[1];
      if (uddg) {
        try {
          url = decodeURIComponent(uddg);
        } catch {
          /* 保持原樣 */
        }
      }
      if (url.startsWith("//")) url = "https:" + url;
      out.push({ title: clean(m[2] ?? ""), url, snippet: "" });
    }
    // 摘要（依出現順序配對）
    const snips = [...html.matchAll(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/g)].map(
      (x) => clean(x[1] ?? ""),
    );
    out.forEach((r, i) => (r.snippet = (snips[i] ?? "").slice(0, SNIPPET_CHARS)));
    return out.filter((r) => r.url.startsWith("http"));
  } finally {
    clearTimeout(timer);
  }
}

export async function webSearch(query: string): Promise<string> {
  if (!query.trim()) return "錯誤：web_search 需要 query";
  const key = process.env.TAVILY_API_KEY;
  let results: WebResult[] = [];
  let provider = "";
  try {
    if (key) {
      results = await tavily(query, key);
      provider = "tavily";
    } else {
      results = await duckduckgo(query);
      provider = "duckduckgo";
    }
  } catch (e) {
    // 主要供應商失敗 → 有 key 時退回 DDG
    if (key) {
      try {
        results = await duckduckgo(query);
        provider = "duckduckgo（Tavily 失敗後備援）";
      } catch {
        return `錯誤：搜尋失敗（${(e as Error).message}），後備 DuckDuckGo 也失敗`;
      }
    } else {
      return `錯誤：搜尋失敗（${(e as Error).message}）`;
    }
  }
  if (results.length === 0) return `（搜尋「${query}」沒有結果 · ${provider}）`;
  return [
    `搜尋「${query}」（via ${provider}，${results.length} 筆）`,
    ...results.map(
      (r, i) => `${i + 1}. ${r.title}\n   ${r.snippet || "（無摘要）"}\n   ${r.url}`,
    ),
    "需要內文用 fetch_url 抓對應網址。",
  ].join("\n");
}
