/**
 * 抓取網頁（agent 工具 fetch_url）：只允許 http(s)、封鎖本機/內網（防 SSRF）、
 * 最多 3 次轉址（每跳都重新檢查）、15 秒逾時、1.5MB 上限、HTML 轉純文字。
 *
 * SSRF 檢查分兩層：
 *   1. 主機名稱：localhost／.local／IP 字面值（含 IPv6、IPv4-mapped）直接擋。
 *   2. DNS 解析後：在「實際連線用的 lookup」裡檢查每一個解析出來的 IP，
 *      只要有一個是本機或內網就拒絕連線。連線用的就是檢查過的位址，
 *      不會「檢查時是外網、連線時變內網」（DNS rebinding）。
 * 仍是盡力而為：經由代理伺服器或 HTTP 以外的協定不在本檢查範圍。
 */

import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";

const MAX_BYTES = 1_500_000;
const MAX_CHARS = 20_000;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
const USER_AGENT = "KhuimengHarness/0.2 (agent fetch_url)";
const SSRF_MESSAGE = "錯誤：禁止存取本機或內網位址（SSRF 防護）";

/** IPv4 私有／保留區段 */
function isPrivateV4(addr: string): boolean {
  const p = addr.split(".").map(Number);
  const a = p[0] ?? 0;
  const b = p[1] ?? 0;
  const c = p[2] ?? 0;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10（電信級 NAT）
  if (a === 169 && b === 254) return true; // 連結本地（含雲端 metadata 169.254.169.254）
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15（測試網段）
  if (a >= 224) return true; // multicast／保留
  return false;
}

