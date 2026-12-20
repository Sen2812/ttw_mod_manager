import { useT } from "../i18n";
import { X, ExternalLink, FolderOpen, Copy, Check, Loader2, Trash2, BookmarkMinus, Swords, Languages } from "lucide-react";
import ModCoverFallback from "./ModCoverFallback";
import ModUnitsModal from "./units/ModUnitsModal";
import { lazy, Suspense, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { useStore } from "../store";
import type { Mod } from "../types";
import ModRowTags from "./ModRowTags";
import ConfirmDialog from "./ConfirmDialog";
import { getModWorkshopTags } from "@core/mod-manager/category-utils";
import { getModDisplayName, getModSourceType, isLocalMod, isUsableWorkshopTitle, resolveModWorkshopId } from "@core/mod-manager/mod-display";
import { getModUpdateStatus } from "@core/mod-manager/workshop-update-status";
import { formatAddedTime } from "../utils/format-added-time";
const TranslationModal = lazy(() => import("./TranslationModal"));

interface ModDetailModalProps {
  mod: Mod;
  onClose: () => void;
  onShowUpdate?: (modName: string) => void;
  onDeleteLocal?: (mod: Mod) => void;
}

export default function ModDetailModal({ mod, onClose, onShowUpdate, onDeleteLocal }: ModDetailModalProps) {
  const t = useT();
  const setMods = useStore(s => s.setMods);
  const [copied, setCopied] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const [translationOpen, setTranslationOpen] = useState(false);
  const currentGame = useStore(s => s.currentGame);
  const canViewUnits = currentGame === "wh3" && !mod.isMovie && !!mod.path;
  const [unsubscribeConfirmOpen, setUnsubscribeConfirmOpen] = useState(false);
  const [unsubscribeError, setUnsubscribeError] = useState<string | null>(null);
  const [unsubscribeBusy, setUnsubscribeBusy] = useState(false);
  const isCheckingPrerequisites = useStore(s => !!s.prerequisiteChecking[mod.name]);
  const subscribedWorkshopIds = useStore(s => s.subscribedWorkshopIds);
  const updateStatus = getModUpdateStatus(mod);
  const canDeleteLocal = isLocalMod(mod) && !!onDeleteLocal;
  const workshopItemId = resolveModWorkshopId(mod);
  const canUnsubscribe = !!workshopItemId
    && !isLocalMod(mod)
    && subscribedWorkshopIds.includes(workshopItemId);

  useEffect(() => {
    const workshopId = resolveModWorkshopId(mod);
    if (!workshopId || isUsableWorkshopTitle(mod.humanName, workshopId)) return;
    if (!window.api?.fetchWorkshopTitles) return;
    void window.api.fetchWorkshopTitles([workshopId]).then((result) => {
      if (result?.mods) setMods(result.mods);
    }).catch(console.error);
  }, [mod.name, mod.workshopId, mod.humanName, setMods]);

  useEffect(() => {
    if (unitsOpen || translationOpen || unsubscribeConfirmOpen || deleteConfirmOpen || unsubscribeBusy) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [unitsOpen, translationOpen, unsubscribeConfirmOpen, deleteConfirmOpen, unsubscribeBusy, onClose]);

  const displayName = getModDisplayName(mod);
  const workshopUrl = workshopPageUrl(mod.workshopId);

  const handleCopy = async (text: string, type: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(type);
      setTimeout(() => setCopied(null), 2000);
    } catch (e) {
      console.error("Failed to copy:", e);
    }
  };

  const handleOpenWorkshop = async () => {
    if (workshopUrl) {
      try {
        await window.api.openUrl(workshopUrl);
      } catch (e) {
        console.error("Failed to open workshop URL:", e);
      }
    }
  };

  const handleUnsubscribe = async () => {
    if (!workshopItemId || !window.api.unsubscribeWorkshopMod) return;
    setUnsubscribeBusy(true);
    setUnsubscribeError(null);
    try {
      const result = await window.api.unsubscribeWorkshopMod(workshopItemId);
      if (Array.isArray(result.mods)) setMods(result.mods);
      if (result.subscribedWorkshopIds) {
        useStore.setState({ subscribedWorkshopIds: result.subscribedWorkshopIds });
      }
      if (!result.ok) {
        const code = result.errorCode ?? result.error ?? "unknown";
        setUnsubscribeError(t("moddetail.unsubscribeFailed", { error: result.error ?? code }));
        return;
      }
      setUnsubscribeConfirmOpen(false);
      onClose();
    } catch (e) {
      setUnsubscribeError(t("moddetail.unsubscribeFailed", { error: String(e) }));
    } finally {
      setUnsubscribeBusy(false);
    }
  };

  // 打开 mod 所在文件夹，并选中 pack 文件
  const handleOpenFolder = async () => {
    try {
      // 优先选中 pack 文件本身（资源管理器会高亮该文件）。
      // mod.path 是 pack 文件的完整路径。
      const target = mod.path || mod.modDirectory;
      if (target) {
        const result = await window.api.openFolder(target);
        if (!result.ok && result.error) console.error("Failed to open folder:", result.error);
      }
    } catch (e) {
      console.error("Failed to open folder:", e);
    }
  };

  return createPortal(
    <>
    <div className="modal-shell">
      <div className="modal-backdrop" onClick={unsubscribeBusy ? undefined : onClose} />
      <div className="modal-panel w-[680px] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="modal-header">
          <h2 className="text-base font-semibold text-morandi-text truncate pr-4 flex-1">{displayName}</h2>
          <button onClick={onClose} disabled={unsubscribeBusy} className="modal-close-btn" aria-label={t("common.close")}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {/* 封面大图 - contain 模式显示完整图片，不裁剪 */}
          <div className="w-full max-h-[360px] bg-morandi-sidebar flex items-center justify-center overflow-hidden">
            {mod.imgPath && !imgError ? (
              <img
                src={`file:///${mod.imgPath.replace(/\\/g, '/')}`}
                className="w-full h-auto max-h-[360px] object-contain"
                alt={displayName}
                onError={() => setImgError(true)}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-morandi-text-muted py-5">
                <ModCoverFallback tags={getModWorkshopTags(mod)} />
                <span className="text-xs">{t("moddetail.noPreview")}</span>
              </div>
            )}
          </div>

          {/* 信息列表 */}
          <div className="px-5 py-4 space-y-4">
            <InfoField label={t("moddetail.workshopName")}>
              <p className="text-sm text-morandi-text">{displayName}</p>
            </InfoField>

            {mod.author && (
              <InfoField label={t("moddetail.author")}>
                <p className="text-sm text-morandi-text">{mod.author}</p>
              </InfoField>
            )}

            <InfoField label={t("moddetail.filename")}>
              <CopyableCode value={mod.name} copied={copied === 'filename'}
                onCopy={() => handleCopy(mod.name, 'filename')} copyTitle={t("moddetail.copyFilename")} />
            </InfoField>

            <InfoField label={t("moddetail.localPath")}>
              <CopyableCode value={mod.path} small copied={copied === 'path'}
                onCopy={() => handleCopy(mod.path, 'path')} copyTitle={t("moddetail.copyPath")} breakAll />
            </InfoField>

            {mod.workshopId && (
              <InfoField label={t("moddetail.workshopId")}>
                <CopyableCode value={mod.workshopId} copied={copied === 'workshopId'}
                  onCopy={() => handleCopy(mod.workshopId, 'workshopId')} copyTitle={t("moddetail.copyWorkshopId")} />
              </InfoField>
            )}

            {workshopUrl && (
              <InfoField label={t("moddetail.workshopPage")}>
                <button
                  onClick={handleOpenWorkshop}
                  className="link-accent"
                >
                  <ExternalLink className="w-4 h-4" />
                  {t("moddetail.viewOnWorkshop")}
                </button>
              </InfoField>
            )}

            <div className="grid grid-cols-2 gap-4">
              {mod.size != null && (
                <InfoField label={t("moddetail.fileSize")}>
                  <p className="text-sm text-morandi-text">{formatFileSize(mod.size)}</p>
                </InfoField>
              )}
              <InfoField label={t("moddetail.type")}>
                <p className="text-sm text-morandi-text">
                  {mod.isMovie ? t("moddetail.moviePack") : t("moddetail.modPack")}
                  {mod.isInData && t("moddetail.inData")}
                  {mod.isInModding && t("moddetail.inModding")}
                </p>
              </InfoField>
              {mod.lastChangedLocal && (
                <InfoField label={t("moddetail.lastModified")}>
                  <p className="text-sm text-morandi-text">{new Date(mod.lastChangedLocal).toLocaleDateString()}</p>
                </InfoField>
              )}
              {mod.lastChanged && !mod.isInData && (
                <InfoField label={t("update.workshopVersion")}>
                  <p className="text-sm text-morandi-text">{new Date(mod.lastChanged).toLocaleDateString()}</p>
                </InfoField>
              )}
              {mod.isInData && mod.importedAt ? (
                <InfoField label={t("moddetail.imported")}>
                  <p className="text-sm text-morandi-text">{formatAddedTime(mod.importedAt)}</p>
                </InfoField>
              ) : mod.subbedTime ? (
                <InfoField label={t("moddetail.subscribed")}>
                  <p className="text-sm text-morandi-text">{formatAddedTime(mod.subbedTime)}</p>
                </InfoField>
              ) : null}
            </div>

            <InfoField label={t("category.workshopTags")}>
              <ModRowTags
                variant="detail"
                source={getModSourceType(mod)}
                workshopTags={getModWorkshopTags(mod)}
              />
            </InfoField>

            {!mod.isInData && mod.workshopId && updateStatus !== "ok" && (
              <InfoField label={t("update.title")}>
                <div className="flex items-center gap-2">
                  <span className={clsx(
                    "text-sm",
                    updateStatus === "outdated" ? "text-morandi-warning font-medium" : "text-morandi-text-muted",
                  )}>
                    {t(`update.status.${updateStatus}`)}
                  </span>
                  {updateStatus === "outdated" && onShowUpdate && (
                    <button
                      onClick={() => { onClose(); onShowUpdate(mod.name); }}
                      className="btn-morandi-ghost text-xs"
                    >
                      {t("update.viewDetails")}
                    </button>
                  )}
                </div>
              </InfoField>
            )}

            {isCheckingPrerequisites ? (
              <InfoField label={t("moddetail.workshopPrerequisites")}>
                <div className="space-y-1.5">
                  <div className="prerequisite-skeleton" />
                  <div className="prerequisite-skeleton w-4/5" />
                </div>
                <p className="text-[11px] text-morandi-accent mt-2 flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                  {t("dependency.checking")}
                </p>
              </InfoField>
            ) : (mod.reqModIdToName && mod.reqModIdToName.length > 0) && (
              <InfoField label={t("moddetail.workshopPrerequisites")}>
                <div className="space-y-1">
                  {mod.reqModIdToName.map(([id, name]) => {
                    const reqUrl = workshopPageUrl(id);
                    const copyKey = `reqLink-${id}`;
                    return (
                      <div key={id} className="flex items-center gap-1.5">
                        {reqUrl ? (
                          <button
                            type="button"
                            onClick={() => { void window.api.openUrl(reqUrl); }}
                            className="flex-1 min-w-0 text-xs code-block-sm flex justify-between gap-2 text-left hover:border-morandi-accent-light hover:bg-morandi-hover/60 transition-morandi"
                            title={t("moddetail.openRequiredWorkshop")}
                          >
                            <span className="truncate text-morandi-accent">{name}</span>
                            <span className="text-morandi-text-muted font-mono shrink-0">{id}</span>
                          </button>
                        ) : (
                          <div className="flex-1 min-w-0 text-xs text-morandi-text code-block-sm flex justify-between gap-2">
                            <span className="truncate">{name}</span>
                            <span className="text-morandi-text-muted font-mono shrink-0">{id}</span>
                          </div>
                        )}
                        {reqUrl && (
                          <button
                            type="button"
                            onClick={() => handleCopy(reqUrl, copyKey)}
                            className="icon-btn shrink-0"
                            title={t("moddetail.copyWorkshopLink")}
                          >
                            {copied === copyKey
                              ? <Check className="w-3.5 h-3.5 text-morandi-success" />
                              : <Copy className="w-3.5 h-3.5 text-morandi-text-muted" />}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </InfoField>
            )}

            {mod.dependencyPacks && mod.dependencyPacks.length > 0 && (
              <InfoField label={t("moddetail.dependencies")}>
                <div className="space-y-1">
                  {mod.dependencyPacks.map((dep, i) => (
                    <code key={i} className="block code-block-sm">
                      {dep}
                    </code>
                  ))}
                </div>
              </InfoField>
            )}

          </div>
        </div>

        {/* Footer */}
        <div className="modal-footer flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {workshopUrl && (
              <button onClick={handleOpenWorkshop} className="btn-morandi-ghost text-xs flex items-center gap-1.5 whitespace-nowrap">
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                {t("moddetail.openWorkshop")}
              </button>
            )}
            <button onClick={handleOpenFolder} className="btn-morandi-ghost text-xs flex items-center gap-1.5 whitespace-nowrap">
              <FolderOpen className="w-3.5 h-3.5 shrink-0" />
              {t("moddetail.openFolder")}
            </button>
            {!mod.isMovie && (
              <button onClick={() => setTranslationOpen(true)} className="btn-morandi-ghost text-xs flex items-center gap-1.5 whitespace-nowrap">
                <Languages className="w-3.5 h-3.5 shrink-0" />
                {t("translation.open")}
              </button>
            )}
            {canViewUnits && (
              <button
                onClick={() => setUnitsOpen(true)}
                className="btn-morandi-ghost text-xs flex items-center gap-1.5 whitespace-nowrap"
                title={t("moddetail.viewUnitsHint")}
              >
                <Swords className="w-3.5 h-3.5 shrink-0" />
                {t("moddetail.viewUnits")}
              </button>
            )}
            {canUnsubscribe && (
              <button
                onClick={() => setUnsubscribeConfirmOpen(true)}
                disabled={unsubscribeBusy}
                className="btn-morandi-ghost text-xs flex items-center gap-1.5 whitespace-nowrap text-morandi-danger hover:text-morandi-danger"
                title={t("moddetail.unsubscribeHint")}
              >
                {unsubscribeBusy
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  : <BookmarkMinus className="w-3.5 h-3.5 shrink-0" />}
                {t("moddetail.unsubscribe")}
              </button>
            )}
            {canDeleteLocal && (
              <button
                onClick={() => setDeleteConfirmOpen(true)}
                className="btn-morandi-ghost text-xs flex items-center gap-1.5 whitespace-nowrap text-morandi-danger hover:text-morandi-danger"
                title={t("moddetail.deleteLocalHint")}
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                {t("moddetail.deleteLocal")}
              </button>
            )}
          </div>
          <button onClick={onClose} disabled={unsubscribeBusy} className="btn-morandi text-xs whitespace-nowrap shrink-0 ml-auto">
            {t("common.close")}
          </button>
        </div>
        {unsubscribeError && (
          <p className="px-5 pb-3 text-xs text-morandi-danger">{unsubscribeError}</p>
        )}
      </div>

      {unitsOpen && <ModUnitsModal mod={mod} onClose={() => setUnitsOpen(false)} />}
      {translationOpen && <Suspense fallback={null}><TranslationModal key={mod.path} mod={mod} onClose={() => setTranslationOpen(false)} /></Suspense>}

      {canUnsubscribe && (
        <ConfirmDialog
          open={unsubscribeConfirmOpen}
          busy={unsubscribeBusy}
          title={t("moddetail.unsubscribeConfirmTitle")}
          message={
            unsubscribeError
              ? `${t("moddetail.unsubscribeConfirmMsg", { name: displayName })}\n\n${unsubscribeError}`
              : t("moddetail.unsubscribeConfirmMsg", { name: displayName })
          }
          confirmText={unsubscribeBusy ? t("moddetail.unsubscribing") : t("moddetail.unsubscribe")}
          variant="danger"
          onConfirm={() => { void handleUnsubscribe(); }}
          onCancel={() => {
            if (unsubscribeBusy) return;
            setUnsubscribeError(null);
            setUnsubscribeConfirmOpen(false);
          }}
        />
      )}

      {canDeleteLocal && (
        <ConfirmDialog
          open={deleteConfirmOpen}
          title={t("moddetail.deleteConfirmTitle")}
          message={t("moddetail.deleteConfirmMsg", { name: displayName })}
          confirmText={t("common.delete")}
          variant="danger"
          onConfirm={() => {
            setDeleteConfirmOpen(false);
            onDeleteLocal!(mod);
            onClose();
          }}
          onCancel={() => setDeleteConfirmOpen(false)}
        />
      )}
    </div>
    </>,
    document.body,
  );
}

function workshopPageUrl(workshopId: string | undefined | null): string | null {
  return workshopId && /^\d{5,15}$/.test(workshopId)
    ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${workshopId}`
    : null;
}

/** 信息字段：统一的 label + content 布局 */
function InfoField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="field-label">{label}</label>
      <div className="mt-1">{children}</div>
    </div>
  );
}

/** 可复制的代码块 */
function CopyableCode({ value, copied, onCopy, copyTitle, small, breakAll }: {
  value: string; copied: boolean; onCopy: () => void; copyTitle: string;
  small?: boolean; breakAll?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <code className={clsx(
        "flex-1 code-block",
        small ? "text-xs" : "text-sm",
        breakAll && "break-all",
      )}>
        {value}
      </code>
      <button onClick={onCopy} className="icon-btn shrink-0" title={copyTitle}>
        {copied ? (
          <Check className="w-4 h-4 text-morandi-success" />
        ) : (
          <Copy className="w-4 h-4 text-morandi-text-muted" />
        )}
      </button>
    </div>
  );
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}
