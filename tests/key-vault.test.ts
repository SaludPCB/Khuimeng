import { describe, expect, it } from "vitest";
import { keyStorageMode, openVault, sealRecord, type KeyCipher } from "../app/main/key-vault";

/** 假加密器：可逆、看得出來是密文 */
function fakeCipher(opts: { available?: boolean; failDecrypt?: boolean; failEncrypt?: boolean } = {}): KeyCipher {
  return {
    available: () => opts.available ?? true,
    encrypt: (p) => {
      if (opts.failEncrypt) throw new Error("keychain denied");
      return `enc:${Buffer.from([...p].reverse().join("")).toString("base64")}`;
    },
    decrypt: (e) => {
      if (opts.failDecrypt || !e.startsWith("enc:")) throw new Error("cannot decrypt");
      return [...Buffer.from(e.slice(4), "base64").toString()].reverse().join("");
    },
  };
}

describe("openVault：讀檔、解密、遷移", () => {
  it("舊版明文 key 會改存成密文，檔案裡不留明文", () => {
    const v = openVault({ nvidia: { apiKey: "sk-old", models: ["m1"] } }, fakeCipher());
    expect(v.view.nvidia).toEqual({ apiKey: "sk-old", models: ["m1"] });
    expect(v.stored.nvidia?.apiKey).toBeUndefined();
    expect(v.stored.nvidia?.apiKeyEnc).toMatch(/^enc:/);
    expect(JSON.stringify(v.stored)).not.toContain("sk-old");
    expect(v.changed).toBe(true);
  });

  it("密文可以解回原本的 key", () => {
    const c = fakeCipher();
    const enc = c.encrypt("sk-123");
    const v = openVault({ openai: { apiKeyEnc: enc, baseUrl: "https://x/v1" } }, c);
    expect(v.view.openai).toEqual({ apiKey: "sk-123", baseUrl: "https://x/v1" });
    expect(v.changed).toBe(false);
    expect(v.unreadable).toEqual([]);
  });

  it("沒有加密器時保留明文（e2e、沒有鑰匙圈的環境）", () => {
    const v = openVault({ nvidia: { apiKey: "sk-plain" } }, null);
    expect(v.view.nvidia?.apiKey).toBe("sk-plain");
    expect(v.stored.nvidia).toEqual({ apiKey: "sk-plain" });
    expect(v.changed).toBe(false);
  });

  it("鑰匙圈不可用時保留明文", () => {
    const v = openVault({ nvidia: { apiKey: "sk-plain" } }, fakeCipher({ available: false }));
    expect(v.stored.nvidia).toEqual({ apiKey: "sk-plain" });
  });

  it("加密失敗時退回明文，不會弄丟 key", () => {
    const v = openVault({ nvidia: { apiKey: "sk-plain" } }, fakeCipher({ failEncrypt: true }));
    expect(v.view.nvidia?.apiKey).toBe("sk-plain");
    expect(v.stored.nvidia).toEqual({ apiKey: "sk-plain" });
  });

  it("密文解不開時：標記 unreadable，密文原樣保留", () => {
    const v = openVault({ nvidia: { apiKeyEnc: "enc:abc", models: ["m"] } }, fakeCipher({ failDecrypt: true }));
    expect(v.unreadable).toEqual(["nvidia"]);
    expect(v.view.nvidia).toEqual({ models: ["m"] });
    expect(v.stored.nvidia).toEqual({ apiKeyEnc: "enc:abc", models: ["m"] });
    expect(v.changed).toBe(false);
  });

  it("有密文但沒有加密器時也標記 unreadable，密文保留", () => {
    const v = openVault({ nvidia: { apiKeyEnc: "enc:abc" } }, null);
    expect(v.unreadable).toEqual(["nvidia"]);
    expect(v.stored.nvidia).toEqual({ apiKeyEnc: "enc:abc" });
  });

  it("同時有明文和密文時，以明文（手動寫入的最新值）為準並重新加密", () => {
    const c = fakeCipher();
    const v = openVault({ nvidia: { apiKey: "sk-new", apiKeyEnc: c.encrypt("sk-old") } }, c);
    expect(v.view.nvidia?.apiKey).toBe("sk-new");
    expect(c.decrypt(v.stored.nvidia!.apiKeyEnc!)).toBe("sk-new");
    expect(v.changed).toBe(true);
  });

  it("壞掉的內容忽略，不會丟錯", () => {
    expect(openVault(null, fakeCipher()).view).toEqual({});
    expect(openVault([1, 2], fakeCipher()).view).toEqual({});
    const v = openVault({ a: "x", b: null, c: [1], d: { models: [1, "ok", ""] } }, fakeCipher());
    expect(Object.keys(v.view)).toEqual(["d"]);
    expect(v.view.d).toEqual({ models: ["ok"] });
  });
});

describe("sealRecord：存一家供應商", () => {
  it("有 key 就加密", () => {
    const s = sealRecord({ apiKey: "sk-1", baseUrl: "https://x" }, fakeCipher());
    expect(s.apiKey).toBeUndefined();
    expect(s.apiKeyEnc).toMatch(/^enc:/);
    expect(s.baseUrl).toBe("https://x");
  });

  it("沒有加密器就存明文", () => {
    expect(sealRecord({ apiKey: "sk-1" }, null)).toEqual({ apiKey: "sk-1" });
  });

  it("原本解不開、這次只改模型沒填 key：保留舊密文", () => {
    const s = sealRecord({ apiKey: "", models: ["m2"] }, fakeCipher(), { apiKeyEnc: "enc:old" }, true);
    expect(s).toEqual({ models: ["m2"], apiKeyEnc: "enc:old" });
  });

  it("原本解不開、這次送出空白 key 欄位：仍保留舊密文", () => {
    const s = sealRecord({ apiKey: "" }, fakeCipher(), { apiKeyEnc: "enc:old" }, true);
    expect(s).toEqual({ apiKeyEnc: "enc:old" });
  });

  it("刪除供應商（傳入空物件）：真的清掉", () => {
    expect(sealRecord({}, fakeCipher(), { apiKeyEnc: "enc:old" }, true)).toEqual({});
  });

  it("原本讀得到、這次清空 key：就不存 key", () => {
    expect(sealRecord({ apiKey: "", baseUrl: "https://x" }, fakeCipher(), { apiKeyEnc: "enc:old" }, false)).toEqual({
      baseUrl: "https://x",
    });
  });
});

describe("keyStorageMode", () => {
  it("鑰匙圈可用＝keychain，否則 plaintext", () => {
    expect(keyStorageMode(fakeCipher())).toBe("keychain");
    expect(keyStorageMode(fakeCipher({ available: false }))).toBe("plaintext");
    expect(keyStorageMode(null)).toBe("plaintext");
  });

  it("available() 丟錯時當作不可用", () => {
    const c: KeyCipher = {
      available: () => {
        throw new Error("boom");
      },
      encrypt: (p) => p,
      decrypt: (e) => e,
    };
    expect(keyStorageMode(c)).toBe("plaintext");
    expect(openVault({ x: { apiKey: "k" } }, c).stored.x).toEqual({ apiKey: "k" });
  });
});
