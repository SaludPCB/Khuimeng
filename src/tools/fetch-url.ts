/**
 * 抓取網頁（agent 工具 fetch_url）：只允許 http(s)、封鎖本機/內網（防 SSRF）、
 * 最多 3 次轉址（每跳都重新檢查）、15 秒逾時、1.5MB 上限、HTML 轉純文字。
 */

const MAX_BYTES = 1_500_000;
const MAX_CHARS = 20_000;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local")) return true;
  if (h === "::1" || h === "[::1]") return true;
  // IPv4 私有/保留區段
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function stripHtml(html: string): string {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return title ? `${title}\n\n${body}` : body;
}

export async function fetchUrl(raw: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "錯誤：URL 格式不正確（要含 https://）";
  }

  let redirects = 0;
  for (;;) {
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "錯誤：只允許 http/https";
    }
    if (isPrivateHost(url.hostname)) {
      return "錯誤：禁止存取本機或內網位址（SSRF 防護）";
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        redirect: "manual",
        headers: { "User-Agent": "KhuimengHarness/0.2 (agent fetch_url)" },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc || redirects >= MAX_REDIRECTS) {
          return `錯誤：轉址超過上限或缺少 Location（HTTP ${res.status}）`;
        }
        redirects += 1;
        url = new URL(loc, url);
        continue;
      }
      if (!res.ok) return `HTTP ${res.status} ${res.statusText}：${url.href}`;

      const ct = res.headers.get("content-type") ?? "";
      const buf = Buffer.from(await res.arrayBuffer());
      const text = buf.subarray(0, MAX_BYTES).toString("utf-8");
      const isHtml = /text\/html|application\/xhtml/i.test(ct);
      const cleaned = isHtml ? stripHtml(text) : text;
      return [
        `[HTTP ${res.status} · ${ct || "未知內容型別"}] ${url.href}`,
        cleaned.slice(0, MAX_CHARS) + (cleaned.length > MAX_CHARS ? "\n…（內容已截斷）" : ""),
      ].join("\n");
    } catch (e) {
      const err = e as Error;
      return `錯誤：${err.name === "AbortError" ? `逾時（${TIMEOUT_MS / 1000}s）` : err.message}`;
    } finally {
      clearTimeout(timer);
    }
  }
}
