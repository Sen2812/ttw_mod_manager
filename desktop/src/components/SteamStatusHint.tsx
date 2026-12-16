import { useSteamStatus } from "../hooks/useSteamStatus";
import clsx from "clsx";
import { useT } from "../i18n";

export default function SteamStatusHint() {
  const t = useT();
  const status = useSteamStatus();

  if (!status) return null;

  const tooltip = status.state === "online"
    ? t("steamStatus.runningTooltip")
    : status.state === "offline"
      ? t("steamStatus.offlineTooltip")
      : status.state === "not_running"
        ? t("steamStatus.notRunningTooltip")
        : status.state === "not_installed"
          ? t("steamStatus.notInstalledTooltip")
          : t("steamStatus.unknownTooltip");

  const dotClass = status.state === "online"
    ? "bg-morandi-success"
    : status.state === "offline"
      ? "bg-morandi-warning"
      : status.state === "unknown"
        ? "bg-morandi-danger/70"
        : "bg-morandi-text-muted/50";

  return (
    <div className="titlebar-no-drag status-pill" data-status={status.state} title={tooltip}>
      <span className={clsx("w-2 h-2 rounded-full shrink-0", dotClass)} />
      <span>{t("steamStatus.label")}</span>
    </div>
  );
}
