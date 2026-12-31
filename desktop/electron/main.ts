import { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, safeStorage } from "electron";
import { exec, execSync, spawn } from "child_process";
import * as path from "path";
import * as fs from "fs";
import { createHash } from "crypto";

import {
  ModManager,
  sortByLoadOrder,
  WorkshopCache,
  captureEvidence,
  createLaunchRecord,
  crashDiagnosticsRoot,
  diagnoseLaunch,
  freezeLaunch,
  gameUserDirectory,
  getLaunchRecord,
  loadCrashDiagnosticsState,
  saveCrashDiagnosticsState,
  setLaunchRecord,
  writeCrashReport,
  type CrashDiagnosis,
  type LaunchRecord,
} from "../../core/src";
import { gameRegistry, BUILTIN_GAMES } from "../../core/src";
import { SupportedGame, Mod, Preset } from "../../core/src";
import { findSteamPath as coreFindSteamPath } from "../../core/src/mod-manager/mod-discovery";
import { syncModsToLauncher } from "../../core/src/launcher/launcher-sync";
import { generateUsedModsContent } from "../../core/src/launcher/used-mods";
import {
  prepareBuiltinFeaturesForLaunch,
  resolveBuiltinFeaturesResourcesRoot,
} from "../../core/src/launcher/builtin-features";
import { readPackIndex } from "../../core/src/pack-file/pack-index-reader";
import { PackFile, encodeLoc, parseLoc, writePfh5Pack, type LocEntry } from "../../core/src";
import {
  findTranslationReferences, translateLocEntries, BUILTIN_TRANSLATION_PROMPT, DEFAULT_TRANSLATION_PROVIDER,
  TRANSLATION_PROVIDERS, listTranslationModels, resolveTranslationBaseUrl,
  type TranslationReference, type TranslationCredentials, type TranslationModelListResult,
} from "../../core/src/translation";
import { matchingEncryptedKey, resolveTranslationApiKey } from "./translation-credentials";
import { detectOverwrites } from "../../core/src/compat/overwrite-detector";
import { countOutdatedMods, isModOutdated } from "../../core/src/mod-manager/workshop-update-status";
import { workshopFolderHasValidPack, workshopItemsNeedRescan } from "../../core/src/mod-manager/mod-discovery";
import { resolveModWorkshopId } from "../../core/src/mod-manager/mod-display";
import { WorkshopLocalizedTitles } from "../../core/src/mod-manager/workshop-localized-titles";
import { ensureWorkshopPreviewImage } from "../../core/src/mod-manager/workshop-preview";
import { setWorkshopRequiredIdsFetcher } from "../../core/src/mod-manager/workshop-required-fetcher";
import { setWorkshopSubscriptionsFetcher } from "../../core/src/mod-manager/workshop-subscriptions-fetcher";
import {
  fetchWorkshopDependenciesViaSteam,
  fetchSubscribedWorkshopIdsViaSteam,
  triggerWorkshopDownloadsViaSteam,
  unsubscribeWorkshopItemsViaSteam,
  fetchWorkshopSubscriptionTimesViaSteam,
  fetchWorkshopTitlesViaSteam,
  getWorkshopItemStatusesViaSteam,
  isWorkshopDownloadInProgress,
  isSteamIpcErrorMessage,
  type WorkshopDownloadTriggerResult,
} from "./steam-client";
import { getSteamClientStatus } from "./steam-status";
import { isSteamIpcUnavailableError } from "../../core/src/mod-manager/steam-ipc-error";
import { ENCYCLOPEDIA_SCOPE, UnitPreviewService, modScope } from "./unit-preview";
import { LocalizationCatalogService } from "./localization-catalog-service";
import { isLocalizationEntry } from "../../core/src/translation/localization-catalog";
import {
  setupAppUpdater,
  getAppUpdateState,
  checkForAppUpdate,
  downloadAppUpdate,
  installAppUpdate,
  openAppReleasePage,
  scheduleStartupUpdateCheck,
} from "./app-updater";

let mainWindow: BrowserWindow | null = null;
let mm: ModManager;
let dataDir: string; // 数据持久化目录
let initPromise: Promise<void> | null = null;
let deferredWorkshopGeneration = 0;
let appLog: (msg: string) => void = msg => console.log(msg);
let localizedTitles: { dir: string; cache: WorkshopLocalizedTitles } | undefined;

function getLocalizedTitleCache(): WorkshopLocalizedTitles {
  if (!localizedTitles || localizedTitles.dir !== dataDir) {
    localizedTitles = { dir: dataDir, cache: new WorkshopLocalizedTitles(dataDir, appLog) };
  }
  return localizedTitles.cache;
}

/** RPFM schemas ship next to the app: extraResources when packaged, core/resources in dev. */
function resolveSchemaDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, "schemas")
    : path.resolve(app.getAppPath(), "../core/resources/schemas");
}

/** Worker threads cannot load from inside app.asar, so the packaged worker is unpacked. */
function resolveWorkerPath(name: string): string {
  const unpacked = path.join(process.resourcesPath, "app.asar.unpacked", "dist-electron", name);
  return app.isPackaged && fs.existsSync(unpacked) ? unpacked : path.join(__dirname, name);
}

const localizationCatalog = new LocalizationCatalogService(() => resolveWorkerPath("localization-catalog-worker.mjs"));
const unitPreview = new UnitPreviewService({
  gameId: () => mm?.config?.currentGame,
  dataFolder: () => {
    const paths = mm?.folderPaths;
    return paths?.dataFolder ?? (paths?.gamePath ? path.join(paths.gamePath, "data") : undefined);
  },
  mods: () => mm?.getMods() ?? [],
  schemaDir: resolveSchemaDir,
  workerPath: () => resolveWorkerPath("units-worker.mjs"),
  log: (message) => appLog(message),
});
let hasUnsavedChanges = false; // 追踪未保存的更改
// 关闭确认：主进程等待渲染进程返回决定（save / discard / cancel）
let pendingCloseDecision: ((choice: "save" | "discard" | "cancel") => void) | null = null;
let isConfirmingClose = false; // 防止重复弹窗
let gameLaunchInProgress = false;

const GAME_LAUNCH_COOLDOWN_MS = 3000;
/** Working set below this is treated as a crashed/zombie leftover, not a live game. */
const MIN_LIVE_GAME_WORKING_SET_BYTES = 5 * 1024 * 1024;

for (const game of BUILTIN_GAMES) gameRegistry.register(game);

// ─── 数据目录管理 ────────────────────────────────────────────────────────────

const SETTINGS_FILE = "settings.json";
const TRANSLATION_SETTINGS_FILE = "translation-settings.json";

function getSettingsPath(): string { return path.join(app.getPath("userData"), SETTINGS_FILE); }

function loadSettings(): { dataDir?: string } {
  try { return JSON.parse(fs.readFileSync(getSettingsPath(), "utf8")); } catch { return {}; }
}

function saveSettings(s: any): void {
  try { fs.writeFileSync(getSettingsPath(), JSON.stringify(s, null, 2), "utf8"); } catch {}
}

function translationSettingsPath(): string { return path.join(app.getPath("userData"), TRANSLATION_SETTINGS_FILE); }
type SavedTranslationSettings = {
  provider: TranslationCredentials["provider"];
  baseUrl: string;
  model: string;
  prompt: string;
  prompts?: Array<{ name: string; prompt: string }>;
  indexedLocale?: string;
  encryptedKey?: string;
  concurrency?: number;
};

function readTranslationSettings(): SavedTranslationSettings {
  const provider = TRANSLATION_PROVIDERS.find((item) => item.id === DEFAULT_TRANSLATION_PROVIDER)!;
  const defaults = { provider: provider.id, baseUrl: provider.baseUrl, model: "", prompt: BUILTIN_TRANSLATION_PROMPT, concurrency: 3 };
  try {
    const saved = JSON.parse(fs.readFileSync(translationSettingsPath(), "utf8")) as Partial<SavedTranslationSettings>;
    const savedProvider = TRANSLATION_PROVIDERS.find((item) => item.id === saved?.provider);
    if (!savedProvider) return { ...defaults, prompt: saved?.prompt ?? defaults.prompt, prompts: saved?.prompts, indexedLocale: saved?.indexedLocale, concurrency: saved?.concurrency ?? 3 };
    return { ...defaults, baseUrl: savedProvider.baseUrl, ...saved };
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaults;
    throw error;
  }
}
function decryptTranslationKey(encryptedKey: string): string {
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure credential storage is unavailable");
  return safeStorage.decryptString(Buffer.from(encryptedKey, "base64"));
}
function translationKeyStatus(encryptedKey?: string): { hasApiKey: boolean; keyUnavailable: boolean } {
  let hasApiKey = false;
  if (encryptedKey) {
    try { hasApiKey = !!decryptTranslationKey(encryptedKey).trim(); }
    catch { /* The user needs to replace a credential that cannot be read. */ }
  }
  return { hasApiKey, keyUnavailable: !!encryptedKey && !hasApiKey };
}
function writeTranslationSettings(settings: SavedTranslationSettings): void {
  const file = translationSettingsPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2), "utf8");
}
function getVanillaLocalePacks(): Array<{ id: string; label: string; paths: string[] }> {
  const dataFolder = mm?.folderPaths?.dataFolder ?? (mm?.folderPaths?.gamePath ? path.join(mm.folderPaths.gamePath, "data") : "");
  if (!dataFolder || !fs.existsSync(dataFolder)) return [];
  const locales = new Map<string, string[]>();
  for (const file of fs.readdirSync(dataFolder)) {
    const match = /^local_([^.]*)\.pack$/i.exec(file);
    if (!match) continue;
    const id = match[1].toLowerCase();
    const paths = locales.get(id) ?? [];
    paths.push(path.join(dataFolder, file));
    locales.set(id, paths);
  }
  return [...locales].map(([id, paths]) => ({ id, label: localeDisplayName(id), paths }));
}
function localeDisplayName(id: string): string {
  const labels: Record<string, string> = { en: "English", en_us: "English (US)", zh: "简体中文", zh_cn: "简体中文", zh_tw: "繁體中文", fr: "Français", de: "Deutsch", es: "Español", it: "Italiano", pl: "Polski", ru: "Русский", ko: "한국어", tr: "Türkçe", br: "Português (Brasil)" };
  return labels[id] ?? id.replace(/[_-]/g, "-");
}
function translationIndexPath(localeId: string): string {
  return path.join(app.getPath("userData"), `translation-index-${localeId.replace(/[^a-z0-9_-]/gi, "_")}.json`);
}
function translationWorkspaceManifestPath(): string { return path.join(app.getPath("userData"), "translation-workspaces.json"); }
type TranslationWorkspaceFile = { path: string; entries: Array<LocEntry & { languagePair?: string }> };
type TranslationWorkspace = { sourcePath: string; outputPath: string; sourceLanguage?: string; targetLanguage: string; files?: TranslationWorkspaceFile[]; consistencyExclusions?: string[] };
function readTranslationWorkspaces(): TranslationWorkspace[] {
  try { return JSON.parse(fs.readFileSync(translationWorkspaceManifestPath(), "utf8")); } catch { return []; }
}
function readTranslationIndex(localeId: string): TranslationReference[] {
  try { return JSON.parse(fs.readFileSync(translationIndexPath(localeId), "utf8")); } catch { return []; }
}
function decodePackLocs(packPath: string): Array<{ path: string; entries: LocEntry[] }> {
  const pack = PackFile.open(packPath);
  try {
    return pack.entries.filter((entry) => isLocalizationEntry(entry.name)).map((entry) => ({
      path: entry.name.replace(/\\/g, "/"), entries: parseLoc(pack.read(entry)),
    }));
  } finally { pack.close(); }
}

