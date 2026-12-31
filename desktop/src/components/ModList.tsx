import { useState, useMemo, useCallback, useEffect, useRef, memo, type ReactNode, type RefObject } from "react";
import {
  DndContext, closestCenter, KeyboardSensor, MouseSensor, useSensor, useSensors,
  DragEndEvent, DragOverlay, DragStartEvent, useDroppable,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useStore } from "../store";
import { useT } from "../i18n";
import {
  GripVertical, Package, Info, ArrowDown, ArrowUp,
  AlertTriangle, DownloadCloud, RefreshCw, Loader2, FolderInput, X, Plus, ListOrdered,
  ArrowLeftFromLine, ArrowRightFromLine, Layers, PackageCheck, SearchX, ScanLine,
} from "lucide-react";
import clsx from "clsx";
import type { Mod, ModConflictStats } from "../types";
import ModDetailModal from "./ModDetailModal";
import ConfirmDialog from "./ConfirmDialog";
import ModListFiltersBar, { type CatalogSortDirection, type CatalogSortMode } from "./ModListFiltersBar";
import ModSearchInput from "./ModSearchInput";
import ModCoverFallback from "./ModCoverFallback";
import ModRowTags from "./ModRowTags";
import { useModListVirtualizer, VirtualModRows } from "./VirtualModRows";
import { useModDisplayName, useWorkshopTitles } from "../hooks/useWorkshopTitles";
import { getModDependencyIssues } from "@core/mod-manager/dependency-checker";
import { getModWorkshopTags } from "@core/mod-manager/category-utils";
import { getModDisplayName, getModSourceType, isLocalMod, type WorkshopTitles } from "@core/mod-manager/mod-display";
import { formatAddedTime, modAddedTime } from "../utils/format-added-time";
import { isModOutdated } from "@core/mod-manager/workshop-update-status";
import { sortByAddedTime, sortByName, getEnabledModsInLoadOrder } from "@core/mod-manager/mod-sorting";
import {
  getEnabledModNames,
  insertEnabledModInOrder,
  reorderEnabledModByStep,
} from "../utils/load-order";
import {
  DEFAULT_MOD_LIST_FILTERS,
  collectModFilterTags,
  filterMods,
  hasActiveModFilters,
  type ModListFilterState,
} from "../utils/mod-list-filters";
import { useWorkshopTagLabel } from "../utils/workshop-tag-label";

const PROFILE_PREFIX = "profile:";
type BatchConfirmAction = "enable" | "disable";

function profileId(modName: string): string {
  return `${PROFILE_PREFIX}${modName}`;
}

function parseProfileDragId(id: string): string | null {
  if (!id.startsWith(PROFILE_PREFIX)) return null;
  return id.slice(PROFILE_PREFIX.length);
}

function modLabel(mods: Mod[], packName: string, workshopTitles: Readonly<WorkshopTitles>): string {
  const m = mods.find(x => x.name === packName);
  return m ? getModDisplayName(m, workshopTitles) : packName.replace(/\.pack$/i, "");
}

function buildOverwriteTooltip(
  t: (key: string, params?: Record<string, string | number>) => string,
  stats: ModConflictStats,
  mods: Mod[],
  workshopTitles: Readonly<WorkshopTitles>,
): string {
  const lines: string[] = [];
  const beatNames = stats.overwrites?.slice(0, 3).map(r => modLabel(mods, r.modName, workshopTitles));
  const loseNames = stats.overwrittenBy?.slice(0, 3).map(r => modLabel(mods, r.modName, workshopTitles));

  if (stats.wins > 0 && beatNames?.length) {
    lines.push(t("modlist.rowOverwriteBeats", { mods: beatNames.join(" · ") }));
  }
  if (stats.losses > 0 && loseNames?.length) {
    lines.push(t("modlist.rowOverwriteLosesTo", { mods: loseNames.join(" · ") }));
  }
  if (lines.length === 0) {
    lines.push(t("compat.noConflictsForMod"));
  }
  lines.push(t("modlist.rowOverwriteTooltip"));
  return lines.join("\n");
}

function isAwaitingDownloadOnly(mod: Mod): boolean {
  return !!mod.pendingDownload && !(mod.size && mod.size > 0);
}

function downloadStatusLabel(mod: Mod, t: ReturnType<typeof useT>): string {
  const total = mod.downloadBytesTotal ?? 0;
  const current = mod.downloadBytesCurrent ?? 0;
  if (total > 0) {
    const pct = Math.min(100, Math.max(0, Math.round((current / total) * 100)));
    return t("modlist.downloadProgress", { pct });
  }
  return t("modlist.downloadingTooltip");
}

interface ModRowActionsProps {
  mod: Mod;
  inProfile: boolean;
  dependencyIssueCount: number;
  hasUpdate: boolean;
  overwriteStats?: ModConflictStats;
  overwriteTooltip?: string;
  onShowCompat: (modName: string) => void;
  onShowDependency: (modName: string) => void;
  onShowUpdate: (modName: string) => void;
  onRequestDownload: (mod: Mod) => void;
}

