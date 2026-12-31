import type { UnitInfo, UnitMissile, UnitVanillaBaseline } from "@core/units/unit-catalogue";
import type { WorkshopTitleLocale, WorkshopTitles } from "@core/mod-manager/mod-display";
import type { TranslationCredentials, TranslationModelListResult, TranslationProvider } from "@core/translation/providers";
import type {
  EncyclopediaRace,
  EncyclopediaSkinArt,
  EncyclopediaStatScale,
  EncyclopediaStatTipId,
  EncyclopediaStatTooltips,
  EncyclopediaUnit,
  EncyclopediaUnitSummary,
} from "@core/units/encyclopedia";

export type {
  UnitInfo,
  UnitMissile,
  UnitVanillaBaseline,
  EncyclopediaRace,
  EncyclopediaSkinArt,
  EncyclopediaStatScale,
  EncyclopediaStatTipId,
  EncyclopediaStatTooltips,
  EncyclopediaUnit,
  EncyclopediaUnitSummary,
};

export type UnitDataErrorCode = "UNSUPPORTED_GAME" | "NO_GAME_PATH" | "MOD_NOT_FOUND" | "READ_FAILED";

export interface ModUnitsResult {
  ok: boolean;
  error?: string;
  errorCode?: UnitDataErrorCode;
  units: EncyclopediaUnit[];
  warnings: string[];
  /** Vanilla skin paths for the shared encyclopedia-style panel. */
  art?: Partial<Record<EncyclopediaSkinArt, string>>;
  scale?: EncyclopediaStatScale;
}

/** Roster payload from the main process: summaries + absolute bar scale. */
export interface EncyclopediaData {
  races: EncyclopediaRace[];
  units: EncyclopediaUnitSummary[];
  scale: EncyclopediaStatScale;
  tooltips: EncyclopediaStatTooltips;
  art: Partial<Record<EncyclopediaSkinArt, string>>;
  sources: string[];
  warnings: string[];
}

export interface EncyclopediaResult {
  ok: boolean;
  error?: string;
  errorCode?: UnitDataErrorCode;
  data?: EncyclopediaData;
  /** Changes on every rebuild, so cached art can be dropped. */
  generation?: number;
  modCount?: number;
}

/** PNG/JPEG bytes from a ui pack (main ↔ worker). Preload turns these into data URLs. */
export interface UnitImageBytes {
  mime: string;
  data: Uint8Array;
}

export interface Mod {
  name: string; humanName: string; path: string; workshopId: string;
  isEnabled: boolean; loadOrder?: number; author: string; imgPath: string;
  isInData: boolean; tags: string[]; dependencyPacks?: string[];
  modDirectory: string;
  isDeleted: boolean;
  isMovie: boolean;
  size?: number;
  subbedTime?: number;
  importedAt?: number;
  lastChangedLocal?: number;
  lastChanged?: number;
  isInModding?: boolean;
  isSymbolicLink?: boolean;
  reqModIdToName?: [string, string][];
  reqModIds?: string[];
  customTags?: string[];
  /** Subscribed but local .pack not present (re-downloading). */
  pendingDownload?: boolean;
  downloadBytesCurrent?: number;
  downloadBytesTotal?: number;
}

export interface Preset { name: string; mods: Mod[]; version?: number; }

export interface GameInfo {
  id: string;
  name: string;
  supportedOptions?: string[];
  /** True only for games this build has actually been tested against (currently WH3). */
  tested?: boolean;
}

export interface AppConfigResponse {
  currentGame: string; games: GameInfo[]; presets: Preset[];
  currentPresetName: string;
  folderPaths?: { gamePath?: string; contentFolder?: string; dataFolder?: string };
  subscribedWorkshopIds?: string[];
  dataDir?: string;
  preferences?: {
    isClosedOnPlay: boolean;
    isSkipIntroMoviesEnabled?: boolean;
    isCrashDiagnosticsEnabled?: boolean;
  };
}

export interface BootstrapResponse extends AppConfigResponse {
  mods: Mod[];
  profileFilterModes?: Record<string, string>;
  modFilterMode?: string;
}

