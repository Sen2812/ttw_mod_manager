import { useState, useEffect, useRef } from "react";
import { useStore } from "../store";
import { useT } from "../i18n";
import { LanguageToggle } from "./LanguageToggle";
import { UI_FONT_OPTIONS, useUiFontStore, isUiFontId } from "../ui-font";
import { UI_SCALE_OPTIONS, useUiScaleStore, isUiScaleId } from "../ui-scale";
import { X, FolderOpen, Copy, Check, RefreshCw, Gamepad2, Download, Languages, Save } from "lucide-react";
import ThemePicker from "./ThemePicker";
import ConfirmDialog from "./ConfirmDialog";

import type { AppUpdateState, BootstrapResponse, TranslationLocaleOption, TranslationSettings } from "../types";
import { DEFAULT_TRANSLATION_PROVIDER, TRANSLATION_PROVIDERS, isSameTranslationConnection, resolveTranslationBaseUrl, type TranslationModelListError } from "@core/translation/providers";
import { BUILTIN_TRANSLATION_PROMPT } from "@core/translation/ai-translation";

const defaultProvider = TRANSLATION_PROVIDERS.find((item) => item.id === DEFAULT_TRANSLATION_PROVIDER)!;

function formatPath(base: string, ...parts: string[]): string {
  const sep = base.includes("\\") ? "\\" : "/";
  return [base, ...parts].join(sep);
}