const ModRowActions = memo(function ModRowActions({
  mod, overwriteTooltip, inProfile, dependencyIssueCount, hasUpdate, overwriteStats,
  onShowCompat, onShowDependency, onShowUpdate, onRequestDownload,
}: ModRowActionsProps) {
  const t = useT();
  const isCheckingPrerequisites = useStore(s => !!s.prerequisiteChecking[mod.name]);

  return (
    <div className="flex items-center gap-1 shrink-0">
      {mod.pendingDownload && (
        <button
          onClick={(e) => { e.stopPropagation(); onRequestDownload(mod); }}
          className="icon-btn-accent"
          title={t("modlist.requestDownloadTooltip")}
        >
          <DownloadCloud className="w-4 h-4" />
        </button>
      )}
      {isCheckingPrerequisites && !mod.pendingDownload && (
        <span className="icon-btn-accent pointer-events-none" title={t("dependency.checking")}>
          <Loader2 className="w-4 h-4 animate-spin" />
        </span>
      )}
      {hasUpdate && (
        <button
          onClick={(e) => { e.stopPropagation(); onShowUpdate(mod.name); }}
          className="icon-btn-accent"
          title={t("modlist.updateTooltip")}
        >
          <DownloadCloud className="w-4 h-4" />
        </button>
      )}
      {inProfile && dependencyIssueCount > 0 && (
        <button
          onClick={(e) => { e.stopPropagation(); onShowDependency(mod.name); }}
          className="icon-btn-warning"
          title={t("modlist.dependencyTooltip", { n: dependencyIssueCount })}
        >
          <AlertTriangle className="w-4 h-4" />
        </button>
      )}
      {inProfile && overwriteStats && (overwriteStats.wins > 0 || overwriteStats.losses > 0) && (
        <button
          onClick={(e) => { e.stopPropagation(); onShowCompat(mod.name); }}
          className="chip-neutral gap-1" aria-label={overwriteTooltip}
          title={overwriteTooltip}
        >
          {overwriteStats.wins > 0 && (
            <span className="chip-success"><span>{t("modlist.overwriteActiveShort", { n: overwriteStats.wins })}</span><span className="compact-count">↑ {overwriteStats.wins}</span></span>
          )}
          {overwriteStats.losses > 0 && (
            <span className="chip-danger"><span>{t("modlist.overwriteOverriddenShort", { n: overwriteStats.losses })}</span><span className="compact-count">↓ {overwriteStats.losses}</span></span>
          )}
        </button>
      )}
    </div>
  );
});

interface ModRowMetaProps {
  mod: Mod;
  emphasized?: boolean;
  addedTimeLabel?: string;
}

const ModRowMeta = memo(function ModRowMeta({ mod, emphasized, addedTimeLabel }: ModRowMetaProps) {
  const t = useT();
  const displayName = useModDisplayName(mod);
  const workshopTags = getModWorkshopTags(mod);
  const thumbSrc = mod.imgPath ? `file:///${mod.imgPath.replace(/\\/g, "/")}` : null;

  return (
    <>
      <div className="thumb-morandi">
        {thumbSrc ? (
          <img
            key={thumbSrc}
            src={thumbSrc}
            className="w-full h-full object-cover"
            alt=""
            width={40}
            height={40}
            // Virtual rows only mount when visible — lazy would blank then flash.
            loading="eager"
            decoding="async"
            draggable={false}
            onError={(e) => { e.currentTarget.hidden = true; }}
          />
        ) : null}
        <ModCoverFallback tags={workshopTags} />
      </div>
      <div className="mod-meta flex-1 min-w-0">
        <div title={displayName === mod.name ? displayName : `${displayName} · ${mod.name}`} className={clsx(
          "mod-name text-sm truncate",
          emphasized ? "text-morandi-text font-medium" : "text-morandi-text-secondary",
        )}>
          {displayName}
        </div>
        <ModRowTags
          source={getModSourceType(mod)}
          workshopTags={workshopTags}
        />
        {mod.pendingDownload && (
          <div className="text-[11px] text-morandi-accent mt-0.5 truncate">
            {downloadStatusLabel(mod, t)}
          </div>
        )}
        {addedTimeLabel && !mod.pendingDownload && (
          <div className="text-[11px] text-morandi-text-muted mt-0.5 truncate">{addedTimeLabel}</div>
        )}
      </div>
    </>
  );
});

function formatCatalogAddedTime(mod: Mod, t: (key: string) => string): string | undefined {
  const time = modAddedTime(mod);
  if (!time) return undefined;
  const label = isLocalMod(mod) ? t("moddetail.imported") : t("moddetail.subscribed");
  return `${label} ${formatAddedTime(time)}`;
}

interface CatalogModRowProps {
  mod: Mod;
  onAddToProfile: (mod: Mod) => void;
  onShowDetail: (mod: Mod) => void;
  onShowCompat: (modName: string) => void;
  onShowDependency: (modName: string) => void;
  onShowUpdate: (modName: string) => void;
  onRequestDownload: (mod: Mod) => void;
  dependencyIssueCount: number;
  hasUpdate: boolean;
  showAddedTime?: boolean;
}

const CatalogModRow = memo(function CatalogModRow({
  mod, onAddToProfile, onShowDetail, onShowCompat, onShowDependency, onShowUpdate, onRequestDownload,
  dependencyIssueCount, hasUpdate, showAddedTime,
}: CatalogModRowProps) {
  const t = useT();
  const awaitingDownloadOnly = isAwaitingDownloadOnly(mod);
  const canAdd = !awaitingDownloadOnly;

  return (
    <div
      data-catalog-mod-name={mod.name}
      className={clsx(
        "group list-row-catalog",
        mod.isEnabled && "opacity-80",
        awaitingDownloadOnly && "opacity-70",
      )}
      onDoubleClick={() => onShowDetail(mod)}
    >
      <ModRowMeta
        mod={mod}
        addedTimeLabel={showAddedTime ? formatCatalogAddedTime(mod, t) : undefined}
      />
      <div className="mod-status shrink-0">
        <ModRowActions
          mod={mod}
          inProfile={false}
          dependencyIssueCount={dependencyIssueCount}
          hasUpdate={hasUpdate}
          onShowCompat={onShowCompat}
          onShowDependency={onShowDependency}
          onShowUpdate={onShowUpdate}
          onRequestDownload={onRequestDownload}
        />
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); onShowDetail(mod); }}
        className="icon-btn shrink-0"
        title={t("modlist.viewDetails")}
      >
        <Info className="w-4 h-4" />
      </button>
      {canAdd ? (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onAddToProfile(mod); }}
          className="icon-btn-accent-solid shrink-0"
          title={t("modlist.addToProfileHint")}
          aria-label={t("modlist.addToProfile")}
        >
          <Plus className="w-4 h-4" strokeWidth={2.5} />
        </button>
      ) : (
        <span
          className="w-7 h-7 shrink-0 self-start flex items-center justify-center text-morandi-accent"
          title={downloadStatusLabel(mod, t)}
          aria-label={downloadStatusLabel(mod, t)}
        >
          <Loader2 className="w-4 h-4 animate-spin" />
        </span>
      )}
    </div>
  );
});