export interface ModsUpdatedPayload {
  mods: Mod[];
  subscribedWorkshopIds: string[];
  outdatedCount: number;
}

export interface ApiResponse<T = any> {
  data?: T;
  error?: string;
}

export type AppUpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "not-available"
  | "downloading"
  | "ready"
  | "error";

export interface AppUpdateState {
  phase: AppUpdatePhase;
  currentVersion: string;
  availableVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  percent?: number;
  bytesPerSecond?: number;
  transferred?: number;
  total?: number;
  error?: string;
  portable: boolean;
  packaged: boolean;
}

export interface TranslationSettings {
  provider: TranslationProvider;
  apiKey?: string;
  baseUrl: string;
  model: string;
  prompt: string;
  hasApiKey?: boolean;
  keyUnavailable?: boolean;
  prompts?: Array<{ name: string; prompt: string }>;
  indexedLocale?: string;
  concurrency: number;
}

export interface TranslationLocaleOption {
  id: string;
  label: string;
  packCount: number;
  indexedCount?: number;
}

export interface TranslationLocFile {
  path: string;
  entries: Array<{ key: string; text: string; tooltip: boolean; languagePair?: string }>;
}

// ─── 覆盖/冲突分析 ──

export interface ConflictParticipant {
  modName: string;
  loadOrder: number;
  size: number;
}

export interface FileConflict {
  fileName: string;
  category: "db" | "script" | "ui" | "loc" | "other";
  participants: ConflictParticipant[];
  winner: string;
  losers: string[];
}

export interface ModRelation {
  modName: string;
  fileCount: number;
}

export interface ModConflictStats {
  wins: number;
  losses: number;
  total: number;
  overwrites: ModRelation[];
  overwrittenBy: ModRelation[];
}

export interface OverwriteAnalysis {
  conflicts: FileConflict[];
  modStats: Record<string, ModConflictStats>;
  modsWithConflicts: number;
  totalConflicts: number;
}

