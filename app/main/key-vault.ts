/**
 * API key 加密保存（configs/providers.json）。
 *
 * - 鑰匙圈可用：檔案只存 `apiKeyEnc`（加密後的 base64），不留明文 `apiKey`。
 * - 鑰匙圈不可用（例如 e2e、沒有鑰匙圈的環境）：退回明文 `apiKey`，畫面標示「明文」。
 * - 舊版留下的明文 `apiKey`（或使用者手動寫進檔案的），讀取時自動加密並移除明文。
 * - 解不開的 `apiKeyEnc`（例如使用者在鑰匙圈詢問視窗按了拒絕）：原樣保留，絕不覆蓋掉。
 *
 * 這個檔案不 import electron：加密方式由呼叫端注入（index.ts 用 safeStorage），
 * 方便在 vitest 與 e2e 用假的加密器測試。
 */

export interface KeyCipher {
  /** 目前能不能加解密（macOS：鑰匙圈可用） */
  available(): boolean;
  /** 明文 → base64 密文；失敗時丟錯 */
  encrypt(plain: string): string;
  /** base64 密文 → 明文；失敗時丟錯 */
  decrypt(enc: string): string;
}

/** 記憶體裡給程式用的樣子（明文 key） */
export interface ProviderRecord {
  apiKey?: string;
  baseUrl?: string;
  models?: string[];
}

/** 檔案裡存的樣子 */
export interface StoredRecord extends ProviderRecord {
  apiKeyEnc?: string;
}

export type KeyStorage = "keychain" | "plaintext";

export interface OpenedVault {
  /** 解密後給程式用 */
  view: Record<string, ProviderRecord>;
  /** 要寫回檔案的內容（可能已把明文遷移成密文） */
  stored: Record<string, StoredRecord>;
  /** stored 跟讀進來的內容不同，需要寫回 */
  changed: boolean;
  /** 有密文但解不開的供應商 */
  unreadable: string[];
}

function canUse(cipher: KeyCipher | null): cipher is KeyCipher {
  if (!cipher) return false;
  try {
    return cipher.available();
  } catch {
    return false;
  }
}

/** 目前新存的 key 會用哪種方式保存 */
export function keyStorageMode(cipher: KeyCipher | null): KeyStorage {
  return canUse(cipher) ? "keychain" : "plaintext";
}

function baseFields(rec: ProviderRecord): ProviderRecord {
  const out: ProviderRecord = {};
  if (typeof rec.baseUrl === "string" && rec.baseUrl) out.baseUrl = rec.baseUrl;
  if (Array.isArray(rec.models)) {
    const models = rec.models.filter((m): m is string => typeof m === "string" && m.length > 0);
    if (models.length > 0) out.models = models;
  }
  return out;
}

/** 加密一把 key；鑰匙圈不可用或加密失敗就退回明文 */
function sealKey(apiKey: string, cipher: KeyCipher | null): Pick<StoredRecord, "apiKey" | "apiKeyEnc"> {
  if (canUse(cipher)) {
    try {
      return { apiKeyEnc: cipher.encrypt(apiKey) };
    } catch {
      // 加密失敗（例如鑰匙圈拒絕存取）：退回明文，畫面會顯示「明文」
    }
  }
  return { apiKey };
}

/** 讀檔後呼叫：解密、遷移明文 */
export function openVault(raw: unknown, cipher: KeyCipher | null): OpenedVault {
  const view: Record<string, ProviderRecord> = {};
  const stored: Record<string, StoredRecord> = {};
  const unreadable: string[] = [];
  let changed = false;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { view, stored, changed, unreadable };
  }

  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const rec = value as StoredRecord;
    const v: ProviderRecord = baseFields(rec);
    const s: StoredRecord = baseFields(rec);

    if (typeof rec.apiKey === "string" && rec.apiKey) {
      // 明文（舊版或手動寫入）優先：視為最新的 key，能加密就加密
      v.apiKey = rec.apiKey;
      Object.assign(s, sealKey(rec.apiKey, cipher));
      if (s.apiKeyEnc !== undefined || rec.apiKeyEnc !== undefined) changed = true;
    } else if (typeof rec.apiKeyEnc === "string" && rec.apiKeyEnc) {
      s.apiKeyEnc = rec.apiKeyEnc;
      if (canUse(cipher)) {
        try {
          v.apiKey = cipher.decrypt(rec.apiKeyEnc);
        } catch {
          unreadable.push(name);
        }
      } else {
        unreadable.push(name);
      }
    }

    view[name] = v;
    stored[name] = s;
  }
  return { view, stored, changed, unreadable };
}

/**
 * 存一家供應商時呼叫：回傳要寫進檔案的那一筆（空物件代表整筆刪除）。
 *
 * 這家原本的密文解不開、而使用者這次沒有填 key 時，保留原密文，不讓它被清掉。
 * 只有「刪除供應商」（傳入完全空的 `{}`，連 apiKey 欄位都沒有）才會真的清掉。
 */
export function sealRecord(
  rec: ProviderRecord,
  cipher: KeyCipher | null,
  prev?: StoredRecord,
  prevUnreadable = false,
): StoredRecord {
  const out: StoredRecord = baseFields(rec);
  if (rec.apiKey) {
    Object.assign(out, sealKey(rec.apiKey, cipher));
  } else if (prevUnreadable && prev?.apiKeyEnc) {
    const isDelete = Object.keys(out).length === 0 && !("apiKey" in rec);
    if (!isDelete) out.apiKeyEnc = prev.apiKeyEnc;
  }
  return out;
}