interface ProfileModRowProps {
  mod: Mod;
  /** 1-based position in the full enabled load order (independent of search). */
  orderNumber: number;
  overwriteStats?: ModConflictStats;
  overwriteTooltip?: string;
  onShowDetail: (mod: Mod) => void;
  onShowCompat: (modName: string) => void;
  onShowDependency: (modName: string) => void;
  onShowUpdate: (modName: string) => void;
  onRequestDownload: (mod: Mod) => void;
  onRemove: (mod: Mod) => void;
  onMoveUp: (mod: Mod) => void;
  onMoveDown: (mod: Mod) => void;
  dependencyIssueCount: number;
  hasUpdate: boolean;
  isAtListTop: boolean;
  isAtListBottom: boolean;
  /** Search hides part of the load order, so reordering is paused while it is active. */
  reorderLocked: boolean;
}

const ProfileModRow = memo(function ProfileModRow({
  mod, orderNumber, overwriteStats, overwriteTooltip, onShowDetail, onShowCompat, onShowDependency, onShowUpdate, onRequestDownload, onRemove,
  onMoveUp, onMoveDown,
  dependencyIssueCount, hasUpdate,
  isAtListTop, isAtListBottom, reorderLocked,
}: ProfileModRowProps) {
  const t = useT();
  const isCheckingPrerequisites = useStore(s => !!s.prerequisiteChecking[mod.name]);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: profileId(mod.name),
    data: { kind: "profile", modName: mod.name },
    disabled: reorderLocked,
    // Virtualized lists remount rows constantly; layout animation causes scroll flicker.
    animateLayoutChanges: () => false,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    // Only animate while actively dragging; idle remounts must not tween.
    transition: isDragging ? transition : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-profile-mod-name={mod.name}
      className={clsx(
        "group list-row-profile",
        isDragging && "opacity-50",
        isCheckingPrerequisites && "list-row-highlight",
      )}
      onDoubleClick={() => onShowDetail(mod)}
    >
      <div className="row-order flex items-center gap-0.5 shrink-0">
        <span
          className="order-index"
          data-load-order-index={orderNumber}
          aria-label={t("modlist.loadOrderNumber", { n: orderNumber })}
        >
          {orderNumber}
        </span>
        <div
          {...attributes}
          {...listeners}
          aria-disabled={reorderLocked || undefined}
          className="drag-handle"
          title={reorderLocked ? t("modlist.filterReorderLocked") : t("modlist.dragReorderHint")}
          aria-label={reorderLocked ? t("modlist.filterReorderLocked") : t("modlist.dragReorderHint")}
        >
          <GripVertical className="w-4 h-4 text-morandi-text-secondary" />
        </div>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onMoveUp(mod); }}
          disabled={reorderLocked || isAtListTop}
          className="icon-btn-bordered"
          title={reorderLocked ? t("modlist.filterReorderLocked") : t("modlist.moveUpHint")}
          aria-label={t("modlist.moveUp")}
        >
          <ArrowUp className="w-3.5 h-3.5" strokeWidth={2.25} />
        </button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onMoveDown(mod); }}
          disabled={reorderLocked || isAtListBottom}
          className="icon-btn-bordered"
          title={reorderLocked ? t("modlist.filterReorderLocked") : t("modlist.moveDownHint")}
          aria-label={t("modlist.moveDown")}
        >
          <ArrowDown className="w-3.5 h-3.5" strokeWidth={2.25} />
        </button>
      </div>
      <ModRowMeta mod={mod} emphasized />
      <div className="mod-status shrink-0">
        <ModRowActions
          mod={mod}
          inProfile
          dependencyIssueCount={dependencyIssueCount}
          hasUpdate={hasUpdate}
          overwriteStats={overwriteStats}
          overwriteTooltip={overwriteTooltip}
          onShowCompat={onShowCompat}
          onShowDependency={onShowDependency}
          onShowUpdate={onShowUpdate}
          onRequestDownload={onRequestDownload}
        />
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); onShowDetail(mod); }}
        className="icon-btn shrink-0"
        title={t("modlist.viewDetails")}
      >
        <Info className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onRemove(mod); }}
        className="icon-btn-danger"
        title={t("modlist.removeFromProfileHint")}
        aria-label={t("modlist.removeFromProfile")}
      >
        <X className="w-3.5 h-3.5" strokeWidth={2.25} />
      </button>
    </div>
  );
});

function DragOverlayContent({ mod }: { mod: Mod }) {
  const displayName = useModDisplayName(mod);
  return (
    <div className="drag-overlay flex items-center gap-3 px-4 py-2.5">
      <GripVertical className="w-4 h-4 text-morandi-accent" />
      <div className="text-sm font-medium text-morandi-text truncate">{displayName}</div>
    </div>
  );
}

function ModPanel({
  title,
  titleHint,
  count,
  batchAction,
  headerExtra,
  dropId,
  isOverClass,
  scrollRef,
  children,
  empty,
}: {
  title: string;
  titleHint?: string;
  count: number | string;
  batchAction: ReactNode;
  headerExtra?: ReactNode;
  dropId: string;
  isOverClass?: string;
  scrollRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  empty?: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dropId });
  const mergedScrollRef = useCallback((node: HTMLDivElement | null) => {
    setNodeRef(node);
    if (scrollRef) {
      (scrollRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
    }
  }, [setNodeRef, scrollRef]);

  return (
    <div className="mod-panel flex-1 min-w-0 flex flex-col" data-panel={dropId}>
      <div className="panel-header">
        <div className="panel-caption">
          <h3 className="mod-heading" title={titleHint}>
            {dropId === "profile-panel" ? <Layers aria-hidden /> : <Package aria-hidden />}
            {title}
            <span className="mod-count">{count}</span>
          </h3>
          {batchAction}
        </div>
        {headerExtra}
      </div>
      <div
        ref={mergedScrollRef}
        className={clsx(
          "flex-1 overflow-y-auto min-h-0 transition-colors",
          isOver && isOverClass,
        )}
      >
        {empty ?? children}
      </div>
    </div>
  );
}

