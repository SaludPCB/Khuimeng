import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ApprovalMode, UiLang, WireSeat } from "../../../shared/protocol";
import { bridge } from "../bridge";
import { ui } from "../ui-i18n";
import { useModalDialog } from "./Modals";
import { MODEL_CATALOG, ROLE_META, useSeatConnection } from "./SeatCard";
import { EyeIcon, EyeOffIcon, FolderIcon, HelpIcon, PanelIcon, SettingsIcon } from "./Icons";

type Section = "general" | "seats" | "models" | "about";

interface ProvSetting {
  apiKey?: string;
  baseUrl?: string;
  models?: string[];
}

const PROVIDERS = ["nvidia", "openai", "anthropic", "google", "deepseek", "local"];

/** 席位列（dsh 對齊）：供應商下拉＋模型輸入＋連線狀態 */
function SeatRow({
  seat,
  models,
  onCommand,
}: {
  seat: WireSeat;
  models: string[];
  onCommand: (text: string) => void;
}) {
  const { status, checking, check } = useSeatConnection(seat.role);
  const [model, setModel] = useState(seat.model);
  const [provider, setProvider] = useState(seat.provider);

  useEffect(() => setModel(seat.model), [seat.model]);
  useEffect(() => setProvider(seat.provider), [seat.provider]);

  const applyModel = (value: string) => {
    setModel(value);
    if (value && value !== seat.model) onCommand(`/model ${seat.role} ${value}`);
  };
  const applyProvider = (p: string) => {
    setProvider(p);
    if (p !== seat.provider) onCommand(`/provider ${seat.role} ${p}`);
  };
  // 當前模型一定在清單裡（即使尚未加入模型目錄）
  const options = models.includes(seat.model) ? models : [seat.model, ...models];

  const color =
    status === "connected" ? "var(--green)" : status === "disconnected" ? "var(--red)" : "var(--dim)";
  const statusText =
    status === "connected" ? ui("connConnected") : status === "disconnected" ? ui("connDisconnected") : ui("connUnknown");

  return (
    <div className="set-row">
      <span className={`seat-badge role-${seat.role}`}>{ROLE_META[seat.role].letter}</span>
      <div className="set-row-main">
        <div className="set-row-label">{ROLE_META[seat.role].label}</div>
        <div className="set-row-desc">
          {seat.provider} · {seat.model}
        </div>
      </div>
      <div className="set-row-control">
        <span className="set-field-label">{ui("providerLabel")}</span>
        <select
          className="set-select"
          value={provider}
          onChange={(e) => applyProvider(e.target.value)}
        >
          {PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          className="set-select model-select"
          value={model}
          onChange={(e) => applyModel(e.target.value)}
          title={seat.model}
        >
          {options.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="icon-btn seat-conn"
          onClick={check}
          title={`${statusText} · ${seat.provider}`}
          disabled={checking}
        >
          <span className={`seat-dot ${status}`} style={{ background: color }} />
        </button>
      </div>
    </div>
  );
}

/** 單一供應商卡片（雲端）：名稱＋●＋編輯/刪除；展開＝API 密鑰/地址/模型目錄＋保存 */
function ProviderCard({
  name,
  editing,
  hasKey,
  data,
  available,
  have,
  onOpen,
  onDelete,
  onSave,
  onFetch,
}: {
  name: string;
  editing: boolean;
  hasKey: boolean;
  data: ProvSetting | undefined;
  available: string[];
  /** 已在使用／預設的模型（席位居中模型、內建目錄）——目錄一律包含它們 */
  have: string[];
  onOpen: () => void;
  onDelete: () => void;
  onSave: (d: { apiKey: string; baseUrl: string; models: string[] }) => void;
  onFetch: () => void;
}) {
  const [apiKey, setApiKey] = useState(data?.apiKey ?? "");
  const [baseUrl, setBaseUrl] = useState(data?.baseUrl ?? "");
  const [models, setModels] = useState<string[]>(data?.models ?? []);
  const [err, setErr] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (editing) {
      setApiKey(data?.apiKey ?? "");
      setBaseUrl(data?.baseUrl ?? "");
      // 目錄＝已儲存模型 ∪ 使用中/內建模型——三個席位用的模型不會「看不到」
      setModels([...new Set([...(data?.models ?? []), ...have])]);
      setErr(null);
      setShowKey(false);
    }
  }, [editing, data, have]);

  const save = () => {
    const ids = models.map((m) => m.trim()).filter(Boolean);
    if (ids.some((m) => !m)) {
      setErr(ui("modelIdEmpty"));
      return;
    }
    onSave({ apiKey: apiKey.trim(), baseUrl: baseUrl.trim(), models: ids });
  };

  return (
    <div className="prov-card">
      <div className="prov-head">
        <span className="prov-name">{name}</span>
        <span
          className={`seat-dot ${hasKey ? "connected" : "unknown"}`}
          style={{ background: hasKey ? "var(--green)" : "var(--dim)" }}
        />
        <span className="prov-actions">
          <button type="button" className="prov-btn" onClick={onOpen}>
            {ui("edit")}
          </button>
          <button type="button" className="prov-btn danger" onClick={onDelete}>
            {ui("delTitle")}
          </button>
        </span>
      </div>
      {editing && (
        <div className="prov-form">
          <label className="prov-field">
            {ui("apiKeyLabel")}
            <span className="key-input-wrap">
              <input
                type={showKey ? "text" : "password"}
                className="prov-input"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                spellCheck={false}
              />
              <button
                type="button"
                className="icon-btn key-eye"
                title={showKey ? ui("hideKey") : ui("showKey")}
                onClick={() => setShowKey((v) => !v)}
              >
                {showKey ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
              </button>
            </span>
            {data?.apiKey && !apiKey && <div className="prov-hint-ok">{ui("apiKeySaved")}</div>}
          </label>
          <label className="prov-field">
            {ui("apiAddr")}
            <input
              type="text"
              className="prov-input"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={name === "nvidia" ? "https://integrate.api.nvidia.com/v1" : "https://…/v1"}
              spellCheck={false}
            />
          </label>
          <div className="prov-field">
            <div className="prov-field-head">
              {ui("modelCatalog")}
              <button type="button" className="prov-btn" onClick={onFetch}>
                {ui("fetchModels")}
              </button>
            </div>
            <div className="catalog-list">
              {models.map((m, i) => (
                <div key={i} className="catalog-row">
                  <code>{m}</code>
                  <button
                    type="button"
                    className="icon-btn"
                    title={ui("delTitle")}
                    onClick={() => setModels(models.filter((_, j) => j !== i))}
                  >
                    ✕
                  </button>
                </div>
              ))}
              {available
                .filter((m) => !models.includes(m))
                .slice(0, 40)
                .map((m) => (
                  <div key={m} className="catalog-row avail">
                    <code>{m}</code>
                    <button
                      type="button"
                      className="prov-btn tiny"
                      onClick={() => setModels([...models, m])}
                    >
                      ＋
                    </button>
                  </div>
                ))}
            </div>
            <button type="button" className="prov-btn" onClick={() => setModels([...models, ""])}>
              {ui("addModel")}
            </button>
          </div>
          {err && <div className="prov-err">{err}</div>}
          <div className="prov-actions-end">
            <button type="button" className="prov-btn" onClick={onOpen}>
              {ui("cancelBtn")}
            </button>
            <button type="button" className="btn primary small" onClick={save}>
              {ui("save")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 本地模型卡（LM Studio / Ollama / vLLM）：OpenAI 相容端點，免 key */
function LocalModelCard({
  data,
  onSaved,
}: {
  data: ProvSetting | undefined;
  onSaved: () => void;
}) {
  const [baseUrl, setBaseUrl] = useState(data?.baseUrl ?? "");
  const [models, setModels] = useState<string[]>(data?.models ?? []);
  const [available, setAvailable] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setBaseUrl(data?.baseUrl ?? "");
    setModels(data?.models ?? []);
  }, [data]);

  const persist = async (): Promise<void> => {
    await bridge().saveProviderSettings("local", {
      baseUrl: baseUrl.trim(),
      models: models.map((m) => m.trim()).filter(Boolean),
    });
    onSaved();
  };

  const save = () => {
    persist()
      .then(() => setMsg(ui("save")))
      .catch((e: Error) => setMsg(e.message));
  };

  const fetchModels = async (): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      // 先存 baseUrl 再拉清單（engine 用已存的 baseUrl 打 GET /models）
      await persist();
      const ids = await bridge().getAvailableModels("local");
      setAvailable(ids);
      setMsg(ids.length ? `${ids.length}` : "—");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="set-row">
      <div className="set-row-main">
        <div className="set-row-label">{ui("localModelTitle")}</div>
        <div className="set-row-desc">{ui("localModelDesc")}</div>
        <div className="local-form">
          <div className="set-field-line">
            <span className="set-field-label">{ui("localBaseUrl")}</span>
            <input
              className="set-input"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://127.0.0.1:1234/v1"
              spellCheck={false}
            />
            <button type="button" className="prov-btn" disabled={busy} onClick={() => void fetchModels()}>
              {ui("localFetch")}
            </button>
          </div>
          <div className="catalog-list">
            {models.map((m, i) => (
              <div key={i} className="catalog-row">
                <code>{m}</code>
                <button
                  type="button"
                  className="icon-btn"
                  title={ui("delTitle")}
                  onClick={() => setModels(models.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              </div>
            ))}
            {available
              .filter((m) => !models.includes(m))
              .slice(0, 40)
              .map((m) => (
                <div key={m} className="catalog-row avail">
                  <code>{m}</code>
                  <button
                    type="button"
                    className="prov-btn tiny"
                    onClick={() => setModels([...models, m])}
                  >
                    ＋
                  </button>
                </div>
              ))}
          </div>
          <div className="set-field-line">
            <span className="set-row-desc">{ui("localHint")}</span>
            <span className="set-row-spacer" />
            {msg && <span className="set-row-desc">{msg}</span>}
            <button type="button" className="btn primary small" onClick={save}>
              {ui("localSave")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 贊助列：configs/app.json 有 donateUrl 才顯示按鈕；沒有顯示設定提示 */
function DonateRow({ lang }: { lang: UiLang }) {
  const [url, setUrl] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    bridge()
      .getDonateUrl()
      .then(setUrl)
      .catch(() => setUrl(null))
      .finally(() => setChecked(true));
  }, []);

  if (!checked) return null;
  return (
    <div className="set-row">
      <div className="set-row-main">
        <div className="set-row-label">{ui("donateTitle")}</div>
        <div className="set-row-desc">
          {url
            ? ui("donateDesc")
            : lang === "zh-TW"
              ? "在 configs/app.json 加一行 \"donateUrl\": \"https://你的贊助頁\"（GitHub Sponsors／Buy Me a Coffee），按鈕就會出現在這裡。"
              : 'Add "donateUrl": "https://your-page" to configs/app.json (GitHub Sponsors / Buy Me a Coffee) to enable.'}
        </div>
      </div>
      {url && (
        <div className="set-row-control">
          <button
            type="button"
            className="btn primary small"
            onClick={() => void bridge().openExternal(url)}
          >
            ☕ {ui("donateBtn")}
          </button>
        </div>
      )}
    </div>
  );
}

export function SettingsModal({
  seats,
  lang,
  mode,
  theme,
  chatFont,
  sessionName,
  version,
  onClose,
  onCommand,
  onSetLang,
  onSetTheme,
  onSetChatFont,
}: {
  seats: WireSeat[];
  lang: UiLang;
  mode: ApprovalMode;
  theme: "light" | "dark" | "system";
  chatFont: number;
  sessionName: string;
  version: string;
  onClose: () => void;
  onCommand: (text: string) => void;
  onSetLang: (l: UiLang) => void;
  onSetTheme: (t: "light" | "dark" | "system") => void;
  onSetChatFont: (n: number) => void;
}) {
  const ref = useModalDialog();
  const [section, setSection] = useState<Section>("general");
  const [prov, setProv] = useState<Record<string, ProvSetting>>({});
  const [envKeys, setEnvKeys] = useState<Record<string, boolean>>({});
  const [keyInfo, setKeyInfo] = useState<{
    storage: "keychain" | "plaintext";
    plaintext: string[];
    unreadable: string[];
  } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [available, setAvailable] = useState<Record<string, string[]>>({});

  const refresh = () => {
    bridge()
      .getProviderSettings()
      .then((d) => {
        setProv(d.providers);
        setEnvKeys(d.envKeys);
        setKeyInfo({ storage: d.keyStorage, plaintext: d.plaintextKeys, unreadable: d.unreadableKeys });
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const providerNames = Array.from(
    new Set([
      ...PROVIDERS.filter((p) => p !== "local"),
      ...Object.keys(prov).filter((p) => p !== "local"),
      ...Object.keys(envKeys).filter((k) => envKeys[k] && k !== "local"),
    ]),
  );

  // 每個供應商的合併模型清單：內建目錄 ∪ 已存目錄 ∪ 席位使用中 ∪ 已取得的可用模型
  const mergedModels = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const p of new Set([...PROVIDERS, ...Object.keys(prov)])) {
      const set = new Set<string>();
      if (p === "nvidia") MODEL_CATALOG.forEach((m) => set.add(m.id));
      (prov[p]?.models ?? []).forEach((m) => set.add(m));
      seats.filter((s) => s.provider === p).forEach((s) => set.add(s.model));
      (available[p] ?? []).forEach((m) => set.add(m));
      out[p] = [...set];
    }
    return out;
  }, [prov, seats, available]);

  const save = (provider: string, d: { apiKey: string; baseUrl: string; models: string[] }) => {
    bridge()
      .saveProviderSettings(provider, d)
      .then(() => {
        refresh();
        setEditing(null);
      })
      .catch((e: Error) => alert(e.message));
  };

  const removeProvider = (provider: string) => {
    if (confirm(ui("providerDeleteConfirm", { name: provider }))) {
      bridge()
        .saveProviderSettings(provider, {})
        .then(refresh)
        .catch((e: Error) => alert(e.message));
    }
  };

  const fetchModels = (provider: string) => {
    bridge()
      .getAvailableModels(provider)
      .then((ids) => setAvailable((a) => ({ ...a, [provider]: ids })))
      .catch((e: Error) => alert(e.message));
  };

  const navItems: [Section, string, ReactNode][] = [
    ["general", ui("navGeneral"), <SettingsIcon key="g" size={14} />],
    ["seats", ui("navSeats"), <PanelIcon key="s" size={14} />],
    ["models", ui("navModels"), <FolderIcon key="m" size={14} />],
    ["about", ui("navAbout"), <HelpIcon key="a" size={14} />],
  ];

  return (
    <dialog ref={ref} className="settings-modal" aria-label={ui("settingsTitle")} onClose={onClose}>
      <div className="set-shell">
        <div className="set-head">
          <span className="set-title">{ui("settingsTitle")}</span>
          <span className="set-head-spacer" />
          <button type="button" className="prov-btn" onClick={() => void bridge().revealProviders()}>
            {ui("openConfig")}
          </button>
          <button type="button" className="icon-btn" title={ui("closeTitle")} onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="set-main">
          <nav className="set-nav">
            {navItems.map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                className={`set-nav-item ${section === id ? "on" : ""}`}
                onClick={() => setSection(id)}
              >
                {icon}
                {label}
              </button>
            ))}
          </nav>
          <div className="set-body">
            {section === "general" && (
              <>
                <div className="set-row">
                  <div className="set-row-main">
                    <div className="set-row-label">{ui("permLabel")}</div>
                    <div className="set-row-desc">{ui("permDesc")}</div>
                  </div>
                  <div className="set-row-control">
                    <select
                      className="set-select"
                      value={mode}
                      onChange={(e) => onCommand(`/mode ${e.target.value}`)}
                    >
                      <option value="ask">{ui("permAsk")}</option>
                      <option value="semi">{ui("permSemi")}</option>
                      <option value="auto">{ui("permAuto")}</option>
                    </select>
                  </div>
                </div>
                <div className="set-row">
                  <div className="set-row-main">
                    <div className="set-row-label">{ui("langLabel")}</div>
                  </div>
                  <div className="set-row-control">
                    <select
                      className="set-select"
                      value={lang}
                      onChange={(e) => onSetLang(e.target.value as UiLang)}
                    >
                      <option value="zh-TW">中文</option>
                      <option value="en">English</option>
                    </select>
                  </div>
                </div>
                <div className="set-row">
                  <div className="set-row-main">
                    <div className="set-row-label">{ui("appearanceLabel")}</div>
                  </div>
                  <div className="set-row-control">
                    <div className="theme-cards">
                      {(
                        [
                          ["light", ui("themeLight")],
                          ["dark", ui("themeDark")],
                          ["system", ui("themeSystem")],
                        ] as ["light" | "dark" | "system", string][]
                      ).map(([v, label]) => (
                        <button
                          key={v}
                          type="button"
                          className={`theme-card ${theme === v ? "on" : ""}`}
                          onClick={() => onSetTheme(v)}
                        >
                          <span className={`theme-swatch ${v}`} />
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="set-row">
                  <div className="set-row-main">
                    <div className="set-row-label">{ui("fontSizeLabel")}</div>
                    <div className="set-row-desc">{ui("fontSizeDesc")}</div>
                  </div>
                  <div className="set-row-control">
                    <div className="stepper">
                      <button
                        type="button"
                        onClick={() => onSetChatFont(Math.max(12, chatFont - 1))}
                        disabled={chatFont <= 12}
                      >
                        −
                      </button>
                      <span className="stepper-value">{chatFont}px</span>
                      <button
                        type="button"
                        onClick={() => onSetChatFont(Math.min(18, chatFont + 1))}
                        disabled={chatFont >= 18}
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {section === "seats" && (
              <>
                {seats.map((s) => (
                  <SeatRow
                    key={s.role}
                    seat={s}
                    models={mergedModels[s.provider] ?? []}
                    onCommand={onCommand}
                  />
                ))}
                <div className="side-hint">{ui("seatHint")}</div>
              </>
            )}

            {section === "models" && (
              <>
                <LocalModelCard data={prov.local} onSaved={refresh} />
                {providerNames.map((p) => (
                  <ProviderCard
                    key={p}
                    name={p}
                    editing={editing === p}
                    hasKey={Boolean(prov[p]?.apiKey || envKeys[p])}
                    data={prov[p]}
                    available={available[p] ?? []}
                    have={mergedModels[p] ?? []}
                    onOpen={() => setEditing(editing === p ? null : p)}
                    onDelete={() => removeProvider(p)}
                    onSave={(d) => save(p, d)}
                    onFetch={() => fetchModels(p)}
                  />
                ))}
                {keyInfo && keyInfo.unreadable.length > 0 && (
                  <div className="side-hint key-warn">
                    {ui("keyUnreadable", { names: keyInfo.unreadable.join(", ") })}
                  </div>
                )}
                {keyInfo && (
                  <div className={keyInfo.storage === "keychain" ? "side-hint" : "side-hint key-warn"}>
                    {keyInfo.storage === "keychain" ? ui("keyStoreKeychain") : ui("keyStorePlain")}
                  </div>
                )}
                {keyInfo && keyInfo.storage === "keychain" && keyInfo.plaintext.length > 0 && (
                  <div className="side-hint key-warn">
                    {ui("keyStorePartial", { names: keyInfo.plaintext.join(", ") })}
                  </div>
                )}
                <div className="side-hint">{ui("keyHint")}</div>
              </>
            )}

            {section === "about" && (
              <>
                <div className="set-row">
                  <div className="set-row-main">
                    <div className="set-row-label">{ui("navAbout")}</div>
                    <div className="set-row-desc">
                      {ui("aboutLine", { version, session: sessionName })}
                    </div>
                    <div className="set-row-desc">
                      {lang === "zh-TW"
                        ? "報告存在 reports/pipeline／session 存在 reports/sessions。"
                        : "Reports live in reports/pipeline, sessions in reports/sessions."}
                    </div>
                  </div>
                  <div className="set-row-control">
                    <button type="button" className="prov-btn" onClick={() => void bridge().revealReports()}>
                      {ui("revealReports")}
                    </button>
                  </div>
                </div>
                <DonateRow lang={lang} />
              </>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