function ensureDataDir(dir: string): void { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); }

const APP_LOG_FILE = "app.log";

/** Append logs to dataDir/app.log for player support uploads. */
function createAppLogger(logPath: string): (msg: string) => void {
  try {
    fs.writeFileSync(
      logPath,
      `--- session ${new Date().toISOString()} ---\n`,
      { flag: "a" },
    );
  } catch { /* ignore */ }

  return (msg: string) => {
    const line = `[${new Date().toISOString()}] ${msg}`;
    console.log(line);
    try {
      fs.appendFileSync(logPath, line + "\n", "utf8");
    } catch { /* ignore */ }
  };
}

async function ensureInit(): Promise<void> {
  if (!initPromise) throw new Error("ModManager not started");
  await initPromise;
}

function toGameInfo(g: (typeof BUILTIN_GAMES)[number]) {
  return {
    id: g.id,
    name: g.displayName,
    supportedOptions: g.supportedOptions,
    tested: g.id === "wh3",
  };
}

function buildBootstrapPayload() {
  const ui = loadUiState();
  return {
    currentGame: mm.config.currentGame,
    games: BUILTIN_GAMES.map(toGameInfo),
    presets: mm.getPresets(),
    currentPresetName: mm.getActivePresetName(),
    folderPaths: mm.folderPaths,
    profileFilterModes: ui.profileFilterModes ?? {},
    modFilterMode: ui.modFilterMode ?? "all",
    subscribedWorkshopIds: mm.subscribedWorkshopIds,
    dataDir,
    mods: mm.getMods(),
    preferences: {
      isClosedOnPlay: mm.config.preferences.isClosedOnPlay,
      isSkipIntroMoviesEnabled: mm.config.preferences.isSkipIntroMoviesEnabled ?? false,
      isCrashDiagnosticsEnabled: mm.config.preferences.isCrashDiagnosticsEnabled ?? false,
    },
  };
}

let crashWatchTimer: ReturnType<typeof setInterval> | null = null;
const CRASH_WATCH_MS = 5_000;

function prefsCrashDiagnosticsEnabled(): boolean {
  return !!mm?.config?.preferences?.isCrashDiagnosticsEnabled;
}

function stopCrashWatch(): void {
  if (crashWatchTimer) {
    clearInterval(crashWatchTimer);
    crashWatchTimer = null;
  }
}

function sealCrashLaunch(record: LaunchRecord): { diagnosis: CrashDiagnosis; reportPath: string | null } {
  const diagnosis = freezeLaunch(record) ?? diagnoseLaunch(record, false);
  const reportPath = writeCrashReport(dataDir, record, diagnosis);
  if (reportPath) {
    appLog(`[crash-diagnostics] wrote report ${reportPath}`);
  }
  return { diagnosis, reportPath };
}

function persistCrashState(mutator: (state: ReturnType<typeof loadCrashDiagnosticsState>) => void): void {
  const state = loadCrashDiagnosticsState(dataDir);
  mutator(state);
  saveCrashDiagnosticsState(dataDir, state);
}