/** 把 IPv6 展開成 8 個 16-bit 數字；格式不對回 null */
function expandV6(addr: string): number[] | null {
  let s = addr;
  // 結尾嵌入 IPv4（例如 ::ffff:127.0.0.1）先轉成兩組十六進位
  const v4 = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (v4) {
    const n = v4.slice(1, 5).map(Number);
    const hi = (((n[0] ?? 0) << 8) | (n[1] ?? 0)).toString(16);
    const lo = (((n[2] ?? 0) << 8) | (n[3] ?? 0)).toString(16);
    s = `${s.slice(0, v4.index)}${hi}:${lo}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  const out = groups.map((g) => parseInt(g, 16));
  return out.length === 8 && out.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? out : null;
}

function v4FromGroups(hi: number, lo: number): string {
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

/** IPv6 本機／內網／保留區段（含夾帶 IPv4 的各種寫法） */
function isPrivateV6(addr: string): boolean {
  const g = expandV6(addr);
  if (!g) return true; // 解析不了就當不安全
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g as [number, number, number, number, number, number, number, number];
  const firstFiveZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  if (firstFiveZero && g5 === 0) {
    // ::、::1，以及舊式 IPv4-compatible（::127.0.0.1）
    if (g6 === 0 && (g7 === 0 || g7 === 1)) return true;
    return isPrivateV4(v4FromGroups(g6, g7));
  }
  if (firstFiveZero && g5 === 0xffff) return isPrivateV4(v4FromGroups(g6, g7)); // ::ffff:0:0/96
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isPrivateV4(v4FromGroups(g6, g7)); // 64:ff9b::/96（NAT64）
  }
  if (g0 === 0x2002) return isPrivateV4(v4FromGroups(g1, g2)); // 2002::/16（6to4）
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7（唯一本地）
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10（連結本地）
  if ((g0 & 0xffc0) === 0xfec0) return true; // fec0::/10（已廢止的站台本地）
  if ((g0 & 0xff00) === 0xff00) return true; // ff00::/8（multicast）
  return false;
}

/** 是否為本機／內網／保留位址。不是 IP 字面值時回 false（交給 DNS 檢查） */
export function isPrivateAddress(ip: string): boolean {
  let a = ip.trim().toLowerCase();
  if (a.startsWith("[") && a.endsWith("]")) a = a.slice(1, -1);
  const zone = a.indexOf("%");
  if (zone >= 0) a = a.slice(0, zone);
  const v = isIP(a);
  if (v === 4) return isPrivateV4(a);
  if (v === 6) return isPrivateV6(a);
  return false;
}

/** 主機名稱層的檢查（不做 DNS）：localhost 類名稱與私有 IP 字面值 */
export function isPrivateHost(hostname: string): boolean {
  let h = hostname.toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  h = h.replace(/\.+$/, ""); // 「localhost.」這類結尾帶點的寫法
  if (h === "" || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local")) return true;
  return isPrivateAddress(h);
}

/** DNS 解析：回傳主機名稱的所有位址（測試可注入） */
export type Resolver = (hostname: string) => Promise<{ address: string; family: number }[]>;

const systemResolver: Resolver = (hostname) =>
  new Promise((resolveAll, reject) => {
    dnsLookup(hostname, { all: true }, (err, addresses: LookupAddress[]) => {
      if (err) reject(err);
      else resolveAll(addresses);
    });
  });

export interface FetchUrlOptions {
  /** 測試用：替換 DNS 解析 */
  resolve?: Resolver;
  /** 測試用：替換「解析後位址是否要擋」的判斷 */
  isBlockedAddress?: (ip: string) => boolean;
}

class SsrfBlocked extends Error {
  constructor() {
    super(SSRF_MESSAGE);
    this.name = "SsrfBlocked";
  }
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * 給 http(s).request 用的 lookup：解析後逐一檢查，任何一個位址是內網就整個拒絕。
 * Node 可能用 all:true 呼叫（同時嘗試多個位址），兩種回呼格式都要支援。
 */
function guardedLookup(resolver: Resolver, blocked: (ip: string) => boolean) {
  return (hostname: string, options: { all?: boolean }, callback: LookupCallback): void => {
    resolver(hostname).then(
      (list) => {
        if (list.length === 0 || list.some((a) => blocked(a.address))) {
          callback(new SsrfBlocked(), "", 0);
          return;
        }
        if (options?.all) callback(null, list.map((a) => ({ address: a.address, family: a.family })));
        else callback(null, list[0]!.address, list[0]!.family);
      },
      (err: NodeJS.ErrnoException) => callback(err, "", 0),
    );
  };
}

interface RawResponse {
  status: number;
  statusText: string;
  location?: string;
  contentType: string;
  body: Buffer;
}

function requestOnce(url: URL, resolver: Resolver, blocked: (ip: string) => boolean): Promise<RawResponse> {
  return new Promise((resolveRes, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const req = mod.request(
      {
        protocol: url.protocol,
        hostname: host,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        agent: false,
        lookup: guardedLookup(resolver, blocked) as unknown as http.RequestOptions["lookup"],
        headers: { "User-Agent": USER_AGENT, Accept: "*/*", "Accept-Encoding": "identity" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const base = {
          status,
          statusText: res.statusMessage ?? "",
          location: typeof res.headers.location === "string" ? res.headers.location : undefined,
          contentType: String(res.headers["content-type"] ?? ""),
        };
        if (status >= 300 && status < 400) {
          res.resume();
          finish(() => resolveRes({ ...base, body: Buffer.alloc(0) }));
          req.destroy();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          if (settled) return;
          const room = MAX_BYTES - size;
          if (chunk.length >= room) {
            chunks.push(chunk.subarray(0, room));
            finish(() => resolveRes({ ...base, body: Buffer.concat(chunks) }));
            req.destroy();
            return;
          }
          chunks.push(chunk);
          size += chunk.length;
        });
        res.on("end", () => finish(() => resolveRes({ ...base, body: Buffer.concat(chunks) })));
        res.on("error", (e) => finish(() => reject(e)));
      },
    );
    const timer = setTimeout(() => {
      const e = new Error(`逾時（${TIMEOUT_MS / 1000}s）`);
      e.name = "Timeout";
      finish(() => reject(e));
      req.destroy();
    }, TIMEOUT_MS);
    req.on("error", (e) => finish(() => reject(e)));
    req.end();
  });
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

export async function fetchUrl(raw: string, opts: FetchUrlOptions = {}): Promise<string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "錯誤：URL 格式不正確（要含 https://）";
  }
  const resolver = opts.resolve ?? systemResolver;
  const blocked = opts.isBlockedAddress ?? isPrivateAddress;

  let redirects = 0;
  for (;;) {
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "錯誤：只允許 http/https";
    }
    if (isPrivateHost(url.hostname)) {
      return SSRF_MESSAGE;
    }

    let res: RawResponse;
    try {
      res = await requestOnce(url, resolver, blocked);
    } catch (e) {
      const err = e as Error;
      if (err instanceof SsrfBlocked || err.name === "SsrfBlocked") return SSRF_MESSAGE;
      return `錯誤：${err.message}`;
    }

    if (res.status >= 300 && res.status < 400) {
      if (!res.location || redirects >= MAX_REDIRECTS) {
        return `錯誤：轉址超過上限或缺少 Location（HTTP ${res.status}）`;
      }
      redirects += 1;
      url = new URL(res.location, url);
      continue;
    }
    if (res.status < 200 || res.status >= 300) return `HTTP ${res.status} ${res.statusText}：${url.href}`;

    const ct = res.contentType;
    const text = res.body.toString("utf-8");
    const isHtml = /text\/html|application\/xhtml/i.test(ct);
    const cleaned = isHtml ? stripHtml(text) : text;
    return [
      `[HTTP ${res.status} · ${ct || "未知內容型別"}] ${url.href}`,
      cleaned.slice(0, MAX_CHARS) + (cleaned.length > MAX_CHARS ? "\n…（內容已截斷）" : ""),
    ].join("\n");
  }
}