export default function SettingsPage() {
  const t = useT();
  const { showSettingsPage, setShowSettingsPage, currentGame, games, folderPaths, hydrateFromBootstrap, notifyTranslationSettingsSaved } = useStore();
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
  const [translationSettings, setTranslationSettings] = useState<TranslationSettings>({ provider: defaultProvider.id, baseUrl: defaultProvider.baseUrl, model: "", prompt: BUILTIN_TRANSLATION_PROMPT, prompts: [], concurrency: 3 });
  const [savedConnection, setSavedConnection] = useState<TranslationSettings>();
  const [models, setModels] = useState<string[]>([]);
  const [modelListBusy, setModelListBusy] = useState(false);
  const [modelListError, setModelListError] = useState<TranslationModelListError>();
  const [manualModel, setManualModel] = useState(false);
  const modelListRequest = useRef(0);
  const [translationSaving, setTranslationSaving] = useState(false);
  const [translationLocales, setTranslationLocales] = useState<TranslationLocaleOption[]>([]);
  const [indexLocale, setIndexLocale] = useState("");
  const [indexCount, setIndexCount] = useState(0);
  const [indexBusy, setIndexBusy] = useState(false);
  const [translationSaved, setTranslationSaved] = useState(false);
  const [promptName, setPromptName] = useState("");
  const [translationError, setTranslationError] = useState("");
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const savingTranslation = useRef(false);
  const modelId = translationSettings.model.trim();
  const listSelection = !models.length || models.includes(modelId) ? modelId : "";
  const modelToSave = manualModel ? modelId : listSelection;
  const canReuseKey = !!savedConnection?.hasApiKey && isSameTranslationConnection(savedConnection, translationSettings);
  const hasKey = !!translationSettings.apiKey?.trim() || canReuseKey;
  const translationDirty = !!savedConnection && (
    !!translationSettings.apiKey?.trim() || translationSettings.provider !== savedConnection.provider ||
    translationSettings.baseUrl !== savedConnection.baseUrl || modelToSave !== savedConnection.model ||
    translationSettings.concurrency !== savedConnection.concurrency || translationSettings.prompt !== savedConnection.prompt ||
    JSON.stringify(translationSettings.prompts ?? []) !== JSON.stringify(savedConnection.prompts ?? [])
  );

  useEffect(() => {
    if (showSettingsPage) loadPaths();
  }, [showSettingsPage, currentGame]);

  useEffect(() => {
    const dialog = settingsDialog.current;
    if (!showSettingsPage || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [showSettingsPage]);

  useEffect(() => {
    if (!showSettingsPage) return;
    let active = true;
    setSavedConnection(undefined);
    resetModelList();
    setManualModel(false);
    setTranslationSaved(false);
    setTranslationError("");
    void window.api.getTranslationSettings().then((translation) => {
      if (!active) return;
      setTranslationSettings({ ...translation, apiKey: "" });
      setSavedConnection(translation);
    }).catch(() => { if (active) setTranslationError(t("translation.settingsLoadError")); });
    return () => {
      active = false;
      modelListRequest.current++;
    };
  }, [showSettingsPage]);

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
      const localeState = await window.api.getTranslationLocales();
      setTranslationLocales(localeState.locales);
      setIndexLocale(localeState.indexedLocale ?? localeState.locales[0]?.id ?? "");
      setIndexCount(localeState.indexedCount ?? 0);
    } catch (e) {
      console.error("Failed to load paths:", e);
    }
  };

  function resetModelList() {
    modelListRequest.current++;
    setModels([]);
    setModelListBusy(false);
    setModelListError(undefined);
  }

  const updateConnection = (provider: TranslationSettings["provider"], baseUrl: string) => {
    const next = { provider, baseUrl };
    const changed = !isSameTranslationConnection(translationSettings, next);
    if (changed) {
      resetModelList();
      setManualModel(false);
    }
    setTranslationSaved(false);
    setTranslationSettings((current) => ({
      ...current, ...next,
      ...(changed ? { apiKey: "", model: savedConnection && isSameTranslationConnection(savedConnection, next) ? savedConnection.model : "" } : {}),
    }));
  };

  const fetchModels = async () => {
    const { provider, baseUrl, apiKey } = translationSettings;
    const request = ++modelListRequest.current;
    setModelListBusy(true);
    setModelListError(undefined);
    try {
      const result = await window.api.listTranslationModels({ provider, baseUrl, apiKey });
      if (request !== modelListRequest.current) return;
      if (result.ok) {
        setModels(result.models);
        setManualModel(false);
        setTranslationSaved(false);
        setTranslationSettings((current) => {
          const model = current.model.trim();
          return {
            ...current,
            model: result.models.includes(model) ? model : result.models.length === 1 ? result.models[0] : "",
          };
        });
      } else setModelListError(result.error);
    } catch {
      if (request === modelListRequest.current) setModelListError("request-failed");
    } finally {
      if (request === modelListRequest.current) setModelListBusy(false);
    }
  };

  const saveTranslation = async () => {
    if (!savedConnection || savingTranslation.current) return false;
    try { resolveTranslationBaseUrl(translationSettings); }
    catch { setTranslationError(t("translation.modelList.invalid-connection")); return false; }
    savingTranslation.current = true;
    setTranslationSaving(true);
    setTranslationSaved(false);
    setTranslationError("");
    try {
      const result = await window.api.saveTranslationSettings({ ...translationSettings, model: modelToSave });
      if (result.ok) {
        const { apiKey: _apiKey, ...saved } = translationSettings;
        const { hasApiKey, keyUnavailable, baseUrl } = result;
        setSavedConnection({ ...saved, hasApiKey, keyUnavailable, baseUrl, model: modelToSave });
        setTranslationSettings((current) => ({
          ...current, apiKey: "", hasApiKey, keyUnavailable, baseUrl, model: modelToSave,
        }));
        setTranslationSaved(true);
        notifyTranslationSettingsSaved();
        return true;
      } else setTranslationError(result.error ?? t("translation.settingsSaveError"));
    } catch {
      setTranslationError(t("translation.settingsSaveError"));
    } finally {
      savingTranslation.current = false;
      setTranslationSaving(false);
    }
    return false;
  };

  const finishSettings = async () => {
    if (savingTranslation.current || modelListBusy) return;
    if (!translationDirty || await saveTranslation()) setShowSettingsPage(false);
  };

  const refreshTranslationIndex = async () => {
    if (!indexLocale) return;
    setIndexBusy(true);
    try {
      const result = await window.api.refreshTranslationIndex(indexLocale);
      if (result.ok) {
        setIndexCount(result.indexedCount ?? 0);
        setTranslationSettings((current) => ({ ...current, indexedLocale: indexLocale }));
        setTranslationError("");
      } else setTranslationError(result.error ?? "Unable to refresh localization index");
    } catch (error) { setTranslationError(error instanceof Error ? error.message : String(error)); }
    finally { setIndexBusy(false); }
  };

  const savePromptPreset = () => {
    const name = promptName.trim();
    if (!name || !translationSettings.prompt.trim()) return;
    const prompts = [...(translationSettings.prompts ?? []).filter((item) => item.name !== name), { name, prompt: translationSettings.prompt }];
    setTranslationSettings((current) => ({ ...current, prompts }));
    setPromptName("");
  };

  const deletePromptPreset = () => {
    const prompts = translationSettings.prompts ?? [];
    const selected = prompts.find((item) => item.prompt === translationSettings.prompt);
    if (!selected) return;
    setTranslationSettings((current) => ({ ...current, prompt: BUILTIN_TRANSLATION_PROMPT, prompts: (current.prompts ?? []).filter((item) => item.name !== selected.name) }));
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
    <dialog ref={settingsDialog} aria-labelledby="settings-dialog-title" onCancel={(event) => {
      event.preventDefault();
      void finishSettings();
    }} className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none border-0 bg-transparent p-0 open:flex items-center justify-center backdrop:bg-transparent">
      <div className="modal-backdrop" onClick={() => void finishSettings()} />
      <div className="modal-panel w-[640px] overflow-hidden flex flex-col">
        <div className="modal-header">
          <h2 id="settings-dialog-title" className="text-lg font-semibold text-morandi-text flex-1">{t("settings.title")}</h2>
          <button onClick={() => void finishSettings()} disabled={translationSaving || modelListBusy} className="modal-close-btn" aria-label={t("common.close")}>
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

          <section className="space-y-3" aria-labelledby="translation-settings-heading">
            <div>
              <h3 id="translation-settings-heading" className="section-title">{t("translation.settingsTitle")}</h3>
              <p className="section-desc">{t("translation.settingsDesc")}</p>
            </div>
            <div className="surface-muted p-4 space-y-3">
              <fieldset disabled={!savedConnection || translationSaving} className="min-w-0 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="field-label">{t("translation.provider")}
                  <select className="select-morandi mt-1 w-full" value={translationSettings.provider} onChange={(e) => {
                    const provider = TRANSLATION_PROVIDERS.find((item) => item.id === e.target.value);
                    if (provider) updateConnection(provider.id, provider.id === savedConnection?.provider ? savedConnection.baseUrl : provider.baseUrl);
                  }}>
                    {TRANSLATION_PROVIDERS.map((provider) => <option key={provider.id} value={provider.id}>{provider.labelKey ? t(provider.labelKey) : provider.label}</option>)}
                  </select>
                </label>
                <label className="field-label">{t("translation.apiKey")}<input type="password" autoComplete="new-password" className="input-morandi mt-1 w-full" value={translationSettings.apiKey ?? ""} placeholder={canReuseKey ? t("translation.keyStored") : ""} onChange={(e) => {
                  resetModelList();
                  setTranslationSaved(false);
                  setTranslationSettings((s) => ({ ...s, apiKey: e.target.value }));
                }} /></label>
                <label className="field-label sm:col-span-2">{t("translation.baseUrl")}<input className="input-morandi mt-1 w-full" value={translationSettings.baseUrl} onChange={(e) => updateConnection(translationSettings.provider, e.target.value)} /></label>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <label className="field-label min-w-0 flex-1">{t("translation.model")}
                  {manualModel
                    ? <input className="input-morandi mt-1 w-full" value={translationSettings.model} onChange={(e) => {
                      setTranslationSaved(false);
                      setTranslationSettings((s) => ({ ...s, model: e.target.value }));
                    }} />
                    : <select className="select-morandi mt-1 w-full" aria-describedby="translation-model-status" value={listSelection} onChange={(e) => {
                      setTranslationSaved(false);
                      setTranslationSettings((s) => ({ ...s, model: e.target.value }));
                    }}>
                      <option value="" disabled>{t(models.length ? "translation.selectModel" : "translation.modelsNotLoaded")}</option>
                      {!models.length && modelId && <option value={modelId}>{t("translation.currentModel", { model: modelId })}</option>}
                      {models.map((model) => <option key={model} value={model}>{model}</option>)}
                    </select>}
                </label>
                <button type="button" className="btn-morandi-ghost !text-xs" aria-controls="translation-model-status" disabled={modelListBusy} onClick={() => void fetchModels()}>
                  <RefreshCw className={`w-3.5 h-3.5 ${modelListBusy ? "animate-spin" : ""}`} aria-hidden="true" />
                  {t(modelListBusy ? "translation.fetchingModels" : "translation.fetchModels")}
                </button>
              </div>
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <p id="translation-model-status" role="status" className={`min-w-0 flex-1 text-xs ${modelListError ? "text-morandi-danger" : "text-morandi-text-muted"}`}>
                  {modelListError ? t(`translation.modelList.${modelListError}`) : models.length
                    ? t("translation.modelCount", { count: models.length }) : t(hasKey ? "translation.modelListKeyReady" : "translation.modelListHint")}
                </p>
                <button type="button" className="text-xs text-morandi-text-secondary underline underline-offset-2 hover:text-morandi-text" onClick={() => setManualModel((current) => !current)}>
                  {t(manualModel ? "translation.useModelList" : "translation.enterModelManually")}
                </button>
              </div>
              {canReuseKey && !translationSettings.apiKey && <p className="text-xs text-morandi-text-muted">{t("translation.keyStored")}</p>}
              {savedConnection?.keyUnavailable && !translationSettings.apiKey && isSameTranslationConnection(savedConnection, translationSettings) &&
                <p role="status" className="text-xs text-morandi-warning">{t("translation.savedKeyUnavailable")}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-morandi-border pt-3">
                <span role="status" className={`text-xs ${translationSaved && !translationDirty && modelToSave && hasKey ? "text-morandi-success" : "text-morandi-text-muted"}`}>
                  {translationDirty ? t("translation.unsavedSettings")
                    : translationSaved ? t(!hasKey ? "translation.settingsSavedNeedsKey" : !modelToSave ? "translation.settingsSavedNeedsModel" : "translation.settingsSaved") : ""}
                </span>
                <button type="button" className="btn-morandi-ghost !text-xs" disabled={modelListBusy} onClick={() => void saveTranslation()}><Save className="w-3.5 h-3.5" />{t("translation.saveSettings")}</button>
              </div>
              <label className="field-label flex items-center gap-3">{t("translation.concurrency")}
                <input type="range" min="1" max="8" step="1" value={translationSettings.concurrency} onChange={(e) => setTranslationSettings((s) => ({ ...s, concurrency: Number(e.target.value) }))} />
                <output className="w-5 text-center">{translationSettings.concurrency}</output>
              </label>
              <label className="field-label block">{t("translation.prompt")}
                <select className="select-morandi mt-1 w-full" value={translationSettings.prompt} onChange={(e) => setTranslationSettings((s) => ({ ...s, prompt: e.target.value }))}>
                  <option value={BUILTIN_TRANSLATION_PROMPT}>{t("translation.builtinPrompt")}</option>
                  {(translationSettings.prompts ?? []).map((item) => <option key={item.name} value={item.prompt}>{item.name}</option>)}
                </select>
              </label>
              <textarea aria-label={t("translation.prompt")} className="input-morandi w-full min-h-24 resize-y" value={translationSettings.prompt} onChange={(e) => setTranslationSettings((s) => ({ ...s, prompt: e.target.value }))} />
              <div className="flex gap-2">
                <input className="input-morandi flex-1" value={promptName} placeholder={t("translation.promptName")} onChange={(e) => setPromptName(e.target.value)} />
                <button className="btn-morandi-ghost !text-xs" onClick={savePromptPreset} disabled={!promptName.trim()}>{t("translation.savePrompt")}</button>
              </div>
              {(translationSettings.prompts ?? []).some((item) => item.prompt === translationSettings.prompt) && <button className="btn-morandi-ghost !text-xs text-morandi-danger" onClick={deletePromptPreset}>{t("translation.deletePrompt")}</button>}
              </fieldset>
              <div className="flex flex-wrap items-end gap-2 border-t border-morandi-border pt-3">
                <label className="field-label flex-1 min-w-48">{t("translation.indexLanguage")}
                  <select className="select-morandi mt-1 w-full" value={indexLocale} onChange={(e) => setIndexLocale(e.target.value)}>
                    <option value="">{t("translation.selectIndexLanguage")}</option>
                    {translationLocales.map((locale) => <option key={locale.id} value={locale.id}>{locale.label} ({locale.packCount})</option>)}
                  </select>
                </label>
                <button className="btn-morandi-ghost !text-xs" onClick={() => void refreshTranslationIndex()} disabled={!indexLocale || indexBusy}>
                  {indexBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Languages className="w-3.5 h-3.5" />}{t("translation.refreshIndex")}
                </button>
              </div>
              <p className="text-xs text-morandi-text-muted">{t("translation.indexStatus", { count: indexCount, language: translationLocales.find((item) => item.id === translationSettings.indexedLocale)?.label ?? "—" })}</p>
              {translationError && <p role="alert" className="text-xs text-morandi-danger">{translationError}</p>}
            </div>
          </section>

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
          <div className="flex items-center justify-end gap-3">
            {translationError && <span className="text-xs text-morandi-danger">{translationError}</span>}
            <button onClick={() => void finishSettings()} disabled={translationSaving || modelListBusy} className="btn-morandi">
              {t(translationSaving ? "translation.saving" : translationDirty ? "translation.saveAndClose" : "common.done")}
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
    </dialog>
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