function beginCrashWatch(processName: string, gameId: string): void {
  stopCrashWatch();
  crashWatchTimer = setInterval(() => {
    if (isGameProcessRunning(processName)) return;
    stopCrashWatch();
    try {
      persistCrashState((state) => {
        const record = getLaunchRecord(state, gameId);
        if (!record || record.evidenceSealed) return;
        sealCrashLaunch(record);
      });
    } catch (e) {
      appLog(`[crash-diagnostics] watch failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, CRASH_WATCH_MS);
}

/** Freeze any unfinished previous launch, then snapshot AppData before the new process starts. */
function prepareCrashDiagnosticsBeforeLaunch(gameId: string, appDataFolderName: string): {
  startedAt: number;
  userDir: string;
  evidence: ReturnType<typeof captureEvidence>;
} | null {
  if (!prefsCrashDiagnosticsEnabled()) return null;
  persistCrashState((state) => {
    const previous = getLaunchRecord(state, gameId);
    if (previous && !previous.evidenceSealed) {
      sealCrashLaunch(previous);
    }
  });
  const userDir = gameUserDirectory(appDataFolderName);
  return {
    startedAt: Date.now() / 1000,
    userDir,
    evidence: captureEvidence(userDir),
  };
}

function commitCrashDiagnosticsAfterLaunch(options: {
  gameId: string;
  gamePath: string;
  processName: string;
  processIds: number[];
  prepared: NonNullable<ReturnType<typeof prepareCrashDiagnosticsBeforeLaunch>>;
}): void {
  persistCrashState((state) => {
    const record = createLaunchRecord({
      gameId: options.gameId,
      gamePath: options.gamePath,
      userDir: options.prepared.userDir,
      processName: options.processName,
      startedAt: options.prepared.startedAt,
      processIds: options.processIds,
      mods: mm.getEnabledMods().map((mod) => ({
        name: mod.name,
        humanName: mod.humanName || undefined,
        workshopId: mod.workshopId || undefined,
        isInData: mod.isInData,
      })),
      evidence: options.prepared.evidence,
    });
    setLaunchRecord(state, record);
  });
  ensureDirCrashDiagnostics();
  beginCrashWatch(options.processName, options.gameId);
}

function ensureDirCrashDiagnostics(): void {
  try {
    fs.mkdirSync(crashDiagnosticsRoot(dataDir), { recursive: true });
    fs.mkdirSync(path.join(crashDiagnosticsRoot(dataDir), "reports"), { recursive: true });
  } catch {
    // ignore
  }
}

interface GameProcessInfo {
  pid: number;
  workingSet: number;
}

function processBaseName(processName: string): string {
  return processName.replace(/\.exe$/i, "");
}

/** List matching processes with memory info (Windows). */
function listWindowsGameProcesses(processName: string): GameProcessInfo[] {
  try {
    const output = execSync(`tasklist /FI "IMAGENAME eq ${processName}" /FO CSV /NH`, {
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
    });
    if (!output.toLowerCase().includes(processName.toLowerCase())) {
      return [];
    }
    return output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.toLowerCase().includes(processName.toLowerCase()))
      .map((line) => {
        // CSV: "Image Name","PID","Session Name","Session#","Mem Usage"
        const cols = line.match(/"(.*?)"/g)?.map((s) => s.slice(1, -1));
        if (!cols || cols.length < 5) return null;
        const pid = Number(cols[1]);
        // Mem Usage like "24 K" or "1,234,567 K" (locale separators vary)
        const memMatch = cols[4].match(/([\d.,\s]+)\s*K/i);
        const kb = memMatch ? Number(memMatch[1].replace(/[^\d]/g, "")) : 0;
        const workingSet = Number.isFinite(kb) ? kb * 1024 : 0;
        return { pid, workingSet };
      })
      .filter((p): p is GameProcessInfo => p != null && Number.isFinite(p.pid) && p.pid > 0);
  } catch {
    return [];
  }
}

function isLiveGameProcess(info: GameProcessInfo): boolean {
  // Crashed Total War leftovers often remain in the process table with tiny working sets
  // (e.g. ~24KB) while a real session is hundreds of MB+.
  return info.workingSet >= MIN_LIVE_GAME_WORKING_SET_BYTES;
}

/** Kill crashed/zombie leftovers so launch is not blocked after a game crash. */
function clearStaleGameProcesses(processName: string): number {
  if (process.platform !== "win32") return 0;
  const stale = listWindowsGameProcesses(processName).filter((p) => !isLiveGameProcess(p));
  let killed = 0;
  for (const proc of stale) {
    try {
      execSync(`taskkill /PID ${proc.pid} /F`, {
        encoding: "utf8",
        timeout: 5000,
        windowsHide: true,
        stdio: "ignore",
      });
      killed++;
      appLog(
        `Cleared stale ${processName} pid=${proc.pid} `
        + `(workingSet=${Math.round(proc.workingSet / 1024)}KB)`,
      );
    } catch (e) {
      appLog(`Failed to clear stale ${processName} pid=${proc.pid}: ${e}`);
    }
  }
  return killed;
}

/** True when a healthy game process is already running (ignores crash leftovers). */
function isGameProcessRunning(processName: string): boolean {
  try {
    if (process.platform === "win32") {
      return listWindowsGameProcesses(processName).some(isLiveGameProcess);
    }
    const baseName = processBaseName(processName);
    execSync(`pgrep -x "${baseName}"`, { stdio: "ignore", timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

function notifyModsUpdated(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("mods-updated", {
    mods: mm.getMods(),
    subscribedWorkshopIds: mm.subscribedWorkshopIds,
    outdatedCount: countOutdatedMods(mm.getMods()),
  });
}

function notifyPrerequisitesCheckStarted(modName: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("prerequisites-check-started", modName);
}

function notifyPrerequisitesCheckDone(modName: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("prerequisites-check-done", modName);
}

/** Run prerequisite fetch in background so toggle/enable IPC returns immediately. */
function runModPrerequisitesCheck(modName: string): void {
  void (async () => {
    notifyPrerequisitesCheckStarted(modName);
    try {
      await mm.ensureModPrerequisites(modName);
      notifyModsUpdated();
    } catch (e) {
      appLog(`Prerequisites check failed for ${modName}: ${e}`);
    }
    notifyPrerequisitesCheckDone(modName);
  })();
}

function getCurrentSteamAppId(): number | undefined {
  const game = BUILTIN_GAMES.find(g => g.id === mm.config?.currentGame);
  const appId = Number(game?.steamId);
  return appId || undefined;
}

let pendingDownloadPollTimer: ReturnType<typeof setInterval> | null = null;
let subscriptionSyncTimer: ReturnType<typeof setInterval> | null = null;
/**
 * Workshop items unsubscribed from this window. Hidden immediately after Steam
 * accepts the unsubscribe, until the pack is gone or the user subscribes again.
 */
const sessionUnsubscribedIds = new Set<string>();
/** When we asked Steam to unsubscribe; a stale subscribed-list during this window is ignored. */
const recentlyUnsubscribedAt = new Map<string, number>();
const SUBSCRIPTION_SYNC_MS = 20_000;
let subscriptionTimesFetchedAt = 0;
const UNSUBSCRIBE_GRACE_MS = 3 * 60_000;
let subscriptionSyncChain: Promise<void> = Promise.resolve();
/** Workshop IDs with an active download request — never re-trigger until pack appears or force-update. */
const pendingDownloadLocked = new Set<string>();
const pendingDownloadLockedAt = new Map<string, number>();
let syncPendingInFlight: Promise<void> | null = null;
let deferredWorkshopRunning = false;
let lastDownloadProgressRefresh = 0;
const PENDING_POLL_MS = 15_000;
const DOWNLOAD_PROGRESS_REFRESH_MS = 60_000;
const STUCK_DOWNLOAD_RETRY_MS = 45_000;
/** Stop watching a force-update lock if still outdated after this long. */
const FORCE_UPDATE_WATCH_MS = 5 * 60_000;

function lockPendingDownload(workshopId: string): void {
  pendingDownloadLocked.add(workshopId);
  pendingDownloadLockedAt.set(workshopId, Date.now());
}

function unlockPendingDownload(workshopId: string): void {
  pendingDownloadLocked.delete(workshopId);
  pendingDownloadLockedAt.delete(workshopId);
}

function workshopDownloadQueued(result: WorkshopDownloadTriggerResult): boolean {
  if (!result.triggered) return false;
  if (isWorkshopDownloadInProgress(result)) return true;
  if ((result.downloadTotal ?? 0) > 0) return true;
  return result.mode !== "in_progress" && result.mode !== "download_rejected";
}

function workshopFolderHasPack(contentFolder: string, workshopId: string): boolean {
  return workshopFolderHasValidPack(contentFolder, workshopId);
}

function rememberUnsubscribed(workshopIds: string[]): void {
  const now = Date.now();
  for (const id of workshopIds) {
    sessionUnsubscribedIds.add(id);
    recentlyUnsubscribedAt.set(id, now);
  }
}

/** Remove rows for items unsubscribed in this session, even if the pack file is still on disk. */
function stripSessionUnsubscribedMods(): number {
  if (!mm || sessionUnsubscribedIds.size === 0) return 0;
  const before = mm.mods.length;
  mm.mods = mm.mods.filter((mod) => {
    if (mod.isInData) return true;
    const workshopId = resolveModWorkshopId(mod);
    return !workshopId || !sessionUnsubscribedIds.has(workshopId);
  });
  mm.subscribedWorkshopIds = mm.subscribedWorkshopIds.filter(id => !sessionUnsubscribedIds.has(id));
  return before - mm.mods.length;
}

function pruneFinishedUnsubscribes(liveSubscribedIds?: string[]): void {
  const now = Date.now();
  const live = new Set(liveSubscribedIds ?? []);
  const contentFolder = mm.folderPaths?.contentFolder;
  for (const id of [...sessionUnsubscribedIds]) {
    const askedAt = recentlyUnsubscribedAt.get(id);
    const stillInGrace = askedAt !== undefined && now - askedAt <= UNSUBSCRIBE_GRACE_MS;
    if (live.has(id) && !stillInGrace) {
      sessionUnsubscribedIds.delete(id);
      recentlyUnsubscribedAt.delete(id);
      continue;
    }
    if (contentFolder && !workshopFolderHasPack(contentFolder, id)) {
      sessionUnsubscribedIds.delete(id);
      recentlyUnsubscribedAt.delete(id);
    }
  }
}

function applyUnsubscribeGrace(ids: string[]): string[] {
  const now = Date.now();
  for (const [id, at] of recentlyUnsubscribedAt) {
    if (now - at > UNSUBSCRIBE_GRACE_MS) recentlyUnsubscribedAt.delete(id);
  }
  if (recentlyUnsubscribedAt.size === 0) return ids;
  return ids.filter(id => !recentlyUnsubscribedAt.has(id));
}

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const right = new Set(b);
  return a.every(id => right.has(id));
}

/**
 * Drop workshop mods whose subscription is gone and whose pack is no longer on disk.
 * Installed files stay listed until Steam deletes them.
 */
function dropMissingUnsubscribedMods(subscribedIds: string[]): number {
  const subscribed = new Set(subscribedIds);
  const contentFolder = mm.folderPaths?.contentFolder;
  const before = mm.mods.length;
  mm.mods = mm.mods.filter((mod) => {
    if (mod.isInData) return true;
    const workshopId = resolveModWorkshopId(mod);
    if (!workshopId) return true;
    if (subscribed.has(workshopId)) return true;
    if (!contentFolder) return true;
    return workshopFolderHasPack(contentFolder, workshopId);
  });
  return before - mm.mods.length;
}

async function syncWorkshopSubscriptions(): Promise<{ ok: boolean; removed: number }> {
  const run = subscriptionSyncChain.then(() => syncWorkshopSubscriptionsInner());
  subscriptionSyncChain = run.then(() => undefined, () => undefined);
  return run;
}

async function syncWorkshopSubscriptionsInner(): Promise<{ ok: boolean; removed: number }> {
  await ensureInit();
  const appId = getCurrentSteamAppId();
  if (!appId) return { ok: false, removed: 0 };

  const folderPaths = mm.folderPaths;
  let ids: string[];
  try {
    const liveIds = await fetchSubscribedWorkshopIdsViaSteam(appId);
    if (folderPaths !== mm.folderPaths || appId !== getCurrentSteamAppId()) return { ok: false, removed: 0 };
    pruneFinishedUnsubscribes(liveIds);
    ids = applyUnsubscribeGrace(liveIds);
  } catch (e) {
    appLog(`Workshop subscription sync skipped: ${e}`);
    return { ok: false, removed: 0 };
  }

  const activeIds = ids.filter(id => !sessionUnsubscribedIds.has(id));
  const idsChanged = !sameIdSet(activeIds, mm.subscribedWorkshopIds);
  const rescan = workshopItemsNeedRescan(mm.getMods(), activeIds, folderPaths.contentFolder);
  mm.subscribedWorkshopIds = activeIds;
  if (rescan) {
    await mm.scanMods({ ...scanWhileDownloadingOpts, cachedSubscribedWorkshopIds: activeIds });
    if (folderPaths !== mm.folderPaths || appId !== getCurrentSteamAppId()) return { ok: false, removed: 0 };
  }
  const removed = dropMissingUnsubscribedMods(activeIds) + stripSessionUnsubscribedMods();
  if (removed > 0) {
    appLog(`Workshop subscription sync: removed ${removed} mod(s) that are no longer installed`);
  }
  if (rescan || removed > 0 || idsChanged) notifyModsUpdated();
  return { ok: true, removed };
}

function startSubscriptionSync(): void {
  if (subscriptionSyncTimer) return;
  subscriptionSyncTimer = setInterval(() => {
    void syncWorkshopSubscriptions().catch(e => appLog(`Workshop subscription sync failed: ${e}`));
  }, SUBSCRIPTION_SYNC_MS);
}

function stopSubscriptionSync(): void {
  if (!subscriptionSyncTimer) return;
  clearInterval(subscriptionSyncTimer);
  subscriptionSyncTimer = null;
}

const scanWhileDownloadingOpts = {
  deferNetwork: true as const,
  skipSteamSubscriptionFetch: true as const,
  preserveProfileState: true,
};

function stopPendingDownloadPoll(): void {
  if (pendingDownloadPollTimer) {
    clearInterval(pendingDownloadPollTimer);
    pendingDownloadPollTimer = null;
  }
}

async function applyPendingDownloadStatus(mods: Mod[]): Promise<Mod[]> {
  const appId = getCurrentSteamAppId();
  if (!appId) return mods;
  const pending = mods.filter(m => m.pendingDownload && m.workshopId);
  if (pending.length === 0) return mods;

  try {
    const statuses = await getWorkshopItemStatusesViaSteam(
      appId,
      pending.map(m => m.workshopId),
    );
    return mods.map(m => {
      if (!m.pendingDownload || !m.workshopId) return m;
      const st = statuses.get(m.workshopId);
      if (!st) return m;
      return {
        ...m,
        downloadBytesCurrent: st.downloadCurrent,
        downloadBytesTotal: st.downloadTotal,
      };
    });
  } catch {
    return mods;
  }
}

async function syncPendingWorkshopDownloads(forceIds?: string[]): Promise<void> {
  if (syncPendingInFlight) return syncPendingInFlight;
  syncPendingInFlight = syncPendingWorkshopDownloadsInner(forceIds).finally(() => {
    syncPendingInFlight = null;
  });
  return syncPendingInFlight;
}

async function syncPendingWorkshopDownloadsInner(forceIds?: string[]): Promise<void> {
  await ensureInit();
  const appId = getCurrentSteamAppId();
  if (!appId) return;

  const pending = mm.getMods().filter(m =>
    m.pendingDownload && m.workshopId && !m.isInData
    && mm.subscribedWorkshopIds.includes(m.workshopId),
  );
  if (pending.length === 0) {
    stopPendingDownloadPoll();
    return;
  }

  const ids = pending.map(m => m.workshopId);
  const forceSet = new Set(forceIds ?? []);

  for (const id of forceSet) unlockPendingDownload(id);

  const toTrigger = ids.filter(id => {
    if (pendingDownloadLocked.has(id)) return false;
    return true;
  });

  if (toTrigger.length > 0) {
    for (const id of toTrigger) lockPendingDownload(id);
    try {
      const results = await triggerWorkshopDownloadsViaSteam(appId, toTrigger);
      let ok = 0;
      for (const [id, result] of results) {
        if (workshopDownloadQueued(result)) {
          ok++;
          continue;
        }
        unlockPendingDownload(id);
        appLog(
          `Workshop ${id}: download not started (mode=${result.mode ?? "unknown"}, `
          + `state=${result.state}, folderMissing=${result.folderMissing ?? "?"})`,
        );
      }
      appLog(`Steam download requested for ${ok}/${toTrigger.length} pending workshop item(s)`);
    } catch (e) {
      appLog(`Steam download request failed: ${e}`);
    }
  }

  await mm.scanMods(scanWhileDownloadingOpts);
  mm.mods = await applyPendingDownloadStatus(mm.getMods());
  notifyModsUpdated();
  startPendingDownloadPoll();
}

function startPendingDownloadPoll(): void {
  if (pendingDownloadPollTimer) return;
  pendingDownloadPollTimer = setInterval(() => {
    void pollPendingDownloads();
  }, PENDING_POLL_MS);
}

/** Lightweight poll: filesystem for completion; Steam API for progress at most once per minute. */
async function pollPendingDownloads(): Promise<void> {
  try {
    await ensureInit();
    const pending = mm.getMods().filter(m => m.pendingDownload && m.workshopId);
    const lockedIds = [...pendingDownloadLocked];

    // Force-updates of existing packs lock an id but do not set pendingDownload.
    // Keep polling those until local mtime catches up (or the lock is cleared).
    if (pending.length === 0 && lockedIds.length === 0) {
      stopPendingDownloadPoll();
      return;
    }

    const contentFolder = mm.folderPaths?.contentFolder;
    if (!contentFolder) return;

    let packReady = false;
    for (const mod of pending) {
      if (workshopFolderHasPack(contentFolder, mod.workshopId)) {
        unlockPendingDownload(mod.workshopId);
        packReady = true;
      }
    }

    const now = Date.now();
    const stuckIds = pending
      .filter((mod) => {
        if (!pendingDownloadLocked.has(mod.workshopId)) return false;
        if (workshopFolderHasPack(contentFolder, mod.workshopId)) return false;
        const lockedAt = pendingDownloadLockedAt.get(mod.workshopId) ?? 0;
        if (now - lockedAt < STUCK_DOWNLOAD_RETRY_MS) return false;
        const noBytes = !mod.downloadBytesTotal || mod.downloadBytesTotal === 0;
        return noBytes;
      })
      .map(mod => mod.workshopId);
    if (stuckIds.length > 0) {
      appLog(`Retrying stuck workshop download(s): ${stuckIds.join(", ")}`);
      for (const id of stuckIds) unlockPendingDownload(id);
      await syncPendingWorkshopDownloads(stuckIds);
    }

    if (packReady) {
      await mm.scanMods(scanWhileDownloadingOpts);
      await mm.checkModUpdates(true);
      notifyModsUpdated();
      if (!mm.getMods().some(m => m.pendingDownload) && pendingDownloadLocked.size === 0) {
        stopPendingDownloadPoll();
      }
      return;
    }

    if (now - lastDownloadProgressRefresh >= DOWNLOAD_PROGRESS_REFRESH_MS) {
      lastDownloadProgressRefresh = now;
      mm.mods = await applyPendingDownloadStatus(mm.getMods());
      notifyModsUpdated();
    }

    // Refresh local pack mtimes for in-progress force updates / outdated locked items.
    if (lockedIds.length > 0) {
      await mm.checkModUpdates(false);
      for (const id of [...pendingDownloadLocked]) {
        const mod = mm.getMods().find(m => m.workshopId === id);
        const lockedAt = pendingDownloadLockedAt.get(id) ?? 0;
        if (mod && !mod.pendingDownload && !isModOutdated(mod)) {
          unlockPendingDownload(id);
        } else if (!mod?.pendingDownload && now - lockedAt > FORCE_UPDATE_WATCH_MS) {
          appLog(`Force update watch expired for ${id}`);
          unlockPendingDownload(id);
        }
      }
      notifyModsUpdated();
      if (pendingDownloadLocked.size === 0 && !mm.getMods().some(m => m.pendingDownload)) {
        stopPendingDownloadPoll();
        return;
      }
    }

    const appId = getCurrentSteamAppId();
    const outdated = mm.getMods().filter(m => m.workshopId && isModOutdated(m) && modHasLocalPack(m));
    if (appId && outdated.length > 0) {
      try {
        const statuses = await getWorkshopItemStatusesViaSteam(
          appId,
          outdated.map(m => m.workshopId),
        );
        const finished = outdated.some(m => {
          const st = statuses.get(m.workshopId);
          return st && st.downloadTotal > 0 && st.downloadCurrent >= st.downloadTotal;
        });
        if (finished) {
          await mm.scanMods(scanWhileDownloadingOpts);
          await mm.checkModUpdates(true);
          for (const mod of outdated) {
            if (!isModOutdated(mod)) unlockPendingDownload(mod.workshopId);
          }
          notifyModsUpdated();
        }
      } catch {
        /* ignore progress probe errors */
      }
    }
  } catch (e) {
    appLog(`Pending download poll failed: ${e}`);
  }
}

function modHasLocalPack(mod: Mod): boolean {
  if (!mod.path) return false;
  try {
    return fs.existsSync(mod.path);
  } catch {
    return false;
  }
}

/**
 * Ask Steam to update a workshop item without deleting local files.
 * Also fills a missing cover via Steam Web API preview_url (UGC often has no image).
 */
async function forceWorkshopUpdateViaSteam(mod: Mod): Promise<{
  ok: boolean;
  error?: string;
  errorCode?: string;
  downloadTriggered?: boolean;
}> {
  if (!mod.workshopId) {
    return { ok: false, error: "NOT_WORKSHOP_MOD", errorCode: "NOT_WORKSHOP_MOD" };
  }

  const hadLocalPack = modHasLocalPack(mod);
  const appId = getCurrentSteamAppId();
  const contentFolder = mm.folderPaths?.contentFolder;
  if (!appId) {
    return hadLocalPack
      ? { ok: true, downloadTriggered: false }
      : { ok: false, error: "Steam unavailable", errorCode: "STEAM_UNAVAILABLE" };
  }

  unlockPendingDownload(mod.workshopId);
  lockPendingDownload(mod.workshopId);

  try {
    const results = await triggerWorkshopDownloadsViaSteam(appId, [mod.workshopId]);
    const trigger = results.get(mod.workshopId);
    const downloadTriggered = trigger ? workshopDownloadQueued(trigger) : false;

    if (contentFolder) {
      const previewPath = await ensureWorkshopPreviewImage(mod.workshopId, contentFolder, appLog);
      if (previewPath) {
        const live = mm.mods.find(m => m.workshopId === mod.workshopId);
        if (live) live.imgPath = previewPath;
        mod.imgPath = previewPath;
      }
    }

    if (!downloadTriggered && !hadLocalPack) {
      unlockPendingDownload(mod.workshopId);
      await mm.scanMods(scanWhileDownloadingOpts);
      mm.mods = await applyPendingDownloadStatus(mm.getMods());
      return { ok: false, error: "STEAM_DOWNLOAD_FAILED", errorCode: "STEAM_DOWNLOAD_FAILED" };
    }

    if (!hadLocalPack) {
      await mm.scanMods(scanWhileDownloadingOpts);
      mm.mods = await applyPendingDownloadStatus(mm.getMods());
      startPendingDownloadPoll();
    } else {
      startPendingDownloadPoll();
      void mm.checkModUpdates(true).then(() => notifyModsUpdated());
    }

    if (downloadTriggered) {
      appLog(`Force update: Steam download queued for workshop item ${mod.workshopId}`);
    } else if (hadLocalPack) {
      appLog(`Force update: Steam did not queue download for ${mod.workshopId}; local pack kept`);
    }

    return { ok: true, downloadTriggered };
  } catch (e) {
    unlockPendingDownload(mod.workshopId);
    appLog(`Force update failed for ${mod.workshopId}: ${e}`);
    if (hadLocalPack) {
      return { ok: true, downloadTriggered: false };
    }
    const message = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      error: message,
      errorCode: isSteamIpcUnavailableError(e) || isSteamIpcErrorMessage(message)
        ? "STEAM_UNAVAILABLE"
        : "STEAM_DOWNLOAD_FAILED",
    };
  }
}

/** Background workshop metadata sync and update checks after first paint. */
async function runDeferredWorkshopEnrichment(): Promise<void> {
  if (deferredWorkshopRunning) return;
  deferredWorkshopRunning = true;
  const gen = ++deferredWorkshopGeneration;
  try {
    await syncPendingWorkshopDownloads();
    if (gen !== deferredWorkshopGeneration) return;

    // Steam IPC may not be ready during mm.init(); rescan subscriptions now.
    await mm.scanMods({ deferNetwork: true, preserveProfileState: true });
    if (gen !== deferredWorkshopGeneration) return;
    notifyModsUpdated();

    await syncPendingWorkshopDownloads();
    if (gen !== deferredWorkshopGeneration) return;

    await mm.enrichWorkshopNetwork();
    if (gen !== deferredWorkshopGeneration) return;
    notifyModsUpdated();

    await mm.checkModUpdates(false);
    if (gen !== deferredWorkshopGeneration) return;
    notifyModsUpdated();
  } catch (e) {
    appLog(`Deferred workshop enrichment failed: ${e}`);
  } finally {
    deferredWorkshopRunning = false;
  }
}

// ─── UI 状态（存在数据目录下）────────────────────────────────────────────────

const UI_STATE_FILE = "ui-state.json";

function loadUiState(): any {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir, UI_STATE_FILE), "utf8")); } catch { return {}; }
}

function saveUiState(patch: any): void {
  const current = loadUiState();
  try { fs.writeFileSync(path.join(dataDir, UI_STATE_FILE), JSON.stringify({ ...current, ...patch }, null, 2), "utf8"); } catch {}
}

// ─── Preset 持久化（存在数据目录下）──────────────────────────────────────────

function getPresetsPath(gameId: string): string { return path.join(dataDir, "presets-" + gameId + ".json"); }

function loadPresets(gameId: string): Preset[] {
  try { return JSON.parse(fs.readFileSync(getPresetsPath(gameId), "utf8")); } catch { return []; }
}

function savePresetsToDisk(gameId: string, presets: Preset[]): void {
  try { fs.writeFileSync(getPresetsPath(gameId), JSON.stringify(presets, null, 2), "utf8"); } catch {}
}

// ─── Steam 路径 ──────────────────────────────────────────────────────────────

// 使用 core 库的 findSteamPath，保持同步包装
let cachedSteamPath: string | undefined;
async function findSteamPath(): Promise<string | undefined> {
  if (cachedSteamPath !== undefined) return cachedSteamPath;
  cachedSteamPath = await coreFindSteamPath();
  return cachedSteamPath;
}

// ─── IPC ──────────────────────────────────────────────────────────────────────

function syncModsFromRenderer(mods: Mod[]): void {
  mm.syncModsFromClient(mods);
}

function profileOrderExportFilename(profileName: string): string {
  const safe = profileName.replace(/[\\/:*?"<>|]/g, "_").trim() || "profile";
  return `${safe}.json`;
}

function writeProfileOrderExport(profileName: string): { ok: boolean; path?: string; error?: string } {
  try {
    const data = mm.buildProfileOrderExport(profileName);
    const result = dialog.showSaveDialogSync({
      title: "Export load order",
      defaultPath: profileOrderExportFilename(profileName),
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (!result) return { ok: false };
    fs.writeFileSync(result, JSON.stringify(data, null, 2), "utf8");
    return { ok: true, path: result };
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
}

function readProfileOrderImport(): {
  ok: boolean;
  mods?: Mod[];
  applied?: number;
  skipped?: number;
  skippedNames?: string[];
  error?: string;
} {
  try {
    const result = dialog.showOpenDialogSync({
      title: "Import load order",
      filters: [{ name: "JSON", extensions: ["json"] }],
      properties: ["openFile"],
    });
    if (!result?.length) return { ok: false };
    const raw = JSON.parse(fs.readFileSync(result[0], "utf8"));
    if (!raw?.mods || !Array.isArray(raw.mods)) {
      return { ok: false, error: "INVALID_FORMAT" };
    }
    const importResult = mm.applyProfileOrderImport(raw);
    return { ok: true, mods: mm.getMods(), ...importResult };
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
}

function registerIpc() {
  // ── 启动引导（等待后台 init，一次返回配置 + mod 列表）──────────────────
  ipcMain.handle("bootstrap", async () => {
    await ensureInit();
    return buildBootstrapPayload();
  });

  ipcMain.handle("get-translation-settings", () => {
    const saved = readTranslationSettings();
    return { provider: saved.provider, baseUrl: saved.baseUrl, model: saved.model, prompt: saved.prompt, prompts: saved.prompts ?? [], indexedLocale: saved.indexedLocale, concurrency: saved.concurrency ?? 3, ...translationKeyStatus(saved.encryptedKey) };
  });
  ipcMain.handle("list-translation-models", async (_e, input: TranslationCredentials): Promise<TranslationModelListResult> => {
    try { resolveTranslationBaseUrl(input); }
    catch { return { ok: false, error: "invalid-connection" }; }
    let apiKey: string;
    try { apiKey = resolveTranslationApiKey(input, readTranslationSettings(), decryptTranslationKey); }
    catch { return { ok: false, error: "missing-key" }; }
    try { return await listTranslationModels({ ...input, apiKey }); }
    catch { return { ok: false, error: "request-failed" }; }
  });
  ipcMain.handle("save-translation-settings", (_e, input: TranslationCredentials & Pick<SavedTranslationSettings, "model" | "prompt" | "prompts" | "concurrency">) => {
    try {
      const previous = readTranslationSettings();
      const baseUrl = resolveTranslationBaseUrl(input);
      const encryptedKey = input.apiKey?.trim()
        ? (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(input.apiKey.trim()).toString("base64") : (() => { throw new Error("Secure credential storage is unavailable"); })())
        : matchingEncryptedKey(input, previous);
      writeTranslationSettings({ ...previous, provider: input.provider, baseUrl, model: input.model.trim(), prompt: input.prompt, prompts: input.prompts ?? previous.prompts ?? [], concurrency: Math.max(1, Math.min(8, Math.round(input.concurrency ?? previous.concurrency ?? 3))), encryptedKey });
      return { ok: true, baseUrl, ...translationKeyStatus(encryptedKey) };
    } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
  });
  ipcMain.handle("get-translation-locales", async () => {
    await ensureInit();
    const settings = readTranslationSettings();
    return {
      locales: getVanillaLocalePacks().map(({ id, label, paths }) => ({ id, label, packCount: paths.length, indexedCount: readTranslationIndex(id).length || undefined })),
      indexedLocale: settings.indexedLocale,
      indexedCount: settings.indexedLocale ? readTranslationIndex(settings.indexedLocale).length : 0,
    };
  });
  ipcMain.handle("refresh-translation-index", async (_e, localeId: string) => {
    try {
      await ensureInit();
      const locale = getVanillaLocalePacks().find((item) => item.id === localeId);
      if (!locale) throw new Error("The selected vanilla localization pack is unavailable");
      const byKeyAndPath = new Map<string, TranslationReference>();
      for (const packPath of locale.paths) for (const file of decodePackLocs(packPath)) {
        for (const entry of file.entries) byKeyAndPath.set(`${file.path.toLowerCase()}\0${entry.key}`, {
          key: entry.key,
          text: entry.text,
          sourceText: /^en(?:_|$)/i.test(localeId) ? entry.text : undefined,
          locPath: file.path,
        });
      }
      const index = [...byKeyAndPath.values()];
      fs.writeFileSync(translationIndexPath(localeId), JSON.stringify(index), "utf8");
      const saved = readTranslationSettings();
      writeTranslationSettings({ ...saved, indexedLocale: localeId });
      return { ok: true, indexedCount: index.length };
    } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
  });
  ipcMain.handle("get-translatable-mods", async () => {
    await ensureInit();
    const paths = mm.getMods().filter((mod) => mod.path && !mod.isDeleted && !mod.pendingDownload).map((mod) => mod.path);
    return localizationCatalog.scan(paths);
  });
  ipcMain.handle("open-translation-workspace", (_e, modPath: string) => {
    try {
      const manifest = readTranslationWorkspaces();
      const requestedPath = path.resolve(modPath).toLowerCase();
      const workspace = [...manifest].reverse().find((item) => path.resolve(item.outputPath).toLowerCase() === requestedPath)
        ?? [...manifest].reverse().find((item) => path.resolve(item.sourcePath).toLowerCase() === requestedPath);
      const sourcePath = workspace?.sourcePath ?? modPath;
      const files = decodePackLocs(sourcePath).map((file) => ({ path: file.path, entries: file.entries }));
      const translatedFiles = workspace?.files ?? (workspace ? decodePackLocs(workspace.outputPath).map((file) => ({ path: file.path, entries: file.entries })) : []);
      return { ok: true, sourcePath, outputPath: workspace?.outputPath, sourceLanguage: workspace?.sourceLanguage, targetLanguage: workspace?.targetLanguage, files, translatedFiles, consistencyExclusions: workspace?.consistencyExclusions };
    }
    catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
  });
  ipcMain.handle("translate-mod-entry", async (_e, input: { modPath: string; locPath: string; key: string; rowIndex?: number; sourceLanguage: string; targetLanguage: string; draft?: string }) => {
    try {
      const settings = readTranslationSettings();
      const apiKey = settings.encryptedKey ? decryptTranslationKey(settings.encryptedKey) : "";
      const modLoc = decodePackLocs(input.modPath).find((file) => file.path === input.locPath);
      if (!modLoc) throw new Error("Selected localization file was not found in the mod pack");
      const entry = input.rowIndex === undefined ? modLoc.entries.find((candidate) => candidate.key === input.key) : modLoc.entries[input.rowIndex];
      if (!entry || entry.key !== input.key) throw new Error("Selected localization key was not found");
      const localeId = settings.indexedLocale;
      const index = localeId ? readTranslationIndex(localeId) : [];
      const indexedLanguage = (localeId ?? "").toLowerCase().split(/[_-]/)[0];
      const sourceLanguage = input.sourceLanguage.trim().toLowerCase();
      const sourceCode = ({ english: "en", french: "fr", german: "de", spanish: "es", italian: "it", polish: "pl", russian: "ru", korean: "ko", turkish: "tr", chinese: "zh" } as Record<string, string>)[sourceLanguage] ?? sourceLanguage;
      const sameLanguage = !!localeId && indexedLanguage === sourceCode;
      const references = findTranslationReferences(entry, index, { sourceAndIndexLanguageMatch: sameLanguage, locPath: input.locPath })
        .map((candidate) => ({ ...candidate, sourceKey: entry.key }));
      const translated = await translateLocEntries([entry], references, {
        provider: settings.provider, apiKey, baseUrl: settings.baseUrl, model: settings.model,
        prompt: settings.prompt, sourceLanguage: input.sourceLanguage, targetLanguage: input.targetLanguage, draft: input.draft,
      });
      if (!translated.translatedCount) throw new Error("The model did not return a translation for this entry");
      return { ok: true, entry: translated.entries[0], references: references.map(({ key, text }) => ({ key, text })) };
    } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
  });
  ipcMain.handle("save-translation-workspace", async (_e, input: Omit<TranslationWorkspace, "outputPath" | "files"> & { outputPath?: string; files: TranslationWorkspaceFile[] }) => {
    try {
      const dataFolder = mm?.folderPaths?.dataFolder ?? (mm?.folderPaths?.gamePath ? path.join(mm.folderPaths.gamePath, "data") : "");
      if (!dataFolder) throw new Error("Game data folder is unavailable");
      const sourcePath = path.resolve(input.sourcePath);
      const safeLanguage = input.targetLanguage.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 32) || "translation";
      const sourceId = createHash("sha1").update(sourcePath.toLowerCase()).digest("hex").slice(0, 8);
      const outputPath = input.outputPath ?? path.join(dataFolder, `${path.basename(sourcePath, path.extname(sourcePath))}_${safeLanguage}_${sourceId}_translation.pack`);
      const sourceFiles = decodePackLocs(sourcePath);
      const editedByPath = new Map(input.files.map((file) => [file.path.replace(/\\/g, "/"), file.entries]));
      const outputFiles = sourceFiles.map((file) => {
        const editedEntries = editedByPath.get(file.path);
        if (!editedEntries) return { name: file.path, data: encodeLoc(file.entries) };
        const editedByKey = new Map(editedEntries.map((entry) => [entry.key, entry]));
        return { name: file.path, data: encodeLoc(file.entries.map((entry, index) => {
          const editedText = editedEntries[index]?.key === entry.key ? editedEntries[index].text : editedByKey.get(entry.key)?.text;
          return { ...entry, text: editedText?.trim() ? editedText : entry.text };
        })) };
      });
      const isNewOutput = !fs.existsSync(outputPath);
      writePfh5Pack(outputPath, outputFiles);
      const workspaces = readTranslationWorkspaces().filter((item) => path.resolve(item.outputPath).toLowerCase() !== path.resolve(outputPath).toLowerCase());
      workspaces.push({ sourcePath, outputPath, sourceLanguage: input.sourceLanguage, targetLanguage: input.targetLanguage, files: input.files, consistencyExclusions: input.consistencyExclusions });
      fs.writeFileSync(translationWorkspaceManifestPath(), JSON.stringify(workspaces, null, 2), "utf8");
      if (isNewOutput) {
        await mm.scanMods({ deferNetwork: true, preserveProfileState: true });
        notifyModsUpdated();
      }
      return { ok: true, outputPath };
    } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
  });

  ipcMain.handle("get-steam-status", async () => {
    const appId = getCurrentSteamAppId();
    return getSteamClientStatus(appId);
  });

  // ── 配置 ─────────────────────────────────────────────────────────────────
  ipcMain.handle("get-config", async () => {
    await ensureInit();
    const ui = loadUiState();
    return {
      currentGame: mm.config.currentGame,
      games: BUILTIN_GAMES.map(toGameInfo),
      presets: mm.getPresets(),
      currentPresetName: mm.getActivePresetName(),
      folderPaths: mm.folderPaths,
      profileFilterModes: ui.profileFilterModes ?? {},
      modFilterMode: ui.modFilterMode ?? "all",
      subscribedWorkshopIds: mm.subscribedWorkshopIds,
      dataDir,
      preferences: {
        isClosedOnPlay: mm.config.preferences.isClosedOnPlay,
      },
    };
  });

  ipcMain.handle("get-preferences", async () => {
    await ensureInit();
    return {
      isClosedOnPlay: mm.config.preferences.isClosedOnPlay,
      isSkipIntroMoviesEnabled: mm.config.preferences.isSkipIntroMoviesEnabled ?? false,
      isCrashDiagnosticsEnabled: mm.config.preferences.isCrashDiagnosticsEnabled ?? false,
    };
  });

  ipcMain.handle("get-crash-diagnostics", async () => {
    await ensureInit();
    const game = mm.currentGame;
    const running = game ? isGameProcessRunning(game.processName) : false;
    let record = game ? getLaunchRecord(loadCrashDiagnosticsState(dataDir), game.id) : undefined;
    let diagnosis = record ? diagnoseLaunch(record, running) : null;
    if (game && record && diagnosis && !running && !record.evidenceSealed
      && (diagnosis.crashed || diagnosis.status !== "not_started")) {
      persistCrashState((next) => {
        const current = getLaunchRecord(next, game.id);
        if (current && !current.evidenceSealed) sealCrashLaunch(current);
      });
      record = getLaunchRecord(loadCrashDiagnosticsState(dataDir), game.id);
      diagnosis = record ? diagnoseLaunch(record, false) : null;
    }
    return {
      enabled: prefsCrashDiagnosticsEnabled(),
      folder: crashDiagnosticsRoot(dataDir),
      reportsFolder: path.join(crashDiagnosticsRoot(dataDir), "reports"),
      record: record ? {
        gameId: record.gameId,
        startedAt: record.startedAt,
        endedAt: record.endedAt,
        modCount: record.mods.length,
        evidenceSealed: !!record.evidenceSealed,
      } : null,
      diagnosis,
    };
  });

  ipcMain.handle("open-crash-diagnostics-folder", async () => {
    await ensureInit();
    ensureDirCrashDiagnostics();
    const folder = crashDiagnosticsRoot(dataDir);
    const err = await shell.openPath(folder);
    return { ok: !err, error: err || undefined, folder };
  });

  ipcMain.handle("set-preferences", async (_e, patch: {
    isClosedOnPlay?: boolean;
    isSkipIntroMoviesEnabled?: boolean;
    isCrashDiagnosticsEnabled?: boolean;
  }) => {
    await ensureInit();
    if (typeof patch.isClosedOnPlay === "boolean") {
      mm.config.preferences.isClosedOnPlay = patch.isClosedOnPlay;
    }
    if (typeof patch.isSkipIntroMoviesEnabled === "boolean") {
      mm.config.preferences.isSkipIntroMoviesEnabled = patch.isSkipIntroMoviesEnabled;
    }
    if (typeof patch.isCrashDiagnosticsEnabled === "boolean") {
      mm.config.preferences.isCrashDiagnosticsEnabled = patch.isCrashDiagnosticsEnabled;
      if (patch.isCrashDiagnosticsEnabled) ensureDirCrashDiagnostics();
      else stopCrashWatch();
    }
    mm.saveConfig();
    await mm.flush();
    return {
      ok: true,
      preferences: {
        isClosedOnPlay: mm.config.preferences.isClosedOnPlay,
        isSkipIntroMoviesEnabled: mm.config.preferences.isSkipIntroMoviesEnabled ?? false,
        isCrashDiagnosticsEnabled: mm.config.preferences.isCrashDiagnosticsEnabled ?? false,
      },
    };
  });

  // ── UI 状态 ──────────────────────────────────────────────────────────────
  ipcMain.handle("save-ui-state", (_e, state: any) => { saveUiState(state); return { ok: true }; });
  
  // ── 未保存更改状态 ──────────────────────────────────────────────────────
  ipcMain.handle("set-unsaved-changes", (_e, hasChanges: boolean) => { 
    hasUnsavedChanges = hasChanges; 
    return { ok: true }; 
  });
  ipcMain.handle("has-unsaved-changes", () => hasUnsavedChanges);

  // 自绘标题栏的窗口控制，关闭仍经过原有的未保存确认流程。
  ipcMain.on("window-control", (event, action: "minimize" | "maximize" | "close") => {
    const win = mainWindow;
    if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
    if (action === "minimize") win.minimize();
    if (action === "maximize") {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    }
    if (action === "close") win.close();
  });

  // 渲染进程返回关闭确认决定（save / discard / cancel）
  ipcMain.on("close-decision", (_e, choice: "save" | "discard" | "cancel") => {
    if (pendingCloseDecision) {
      pendingCloseDecision(choice);
      pendingCloseDecision = null;
    }
  });

  // ── Mod 操作 ─────────────────────────────────────────────────────────────
  ipcMain.handle("get-mods", async () => { await ensureInit(); return mm.getMods(); });
  ipcMain.handle("scan-mods", async () => {
    await ensureInit();
    await mm.scanMods({ deferNetwork: true, skipSteamSubscriptionFetch: pendingDownloadLocked.size > 0, preserveProfileState: true });
    return { mods: mm.getMods(), subscribedWorkshopIds: mm.subscribedWorkshopIds };
  });
  ipcMain.handle("pick-local-packs", async () => {
    await ensureInit();
    if (!mm.folderPaths.gamePath) {
      return { ok: false, error: "NO_GAME_PATH" };
    }
    const selected = dialog.showOpenDialogSync({
      title: "Import local mods",
      filters: [{ name: "Pack files", extensions: ["pack"] }],
      properties: ["openFile", "multiSelections"],
    });
    if (!selected?.length) return { ok: false, cancelled: true };
    return { ok: true, paths: selected };
  });
  ipcMain.handle("import-local-packs", async (_e, sourcePaths: unknown) => {
    await ensureInit();
    if (!mm.folderPaths.gamePath) {
      return { ok: false, error: "NO_GAME_PATH" };
    }
    const paths = Array.isArray(sourcePaths)
      ? sourcePaths.filter((p): p is string => typeof p === "string" && p.length > 0)
      : [];
    if (paths.length === 0) return { ok: false, error: "NO_FILES" };
    try {
      const importResult = mm.importLocalPacks(paths);
      await mm.scanMods({
        deferNetwork: true,
        skipSteamSubscriptionFetch: pendingDownloadLocked.size > 0,
        // Importing must not discard unsaved enable/order edits from the current profile.
        preserveProfileState: true,
      });
      return { ok: true, ...importResult, mods: mm.getMods() };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle("delete-local-mod", async (_e, modName: string) => {
    await ensureInit();
    const result = mm.deleteLocalMod(modName);
    if (!result.ok) return result;
    await mm.scanMods({ deferNetwork: true, skipSteamSubscriptionFetch: pendingDownloadLocked.size > 0 });
    return { ...result, mods: mm.getMods() };
  });
  ipcMain.handle("toggle-mod", async (_e, n: string) => {
    await ensureInit();
    const mod = mm.getMods().find(m => m.name === n);
    const enabling = mod && !mod.isEnabled;
    mm.toggleMod(n);
    if (enabling) runModPrerequisitesCheck(n);
    return mm.getMods();
  });
  ipcMain.handle("enable-mod", async (_e, n: string) => {
    await ensureInit();
    mm.enableMod(n);
    runModPrerequisitesCheck(n);
    return mm.getMods();
  });
  ipcMain.handle("disable-mod", async (_e, n: string) => {
    await ensureInit();
    mm.disableMod(n);
    return mm.getMods();
  });
  ipcMain.handle("enable-all", async () => {
    await ensureInit();
    const skipped = mm.enableAll();
    return { mods: mm.getMods(), skipped };
  });
  ipcMain.handle("disable-all", async () => {
    await ensureInit();
    mm.disableAll();
    return mm.getMods();
  });
  ipcMain.handle("refresh-subscription-times", async () => {
    await ensureInit();
    const now = Date.now();
    const missing = mm.getMods().some((mod) => (
      !mod.isInData && !!resolveModWorkshopId(mod) && !mod.subbedTime
    ));
    const ttl = missing ? 2 * 60_000 : 10 * 60_000;
    if (now - subscriptionTimesFetchedAt < ttl) {
      return { ok: true, skipped: true, mods: mm.getMods() };
    }
    const appId = getCurrentSteamAppId();
    if (!appId) return { ok: false, error: "STEAM_UNAVAILABLE", mods: mm.getMods() };
    try {
      const times = await fetchWorkshopSubscriptionTimesViaSteam(appId);
      const cache = new WorkshopCache(dataDir).load();
      cache.setSubscribedAt(Object.entries(times));
      cache.save();
      for (const mod of mm.getMods()) {
        if (mod.isInData) continue;
        const id = resolveModWorkshopId(mod);
        const subscribedAt = id ? times[id] : undefined;
        if (subscribedAt) mod.subbedTime = subscribedAt;
      }
      subscriptionTimesFetchedAt = Date.now();
      notifyModsUpdated();
      return { ok: true, mods: mm.getMods() };
    } catch (e) {
      appLog(`[steam] subscription times failed: ${e instanceof Error ? e.message : String(e)}`);
      return { ok: false, error: "STEAM_UNAVAILABLE", mods: mm.getMods() };
    }
  });
  ipcMain.handle("auto-sort-mods", async () => {
    await ensureInit();
    const summary = await mm.autoSortEnabledMods();
    return { ok: true, mods: mm.getMods(), summary };
  });
  ipcMain.handle("apply-drag-order", async (_e, names: string[]) => {
    await ensureInit();
    const mods = mm.getMods();
    const map = new Map(mods.map(m => [m.name, m]));
    const orderedSet = new Set(names);
    // names 是前端 profile 显示顺序（从上到下）。
    // loadOrder 升序：列表顶部 = loadOrder 0 = 先加载 = 优先级最低；
    // 列表底部 = 最高 loadOrder = 后加载 = 覆盖上方。
    names.forEach((name, i) => {
      const m = map.get(name);
      if (m) m.loadOrder = i;
    });
    if (names.length < mods.length) {
      let nextOrder = names.length;
      for (const m of mods) {
        if (!orderedSet.has(m.name)) {
          m.loadOrder = nextOrder++;
        }
      }
    }
    mm.mods = sortByLoadOrder(mm.mods);
    return mm.getMods();
  });

  // ── 工坊更新 ─────────────────────────────────────────────────────────────
  ipcMain.handle("check-mod-updates", async (_e, force?: boolean) => {
    await ensureInit();
    const result = await mm.checkModUpdates(force === true);
    return result;
  });
  ipcMain.handle("force-update-mod", async (_e, modName: string) => {
    await ensureInit();
    const mod = mm.getMods().find(m => m.name === modName);
    const validation = await mm.forceUpdateMod(modName);
    if (!validation.ok || !mod) {
      return { ...validation, mods: mm.getMods(), outdatedCount: countOutdatedMods(mm.getMods()) };
    }

    const steamResult = await forceWorkshopUpdateViaSteam(mod);
    notifyModsUpdated();
    return {
      ok: steamResult.ok,
      error: steamResult.error,
      errorCode: steamResult.errorCode,
      downloadTriggered: steamResult.downloadTriggered,
      mods: mm.getMods(),
      outdatedCount: countOutdatedMods(mm.getMods()),
    };
  });
  ipcMain.handle("get-cached-workshop-titles", () => {
    const cache = getLocalizedTitleCache();
    return { zh: cache.cachedTitles("zh"), en: cache.cachedTitles("en") };
  });
  ipcMain.handle("fetch-workshop-localized-titles", async (_e, gameId: unknown, locale: unknown, ids: unknown) => {
    await ensureInit();
    const appId = getCurrentSteamAppId();
    if (gameId !== mm.config.currentGame || !appId || (locale !== "zh" && locale !== "en") || !Array.isArray(ids)) return {};
    try {
      return await getLocalizedTitleCache().lookup(locale, ids.filter((id): id is string => typeof id === "string"),
        (missing) => fetchWorkshopTitlesViaSteam(appId, locale, missing));
    } catch {
      // Steam can be offline. Keep the existing names and let the renderer retry later.
      return null;
    }
  });
  ipcMain.handle("unsubscribe-workshop-mod", async (_e, workshopId: string) => {
    await ensureInit();
    const payload = () => ({
      mods: mm.getMods(),
      subscribedWorkshopIds: mm.subscribedWorkshopIds,
    });
    if (!/^\d{5,15}$/.test(workshopId)) {
      return { ok: false, error: "INVALID", errorCode: "INVALID", ...payload() };
    }
    const appId = getCurrentSteamAppId();
    if (!appId) {
      return { ok: false, error: "Steam unavailable", errorCode: "STEAM_UNAVAILABLE", ...payload() };
    }
    try {
      const results = await unsubscribeWorkshopItemsViaSteam(appId, [workshopId]);
      const result = results.get(workshopId);
      if (!result?.ok) {
        return {
          ok: false,
          error: result?.error ?? "STEAM_UNSUBSCRIBE_FAILED",
          errorCode: "STEAM_UNSUBSCRIBE_FAILED",
          ...payload(),
        };
      }
      rememberUnsubscribed([workshopId]);
      unlockPendingDownload(workshopId);
      mm.subscribedWorkshopIds = mm.subscribedWorkshopIds.filter(id => id !== workshopId);
      const removed = stripSessionUnsubscribedMods();
      appLog(`Unsubscribed from workshop item ${workshopId}; removed ${removed} list row(s)`);
      notifyModsUpdated();
      void syncWorkshopSubscriptions().catch(e => appLog(`Workshop subscription sync failed: ${e}`));
      return { ok: true, ...payload() };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      appLog(`Unsubscribe failed for ${workshopId}: ${message}`);
      return {
        ok: false,
        error: message,
        errorCode: isSteamIpcUnavailableError(e) || isSteamIpcErrorMessage(message)
          ? "STEAM_UNAVAILABLE"
          : "STEAM_UNSUBSCRIBE_FAILED",
        ...payload(),
      };
    }
  });
  ipcMain.handle("trigger-workshop-download", async (_e, workshopId: string) => {
    await ensureInit();
    const appId = getCurrentSteamAppId();
    if (!appId || !/^\d{5,15}$/.test(workshopId)) {
      return { ok: false, error: "INVALID", errorCode: "INVALID", mods: mm.getMods(), subscribedWorkshopIds: mm.subscribedWorkshopIds };
    }
    const payload = () => ({ mods: mm.getMods(), subscribedWorkshopIds: mm.subscribedWorkshopIds });
    try {
      if (pendingDownloadLocked.has(workshopId)) {
        mm.mods = await applyPendingDownloadStatus(mm.getMods());
        startPendingDownloadPoll();
        notifyModsUpdated();
        return { ok: true, inProgress: true, ...payload() };
      }
      unlockPendingDownload(workshopId);
      lockPendingDownload(workshopId);
      const results = await triggerWorkshopDownloadsViaSteam(appId, [workshopId]);
      const trigger = results.get(workshopId);
      if (trigger && !workshopDownloadQueued(trigger)) {
        unlockPendingDownload(workshopId);
        await mm.scanMods(scanWhileDownloadingOpts);
        return {
          ok: false,
          error: "STEAM_DOWNLOAD_FAILED",
          errorCode: "STEAM_DOWNLOAD_FAILED",
          ...payload(),
        };
      }
      await mm.scanMods(scanWhileDownloadingOpts);
      mm.mods = await applyPendingDownloadStatus(mm.getMods());
      startPendingDownloadPoll();
      notifyModsUpdated();
      return { ok: true, ...payload() };
    } catch (e: any) {
      unlockPendingDownload(workshopId);
      const message = e?.message ?? String(e);
      const errorCode = isSteamIpcUnavailableError(e) || isSteamIpcErrorMessage(message)
        ? "STEAM_UNAVAILABLE"
        : "STEAM_DOWNLOAD_FAILED";
      return { ok: false, error: message, errorCode, ...payload() };
    }
  });
  ipcMain.handle("force-update-all-outdated", async () => {
    await ensureInit();
    const outdated = mm.getMods().filter(m => isModOutdated(m));
    const failed: string[] = [];
    let updated = 0;

    for (const mod of outdated) {
      const validation = await mm.forceUpdateMod(mod.name);
      if (!validation.ok) {
        failed.push(mod.name);
        continue;
      }
      const steamResult = await forceWorkshopUpdateViaSteam(mod);
      if (steamResult.ok) updated++;
      else failed.push(mod.name);
    }

    notifyModsUpdated();
    return { updated, failed, mods: mm.getMods(), outdatedCount: countOutdatedMods(mm.getMods()) };
  });

  // ── 覆盖/冲突分析 ───────────────────────────────────────────────────────────
  // Pack 内部文件索引缓存（path → index + mtimeMs + size）。
  // pack 文件除非被更新否则不会变，按 mtime+size 失效。
  const packIndexCache = new Map<string, { index: any; mtimeMs: number; size: number }>();
  async function getCachedPackIndex(packPath: string): Promise<any | null> {
    try {
      const stat = fs.statSync(packPath);
      const cached = packIndexCache.get(packPath);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        return cached.index;
      }
      const index = await readPackIndex(packPath);
      packIndexCache.set(packPath, { index, mtimeMs: stat.mtimeMs, size: stat.size });
      return index;
    } catch {
      return null;
    }
  }

  // 读取所有启用 mod 的 pack 内部文件索引，按加载顺序检测文件覆盖关系。
  // 每次勾选/取消都会触发，因此使用缓存让重复调用几乎是零成本。
  ipcMain.handle("analyze-overwrites", async (_e, opts?: { statsOnly?: boolean }) => {
    await ensureInit();
    const statsOnly = opts?.statsOnly === true;
    const enabledMods = mm.getEnabledMods();
    if (enabledMods.length === 0) {
      return { conflicts: [], modStats: {}, modsWithConflicts: 0, totalConflicts: 0 };
    }

    const modPathByName = new Map<string, string>();
    const indices = new Map<string, any>();
    await Promise.all(enabledMods.map(async (mod) => {
      modPathByName.set(mod.name, mod.path);
      const idx = await getCachedPackIndex(mod.path);
      if (idx) indices.set(mod.path, idx);
    }));

    const analysis = detectOverwrites(
      enabledMods.map((m, i) => ({
        name: m.name,
        loadOrder: m.loadOrder ?? i,
      })),
      indices,
      { modPathByName, includeConflicts: !statsOnly },
    );

    const modStatsObj: Record<string, any> = {};
    for (const [k, v] of analysis.modStats) modStatsObj[k] = v;

    return {
      conflicts: statsOnly ? [] : analysis.conflicts,
      modStats: modStatsObj,
      modsWithConflicts: analysis.modsWithConflicts,
      totalConflicts: analysis.totalConflicts,
    };
  });

  // ── 保存 mod 状态（显式保存）────────────────────────────────────────────
  ipcMain.handle("save-mod-state", async (_e, mods: Mod[]) => {
    await ensureInit();
    syncModsFromRenderer(mods);
    mm.saveCurrentPreset();
    await mm.flush();
    return { ok: true };
  });

  // ── 保存预设（显式保存）─────────────────────────────────────────────────
  ipcMain.handle("save-presets", async (_e, presets: Preset[]) => {
    await ensureInit();
    // Update core's presets
    const currentGame = mm.config.currentGame;
    mm.config.gamePresets[currentGame] = presets;
    mm.saveConfig();
    await mm.flush();
    return { ok: true };
  });

  // ── 预设操作（使用 core 库的方法）──────────────────────────────────────
  ipcMain.handle("get-presets", async () => {
    await ensureInit();
    return mm.getPresets();
  });
  ipcMain.handle("create-preset", async (_e, n: string, copyFromCurrent?: boolean) => {
    await ensureInit();
    try {
      mm.createPreset(n, copyFromCurrent !== false);
      return mm.getPresets();
    } catch (e: any) {
      return { error: e.message };
    }
  });
  ipcMain.handle("apply-preset", async (_e, n: string) => {
    await ensureInit();
    try {
      mm.applyPreset(n);
      // Drop the previous profile's unit session so the encyclopedia cannot keep serving old packs.
      unitPreview.release(ENCYCLOPEDIA_SCOPE);
      return mm.getMods();
    } catch (e: any) {
      return { error: e.message };
    }
  });
  ipcMain.handle("set-active-preset-name", async (_e, n: string | null) => {
    await ensureInit();
    mm.setActivePresetName(n);
    return { ok: true };
  });
  ipcMain.handle("delete-preset", async (_e, n: string) => {
    await ensureInit();
    try {
      mm.deletePreset(n);
      return {
        presets: mm.getPresets(),
        mods: mm.getMods(),
        activePresetName: mm.getActivePresetName(),
      };
    } catch (e: any) {
      return { error: e.message };
    }
  });
  ipcMain.handle("rename-preset", async (_e, oldName: string, newName: string) => {
    await ensureInit();
    try {
      mm.renamePreset(oldName, newName);
      return { presets: mm.getPresets(), activePresetName: mm.getActivePresetName() };
    } catch (e: any) {
      return { error: e.message };
    }
  });
  ipcMain.handle("export-profile-order", async (_e, profileName: string, mods?: Mod[]) => {
    await ensureInit();
    if (mods?.length) syncModsFromRenderer(mods);
    return writeProfileOrderExport(profileName ?? mm.getActivePresetName());
  });
  ipcMain.handle("import-profile-order", async (_e, mods?: Mod[]) => {
    await ensureInit();
    if (mods?.length) syncModsFromRenderer(mods);
    return readProfileOrderImport();
  });

  // ── 切换游戏 ─────────────────────────────────────────────────────────────
  ipcMain.handle("set-game", async (_e, g: string) => {
    await ensureInit();
    try {
      pendingDownloadLocked.clear();
      pendingDownloadLockedAt.clear();
      await mm.setGame(g as SupportedGame);
      void runDeferredWorkshopEnrichment();
      return {
        mods: mm.getMods(),
        presets: mm.getPresets(),
        folderPaths: mm.folderPaths,
        game: mm.currentGame ? toGameInfo(mm.currentGame) : { id: g, name: g, tested: g === "wh3" },
        subscribedWorkshopIds: mm.subscribedWorkshopIds,
      };
    } catch (e: any) {
      const errorMsg = e.message.includes("Unknown game") 
        ? `Game '${g}' is not supported` 
        : `Failed to switch game: ${e.message}`;
      return { error: errorMsg };
    }
  });

  // ── 数据目录 ─────────────────────────────────────────────────────────────
  ipcMain.handle("get-data-dir", () => dataDir);
  ipcMain.handle("select-data-dir", async () => {
    const result = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"], defaultPath: dataDir });
    if (result.canceled || !result.filePaths[0]) return null;
    return result.filePaths[0];
  });
  ipcMain.handle("set-data-dir", async (_e, newDir: string) => {
    await ensureInit();
    ensureDataDir(newDir);
    const settings = loadSettings();
    settings.dataDir = newDir;
    saveSettings(settings);
    dataDir = newDir;
    appLog = createAppLogger(path.join(dataDir, APP_LOG_FILE));
    await mm.setConfigDir(newDir);
    void runDeferredWorkshopEnrichment();
    return { ok: true, ...buildBootstrapPayload() };
  });

  // ── 启动游戏 ─────────────────────────────────────────────────────────────
  // ── 应用更新（GitHub Releases + electron-updater）────────────────────────
  ipcMain.handle("get-app-update-state", () => getAppUpdateState());
  ipcMain.handle("check-app-update", async () => checkForAppUpdate(true));
  ipcMain.handle("download-app-update", async () => downloadAppUpdate());
  ipcMain.handle("install-app-update", () => installAppUpdate());
  ipcMain.handle("open-app-release-page", async () => openAppReleasePage());

  // ── 外部链接 / 文件夹 ──
  // 用系统默认浏览器打开 URL（工坊页面等），避免在 Electron 内部打开
  ipcMain.handle("open-url", async (_e, url: string) => {
    try {
      await shell.openExternal(url);
      return { ok: true };
    } catch (e: any) {
      console.error("Failed to open URL:", e.message);
      return { ok: false, error: e.message };
    }
  });

  // 在系统文件资源管理器中打开文件夹（并选中指定文件）
  // Mod unit preview (WH3): decode units from the mod pack; art is fetched lazily.
  ipcMain.handle("get-mod-units", async (_e, modName: string, language: string) => {
    await ensureInit();
    return unitPreview.load(modName, language);
  });
  ipcMain.handle("get-unit-encyclopedia", async (_e, language: string, force?: boolean) => {
    await ensureInit();
    return unitPreview.encyclopedia(language, !!force);
  });
  ipcMain.handle("get-encyclopedia-unit", async (_e, key: string) => {
    await ensureInit();
    return unitPreview.encyclopediaUnit(String(key ?? ""));
  });
  ipcMain.handle("get-unit-image", (_e, scope: string, imagePath: string) => unitPreview.image(scope, imagePath));
  ipcMain.handle("release-mod-units", (_e, modName: string) => {
    unitPreview.release(modScope(modName));
    return { ok: true };
  });

  // 传入文件路径时，会用 showItemInFolder 选中该文件；传入文件夹时用 openPath 打开
  ipcMain.handle("open-folder", async (_e, targetPath: string) => {
    try {
      if (!targetPath) return { ok: false, error: "Empty path" };
      // 判断目标是文件还是目录
      let stat;
      try { stat = fs.statSync(targetPath); } catch { return { ok: false, error: "Path not found" }; }
      if (stat.isFile()) {
        // 选中文件（在资源管理器中高亮）
        shell.showItemInFolder(targetPath);
        return { ok: true };
      }
      // 目录：直接打开
      const err = await shell.openPath(targetPath);
      return { ok: !err, error: err || undefined };
    } catch (e: any) {
      console.error("Failed to open folder:", e.message);
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle("launch-game", async (_e, mods?: Mod[]) => {
    await ensureInit();
    if (gameLaunchInProgress) {
      return { error: "Launch already in progress", errorCode: "LAUNCH_IN_PROGRESS" };
    }

    const game = mm.currentGame;
    if (!game) return { error: "No game selected" };

    // Crash leftovers can linger in the process table with tiny working sets and
    // block relaunch; clear those before the live-process check.
    clearStaleGameProcesses(game.processName);

    if (isGameProcessRunning(game.processName)) {
      return { error: "Game is already running", errorCode: "GAME_ALREADY_RUNNING" };
    }

    gameLaunchInProgress = true;
    try {
      // 使用当前会话中的 mod 状态（含未保存修改），不再重新 applyPreset
      if (mods?.length) syncModsFromRenderer(mods);

      const gamePath = mm.folderPaths?.gamePath;
      const dataFolder = mm.folderPaths?.dataFolder;
      if (!gamePath) return { error: "Game path not found" };
      if (!dataFolder) return { error: "Data folder not found" };

      const enabledMods = mm.getEnabledMods();

      const builtin = prepareBuiltinFeaturesForLaunch({
        gameId: game.id,
        supportedOptions: game.supportedOptions,
        packHeader: game.packHeader,
        introMoviePaths: game.introMovies,
        supportsCompression: game.supportsCompression,
        appDataFolderName: game.appDataFolderName,
        dataDir,
        dataFolder,
        contentFolder: mm.folderPaths?.contentFolder,
        resourcesRoot: getBuiltinFeaturesResourcesRoot(),
        preferences: mm.config.preferences,
        enabledModNames: enabledMods.map((mod) => mod.name),
      });
      for (const warning of builtin.warnings) {
        console.warn(`[launcher] ${warning}`);
      }
      if (builtin.headPacks.length > 0 || builtin.externalPacks.length > 0) {
        console.log(
          `[launcher] Built-in features: head=${builtin.headPacks.map((p) => p.packName).join(", ") || "—"}`
          + ` external=${builtin.externalPacks.map((p) => p.packName).join(", ") || "—"}`,
        );
      }

      // ── 1. 生成 used_mods.txt 内容 ──
      const isLinux = process.platform === "linux";
      const { text: usedModsText, modsToCopyToData } = generateUsedModsContent(
        enabledMods,
        dataFolder,
        {
          isLinux,
          headPacks: builtin.headPacks,
          externalPacks: builtin.externalPacks,
        },
      );

      // ── 2. 复制 data/modding/ 的 mod 到 data/ 目录 ──
      const copyFailures: string[] = [];
      for (const mod of modsToCopyToData) {
        try {
          const destPath = path.join(dataFolder, mod.name);
          fs.copyFileSync(mod.path, destPath);
        } catch (e: any) {
          copyFailures.push(mod.name);
          console.error(`[launcher] Failed to copy ${mod.name} to data:`, e.message);
        }
      }

      // ── 3. 写入 used_mods.txt 到游戏根目录（不是 data 目录！）──
      const usedModsPath = path.join(gamePath, "used_mods.txt");
      const encoding = game.id === "shogun2" ? "utf16le" : "utf8";
      let modListFileName = "used_mods.txt";
      try {
        fs.writeFileSync(usedModsPath, usedModsText, { encoding });
        console.log(`[launcher] Written ${enabledMods.length} mods to ${usedModsPath}`);
      } catch (e: any) {
        // 某些游戏/安装可能没有写权限到根目录，回退到 my_mods.txt
        console.error(`[launcher] Failed to write used_mods.txt:`, e.message);
        modListFileName = "my_mods.txt";
        try {
          fs.writeFileSync(path.join(gamePath, "my_mods.txt"), usedModsText, { encoding });
        } catch (e2: any) {
          return { error: `Failed to write mod list: ${e2.message}` };
        }
      }

      // ── 4. 同步到 CA 启动器的 moddata.dat（作为备选/兼容）──
      // 这样即使用户之后通过 Steam/CA 启动器启动，mod 状态也是一致的
      try {
        syncModsToLauncher(mm.getMods(), game.launcherGameId, {
          log: (msg) => console.log(`[launcher] ${msg}`),
        });
      } catch (e: any) {
        console.error(`[launcher] Failed to sync moddata.dat:`, e.message);
      }

      // ── 5. 为旧游戏创建 steam_appid.txt（Attila/Rome2/Shogun2 需要）──
      if (["attila", "rome2", "shogun2"].includes(game.id)) {
        const steamAppIdPath = path.join(gamePath, "steam_appid.txt");
        try {
          fs.writeFileSync(steamAppIdPath, game.steamId);
        } catch (e: any) {
          console.error(`[launcher] Failed to create steam_appid.txt:`, e.message);
        }
      }

      // ── 6. 启动游戏可执行文件，并传递 used_mods.txt 作为命令行参数 ──
      // 这是关键步骤！游戏 exe 接收到文件名参数后才会读取 mod 列表
      const gameExePath = path.join(gamePath, game.processName);
      if (!fs.existsSync(gameExePath)) {
        return { error: `Game executable not found: ${gameExePath}` };
      }

      clearStaleGameProcesses(game.processName);
      if (isGameProcessRunning(game.processName)) {
        return { error: "Game is already running", errorCode: "GAME_ALREADY_RUNNING" };
      }

      const crashPrepared = prepareCrashDiagnosticsBeforeLaunch(game.id, game.appDataFolderName);
      let launchedPid: number | undefined;

      if (isLinux) {
        const batData = `protontricks-launch --cwd-app --appid ${game.steamId} "${gameExePath}" ${modListFileName};`;
        await new Promise<void>((resolve, reject) => {
          exec(batData, (error) => {
            if (error) reject(error);
            else resolve();
          });
        });
      } else {
        await new Promise<void>((resolve, reject) => {
          const child = spawn(game.processName, [modListFileName], {
            cwd: gamePath,
            detached: true,
            stdio: "ignore",
            windowsHide: true,
          });
          child.once("error", reject);
          child.once("spawn", () => {
            launchedPid = child.pid;
            child.unref();
            resolve();
          });
        });
      }

      if (crashPrepared) {
        const processIds = new Set<number>();
        if (launchedPid) processIds.add(launchedPid);
        for (const proc of listWindowsGameProcesses(game.processName)) {
          if (isLiveGameProcess(proc)) processIds.add(proc.pid);
        }
        try {
          commitCrashDiagnosticsAfterLaunch({
            gameId: game.id,
            gamePath,
            processName: game.processName,
            processIds: [...processIds],
            prepared: crashPrepared,
          });
          appLog(
            `[crash-diagnostics] tracking launch game=${game.id} pids=${[...processIds].join(",") || "none"}`,
          );
        } catch (e) {
          appLog(`[crash-diagnostics] failed to record launch: ${e instanceof Error ? e.message : String(e)}`);
        }
      }

      console.log(`[launcher] Game launched with ${enabledMods.length} enabled mods`);
      const closeOnPlay = mm.config.preferences.isClosedOnPlay;
      if (closeOnPlay && mainWindow) {
        hasUnsavedChanges = false;
        setImmediate(() => mainWindow?.close());
      }
      return {
        success: true,
        modsCount: enabledMods.length,
        copyFailures,
        auxiliaryWarnings: builtin.warnings,
        closeOnPlay,
      };
    } catch (e: any) {
      return { error: `Failed to launch game: ${e.message}` };
    } finally {
      setTimeout(() => { gameLaunchInProgress = false; }, GAME_LAUNCH_COOLDOWN_MS);
    }
  });
}

// ─── 窗口 ────────────────────────────────────────────────────────────────────

function getBuiltinFeaturesResourcesRoot(): string {
  if (app.isPackaged) return process.resourcesPath;
  return resolveBuiltinFeaturesResourcesRoot([
    path.join(__dirname, "../resources"),
    path.join(app.getAppPath(), "resources"),
    path.join(process.cwd(), "resources"),
    path.join(process.cwd(), "desktop", "resources"),
  ]);
}

function getAppIconPath(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, "icon.png");
  return path.join(__dirname, "../build/icon.png");
}

function getPreloadPath(): string {
  const cjs = path.join(__dirname, "preload.cjs");
  if (fs.existsSync(cjs)) return cjs;
  return path.join(__dirname, "preload.js");
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100, height: 720, minWidth: 800, minHeight: 500,
    frame: false, titleBarStyle: "hidden", backgroundColor: "#111318",
    icon: getAppIconPath(),
    webPreferences: { 
      preload: getPreloadPath(), 
      contextIsolation: true, 
      nodeIntegration: false,
      webSecurity: false,  // 允许访问本地文件
    },
  });
  
  if (process.env.VITE_DEV_SERVER_URL) mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  else mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  
  // 处理窗口关闭事件——用应用内 Morandi 风格弹窗，而非 Windows 原生对话框
  mainWindow.on('close', async (e) => {
    if (!hasUnsavedChanges) return; // 没有未保存修改，直接关闭
    e.preventDefault();
    if (isConfirmingClose) return; // 已在弹窗中，避免重复
    isConfirmingClose = true;
    // 询问渲染进程，等待用户决定
    mainWindow!.webContents.send('confirm-close');
    const CLOSE_DECISION_TIMEOUT_MS = 60_000;
    const choice = await Promise.race([
      new Promise<"save" | "discard" | "cancel">((resolve) => {
        pendingCloseDecision = resolve;
      }),
      new Promise<"save" | "discard" | "cancel">((resolve) => {
        setTimeout(() => resolve("cancel"), CLOSE_DECISION_TIMEOUT_MS);
      }),
    ]);
    pendingCloseDecision = null;
    isConfirmingClose = false;

    if (choice === "save") {
      try {
        await mm.flush();
      } catch (err) {
        console.error('[core] Failed to flush config on close:', err);
      }
      hasUnsavedChanges = false;
      mainWindow!.close();
    } else if (choice === "discard") {
      // 不保存退出
      hasUnsavedChanges = false;
      mainWindow!.close();
    }
    // cancel: 保持打开
  });
}

// ─── 启动 ────────────────────────────────────────────────────────────────────

// 注册自定义协议来支持本地文件访问（用于显示 mod 封面图片）
protocol.registerSchemesAsPrivileged([
  {
    scheme: "local-file",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true,
    },
  },
]);

app.whenReady().then(async () => {
  // 注册协议处理器 - 处理本地文件访问
  protocol.handle("local-file", (request) => {
    // 移除协议前缀，处理 Windows 路径
    let filePath = request.url.replace("local-file://", "");
    // 解码 URL 编码的字符
    filePath = decodeURIComponent(filePath);
    // 确保路径格式正确（Windows 使用反斜杠）
    filePath = filePath.replace(/\//g, "\\");
    return net.fetch(`file:///${filePath}`);
  });
  
  const settings = loadSettings();
  dataDir = settings.dataDir ?? app.getPath("userData");
  ensureDataDir(dataDir);

  appLog = createAppLogger(path.join(dataDir, APP_LOG_FILE));
  appLog("Application starting...");

  setWorkshopRequiredIdsFetcher(async (ids, game) => {
    const appId = Number(game.steamId);
    if (!appId) return new Map();
    return fetchWorkshopDependenciesViaSteam(appId, ids);
  });

  setWorkshopSubscriptionsFetcher(async (game) => {
    const appId = Number(game.steamId);
    if (!appId) return [];
    return fetchSubscribedWorkshopIdsViaSteam(appId);
  });

  mm = new ModManager({ configDir: dataDir, log: msg => appLog(`[core] ${msg}`) });
  const scanMods = mm.scanMods.bind(mm);
  mm.scanMods = async (options) => {
    const mods = await scanMods(options);
    stripSessionUnsubscribedMods();
    return mm.mods.length === mods.length ? mods : mm.mods;
  };
  registerIpc();
  createWindow();

  setupAppUpdater({
    getMainWindow: () => mainWindow,
    log: (msg) => appLog(msg),
  });
  scheduleStartupUpdateCheck();

  initPromise = mm.init().then(() => {
    appLog("Mod manager initialized");
  }).catch(err => {
    appLog(`Init failed: ${err}`);
    throw err;
  });

  void initPromise.then(() => {
    startSubscriptionSync();
    return runDeferredWorkshopEnrichment();
  });
});

app.on("window-all-closed", () => {
  stopCrashWatch();
  stopSubscriptionSync();
  unitPreview.dispose();
  if (process.platform !== "darwin") app.quit();
});
