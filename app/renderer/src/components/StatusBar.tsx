import type { StatusState } from "../App";
import { ui } from "../ui-i18n";

export function StatusBar({ status }: { status: StatusState }) {
  const seatsLine = status.seats
    .map((s) => `${s.role}:${s.model.split("/").pop() ?? "?"}`)
    .join(" · ");
  const shortCwd = status.cwd.split("/").slice(-2).join("/");
  return (
    <footer className="statusbar">
      <span className="sb-item">…/{shortCwd}</span>
      <span className={`sb-item sb-mode ${status.mock ? "mock" : "real"}`}>
        {status.mock ? "MOCK" : "REAL"}
      </span>
      <span className="sb-item">mode: {status.mode}</span>
      <span className="sb-item">{seatsLine}</span>
      <span className="sb-flex" />
      <span className="sb-item">session：{status.sessionName}</span>
      <span className="sb-item dim">{ui("appName")} v{status.version}</span>
    </footer>
  );
}
