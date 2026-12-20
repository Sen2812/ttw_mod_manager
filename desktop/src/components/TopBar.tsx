import { useStore } from "../store";
import { useT } from "../i18n";
import { useState } from "react";
import ConfirmDialog from "./ConfirmDialog";
import { LanguageToggle } from "./LanguageToggle";
import SteamStatusHint from "./SteamStatusHint";
import { ChevronDown, Play, Loader2, Settings, Sparkles, Layers, BookOpen, Languages, Minus, Square, X } from "lucide-react";
import clsx from "clsx";

export default function TopBar() {
  const t = useT();
  const { games, currentGame, showGameMenu, setShowGameMenu, isLaunching, setIsLaunching, isScanning,
    mods, setMods, setCurrentGame, setPresets, setIsScanning, setFolderPaths,
    setShowSettingsPage, setShowFeaturesPage, isDirty, markClean, saveCurrentState, activeView, setActiveView } = useStore();
  const currentGameInfo = games.find(g => g.id === currentGame);
  const currentGameName = currentGameInfo?.name ?? t("topbar.loading");
  const [pendingGame, setPendingGame] = useState<{ id: string; name: string } | null>(null);
  const [pendingExperimental, setPendingExperimental] = useState<{ id: string; name: string } | null>(null);
  const [showLaunchConfirm, setShowLaunchConfirm] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [gameSwitchError, setGameSwitchError] = useState<string | null>(null);

  const resolveLaunchErrorMessage = (result: { error?: string; errorCode?: string }) => {
    if (result.errorCode === "GAME_ALREADY_RUNNING") return t("topbar.gameAlreadyRunning");
    if (result.errorCode === "LAUNCH_IN_PROGRESS") return t("topbar.launchInProgress");
    return result.error ?? t("topbar.launchErrorTitle");
  };

  const doGameChange = async (gameId: string) => {
    setShowGameMenu(false);
    setIsScanning(true);
    try {
      const result = await window.api.setGame(gameId);
      if (result.error) {
        setGameSwitchError(result.error);
        return;
      }
      if (result.mods) {
        setMods(result.mods);
        setCurrentGame(gameId);
        if (result.presets) setPresets(result.presets);
        if (result.folderPaths) setFolderPaths(result.folderPaths);
        useStore.setState({
          originalMods: result.mods,
          subscribedWorkshopIds: result.subscribedWorkshopIds ?? [],
        });
        // 工坊元数据/更新检查由主进程后台 enrich 完成后通过 onModsUpdated 推送
        markClean();
      }
    } catch (e) {
      console.error("Failed to switch game:", e);
    } finally { setIsScanning(false); }
  };

  const requestGameChange = (gameId: string, gameName: string) => {
    if (isDirty) {
      setPendingGame({ id: gameId, name: gameName });
      return;
    }
    doGameChange(gameId);
  };

  const handleGameChange = (gameId: string) => {
    setShowGameMenu(false);
    if (gameId === currentGame) return;
    const game = games.find(g => g.id === gameId);
    const gameName = game?.name ?? gameId;
    if (game && game.tested === false) {
      setPendingExperimental({ id: gameId, name: gameName });
      return;
    }
    requestGameChange(gameId, gameName);
  };

  const doLaunch = async () => {
    if (isLaunching) return;
    setIsLaunching(true);
    setLaunchError(null);
    try {
      const result = await window.api.launchGame(mods);
      if (result?.copyFailures?.length) {
        setLaunchError(t("topbar.launchCopyWarning", { n: result.copyFailures.length }));
      } else if (result?.error) {
        setLaunchError(resolveLaunchErrorMessage(result));
        console.error("Failed to launch game:", result.error);
      }
    } catch (e) {
      console.error("Failed to launch game:", e);
      setLaunchError(t("topbar.launchErrorTitle"));
    } finally { setIsLaunching(false); }
  };

  const handleLaunch = () => {
    if (isLaunching) return;
    if (isDirty) {
      setShowLaunchConfirm(true);
      return;
    }
    doLaunch();
  };

  return (
    <>
    <div className="titlebar-drag app-bar flex items-center justify-between shrink-0">
      <div className="flex items-center gap-2">
        <img src="./icon.png" alt="" draggable={false} className="app-mark" />
        <span className="brand-name">{t("topbar.title")}</span>
          <nav className="titlebar-no-drag app-nav flex items-center" aria-label={t("topbar.navLabel")}>
            {([
              ["mods", Layers, t("topbar.navMods")],
              ["encyclopedia", BookOpen, t("topbar.navEncyclopedia")],
              ["translation", Languages, t("topbar.navTranslation")],
            ] as const).filter(([view]) => view !== "encyclopedia" || currentGame === "wh3").map(([view, Icon, label]) => (
              <button
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                aria-current={activeView === view ? "page" : undefined}
                title={label}
                className="flex items-center gap-1.5"
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
      </div>
      <div className="relative min-w-0">
        <button onClick={() => setShowGameMenu(!showGameMenu)}
          title={currentGameName} aria-expanded={showGameMenu}
          className="game-picker titlebar-no-drag btn-morandi-ghost flex items-center gap-1.5">
          <span className="truncate">{currentGameName}</span>
          {currentGameInfo?.tested === false && (
            <span className="text-[10px] uppercase tracking-wide text-morandi-text-secondary">
              {t("topbar.gameExperimental")}
            </span>
          )}
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
        {showGameMenu && (
          <>
            <div className="titlebar-no-drag fixed inset-0 z-40" onClick={() => setShowGameMenu(false)} />
            <div className="titlebar-no-drag absolute top-full left-1/2 -translate-x-1/2 mt-1 z-50 menu-popover min-w-[200px]">
              {games.map(game => (
                <button key={game.id} onClick={() => handleGameChange(game.id)}
                  className={clsx("menu-item flex items-center justify-between gap-3",
                    game.id === currentGame && "menu-item-active")}>
                  <span>{game.name}</span>
                  {game.tested === false && (
                    <span className="text-[10px] uppercase tracking-wide text-morandi-text-secondary shrink-0">
                      {t("topbar.gameExperimental")}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="app-tools flex items-center gap-2">
        <SteamStatusHint />
        <LanguageToggle compact />
        <button
          onClick={() => setShowFeaturesPage(true)}
          className="titlebar-no-drag icon-btn"
          title={t("topbar.featuresHint")}
          aria-label={t("topbar.featuresHint")}
        >
          <Sparkles className="w-4 h-4" />
        </button>
        <button
          onClick={() => setShowSettingsPage(true)}
          className="titlebar-no-drag icon-btn"
          title={t("topbar.settingsHint")}
          aria-label={t("topbar.settingsHint")}
        >
          <Settings className="w-4 h-4" />
        </button>
        <button
          onClick={handleLaunch}
          disabled={isLaunching || isScanning}
          title={
            isLaunching
              ? t("topbar.launchInProgress")
              : isScanning
                ? t("topbar.launchWaitingScan")
                : t("topbar.launch")
          }
          className="launch-btn btn-morandi titlebar-no-drag flex items-center gap-2 !py-1.5"
        >
          {isLaunching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
          <span>{t("topbar.launch")}</span>
        </button>
        <div className="titlebar-no-drag window-actions">
          {([
            ["minimize", Minus],
            ["maximize", Square],
            ["close", X],
          ] as const).map(([action, Icon]) => (
            <button
              key={action}
              type="button"
              title={t(`topbar.${action}`)}
              aria-label={t(`topbar.${action}`)}
              onClick={() => window.api[action]?.()}
            >
              <Icon size={action === "maximize" ? 12 : 16} />
            </button>
          ))}
        </div>
      </div>
    </div>

    {/* 未保存修改 → 启动游戏确认弹窗 */}
    <ConfirmDialog
      open={showLaunchConfirm}
      title={t("topbar.unsavedLaunchTitle")}
      message={t("topbar.unsavedLaunchMsg")}
      confirmText={t("topbar.launchSaveAndLaunch")}
      secondaryText={t("topbar.launchWithoutSaving")}
      variant="warning"
      onConfirm={async () => {
        setShowLaunchConfirm(false);
        if (await saveCurrentState()) doLaunch();
      }}
      onSecondary={() => {
        setShowLaunchConfirm(false);
        doLaunch();
      }}
      onCancel={() => setShowLaunchConfirm(false)}
    />

    <ConfirmDialog
      open={launchError !== null}
      title={t("topbar.launchErrorTitle")}
      message={launchError ?? ""}
      confirmText={t("common.done")}
      variant="warning"
      onConfirm={() => setLaunchError(null)}
      onCancel={() => setLaunchError(null)}
    />

    {/* 未保存修改 → 切换游戏确认弹窗 */}
    <ConfirmDialog
      open={pendingGame !== null}
      title={t("topbar.unsavedSwitchTitle")}
      message={pendingGame ? t("topbar.unsavedSwitchGameMsg", { game: pendingGame.name }) : ""}
      confirmText={t("topbar.switchSaveAndSwitch")}
      secondaryText={t("topbar.switchWithoutSaving")}
      variant="warning"
      onConfirm={async () => {
        const g = pendingGame;
        setPendingGame(null);
        if (g && await saveCurrentState()) doGameChange(g.id);
      }}
      onSecondary={() => {
        const g = pendingGame;
        setPendingGame(null);
        if (g) doGameChange(g.id);
      }}
      onCancel={() => setPendingGame(null)}
    />

    <ConfirmDialog
      open={pendingExperimental !== null}
      title={t("topbar.experimentalSwitchTitle")}
      message={pendingExperimental ? t("topbar.experimentalSwitchMsg", { game: pendingExperimental.name }) : ""}
      confirmText={t("topbar.experimentalSwitchConfirm")}
      variant="warning"
      onConfirm={() => {
        const g = pendingExperimental;
        setPendingExperimental(null);
        if (g) requestGameChange(g.id, g.name);
      }}
      onCancel={() => setPendingExperimental(null)}
    />

    <ConfirmDialog
      open={gameSwitchError !== null}
      title={t("topbar.gameSwitchErrorTitle")}
      message={gameSwitchError ?? ""}
      confirmText={t("common.done")}
      variant="warning"
      onConfirm={() => setGameSwitchError(null)}
      onCancel={() => setGameSwitchError(null)}
    />
    </>
  );
}
