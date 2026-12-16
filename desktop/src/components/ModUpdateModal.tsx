import { useEffect, useMemo, useState } from "react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { X, Package, Download, Loader2 } from "lucide-react";
import clsx from "clsx";
import { getModUpdateStatus } from "@core/mod-manager/workshop-update-status";
import { getModDisplayName } from "@core/mod-manager/mod-display";
import ConfirmDialog from "./ConfirmDialog";

function formatDate(ts?: number): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString();
}

export default function ModUpdateModal() {
  const t = useT();
  const show = useStore(s => s.showUpdateModal);
  const focusModName = useStore(s => s.updateFocusMod);
  const close = useStore(s => s.closeUpdateModal);
  const mods = useStore(s => s.mods);
  const setMods = useStore(s => s.setMods);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mod = useMemo(
    () => mods.find(m => m.name === focusModName),
    [mods, focusModName],
  );

  const status = mod ? getModUpdateStatus(mod) : "unknown";

  useEffect(() => {
    if (!show || confirmOpen || isUpdating) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show, confirmOpen, isUpdating, close]);

  if (!show || !mod) return null;

  const displayName = getModDisplayName(mod);

  const handleClose = () => {
    if (isUpdating) return;
    close();
  };

  const handleForceUpdate = async () => {
    setConfirmOpen(false);
    setIsUpdating(true);
    setError(null);
    try {
      const result = await window.api.forceUpdateMod(mod.name);
      if (result.ok) {
        setMods(result.mods);
        if (result.downloadTriggered === false && status === "outdated") {
          setError(t("update.error.STEAM_OFFLINE_KEPT_LOCAL"));
        } else {
          close();
        }
      } else {
        const code = (result as { errorCode?: string }).errorCode ?? result.error;
        setError(t(`update.error.${code ?? "unknown"}`));
      }
    } catch (e) {
      console.error("Force update failed:", e);
      setError(t("update.error.unknown"));
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div className="modal-backdrop" onClick={isUpdating ? undefined : handleClose} />
        <div className="modal-panel w-[480px] flex flex-col overflow-hidden" role="dialog" aria-modal="true">
          <div className="modal-header">
            <div className="thumb-morandi-sm">
              {mod.imgPath ? (
                <img src={`file:///${mod.imgPath.replace(/\\/g, '/')}`} className="w-full h-full object-cover" alt="" draggable={false} />
              ) : (
                <Package className="w-5 h-5 text-morandi-text-muted" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-base font-semibold text-morandi-text truncate">{displayName}</h2>
              <p className={clsx(
                "text-xs mt-0.5 font-medium",
                status === "outdated" && "text-morandi-warning",
                status === "downloading" && "text-morandi-accent",
                status === "ok" && "text-morandi-success",
                status === "unknown" && "text-morandi-text-muted",
              )}>
                {t(`update.status.${status}`)}
              </p>
            </div>
            <button type="button" onClick={handleClose} disabled={isUpdating} className="modal-close-btn" aria-label={t("common.close")}>
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="px-5 py-4 space-y-3">
            <VersionRow label={t("update.localVersion")} value={formatDate(mod.lastChangedLocal)} />
            <VersionRow label={t("update.workshopVersion")} value={formatDate(mod.lastChanged)} />
            {status === "downloading" && (
              <p className="callout-accent">
                {t("update.status.downloading")}
              </p>
            )}
            {status === "outdated" && (
              <p className="callout-warning">
                {t("update.outdatedHint")}
              </p>
            )}
            {error && (
              <p className="text-xs text-morandi-danger">{error}</p>
            )}
          </div>

          <div className="modal-footer flex items-center justify-between gap-2">
            <button type="button" onClick={handleClose} disabled={isUpdating} className="btn-morandi-ghost text-xs">{t("common.close")}</button>
            {status === "outdated" && (
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                disabled={isUpdating}
                className="btn-morandi text-xs flex items-center gap-1.5"
              >
                {isUpdating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {t("update.forceUpdate")}
              </button>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={t("update.confirmTitle")}
        message={t("update.confirmMsg", { name: displayName })}
        confirmText={t("update.forceUpdate")}
        cancelText={t("common.cancel")}
        variant="warning"
        onConfirm={() => { void handleForceUpdate(); }}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}

function VersionRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="text-morandi-text-secondary">{label}</span>
      <span className="text-morandi-text font-mono text-xs">{value}</span>
    </div>
  );
}
