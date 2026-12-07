import { ui } from "../ui-i18n";
import {
  ChevronDownIcon,
  FolderIcon,
  HelpIcon,
  PanelIcon,
  ShareIcon,
} from "./Icons";

/**
 * 自訂視窗標題列（ZCode/dsh 對齊）：
 *   左：資料夾 icon＋session 名
 *   右：模型徽章（開設定／模型）＋開報告資料夾＋說明＋面板開關
 * 整列可拖曳視窗（app-region: drag），按鈕 no-drag。
 * （原標題列 ⋯ 下拉選單已移除——設定改由「模型徽章／側欄齒輪／⌘,」進入。）
 */
export function Header({
  sessionName,
  coderModel,
  rbOpen,
  onTogglePanel,
  onOpenSettings,
  onReveal,
  onOpenHelp,
}: {
  sessionName: string;
  coderModel: string;
  rbOpen: boolean;
  onTogglePanel: () => void;
  onOpenSettings: () => void;
  onReveal: () => void;
  onOpenHelp: () => void;
}) {
  return (
    <header className="app-header">
      <div className="hdr-left">
        <FolderIcon size={14} />
        <span className="hdr-session" title={sessionName}>
          {sessionName}
        </span>
      </div>

      <div className="hdr-right">
        <button
          type="button"
          className="hdr-model no-drag"
          onClick={onOpenSettings}
          title={ui("modelSettingsTitle", { model: coderModel })}
        >
          <span className="hdr-model-dot" />
          {coderModel.split("/").pop()}
          <ChevronDownIcon size={10} />
        </button>
        <button
          type="button"
          className="hdr-icon-btn no-drag"
          title={ui("revealReports")}
          onClick={onReveal}
        >
          <ShareIcon size={15} />
        </button>
        <button
          type="button"
          className="hdr-icon-btn no-drag"
          title={ui("helpTitle")}
          onClick={onOpenHelp}
        >
          <HelpIcon size={15} />
        </button>
        <button
          type="button"
          className={`hdr-icon-btn no-drag ${rbOpen ? "active" : ""}`}
          title={ui("panelToggle")}
          onClick={onTogglePanel}
        >
          <PanelIcon size={15} />
        </button>
      </div>
    </header>
  );
}