export default function ModList() {
  const t = useT();
  const workshopTitles = useWorkshopTitles();
  const setMods = useStore(s => s.setMods);
  const mods = useStore(s => s.mods);
  const isScanning = useStore(s => s.isScanning);
  const setIsScanning = useStore(s => s.setIsScanning);
  const markDirty = useStore(s => s.markDirty);
  const openCompatPanel = useStore(s => s.openCompatPanel);
  const openDependencyModal = useStore(s => s.openDependencyModal);
  const subscribedWorkshopIds = useStore(s => s.subscribedWorkshopIds);
  const openUpdateModal = useStore(s => s.openUpdateModal);
  const isCheckingUpdates = useStore(s => s.isCheckingUpdates);
  const setIsCheckingUpdates = useStore(s => s.setIsCheckingUpdates);
  const refreshOverwriteStats = useStore(s => s.refreshOverwriteStats);
  const overwriteStatsMap = useStore(s => s.overwriteStats);
  const activePresetName = useStore(s => s.activePresetName);
  const isDirty = useStore(s => s.isDirty);
  const profileSwitching = useStore(s => s.profileSwitching);
  const tagLabel = useWorkshopTagLabel();

  const [modFilters, setModFilters] = useState<ModListFilterState>(DEFAULT_MOD_LIST_FILTERS);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [selectedMod, setSelectedMod] = useState<Mod | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [autoSortOpen, setAutoSortOpen] = useState(false);
  const [autoSortBusy, setAutoSortBusy] = useState(false);
  const [updateAllOpen, setUpdateAllOpen] = useState(false);
  const [catalogSort, setCatalogSort] = useState<CatalogSortMode>("name");
  const [catalogSortDir, setCatalogSortDir] = useState<CatalogSortDirection>("asc");
  const [subscriptionTimesBusy, setSubscriptionTimesBusy] = useState(false);
  const [profileQuery, setProfileQuery] = useState("");
  const [batchConfirm, setBatchConfirm] = useState<BatchConfirmAction | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);

  const handleCatalogSort = useCallback(async (mode: CatalogSortMode) => {
    setCatalogSort(mode);
    setCatalogSortDir(mode === "added" ? "desc" : "asc");
    if (mode !== "added") return;
    setSubscriptionTimesBusy(true);
    try {
      const result = await window.api.refreshSubscriptionTimes();
      if (result.mods) setMods(result.mods);
    } finally {
      setSubscriptionTimesBusy(false);
    }
  }, [setMods]);

  useEffect(() => {
    if (!importMessage) return;
    const id = window.setTimeout(() => setImportMessage(null), 5000);
    return () => window.clearTimeout(id);
  }, [importMessage]);

  const filterOptions = useMemo(() => ({ tagLabel, workshopTitles }), [tagLabel, workshopTitles]);
  const filtersActive = hasActiveModFilters(modFilters);
  const availableTags = useMemo(
    () => collectModFilterTags(mods.filter(m => !m.isEnabled)),
    [mods],
  );

  const catalogMods = useMemo(() => {
    const disabled = mods.filter(m => !m.isEnabled);
    const sorted = catalogSort === "added" ? sortByAddedTime(disabled) : sortByName(disabled);
    const nativeDesc = catalogSort === "added";
    const ordered = (catalogSortDir === "desc") === nativeDesc ? sorted : [...sorted].reverse();
    return filterMods(ordered, modFilters, filterOptions);
  }, [mods, modFilters, filterOptions, catalogSort, catalogSortDir]);

  const disabledCount = useMemo(() => mods.filter(m => !m.isEnabled).length, [mods]);
  const profileMods = useMemo(() => getEnabledModsInLoadOrder(mods), [mods]);
  const profileOrderNumbers = useMemo(() => {
    const numbers = new Map<string, number>();
    profileMods.forEach((mod, index) => numbers.set(mod.name, index + 1));
    return numbers;
  }, [profileMods]);
  const profileSearchActive = profileQuery.trim().length > 0;
  const profileSearchApplied = profileSearchActive && profileMods.length > 0;
  const visibleProfileMods = useMemo(
    () => filterMods(profileMods, { ...DEFAULT_MOD_LIST_FILTERS, query: profileQuery }, filterOptions),
    [profileMods, profileQuery, filterOptions],
  );

  const outdatedCount = useMemo(() => mods.filter(isModOutdated).length, [mods]);

  const outdatedByName = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const mod of mods) {
      if (isModOutdated(mod)) map[mod.name] = true;
    }
    return map;
  }, [mods]);

  const dependencyIssueCounts = useMemo(() => {
    const ctx = { mods, subscribedWorkshopIds: new Set(subscribedWorkshopIds) };
    const counts: Record<string, number> = {};
    for (const mod of profileMods) {
      const n = getModDependencyIssues(mod, ctx).length;
      if (n > 0) counts[mod.name] = n;
    }
    return counts;
  }, [profileMods, mods, subscribedWorkshopIds]);

  const listEdgeByName = useMemo(() => ({
    top: profileMods[0]?.name,
    bottom: profileMods[profileMods.length - 1]?.name,
  }), [profileMods]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const activeDragMod = useMemo(() => {
    if (!activeDragId) return null;
    const modName = parseProfileDragId(activeDragId);
    if (!modName) return null;
    return mods.find(m => m.name === modName) ?? null;
  }, [activeDragId, mods]);

  const scrollProfileModIntoView = useCallback((modName: string, block: ScrollLogicalPosition = "nearest") => {
    requestAnimationFrame(() => {
      document.querySelector(`[data-profile-mod-name="${globalThis.CSS.escape(modName)}"]`)
        ?.scrollIntoView({ block, behavior: "smooth" });
    });
  }, []);

  const applyProfileOrder = useCallback(async (
    orderedNames: string[],
    scroll?: { modName: string; block?: ScrollLogicalPosition },
  ) => {
    try {
      const result = await window.api.applyDragOrder(orderedNames);
      if (Array.isArray(result)) {
        setMods(result);
        markDirty();
        if (scroll) scrollProfileModIntoView(scroll.modName, scroll.block ?? "nearest");
      }
    } catch (e) {
      console.error("Failed to apply load order:", e);
      setImportMessage(t("modlist.reorderFailed", { error: e instanceof Error ? e.message : String(e) }));
    }
  }, [setMods, markDirty, scrollProfileModIntoView, t]);

  const addModToProfile = useCallback(async (modName: string, beforeModName: string | null) => {
    const mod = mods.find(m => m.name === modName);
    if (!mod || isAwaitingDownloadOnly(mod)) return;

    let nextMods = mods;
    const hadEnabledMods = mods.some(m => m.isEnabled);
    if (!mod.isEnabled) {
      try {
        const enabled = await window.api.enableMod(modName);
        if (!Array.isArray(enabled)) return;
        nextMods = enabled;
        setMods(nextMods);
        if (!hadEnabledMods) setProfileQuery("");
      } catch (e) {
        console.error("Failed to enable mod:", e);
        setImportMessage(t("modlist.enableFailed", { error: e instanceof Error ? e.message : String(e) }));
        return;
      }
    }

    const ordered = insertEnabledModInOrder(nextMods, modName, beforeModName);
    await applyProfileOrder(ordered, { modName });
  }, [mods, setMods, applyProfileOrder, t]);

  const removeModFromProfile = useCallback(async (mod: Mod) => {
    try {
      const result = await window.api.disableMod(mod.name);
      if (Array.isArray(result)) {
        setMods(result);
        markDirty();
        if (!result.some((m) => m.isEnabled)) setProfileQuery("");
      }
    } catch (e) {
      console.error("Failed to remove mod from profile:", e);
      setImportMessage(t("modlist.disableFailed", { error: e instanceof Error ? e.message : String(e) }));
    }
  }, [setMods, markDirty, t]);

  const handleShowDetail = useCallback((mod: Mod) => setSelectedMod(mod), []);
  const handleShowCompat = useCallback((modName: string) => openCompatPanel(modName), [openCompatPanel]);
  const handleShowDependency = useCallback((modName: string) => openDependencyModal(modName), [openDependencyModal]);
  const handleShowUpdate = useCallback((modName: string) => openUpdateModal(modName), [openUpdateModal]);

  const handleRequestDownload = useCallback(async (mod: Mod) => {
    if (!mod.workshopId || !window.api.triggerWorkshopDownload) return;
    try {
      const result = await window.api.triggerWorkshopDownload(mod.workshopId);
      if (Array.isArray(result.mods)) setMods(result.mods);
      if (result.subscribedWorkshopIds) {
        useStore.setState({ subscribedWorkshopIds: result.subscribedWorkshopIds });
      }
      if (!result.ok) {
        const code = result.errorCode ?? result.error ?? "unknown";
        const errKey = `update.error.${code}`;
        const errText = code in { STEAM_UNAVAILABLE: 1, STEAM_DOWNLOAD_FAILED: 1, INVALID: 1, unknown: 1 }
          ? t(errKey)
          : (result.error ?? code);
        setImportMessage(t("modlist.workshopActionFailed", { error: errText }));
      }
    } catch (e) {
      console.error("Failed to trigger workshop download:", e);
      setImportMessage(t("modlist.workshopActionFailed", { error: String(e) }));
    }
  }, [setMods, t]);

  const handleAutoSort = useCallback(async () => {
    if (!window.api.autoSortMods) return;
    setAutoSortBusy(true);
    try {
      const result = await window.api.autoSortMods();
      if (Array.isArray(result.mods)) setMods(result.mods);
      markDirty();
      const classes = result.summary.classes;
      setImportMessage(t("modlist.autoSortResult", {
        count: result.summary.count,
        moved: result.summary.moved,
        content: classes.content,
        vanillaDb: classes.vanillaDb,
        visual: classes.visual,
        localization: classes.localization,
        duplicateTables: result.summary.duplicateTables,
        dependencyLinks: result.summary.dependencyLinks,
      }));
      setAutoSortOpen(false);
    } catch (e) {
      setImportMessage(t("modlist.autoSortFailed", { error: String(e) }));
    } finally {
      setAutoSortBusy(false);
    }
  }, [markDirty, setMods, t]);

  const handleEnableAll = useCallback(async () => {
    if (batchBusy) return;
    const disabledNow = mods.filter((m) => !m.isEnabled).length;
    if (disabledNow === 0) {
      setBatchConfirm(null);
      return;
    }
    setBatchBusy(true);
    try {
      const result = await window.api.enableAll();
      const nextMods = Array.isArray(result) ? result : result?.mods;
      if (!Array.isArray(nextMods)) return;
      setMods(nextMods);
      markDirty();
      const enabledNow = nextMods.filter((m) => m.isEnabled).length;
      const previousEnabled = mods.filter((m) => m.isEnabled).length;
      const moved = enabledNow - previousEnabled;
      const skipped = Array.isArray(result) ? [] : (result?.skipped ?? []);
      if (skipped.length > 0) {
        setImportMessage(t("modlist.enableAllSkipped", { n: skipped.length }));
      } else if (moved > 0) {
        setImportMessage(t("modlist.allOnResult", { n: moved }));
      }
    } catch (e) {
      console.error("Failed to enable all mods:", e);
      setImportMessage(t("modlist.enableAllFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBatchBusy(false);
      setBatchConfirm(null);
    }
  }, [mods, setMods, markDirty, t, batchBusy]);

  const handleDisableAll = useCallback(async () => {
    if (batchBusy) return;
    const enabledNow = mods.filter((m) => m.isEnabled).length;
    if (enabledNow === 0) {
      setBatchConfirm(null);
      return;
    }
    setBatchBusy(true);
    try {
      const result = await window.api.disableAll();
      if (Array.isArray(result)) {
        setMods(result);
        markDirty();
        if (!result.some((m) => m.isEnabled)) setProfileQuery("");
        const remaining = result.filter((m) => m.isEnabled).length;
        const moved = enabledNow - remaining;
        if (moved > 0) {
          setImportMessage(t("modlist.allOffResult", { n: moved }));
        }
      }
    } catch (e) {
      console.error("Failed to disable all mods:", e);
      setImportMessage(t("modlist.disableAllFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBatchBusy(false);
      setBatchConfirm(null);
    }
  }, [mods, setMods, markDirty, t, batchBusy]);

  const handleRescan = useCallback(async () => {
    setIsScanning(true);
    try {
      const { mods, subscribedWorkshopIds } = await window.api.scanMods();
      setMods(mods);
      useStore.setState({ subscribedWorkshopIds });
    } catch (e) {
      setImportMessage(t("modlist.rescanFailed", { error: String(e) }));
    } finally {
      setIsScanning(false);
    }
  }, [setIsScanning, setMods, t]);

  const handleCheckUpdates = useCallback(async () => {
    setIsCheckingUpdates(true);
    try {
      const result = await window.api.checkModUpdates(true);
      setMods(result.mods);
    } catch (e) {
      console.error("Failed to check updates:", e);
      setImportMessage(t("modlist.checkUpdatesFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setIsCheckingUpdates(false);
    }
  }, [setMods, setIsCheckingUpdates, t]);

  const handleUpdateAll = useCallback(async () => {
    if (outdatedCount === 0) return;
    setUpdateAllOpen(false);
    setIsCheckingUpdates(true);
    try {
      const result = await window.api.forceUpdateAllOutdated();
      setMods(result.mods);
      if (result.failed?.length) {
        setImportMessage(t("modlist.updateAllResult", {
          updated: String(result.updated),
          failed: result.failed.join(", "),
        }));
      } else {
        setImportMessage(t("modlist.updateAllSuccess", { n: result.updated }));
      }
    } catch (e) {
      console.error("Failed to update all:", e);
      setImportMessage(t("modlist.updateAllFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setIsCheckingUpdates(false);
    }
  }, [outdatedCount, setMods, setIsCheckingUpdates, t]);

  const handleImportLocal = useCallback(async () => {
    if (importBusy) return;
    // Opening the file picker is not a rescan: keep both lists visible until files are chosen.
    setImportBusy(true);
    try {
      const picked = await window.api.pickLocalPacks();
      if (picked.cancelled) return;
      if (!picked.ok || !picked.paths?.length) {
        setImportMessage(
          picked.error === "NO_GAME_PATH"
            ? t("modlist.importNoGamePath")
            : picked.error ?? t("modlist.importNothing"),
        );
        return;
      }
      const result = await window.api.importLocalPacks(picked.paths);
      if (result.cancelled) return;
      if (!result.ok) {
        setImportMessage(
          result.error === "NO_GAME_PATH"
            ? t("modlist.importNoGamePath")
            : result.error ?? t("modlist.importNothing"),
        );
        return;
      }
      if (result.mods) setMods(result.mods);
      const parts: string[] = [];
      if (result.imported?.length) parts.push(t("modlist.importResult", { n: result.imported.length }));
      if (result.overwritten?.length) parts.push(t("modlist.importOverwritten", { n: result.overwritten.length }));
      if (result.skipped?.length) parts.push(t("modlist.importSkipped", { n: result.skipped.length }));
      if (result.failed?.length) parts.push(t("modlist.importFailed", { n: result.failed.length }));
      setImportMessage(parts.length ? parts.join(" · ") : t("modlist.importNothing"));
    } catch (e) {
      console.error("Failed to import local packs:", e);
    } finally {
      setImportBusy(false);
    }
  }, [importBusy, setMods, t]);

  const handleDeleteLocal = useCallback(async (mod: Mod) => {
    try {
      const result = await window.api.deleteLocalMod(mod.name);
      if (!result.ok) {
        const errorText = result.message ?? result.error ?? "unknown";
        setImportMessage(t("modlist.deleteLocalFailed", { error: errorText }));
        return;
      }
      if (result.mods) setMods(result.mods);
      markDirty();
      setSelectedMod(null);
      setImportMessage(t("modlist.deleteLocalSuccess", { name: getModDisplayName(mod) }));
    } catch (e) {
      console.error("Failed to delete local mod:", e);
      setImportMessage(t("modlist.deleteLocalFailed", { error: String(e) }));
    }
  }, [setMods, markDirty, t]);

  const handleMoveUp = useCallback((mod: Mod) => {
    void applyProfileOrder(reorderEnabledModByStep(mods, mod.name, "up"), { modName: mod.name });
  }, [mods, applyProfileOrder]);

  const handleMoveDown = useCallback((mod: Mod) => {
    void applyProfileOrder(reorderEnabledModByStep(mods, mod.name, "down"), { modName: mod.name });
  }, [mods, applyProfileOrder]);

  const handleDragStart = useCallback((e: DragStartEvent) => {
    setActiveDragId(String(e.active.id));
  }, []);

  const handleAddFromCatalog = useCallback((mod: Mod) => {
    void addModToProfile(mod.name, null);
  }, [addModToProfile]);

  const handleDragEnd = useCallback(async (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over) return;

    const modName = parseProfileDragId(String(active.id));
    if (!modName) return;

    const overId = String(over.id);

    if (overId === "catalog-panel") {
      const mod = mods.find(m => m.name === modName);
      if (mod) await removeModFromProfile(mod);
      return;
    }
    if (overId.startsWith(PROFILE_PREFIX)) {
      const names = getEnabledModNames(mods);
      const oldIndex = names.indexOf(modName);
      const newIndex = names.indexOf(overId.slice(PROFILE_PREFIX.length));
      if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
        await applyProfileOrder(arrayMove(names, oldIndex, newIndex), { modName });
      }
      return;
    }
    if (overId === "profile-panel") {
      await applyProfileOrder(
        insertEnabledModInOrder(mods, modName, null),
        { modName, block: "end" },
      );
    }
  }, [mods, removeModFromProfile, applyProfileOrder]);

  const enabledSignature = useMemo(
    () => profileMods.map(m => `${m.name}:${m.loadOrder ?? 0}`).join("|"),
    [profileMods],
  );
  useEffect(() => {
    if (!enabledSignature) return;
    const handle = setTimeout(() => { refreshOverwriteStats(); }, 500);
    return () => clearTimeout(handle);
  }, [enabledSignature, refreshOverwriteStats]);

  const sharedRowProps = useMemo(() => ({
    onShowDetail: handleShowDetail,
    onShowCompat: handleShowCompat,
    onShowDependency: handleShowDependency,
    onShowUpdate: handleShowUpdate,
    onRequestDownload: handleRequestDownload,
  }), [handleShowDetail, handleShowCompat, handleShowDependency, handleShowUpdate, handleRequestDownload]);

  const profileSortableIds = useMemo(
    () => visibleProfileMods.map((m) => profileId(m.name)),
    [visibleProfileMods],
  );

  const overwriteTooltips = useMemo(() => {
    const map: Record<string, string> = {};
    if (!overwriteStatsMap) return map;
    for (const [name, stats] of Object.entries(overwriteStatsMap)) {
      if (stats.wins > 0 || stats.losses > 0) {
        map[name] = buildOverwriteTooltip(t, stats, mods, workshopTitles);
      }
    }
    return map;
  }, [overwriteStatsMap, mods, t, workshopTitles]);

  const catalogScrollRef = useRef<HTMLDivElement>(null);
  const profileScrollRef = useRef<HTMLDivElement>(null);
  const catalogVirtualizer = useModListVirtualizer(catalogMods.length, catalogScrollRef);
  const profileVirtualizer = useModListVirtualizer(visibleProfileMods.length, profileScrollRef);

  useEffect(() => {
    catalogScrollRef.current?.scrollTo({ top: 0 });
    profileScrollRef.current?.scrollTo({ top: 0 });
  }, [activePresetName]);

  useEffect(() => {
    profileScrollRef.current?.scrollTo({ top: 0 });
  }, [profileQuery]);

  const profileTitle = activePresetName === "Default" ? t("sidebar.defaultProfile") : activePresetName || t("topbar.title");

  return (
    <div className="mod-workspace flex-1 flex flex-col overflow-hidden relative">
      <div className="panel-toolbar">
        <div className="workspace-title">
          <div className="flex items-center gap-2">
            <h1 className="truncate" title={profileTitle}>{profileTitle}</h1>
            {isDirty && <span className="dirty-label">{t("sidebar.unsaved")}</span>}
          </div>
          <p>{t("modlist.summary", { active: profileMods.length, total: mods.length })}</p>
        </div>
        <button
          onClick={handleImportLocal}
          disabled={isScanning || importBusy}
          className="btn-morandi-ghost text-xs flex items-center gap-1"
          title={t("modlist.importLocalTooltip")}
        >
          {importBusy
            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
            : <FolderInput className="w-3.5 h-3.5" />}
          {t("modlist.importLocal")}
        </button>
        <button
          type="button"
          onClick={handleRescan}
          disabled={isScanning || isCheckingUpdates || profileSwitching || importBusy}
          className="btn-morandi-ghost text-xs flex items-center gap-1"
          title={t("modlist.rescanTooltip")}
        >
          <ScanLine className="w-3.5 h-3.5" />
          {t("modlist.rescan")}
        </button>
        <button
          onClick={handleCheckUpdates}
          disabled={isCheckingUpdates || isScanning || importBusy}
          className="btn-morandi-ghost text-xs flex items-center gap-1 relative"
          title={t("update.checkUpdatesTooltip")}
        >
          <RefreshCw className={clsx("w-3.5 h-3.5", isCheckingUpdates && "animate-spin")} />
          {t("update.checkUpdates")}
          {outdatedCount > 0 && (
            <span className="ml-1 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-morandi-accent text-morandi-on-accent text-[10px] font-semibold inline-flex items-center justify-center">
              {outdatedCount}
            </span>
          )}
        </button>
        {outdatedCount > 0 && (
          <button
            type="button"
            onClick={() => setUpdateAllOpen(true)}
            disabled={isCheckingUpdates || isScanning || importBusy}
            className="btn-morandi-ghost text-xs flex items-center gap-1 text-morandi-accent"
            title={t("update.updateAllTooltip")}
          >
            <DownloadCloud className="w-3.5 h-3.5" />
            {t("update.updateAll")}
          </button>
        )}
      </div>

      {importMessage && (
        <div className="banner-info">
          {importMessage}
        </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="mod-columns flex-1 min-h-0 flex">
          <ModPanel
            title={t("modlist.panelDisabledMods")}
            titleHint={t("modlist.catalogPanelHint")}
            count={catalogMods.length}
            dropId="catalog-panel"
            batchAction={(
              <button
                type="button"
                onClick={() => setBatchConfirm("enable")}
                disabled={isScanning || importBusy || disabledCount === 0}
                className="btn-morandi-ghost text-xs flex items-center gap-1"
                title={t("modlist.allOnHint")}
              >
                <ArrowRightFromLine className="w-3.5 h-3.5" />
                {t("modlist.allOn")}
              </button>
            )}
            isOverClass="drop-zone-danger"
            scrollRef={catalogScrollRef}
            headerExtra={(
              <ModListFiltersBar
                filters={modFilters}
                onChange={setModFilters}
                availableTags={availableTags}
                sortMode={catalogSort}
                onSortModeChange={handleCatalogSort}
                sortDirection={catalogSortDir}
                onSortDirectionChange={setCatalogSortDir}
                sortBusy={subscriptionTimesBusy}
              />
            )}
            empty={isScanning ? (
              <div className="flex items-center justify-center h-full text-morandi-text-muted">
                <div className="text-center">
                  <div className="w-8 h-8 border-2 border-morandi-accent-light border-t-morandi-accent rounded-full animate-spin mx-auto mb-3" />
                  <p className="text-sm">{t("modlist.scanning")}</p>
                </div>
              </div>
            ) : catalogMods.length === 0 ? (
              <div className="mod-empty">
                {filtersActive ? <SearchX /> : mods.length ? <PackageCheck /> : <Package />}
                <p>{filtersActive ? t("modlist.noMatch") : mods.length ? t("modlist.noDisabledMods") : t("modlist.emptyLibrary")}</p>
                {filtersActive ? (
                  <button className="link-accent" onClick={() => setModFilters(DEFAULT_MOD_LIST_FILTERS)}>
                    {t("modlist.clearFilters")}
                  </button>
                ) : !mods.length && (
                  <button className="btn-morandi-accent-soft" onClick={handleImportLocal} disabled={importBusy}>
                    {importBusy
                      ? <Loader2 className="w-4 h-4 animate-spin" />
                      : <FolderInput className="w-4 h-4" />}
                    {t("modlist.importLocal")}
                  </button>
                )}
              </div>
            ) : undefined}
          >
            {!isScanning && catalogMods.length > 0 && (
              <VirtualModRows
                virtualizer={catalogVirtualizer}
                items={catalogMods}
                getItemKey={(mod) => mod.name}
                renderItem={(mod) => (
                  <CatalogModRow
                    mod={mod}
                    onAddToProfile={handleAddFromCatalog}
                    {...sharedRowProps}
                    dependencyIssueCount={0}
                    hasUpdate={!!outdatedByName[mod.name]}
                    showAddedTime={catalogSort === "added"}
                  />
                )}
              />
            )}
          </ModPanel>

          <ModPanel
            title={t("modlist.panelEnabledMods")}
            titleHint={t("modlist.profilePanelHint")}
            count={profileSearchApplied ? `${visibleProfileMods.length}/${profileMods.length}` : profileMods.length}
            headerExtra={(
              <div className="mt-2">
                <div className="flex items-center gap-1.5">
                  <ModSearchInput
                    className="relative flex-1 min-w-0"
                    value={profileQuery}
                    onChange={setProfileQuery}
                    placeholder={t("modlist.profileSearchPlaceholder")}
                    ariaLabel={t("modlist.profileSearchLabel")}
                  />
                  <div
                    className="order-guide !mt-0 !h-auto shrink-0"
                    title={profileSearchApplied ? t("modlist.dragDisabledHint") : undefined}
                  >
                    <button
                      type="button"
                      onClick={() => setAutoSortOpen(true)}
                      disabled={isScanning || importBusy || autoSortBusy || profileMods.length === 0}
                      className="btn-morandi-ghost text-xs flex items-center gap-1"
                      title={t("modlist.autoSortTooltip")}
                    >
                      {autoSortBusy
                        ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        : <ListOrdered className="w-3.5 h-3.5" />}
                      {t("modlist.autoSort")}
                    </button>
                  </div>
                </div>
                {profileSearchApplied && (
                  <p
                    className="mt-1.5 text-[11px] leading-tight text-morandi-text-muted"
                    title={t("modlist.dragDisabledHint")}
                    role="status"
                  >
                    {t("modlist.filterReorderLocked")}
                  </p>
                )}
              </div>
            )}
            dropId="profile-panel"
            batchAction={(
              <button
                type="button"
                onClick={() => setBatchConfirm("disable")}
                disabled={isScanning || importBusy || profileMods.length === 0}
                className="btn-morandi-ghost text-xs flex items-center gap-1"
                title={t("modlist.allOffHint")}
              >
                <ArrowLeftFromLine className="w-3.5 h-3.5" />
                {t("modlist.allOff")}
              </button>
            )}
            isOverClass="drop-zone-accent"
            scrollRef={profileScrollRef}
            empty={isScanning ? null : profileMods.length === 0 ? (
              <div className="mod-empty">
                <Layers />
                <p>{t("modlist.emptyProfile")}</p>
                <span>{t("modlist.enableGuide")}</span>
              </div>
            ) : visibleProfileMods.length === 0 ? (
              <div className="mod-empty">
                <SearchX />
                <p>{t("modlist.profileNoMatch")}</p>
                <button type="button" className="link-accent" onClick={() => setProfileQuery("")}>
                  {t("modlist.clearSearch")}
                </button>
              </div>
            ) : undefined}
          >
            <SortableContext items={profileSortableIds} strategy={verticalListSortingStrategy}>
              {visibleProfileMods.length > 0 && (
                <VirtualModRows
                  virtualizer={profileVirtualizer}
                  items={visibleProfileMods}
                  getItemKey={(mod) => mod.name}
                  renderItem={(mod) => (
                    <ProfileModRow
                      mod={mod}
                      orderNumber={profileOrderNumbers.get(mod.name) ?? 0}
                      overwriteStats={overwriteStatsMap?.[mod.name]}
                      overwriteTooltip={overwriteTooltips[mod.name]}
                      {...sharedRowProps}
                      onRemove={removeModFromProfile}
                      onMoveUp={handleMoveUp}
                      onMoveDown={handleMoveDown}
                      dependencyIssueCount={dependencyIssueCounts[mod.name] ?? 0}
                      hasUpdate={!!outdatedByName[mod.name]}
                      isAtListTop={mod.name === listEdgeByName.top}
                      isAtListBottom={mod.name === listEdgeByName.bottom}
                      reorderLocked={profileSearchApplied}
                    />
                  )}
                />
              )}
            </SortableContext>
          </ModPanel>
        </div>

        <DragOverlay>
          {activeDragMod ? <DragOverlayContent mod={activeDragMod} /> : null}
        </DragOverlay>
      </DndContext>

      {profileSwitching && (
        <div
          className="absolute inset-0 z-20 flex items-center justify-center bg-morandi-page/60 backdrop-blur-[1px]"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-morandi-card shadow-sm border border-morandi-border-light text-sm text-morandi-text-secondary">
            <div className="w-4 h-4 border-2 border-morandi-accent-light border-t-morandi-accent rounded-full animate-spin" />
            {t("modlist.switchingProfile")}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={autoSortOpen}
        busy={autoSortBusy}
        title={t("modlist.autoSortConfirmTitle")}
        message={t("modlist.autoSortConfirmMsg")}
        confirmText={t("modlist.autoSort")}
        onConfirm={() => { void handleAutoSort(); }}
        onCancel={() => { if (!autoSortBusy) setAutoSortOpen(false); }}
      />

      <ConfirmDialog
        open={updateAllOpen}
        busy={isCheckingUpdates}
        title={t("update.updateAll")}
        message={t("update.updateAllConfirm", { n: outdatedCount })}
        confirmText={t("update.updateAll")}
        variant="warning"
        onConfirm={() => { void handleUpdateAll(); }}
        onCancel={() => { if (!isCheckingUpdates) setUpdateAllOpen(false); }}
      />

      <ConfirmDialog
        open={batchConfirm === "enable"}
        busy={batchBusy}
        title={t("modlist.allOn")}
        message={t("modlist.allOnConfirmMsg", { n: disabledCount })}
        confirmText={t("modlist.allOn")}
        variant="primary"
        onConfirm={() => { void handleEnableAll(); }}
        onCancel={() => { if (!batchBusy) setBatchConfirm(null); }}
      />

      <ConfirmDialog
        open={batchConfirm === "disable"}
        busy={batchBusy}
        title={t("modlist.allOff")}
        message={t("modlist.allOffConfirmMsg", { n: profileMods.length })}
        confirmText={t("modlist.allOff")}
        variant="warning"
        onConfirm={() => { void handleDisableAll(); }}
        onCancel={() => { if (!batchBusy) setBatchConfirm(null); }}
      />

      {selectedMod && mods.some(m => m.name === selectedMod.name) && (
        <ModDetailModal
          mod={mods.find(m => m.name === selectedMod.name) ?? selectedMod}
          onClose={() => setSelectedMod(null)}
          onShowUpdate={handleShowUpdate}
          onDeleteLocal={handleDeleteLocal}
        />
      )}
    </div>
  );
}
