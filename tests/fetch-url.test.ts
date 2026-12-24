import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchUrl, isPrivateAddress, isPrivateHost } from "../src/tools/fetch-url";

const SSRF = "SSRF";

describe("isPrivateAddress：本機／內網／保留位址", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "[::1]",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "[::ffff:7f00:1]",
    "::ffff:10.0.0.1",
    "::127.0.0.1",
    "64:ff9b::7f00:1",
    "2002:7f00:1::",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "fe80::1%en0",
    "ff02::1",
  ])("擋 %s", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "172.32.0.1",
    "100.128.0.1",
    "2606:4700:4700::1111",
    "2001:4860:4860::8888",
    "::ffff:8.8.8.8",
  ])("放行 %s", (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });

  it("不是 IP 字面值時交給 DNS 檢查（回 false）", () => {
    expect(isPrivateAddress("example.com")).toBe(false);
  });
});

describe("isPrivateHost：主機名稱層", () => {
  it.each(["localhost", "LOCALHOST", "localhost.", "api.localhost", "printer.local", "[::1]"])(
    "擋 %s",
    (h) => {
      expect(isPrivateHost(h)).toBe(true);
    },
  );
  it("一般網域放行", () => {
    expect(isPrivateHost("example.com")).toBe(false);
  });
});

describe("fetchUrl：IP 字面值與 URL 正規化", () => {
  it.each([
    "http://127.0.0.1:1/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:7f00:1]/",
    "http://[fc00::1]/",
    "http://[fe80::1]/",
    "http://2130706433/", // 十進位寫法，URL 會正規化成 127.0.0.1
    "http://0x7f.1/",
    "http://localhost./",
  ])("擋 %s（不會發出連線）", async (u) => {
    const r = await fetchUrl(u, {
      resolve: async () => {
        throw new Error("不應該走到 DNS");
      },
    });
    expect(r).toContain(SSRF);
  });
});

describe("fetchUrl：DNS 解析後檢查", () => {
  let server: Server;
  let port = 0;
  let hits = 0;

  beforeAll(async () => {
    server = createServer((req, res) => {
      hits += 1;
      if (req.url === "/redirect-private") {
        res.writeHead(302, { Location: `http://127.0.0.1:${port}/ok` });
        res.end();
        return;
      }
      if (req.url === "/redirect-public") {
        res.writeHead(302, { Location: "/ok" });
        res.end();
        return;
      }
      if (req.url === "/big") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("x".repeat(2_000_000));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<html><head><title>Hello</title></head><body><p>world &amp; more</p><script>x()</script></body></html>");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("網域解析到 127.0.0.1 時拒絕，而且伺服器收不到請求", async () => {
    const before = hits;
    const r = await fetchUrl(`http://rebind.test:${port}/ok`, {
      resolve: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    expect(r).toContain(SSRF);
    expect(hits).toBe(before);
  });

  it("解析結果只要有一個是內網就拒絕", async () => {
    const before = hits;
    const r = await fetchUrl(`http://mixed.test:${port}/ok`, {
      resolve: async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.5", family: 4 },
      ],
    });
    expect(r).toContain(SSRF);
    expect(hits).toBe(before);
  });

  it("解析到 IPv4-mapped IPv6 的內網位址也拒絕", async () => {
    const r = await fetchUrl(`http://mapped.test:${port}/ok`, {
      resolve: async () => [{ address: "::ffff:127.0.0.1", family: 6 }],
    });
    expect(r).toContain(SSRF);
  });

  // 以下用「判斷器全部放行」來測 HTTP 流程本身（本機測試伺服器只能開在 127.0.0.1）
  const allowAll = {
    resolve: async () => [{ address: "127.0.0.1", family: 4 }],
    isBlockedAddress: () => false,
  };

  it("正常抓取：HTML 轉純文字", async () => {
    const r = await fetchUrl(`http://site.test:${port}/ok`, allowAll);
    expect(r).toContain("[HTTP 200");
    expect(r).toContain("Hello");
    expect(r).toContain("world & more");
    expect(r).not.toContain("x()");
  });

  it("轉址到同站可以跟隨", async () => {
    const r = await fetchUrl(`http://site.test:${port}/redirect-public`, allowAll);
    expect(r).toContain("[HTTP 200");
    expect(r).toContain(`http://site.test:${port}/ok`);
  });

  it("轉址到內網 IP 字面值時拒絕", async () => {
    const r = await fetchUrl(`http://site.test:${port}/redirect-private`, allowAll);
    expect(r).toContain(SSRF);
  });

  it("超過大小上限時截斷，不會卡住", async () => {
    const r = await fetchUrl(`http://site.test:${port}/big`, allowAll);
    expect(r).toContain("[HTTP 200");
    expect(r).toContain("（內容已截斷）");
  });

  it("只允許 http/https", async () => {
    expect(await fetchUrl("file:///etc/passwd")).toContain("只允許 http/https");
  });
});
