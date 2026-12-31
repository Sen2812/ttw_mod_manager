const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, callback, mapPayload) {
  const handler = mapPayload
    ? (_e, payload) => callback(mapPayload(payload))
    : () => callback();
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api = {
  getMods: () => ipcRenderer.invoke("get-mods"),
  bootstrap: () => ipcRenderer.invoke("bootstrap"),
  scanMods: () => ipcRenderer.invoke("scan-mods"),
  pickLocalPacks: () => ipcRenderer.invoke("pick-local-packs"),
  importLocalPacks: (paths) => ipcRenderer.invoke("import-local-packs", paths),
  deleteLocalMod: (modName) => ipcRenderer.invoke("delete-local-mod", modName),
  toggleMod: (n) => ipcRenderer.invoke("toggle-mod", n),
  enableMod: (n) => ipcRenderer.invoke("enable-mod", n),
  disableMod: (n) => ipcRenderer.invoke("disable-mod", n),
  enableAll: () => ipcRenderer.invoke("enable-all"),
  disableAll: () => ipcRenderer.invoke("disable-all"),
  applyDragOrder: (ns) => ipcRenderer.invoke("apply-drag-order", ns),
  autoSortMods: () => ipcRenderer.invoke("auto-sort-mods"),
  refreshSubscriptionTimes: () => ipcRenderer.invoke("refresh-subscription-times"),
  getConfig: () => ipcRenderer.invoke("get-config"),
  getSteamStatus: () => ipcRenderer.invoke("get-steam-status"),
  saveUiState: (s) => ipcRenderer.invoke("save-ui-state", s),
  saveModState: (m) => ipcRenderer.invoke("save-mod-state", m),
  savePresets: (p) => ipcRenderer.invoke("save-presets", p),
  setGame: (g) => ipcRenderer.invoke("set-game", g),
  getPresets: () => ipcRenderer.invoke("get-presets"),
  createPreset: (n, copyFromCurrent) => ipcRenderer.invoke("create-preset", n, copyFromCurrent),
  applyPreset: (n) => ipcRenderer.invoke("apply-preset", n),
  deletePreset: (n) => ipcRenderer.invoke("delete-preset", n),
  renamePreset: (oldName, newName) => ipcRenderer.invoke("rename-preset", oldName, newName),
  setActivePresetName: (n) => ipcRenderer.invoke("set-active-preset-name", n),
  exportProfileOrder: (profileName, mods) => ipcRenderer.invoke("export-profile-order", profileName, mods),
  importProfileOrder: (mods) => ipcRenderer.invoke("import-profile-order", mods),
  getDataDir: () => ipcRenderer.invoke("get-data-dir"),
  getPreferences: () => ipcRenderer.invoke("get-preferences"),
  setPreferences: (patch) => ipcRenderer.invoke("set-preferences", patch),
  getCrashDiagnostics: () => ipcRenderer.invoke("get-crash-diagnostics"),
  openCrashDiagnosticsFolder: () => ipcRenderer.invoke("open-crash-diagnostics-folder"),
  selectDataDir: () => ipcRenderer.invoke("select-data-dir"),
  setDataDir: (d) => ipcRenderer.invoke("set-data-dir", d),
  launchGame: (mods) => ipcRenderer.invoke("launch-game", mods),
  setUnsavedChanges: (hasChanges) => ipcRenderer.invoke("set-unsaved-changes", hasChanges),
  hasUnsavedChanges: () => ipcRenderer.invoke("has-unsaved-changes"),
  analyzeOverwrites: (opts) => ipcRenderer.invoke("analyze-overwrites", opts),
  getCachedWorkshopTitles: () => ipcRenderer.invoke("get-cached-workshop-titles"),
  fetchWorkshopLocalizedTitles: (gameId, locale, ids) => ipcRenderer.invoke("fetch-workshop-localized-titles", gameId, locale, ids),
  checkModUpdates: (force) => ipcRenderer.invoke("check-mod-updates", force),
  forceUpdateMod: (modName) => ipcRenderer.invoke("force-update-mod", modName),
  triggerWorkshopDownload: (workshopId) => ipcRenderer.invoke("trigger-workshop-download", workshopId),
  unsubscribeWorkshopMod: (workshopId) => ipcRenderer.invoke("unsubscribe-workshop-mod", workshopId),
  forceUpdateAllOutdated: () => ipcRenderer.invoke("force-update-all-outdated"),
  openUrl: (url) => ipcRenderer.invoke("open-url", url),
  openFolder: (targetPath) => ipcRenderer.invoke("open-folder", targetPath),
  getTranslationSettings: () => ipcRenderer.invoke("get-translation-settings"),
  listTranslationModels: (connection) => ipcRenderer.invoke("list-translation-models", connection),
  saveTranslationSettings: (settings) => ipcRenderer.invoke("save-translation-settings", settings),
  getTranslationLocales: () => ipcRenderer.invoke("get-translation-locales"),
  refreshTranslationIndex: (localeId) => ipcRenderer.invoke("refresh-translation-index", localeId),
  getTranslatableMods: () => ipcRenderer.invoke("get-translatable-mods"),
  openTranslationWorkspace: (modPath) => ipcRenderer.invoke("open-translation-workspace", modPath),
  translateModEntry: (input) => ipcRenderer.invoke("translate-mod-entry", input),
  saveTranslationWorkspace: (input) => ipcRenderer.invoke("save-translation-workspace", input),
  getModUnits: (modName, language) => ipcRenderer.invoke("get-mod-units", modName, language),
  getUnitEncyclopedia: (language, force) => ipcRenderer.invoke("get-unit-encyclopedia", language, force),
  getEncyclopediaUnit: (key) => ipcRenderer.invoke("get-encyclopedia-unit", key),
  // Main returns { mime, data }; preload builds a blob: URL so the page never sees TypedArrays
  // (contextBridge) and scroll stays cheaper than cloning megabyte-scale data: URLs.
  getUnitImage: async (scope, imagePath) => {
    const payload = await ipcRenderer.invoke("get-unit-image", scope, imagePath);
    if (!payload || typeof payload.mime !== "string" || !payload.data) return null;
    try {
      const bytes = payload.data instanceof Uint8Array ? payload.data : new Uint8Array(payload.data);
      if (!bytes.byteLength) return null;
      return URL.createObjectURL(new Blob([bytes], { type: payload.mime }));
    } catch {
      return null;
    }
  },
  releaseModUnits: (modName) => ipcRenderer.invoke("release-mod-units", modName),
  getAppUpdateState: () => ipcRenderer.invoke("get-app-update-state"),
  checkAppUpdate: () => ipcRenderer.invoke("check-app-update"),
  downloadAppUpdate: () => ipcRenderer.invoke("download-app-update"),
  installAppUpdate: () => ipcRenderer.invoke("install-app-update"),
  openAppReleasePage: () => ipcRenderer.invoke("open-app-release-page"),
  minimize: () => ipcRenderer.send("window-control", "minimize"),
  maximize: () => ipcRenderer.send("window-control", "maximize"),
  close: () => ipcRenderer.send("window-control", "close"),
  onConfirmClose: (callback) => subscribe("confirm-close", callback),
  closeDecision: (choice) => {
    ipcRenderer.send("close-decision", choice);
  },
  onModsUpdated: (callback) => subscribe("mods-updated", callback, (payload) => payload),
  onPrerequisitesCheckStarted: (callback) => subscribe("prerequisites-check-started", callback, (modName) => modName),
  onPrerequisitesCheckDone: (callback) => subscribe("prerequisites-check-done", callback, (modName) => modName),
  onAppUpdateStatus: (callback) => subscribe("app-update-status", callback, (payload) => payload),
};

contextBridge.exposeInMainWorld("api", api);
