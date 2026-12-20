import { Suspense, lazy, useEffect, useState } from "react";
import clsx from "clsx";
import { useStore } from "./store";
import { useI18nStore, useT } from "./i18n";
import TopBar from "./components/TopBar";
import Sidebar from "./components/Sidebar";
import ModList from "./components/ModList";
import NewPresetModal from "./components/NewPresetModal";
import SettingsPage from "./components/SettingsPage";
import FeaturesPage from "./components/FeaturesPage";
import CompatPanel from "./components/CompatPanel";
import ModDependencyModal from "./components/ModDependencyModal";
import ModUpdateModal from "./components/ModUpdateModal";
import ConfirmDialog from "./components/ConfirmDialog";
import AppUpdateDialog from "./components/AppUpdateDialog";
import type { BootstrapResponse, Mod, ModsUpdatedPayload } from "./types";
import { enabledModsSignature } from "./utils/enabled-mods-signature";
import { useWorkshopTitleSync } from "./hooks/useWorkshopTitles";

const EncyclopediaPage = lazy(() => import("./components/encyclopedia/EncyclopediaPage"));
const TranslationPage = lazy(() => import("./components/TranslationPage"));

function sameModRow(a: Mod, b: Mod): boolean {
  return a === b
    || (
      a.name === b.name
      && a.path === b.path
      && a.modDirectory === b.modDirectory
      && a.workshopId === b.workshopId
      && a.isInData === b.isInData
      && a.isInModding === b.isInModding
      && a.isMovie === b.isMovie
      && a.isEnabled === b.isEnabled
      && a.loadOrder === b.loadOrder
      && a.humanName === b.humanName
      && a.imgPath === b.imgPath
      && a.lastChanged === b.lastChanged
      && a.lastChangedLocal === b.lastChangedLocal
      && a.pendingDownload === b.pendingDownload
      && a.downloadBytesCurrent === b.downloadBytesCurrent
      && a.downloadBytesTotal === b.downloadBytesTotal
      && a.size === b.size
      && a.subbedTime === b.subbedTime
      && a.importedAt === b.importedAt
    );
}

/** Prefer previous object identity when a background refresh did not change a row. */
function mergeModsPreservingRefs(prev: Mod[], next: Mod[]): Mod[] {
  if (prev.length === 0) return next;
  const prevByName = new Map(prev.map((mod) => [mod.name, mod]));
  let changed = prev.length !== next.length;
  const merged = next.map((mod) => {
    const old = prevByName.get(mod.name);
    if (old && sameModRow(old, mod)) return old;
    changed = true;
    return mod;
  });
  return changed ? merged : prev;
}

function applyModsPayload(
  payload: { mods?: Mod[]; subscribedWorkshopIds?: string[] },
  setMods: (m: Mod[]) => void,
) {
  if (!Array.isArray(payload.mods)) return;
  const prev = useStore.getState().mods;
  const merged = mergeModsPreservingRefs(prev, payload.mods);
  setMods(merged);
  useStore.setState({
    originalMods: merged,
    subscribedWorkshopIds: payload.subscribedWorkshopIds ?? [],
  });
}

async function loadBootstrapData(): Promise<BootstrapResponse> {
  const api = window.api;
  if (api.bootstrap) return api.bootstrap();

  const config = await api.getConfig();
  const scan = await api.scanMods();
  return {
    ...config,
    mods: scan.mods,
    subscribedWorkshopIds: scan.subscribedWorkshopIds,
  };
}

function ApiMissingScreen() {
  const t = useT();
  return (
    <div className="h-screen flex items-center justify-center bg-morandi-page p-8">
      <div className="card-morandi p-7 max-w-md text-center space-y-3">
        <h1 className="text-lg font-semibold text-morandi-text">{t("app.apiMissing")}</h1>
        <p className="text-sm text-morandi-text-secondary">
          {t("app.apiMissingHint")}
        </p>
      </div>
    </div>
  );
}

