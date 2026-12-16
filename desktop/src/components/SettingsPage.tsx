import { useState, useEffect } from "react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { LanguageToggle } from "./LanguageToggle";
import { UI_FONT_OPTIONS, useUiFontStore, isUiFontId } from "../ui-font";
import { UI_SCALE_OPTIONS, useUiScaleStore, isUiScaleId } from "../ui-scale";
import { X, FolderOpen, Copy, Check, RefreshCw, Gamepad2, Download } from "lucide-react";
import ThemePicker from "./ThemePicker";
import ConfirmDialog from "./ConfirmDialog";

import type { AppUpdateState, BootstrapResponse } from "../types";

function formatPath(base: string, ...parts: string[]): string {
  const sep = base.includes("\\") ? "\\" : "/";
  return [base, ...parts].join(sep);
}

export default function SettingsPage() {
  const t = useT();
  const { showSettingsPage, setShowSettingsPage, currentGame, games, folderPaths, hydrateFromBootstrap } = useStore();
  const fontId = useUiFontStore((s) => s.fontId);
  const setFontId = useUiFontStore((s) => s.setFontId);
  const scaleId = useUiScaleStore((s) => s.scaleId);
  const setScaleId = useUiScaleStore((s) => s.setScaleId);
  const [dataDir, setDataDir] = useState<string>("");
  const [presetsPath, setPresetsPath] = useState<string>("");
  const [configPath, setConfigPath] = useState<string>("");
  const [copied, setCopied] = useState<string | null>(null);
  const [isChangingDir, setIsChangingDir] = useState(false);
  const [closeOnPlay, setCloseOnPlay] = useState(false);
  const [isSavingPreference, setIsSavingPreference] = useState(false);
  const [appVersion, setAppVersion] = useState("");
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<"up-to-date" | "dev-mode" | "error" | null>(null);
  const [updateError, setUpdateError] = useState("");

  useEffect(() => {
    if (showSettingsPage) loadPaths();
  }, [showSettingsPage, currentGame]);

  const loadPaths = async () => {
    try {
      const dir = await window.api.getDataDir();
      setDataDir(dir);
      setPresetsPath(formatPath(dir, `presets-${currentGame}.json`));
      setConfigPath(formatPath(dir, "mod-manager-config.json"));
      const prefs = await window.api.getPreferences();
      setCloseOnPlay(prefs.isClosedOnPlay);
      const updateState = await window.api.getAppUpdateState();
      setAppVersion(updateState.currentVersion);
    } catch (e) {
      console.error("Failed to load paths:", e);
    }
  };

  const handleCheckAppUpdate = async () => {
    setUpdateChecking(true);
    setUpdateFeedback(null);
    setUpdateError("");
    try {
      const result: AppUpdateState = await window.api.checkAppUpdate();
      setAppVersion(result.currentVersion);
      if (result.phase === "not-available") setUpdateFeedback("up-to-date");
      else if (result.phase === "error") {
        if (result.error === "dev-mode") setUpdateFeedback("dev-mode");
        else {
          setUpdateFeedback("error");
          setUpdateError(result.error ?? "");
        }
      }
      // available / downloading / ready → AppUpdateDialog handles prompts
    } catch (e) {
      console.error("Failed to check app update:", e);
      setUpdateFeedback("error");
      setUpdateError(e instanceof Error ? e.message : String(e));
    } finally {
      setUpdateChecking(false);
    }
  };

  const handleCloseOnPlayChange = async (enabled: boolean) => {
    setCloseOnPlay(enabled);
    setIsSavingPreference(true);
    try {
      const result = await window.api.setPreferences({ isClosedOnPlay: enabled });
      if (result.ok) setCloseOnPlay(result.preferences.isClosedOnPlay);
    } catch (e) {
      console.error("Failed to save preference:", e);
      setCloseOnPlay(!enabled);
    } finally {
      setIsSavingPreference(false);
    }
  };

  const handleChangeDataDir = async () => {
    setIsChangingDir(true);
    try {
      const newDir = await window.api.selectDataDir();
      if (newDir) {
        const result = await window.api.setDataDir(newDir);
        if (result.ok) {
          setDataDir(result.dataDir);
          setPresetsPath(formatPath(result.dataDir, `presets-${currentGame}.json`));
          setConfigPath(formatPath(result.dataDir, "mod-manager-config.json"));
          if (result.mods) {
            hydrateFromBootstrap(result as BootstrapResponse);
          }
        }
      }
    } catch (e) {
      console.error("Failed to change data directory:", e);
    } finally {
      setIsChangingDir(false);
    }
  };

  const handleCopyPath = async (path: string, type: string) => {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(type);
      setTimeout(() => setCopied(null), 2000);
    } catch (e) {
      console.error("Failed to copy path:", e);
    }
  };

  // 在系统资源管理器中打开指定路径（文件会选中，目录会打开）
  const handleOpenPath = async (targetPath: string) => {
    if (!targetPath) return;
    try {
      const result = await window.api.openFolder(targetPath);
      if (!result.ok && result.error) console.error("Failed to open path:", result.error);
    } catch (e) {
      console.error("Failed to open path:", e);
    }
  };

  const currentGameName = games.find(g => g.id === currentGame)?.name ?? currentGame;

  if (!showSettingsPage) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="modal-backdrop" onClick={() => setShowSettingsPage(false)} />
      <div role="dialog" aria-modal="true" aria-label={t("settings.title")} className="modal-panel w-[640px] overflow-hidden flex flex-col">
        <div className="modal-header">
          <h2 className="text-lg font-semibold text-morandi-text flex-1">{t("settings.title")}</h2>
          <button onClick={() => setShowSettingsPage(false)} className="modal-close-btn" aria-label={t("common.close")}>
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="settings-body flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <ThemePicker />
          {/* Language Section */}
          <div className="settings-language">
            <div>
              <h3 className="section-title">{t("settings.language")}</h3>
              <p className="section-desc">{t("settings.languageDesc")}</p>
            </div>
            <LanguageToggle />
          </div>

          {/* Font Section */}
          <div className="settings-choice">
            <h3 className="section-title">{t("settings.font")}</h3>
            <div>
              <select
                className="select-morandi"
                value={fontId}
                aria-label={t("settings.font")}
                onChange={(e) => {
                  const next = e.target.value;
                  if (isUiFontId(next)) setFontId(next);
                }}
              >
                {UI_FONT_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {t(option.labelKey)}
                  </option>
                ))}
              </select>
            </div>
            <div className="font-sample">
              <strong>{t("settings.font.sampleTitle")}</strong>
              <span>{t("settings.font.sampleBody")} · 0123456789</span>
            </div>
          </div>

          {/* Scale Section */}
          <div className="settings-choice">
            <h3 className="section-title">{t("settings.scale")}</h3>
            <div>
              <select
                className="select-morandi"
                value={scaleId}
                aria-label={t("settings.scale")}
                onChange={(e) => {
                  const next = e.target.value;
                  if (isUiScaleId(next)) setScaleId(next);
                }}
              >
                {UI_SCALE_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* App Update Section */}
          <div>
            <h3 className="section-title">{t("settings.appUpdate")}</h3>
            <p className="section-desc">{t("settings.appUpdateDesc")}</p>
            <div className="surface-muted p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-morandi-text">
                    {t("settings.appVersion", { version: appVersion || "—" })}
                  </p>
                  <p className="text-xs text-morandi-text-secondary mt-1 leading-relaxed">
                    {t("settings.appUpdateHint")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCheckAppUpdate}
                  disabled={updateChecking}
                  className="btn-morandi-ghost !text-xs shrink-0"
                >
                  {updateChecking
                    ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    : <Download className="w-3.5 h-3.5" />}
                  <span>{t("settings.checkAppUpdate")}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Launch Section */}
          <div>
            <h3 className="section-title">{t("settings.launch")}</h3>
            <div className="surface-muted p-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={closeOnPlay}
                  disabled={isSavingPreference}
                  onChange={(e) => handleCloseOnPlayChange(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-morandi-border text-morandi-accent focus:ring-morandi-accent/30"
                />
                <span>
                  <span className="block text-sm font-medium text-morandi-text">{t("settings.closeOnPlay")}</span>
                  <span className="block text-xs text-morandi-text-secondary mt-1 leading-relaxed">{t("settings.closeOnPlayDesc")}</span>
                </span>
              </label>
            </div>
          </div>

          {/* Current Game Section */}
          <div>
            <h3 className="section-title">{t("settings.currentGame")}</h3>
            <div className="surface-muted p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-morandi-accent/10 flex items-center justify-center">
                  <Gamepad2 className="w-5 h-5 text-morandi-accent" />
                </div>
                <div>
                  <p className="text-sm font-medium text-morandi-text">{currentGameName}</p>
                  <p className="text-xs text-morandi-text-muted">ID: {currentGame}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Data Directory Section */}
          <div>
            <h3 className="section-title">{t("settings.dataDirectory")}</h3>
            <p className="section-desc">{t("settings.dataDirectoryDesc")}</p>
            <div className="surface-muted p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="field-label">{t("settings.location")}</span>
                <button onClick={handleChangeDataDir} disabled={isChangingDir}
                  className="btn-morandi-ghost !text-xs !text-morandi-accent">
                  {isChangingDir ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5" />}
                  <span>{t("common.change")}</span>
                </button>
              </div>
              <PathRow path={dataDir} copied={copied === "dataDir"}
                onCopy={() => handleCopyPath(dataDir, "dataDir")} copyTitle={t("common.copy")}
                onOpen={() => handleOpenPath(dataDir)} openTitle={t("common.openFolder")} />
            </div>
          </div>

          {/* File Locations Section */}
          <div>
            <h3 className="section-title">{t("settings.fileLocations")}</h3>
            <div className="space-y-3">
              <PathCard label={t("settings.presetsFile")} badge="JSON"
                desc={t("settings.presetsDesc", { game: currentGameName })}
                path={presetsPath} copied={copied === "presets"}
                onCopy={() => handleCopyPath(presetsPath, "presets")} copyTitle={t("common.copy")}
                onOpen={() => handleOpenPath(presetsPath)} openTitle={t("common.openFolder")} />

              <PathCard label={t("settings.configFile")} badge="JSON"
                desc={t("settings.configDesc")}
                path={configPath} copied={copied === "config"}
                onCopy={() => handleCopyPath(configPath, "config")} copyTitle={t("common.copy")}
                onOpen={() => handleOpenPath(configPath)} openTitle={t("common.openFolder")} />

              {folderPaths?.gamePath && (
                <PathCard label={t("settings.gameFolder")} badge={t("settings.autoDetected")}
                  desc={t("settings.gameFolderDesc", { game: currentGameName })}
                  path={folderPaths.gamePath} copied={copied === "gamePath"}
                  onCopy={() => handleCopyPath(folderPaths.gamePath!, "gamePath")} copyTitle={t("common.copy")}
                  onOpen={() => handleOpenPath(folderPaths.gamePath!)} openTitle={t("common.openFolder")} />
              )}

              {folderPaths?.contentFolder && (
                <PathCard label={t("settings.workshopContent")} badge="Steam"
                  desc={t("settings.workshopDesc", { game: currentGameName })}
                  path={folderPaths.contentFolder} copied={copied === "contentFolder"}
                  onCopy={() => handleCopyPath(folderPaths.contentFolder!, "contentFolder")} copyTitle={t("common.copy")}
                  onOpen={() => handleOpenPath(folderPaths.contentFolder!)} openTitle={t("common.openFolder")} />
              )}
            </div>
          </div>

          {/* Info Section */}
          <div className="info-callout">
            <p className="text-xs text-morandi-text-secondary leading-relaxed">
              {t("settings.tip")}
            </p>
          </div>
        </div>

        <div className="modal-footer">
          <div className="flex justify-end">
            <button onClick={() => setShowSettingsPage(false)} className="btn-morandi">
              {t("common.done")}
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={updateFeedback === "up-to-date"}
        title={t("appUpdate.upToDateTitle")}
        message={t("appUpdate.upToDateMsg", { version: appVersion || "—" })}
        confirmText={t("common.gotIt")}
        cancelText={t("common.close")}
        variant="primary"
        onConfirm={() => setUpdateFeedback(null)}
        onCancel={() => setUpdateFeedback(null)}
      />
      <ConfirmDialog
        open={updateFeedback === "dev-mode"}
        title={t("appUpdate.devModeTitle")}
        message={t("appUpdate.devModeMsg")}
        confirmText={t("common.gotIt")}
        cancelText={t("common.close")}
        variant="primary"
        onConfirm={() => setUpdateFeedback(null)}
        onCancel={() => setUpdateFeedback(null)}
      />
      <ConfirmDialog
        open={updateFeedback === "error"}
        title={t("appUpdate.errorTitle")}
        message={t("appUpdate.errorMsg", { error: updateError || "—" })}
        confirmText={t("common.gotIt")}
        cancelText={t("common.close")}
        variant="warning"
        onConfirm={() => setUpdateFeedback(null)}
        onCancel={() => setUpdateFeedback(null)}
      />
    </div>
  );
}