declare global {
  interface Window {
    api: {
      getMods: () => Promise<Mod[]>;
      bootstrap: () => Promise<BootstrapResponse>;
      scanMods: () => Promise<{ mods: Mod[]; subscribedWorkshopIds: string[] }>;
      pickLocalPacks: () => Promise<{
        ok: boolean;
        cancelled?: boolean;
        error?: string;
        paths?: string[];
      }>;
      importLocalPacks: (paths: string[]) => Promise<{
        ok: boolean;
        cancelled?: boolean;
        error?: string;
        imported?: string[];
        overwritten?: string[];
        skipped?: { path: string; reason: string }[];
        failed?: { path: string; error: string }[];
        mods?: Mod[];
      }>;
      deleteLocalMod: (modName: string) => Promise<{
        ok: boolean;
        error?: string;
        message?: string;
        mods?: Mod[];
      }>;
      toggleMod: (n: string) => Promise<Mod[] | ApiResponse>;
      enableMod: (n: string) => Promise<Mod[] | ApiResponse>;
      disableMod: (n: string) => Promise<Mod[] | ApiResponse>;
      enableAll: () => Promise<{ mods: Mod[]; skipped?: string[] } | Mod[]>;
      disableAll: () => Promise<Mod[] | ApiResponse>;
      reorderMod: (n: string, i: number) => Promise<Mod[] | ApiResponse>;
      applyDragOrder: (ns: string[]) => Promise<Mod[] | ApiResponse>;
      refreshSubscriptionTimes: () => Promise<{
        ok: boolean;
        skipped?: boolean;
        error?: string;
        mods: Mod[];
      }>;
      autoSortMods: () => Promise<{
        ok: boolean;
        mods: Mod[];
        summary: {
          count: number;
          moved: number;
          duplicateTables: number;
          dependencyLinks: number;
          classes: {
            content: number;
            vanillaDb: number;
            visual: number;
            localization: number;
          };
        };
      }>;
      getConfig: () => Promise<AppConfigResponse>;
      getSteamStatus: () => Promise<{
        installed: boolean;
        running: boolean;
        ipcAvailable: boolean;
        state: "not_installed" | "not_running" | "offline" | "online";
      }>;
      setGame: (g: string) => Promise<{ mods?: Mod[]; presets?: Preset[]; folderPaths?: AppConfigResponse["folderPaths"]; game?: GameInfo; error?: string; subscribedWorkshopIds?: string[] }>;
      getPresets: () => Promise<Preset[]>;
      createPreset: (n: string, copyFromCurrent?: boolean) => Promise<Preset[] | ApiResponse>;
      applyPreset: (n: string) => Promise<Mod[] | ApiResponse>;
      deletePreset: (n: string) => Promise<Preset[] | ApiResponse | {
        presets: Preset[];
        mods: Mod[];
        activePresetName: string;
        error?: string;
      }>;
      renamePreset: (oldName: string, newName: string) => Promise<{ presets: Preset[]; activePresetName: string } | ApiResponse>;
      setActivePresetName: (n: string | null) => Promise<{ ok: boolean }>;
      exportProfileOrder: (profileName: string, mods?: Mod[]) => Promise<{ ok: boolean; path?: string; error?: string }>;
      importProfileOrder: (mods?: Mod[]) => Promise<{
        ok: boolean;
        mods?: Mod[];
        applied?: number;
        skipped?: number;
        skippedNames?: string[];
        error?: string;
      }>;
      launchGame: (mods?: Mod[]) => Promise<{
        success?: boolean;
        error?: string;
        errorCode?: "GAME_ALREADY_RUNNING" | "LAUNCH_IN_PROGRESS" | string;
        modsCount?: number;
        copyFailures?: string[];
        closeOnPlay?: boolean;
      }>;
      getPreferences: () => Promise<{
        isClosedOnPlay: boolean;
        isSkipIntroMoviesEnabled: boolean;
        isCrashDiagnosticsEnabled: boolean;
      }>;
      setPreferences: (patch: {
        isClosedOnPlay?: boolean;
        isSkipIntroMoviesEnabled?: boolean;
        isCrashDiagnosticsEnabled?: boolean;
      }) => Promise<{
        ok: boolean;
        preferences: {
          isClosedOnPlay: boolean;
          isSkipIntroMoviesEnabled: boolean;
          isCrashDiagnosticsEnabled: boolean;
        };
      }>;
      getCrashDiagnostics: () => Promise<{
        enabled: boolean;
        folder: string;
        reportsFolder: string;
        record: {
          gameId: string;
          startedAt: number;
          endedAt?: number;
          modCount: number;
          evidenceSealed: boolean;
        } | null;
        diagnosis: {
          status: string;
          crashed: boolean;
          noCleanExit: boolean;
          expectedCount: number;
          loadedCount: number;
          pending: string[];
          dumps: Array<{
            name: string;
            exception?: { code: string; address: string; access?: string; target?: string };
            stack: string[];
          }>;
          shouldNotify: boolean;
          report: string;
        } | null;
      }>;
      openCrashDiagnosticsFolder: () => Promise<{ ok: boolean; error?: string; folder: string }>;
      saveUiState: (s: any) => Promise<{ ok: boolean }>;
      saveModState: (m: Mod[]) => Promise<{ ok: boolean }>;
      savePresets: (p: Preset[]) => Promise<{ ok: boolean }>;
      getDataDir: () => Promise<string>;
      selectDataDir: () => Promise<string | null>;
      setDataDir: (d: string) => Promise<{ ok: boolean; dataDir: string } & Partial<BootstrapResponse>>;
      setUnsavedChanges: (hasChanges: boolean) => Promise<{ ok: boolean }>;
      hasUnsavedChanges: () => Promise<boolean>;
      analyzeOverwrites: (opts?: { statsOnly?: boolean }) => Promise<OverwriteAnalysis>;
      getCachedWorkshopTitles: () => Promise<Record<WorkshopTitleLocale, WorkshopTitles>>;
      fetchWorkshopLocalizedTitles: (gameId: string, locale: WorkshopTitleLocale, workshopIds: string[]) => Promise<WorkshopTitles | null>;
      checkModUpdates: (force?: boolean) => Promise<{ mods: Mod[]; outdatedCount: number }>;
      forceUpdateMod: (modName: string) => Promise<{
        ok: boolean;
        error?: string;
        errorCode?: string;
        downloadTriggered?: boolean;
        mods: Mod[];
        outdatedCount: number;
      }>;
      triggerWorkshopDownload: (workshopId: string) => Promise<{
        ok: boolean;
        error?: string;
        errorCode?: string;
        inProgress?: boolean;
        mods: Mod[];
        subscribedWorkshopIds?: string[];
      }>;
      unsubscribeWorkshopMod: (workshopId: string) => Promise<{
        ok: boolean;
        error?: string;
        errorCode?: string;
        mods: Mod[];
        subscribedWorkshopIds?: string[];
      }>;
      forceUpdateAllOutdated: () => Promise<{ updated: number; failed: string[]; mods: Mod[]; outdatedCount: number }>;
      // External links / folders
      openUrl: (url: string) => Promise<{ ok: boolean; error?: string }>;
      openFolder: (targetPath: string) => Promise<{ ok: boolean; error?: string }>;
      getTranslationSettings: () => Promise<TranslationSettings>;
      listTranslationModels: (connection: TranslationCredentials) => Promise<TranslationModelListResult>;
      saveTranslationSettings: (settings: TranslationSettings) => Promise<
        { ok: true; hasApiKey: boolean; keyUnavailable?: boolean; baseUrl: string } | { ok: false; error?: string }
      >;
      getTranslationLocales: () => Promise<{ locales: TranslationLocaleOption[]; indexedLocale?: string; indexedCount?: number }>;
      refreshTranslationIndex: (localeId: string) => Promise<{ ok: boolean; error?: string; indexedCount?: number }>;
      getTranslatableMods: () => Promise<{ paths: string[]; unreadable: number }>;
      openTranslationWorkspace: (modPath: string) => Promise<{ ok: boolean; sourcePath?: string; outputPath?: string; sourceLanguage?: string; targetLanguage?: string; files?: TranslationLocFile[]; translatedFiles?: TranslationLocFile[]; consistencyExclusions?: string[]; error?: string }>;
      saveTranslationWorkspace: (input: { sourcePath: string; outputPath?: string; sourceLanguage: string; targetLanguage: string; files: TranslationLocFile[]; consistencyExclusions: string[] }) => Promise<{ ok: boolean; outputPath?: string; error?: string }>;
      translateModEntry: (input: { modPath: string; locPath: string; key: string; rowIndex?: number; sourceLanguage: string; targetLanguage: string; draft?: string }) => Promise<{ ok: boolean; error?: string; entry?: TranslationLocFile["entries"][number]; references?: Array<{ key: string; text: string }> }>;
      // Mod unit preview (Warhammer III)
      getModUnits: (modName: string, language: string) => Promise<ModUnitsResult>;
      getUnitEncyclopedia: (language: string, force?: boolean) => Promise<EncyclopediaResult>;
      getEncyclopediaUnit: (key: string) => Promise<EncyclopediaUnit | null>;
      /** `scope` is `mod:<name>` for the mod preview or `encyclopedia`. Returns a blob: or data: URL. */
      getUnitImage: (scope: string, imagePath: string) => Promise<string | null>;
      releaseModUnits: (modName: string) => Promise<{ ok: boolean }>;
      getAppUpdateState: () => Promise<AppUpdateState>;
      checkAppUpdate: () => Promise<AppUpdateState>;
      downloadAppUpdate: () => Promise<AppUpdateState>;
      installAppUpdate: () => Promise<{ ok: boolean; error?: string }>;
      openAppReleasePage: () => Promise<{ ok: boolean; error?: string }>;
      // 关闭确认
      onConfirmClose: (callback: () => void) => (() => void) | void;
      closeDecision: (choice: "save" | "discard" | "cancel") => void;
      onModsUpdated: (callback: (payload: ModsUpdatedPayload) => void) => (() => void) | void;
      onPrerequisitesCheckStarted?: (callback: (modName: string) => void) => (() => void) | void;
      onPrerequisitesCheckDone?: (callback: (modName: string) => void) => (() => void) | void;
      onAppUpdateStatus?: (callback: (payload: AppUpdateState) => void) => (() => void) | void;
      minimize?: () => void;
      maximize?: () => void;
      close?: () => void;
    };
  }
}