function AppShell() {
  const t = useT();
  useWorkshopTitleSync();
  const { setMods, setPresets, setGames, setCurrentGame, setFolderPaths, setIsScanning, saveCurrentState } = useStore();
  const showEncyclopedia = useStore((s) => s.activeView === "encyclopedia" && s.currentGame === "wh3");
  const showTranslation = useStore((s) => s.activeView === "translation");
  const currentGame = useStore((s) => s.currentGame);
  const modsReady = useStore((s) => s.mods.length > 0);
  const encyclopediaModsSignature = useStore((s) =>
    enabledModsSignature(s.mods.filter((m) => !m.isMovie)),
  );
  const locale = useI18nStore((s) => s.locale);
  const [encyclopediaVisited, setEncyclopediaVisited] = useState(false);
  useEffect(() => { if (showEncyclopedia) setEncyclopediaVisited(true); }, [showEncyclopedia]);
  useEffect(() => { if (currentGame !== "wh3") setEncyclopediaVisited(false); }, [currentGame]);
  // Warm the encyclopedia worker after bootstrap / profile changes so the next open is often a cache hit.
  useEffect(() => {
    if (currentGame !== "wh3" || !modsReady) return;
    const timer = window.setTimeout(() => {
      void window.api.getUnitEncyclopedia(locale).catch(() => undefined);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [currentGame, modsReady, locale, encyclopediaModsSignature]);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    const cleanups: Array<(() => void) | void> = [];

    const onModsUpdated = (payload: ModsUpdatedPayload) => {
      applyModsPayload(payload, setMods);
    };

    cleanups.push(window.api.onModsUpdated?.(onModsUpdated));
    cleanups.push(window.api.onPrerequisitesCheckStarted?.((modName) => {
      useStore.getState().setPrerequisiteChecking(modName, true);
    }));
    cleanups.push(window.api.onPrerequisitesCheckDone?.((modName) => {
      useStore.getState().setPrerequisiteChecking(modName, false);
    }));
    cleanups.push(window.api.onConfirmClose?.(() => {
      setShowCloseConfirm(true);
    }));

    (async () => {
      setIsScanning(true);
      setInitError(null);
      try {
        const data = await loadBootstrapData();
        setGames(data.games ?? []);
        setCurrentGame(data.currentGame);
        setPresets(data.presets ?? []);
        setFolderPaths(data.folderPaths);
        if (data.currentPresetName) {
          useStore.setState({ activePresetName: data.currentPresetName });
        }
        applyModsPayload(data, setMods);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("[App] bootstrap failed:", e);
        setInitError(msg);
      } finally {
        setIsScanning(false);
      }
    })();

    return () => {
      for (const off of cleanups) off?.();
    };
  }, [setMods, setPresets, setGames, setCurrentGame, setFolderPaths, setIsScanning]);

  if (initError) {
    return (
      <div className="h-screen flex items-center justify-center bg-morandi-page p-8">
        <div className="card-morandi p-7 max-w-md text-center space-y-3">
          <h1 className="text-lg font-semibold text-morandi-text">{t("app.loadFailed")}</h1>
          <p className="text-sm text-morandi-text-secondary break-words">{initError}</p>
          <button type="button" className="btn-morandi text-sm" onClick={() => window.location.reload()}>
            {t("app.loadFailedReload")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell flex flex-col">
      <TopBar />
      {/* Keep the mod list mounted to retain scroll position and filters across pages. */}
      <div className={clsx("flex-1 flex overflow-hidden", (showEncyclopedia || showTranslation) && "hidden")}>
        <Sidebar />
        <ModList />
      </div>
      {encyclopediaVisited && (
        <Suspense fallback={<div className="flex-1 bg-morandi-page animate-pulse" />}>
          <EncyclopediaPage active={showEncyclopedia} />
        </Suspense>
      )}
      {showTranslation && (
        <Suspense fallback={<div className="flex-1 bg-morandi-page animate-pulse" />}>
          <TranslationPage key={currentGame} />
        </Suspense>
      )}
      <NewPresetModal />
      <SettingsPage />
      <FeaturesPage />
      <CompatPanel />
      <ModDependencyModal />
      <ModUpdateModal />
      <AppUpdateDialog />

      <ConfirmDialog
        open={showCloseConfirm}
        title={t("close.unsavedTitle")}
        message={t("close.unsavedMsg")}
        confirmText={t("common.saveExit")}
        cancelText={t("common.cancel")}
        secondaryText={t("common.exitWithoutSaving")}
        variant="warning"
        onConfirm={async () => {
          setShowCloseConfirm(false);
          const ok = await saveCurrentState();
          window.api.closeDecision(ok ? "save" : "cancel");
        }}
        onSecondary={() => {
          setShowCloseConfirm(false);
          window.api.closeDecision("discard");
        }}
        onCancel={() => {
          setShowCloseConfirm(false);
          window.api.closeDecision("cancel");
        }}
      />
    </div>
  );
}

export default function App() {
  if (!window.api) return <ApiMissingScreen />;
  return <AppShell />;
}