/** 单行路径 + 复制按钮 + 可选打开按钮 */
function PathRow({ path, copied, onCopy, copyTitle, onOpen, openTitle }: {
  path: string; copied: boolean; onCopy: () => void; copyTitle: string;
  onOpen?: () => void; openTitle?: string;
}) {
  return (
    <div className="path-row">
      <code className="flex-1 text-xs text-morandi-text font-mono truncate">{path}</code>
      {onOpen && (
        <button onClick={onOpen} className="icon-btn-sm shrink-0" title={openTitle}
          disabled={!path}>
          <FolderOpen className="w-3.5 h-3.5" />
        </button>
      )}
      <button onClick={onCopy} className="icon-btn-sm shrink-0" title={copyTitle}>
        {copied ? <Check className="w-3.5 h-3.5 text-morandi-success" /> : <Copy className="w-3.5 h-3.5 text-morandi-text-muted" />}
      </button>
    </div>
  );
}

/** 带标题/描述的路径卡片 */
function PathCard({ label, badge, desc, path, copied, onCopy, copyTitle, onOpen, openTitle }: {
  label: string; badge: string; desc: string;
  path: string; copied: boolean; onCopy: () => void; copyTitle: string;
  onOpen?: () => void; openTitle?: string;
}) {
  return (
    <div className="surface-muted p-4">
      <div className="flex items-center justify-between mb-2">
        <span className="field-label">{label}</span>
        <span className="text-xs text-morandi-text-muted">{badge}</span>
      </div>
      <p className="text-xs text-morandi-text-secondary mb-2">{desc}</p>
      <PathRow path={path} copied={copied} onCopy={onCopy} copyTitle={copyTitle} onOpen={onOpen} openTitle={openTitle} />
    </div>
  );
}
