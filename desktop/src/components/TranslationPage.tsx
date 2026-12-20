import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Languages, Loader2 } from "lucide-react";
import { sortByAddedTime, sortByName } from "@core/mod-manager/mod-sorting";
import { getModDisplayName } from "@core/mod-manager/mod-display";
import { useWorkshopTitles } from "../hooks/useWorkshopTitles";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Mod } from "../types";
import { collectModFilterTags, DEFAULT_MOD_LIST_FILTERS, filterMods, hasActiveModFilters, type ModListFilterState } from "../utils/mod-list-filters";
import { useWorkshopTagLabel } from "../utils/workshop-tag-label";
import ModCoverFallback from "./ModCoverFallback";
import ModListFiltersBar, { type CatalogSortDirection, type CatalogSortMode } from "./ModListFiltersBar";

const TranslationModal = lazy(() => import("./TranslationModal"));
const PAGE_SIZE = 48;

function ModCover({ mod }: { mod: Mod }) {
  const [failedPath, setFailedPath] = useState<string>();
  const image = mod.imgPath && mod.imgPath !== failedPath
    ? `file:///${encodeURI(mod.imgPath.replace(/\\/g, "/")).replace(/#/g, "%23").replace(/\?/g, "%3F")}`
    : undefined;

  return (
    <span className="block aspect-[4/3] w-full overflow-hidden border-b border-morandi-border-light bg-morandi-sidebar">
      {image ? (
        <img key={image} src={image} alt="" loading="lazy" decoding="async" draggable={false}
          className="h-full w-full object-cover" onError={() => setFailedPath(mod.imgPath)} />
      ) : (
        <ModCoverFallback tags={mod.tags ?? []} />
      )}
    </span>
  );
}

export default function TranslationPage() {
  const t = useT();
  const workshopTitles = useWorkshopTitles();
  const mods = useStore((s) => s.mods);
  const setMods = useStore((s) => s.setMods);
  const scanning = useStore((s) => s.isScanning);
  const game = useStore((s) => s.currentGame);
  const tagLabel = useWorkshopTagLabel();
  const scroll = useRef<HTMLElement>(null);
  const [filters, setFilters] = useState(DEFAULT_MOD_LIST_FILTERS);
  const [sortMode, setSortMode] = useState<CatalogSortMode>("name");
  const [sortDirection, setSortDirection] = useState<CatalogSortDirection>("asc");
  const [sortBusy, setSortBusy] = useState(false);
  const [sortError, setSortError] = useState(false);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Mod | null>(null);
  const installed = useMemo(() => mods.filter((mod) => mod.path && !mod.isDeleted && !mod.pendingDownload), [mods]);
  const packSignature = useMemo(() => JSON.stringify(installed.map(({ path, size, lastChangedLocal }) =>
    JSON.stringify([path, size, lastChangedLocal])).sort()), [installed]);
  const [catalog, setCatalog] = useState<{ paths: Set<string>; unreadable: number }>();
  const [catalogError, setCatalogError] = useState(false);
  const [checking, setChecking] = useState(true);
  const [scanAttempt, setScanAttempt] = useState(0);

  useEffect(() => {
    if (scanning) return;
    let cancelled = false;
    setChecking(true);
    setCatalogError(false);
    // Coalesce metadata bursts from Workshop downloads and profile changes.
    const timer = window.setTimeout(async () => {
      try {
        const result = await window.api.getTranslatableMods();
        if (!cancelled) setCatalog({ paths: new Set(result.paths), unreadable: result.unreadable });
      } catch {
        if (!cancelled) setCatalogError(true);
      } finally {
        if (!cancelled) setChecking(false);
      }
    }, 100);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [game, packSignature, scanAttempt, scanning]);

  const translatable = useMemo(() => installed.filter((mod) => catalog?.paths.has(mod.path)), [installed, catalog]);
  const availableTags = useMemo(() => collectModFilterTags(translatable), [translatable]);
  const filtersActive = hasActiveModFilters(filters);
  const matches = useMemo(() => {
    const filtered = filterMods(translatable, filters, { tagLabel, workshopTitles });
    const sorted = sortMode === "added" ? sortByAddedTime(filtered) : sortByName(filtered);
    return (sortDirection === "desc") === (sortMode === "added") ? sorted : sorted.reverse();
  }, [translatable, filters, tagLabel, workshopTitles, sortMode, sortDirection]);
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount - 1);

  function changePage(nextPage: number) {
    setPage(nextPage);
    scroll.current?.scrollTo(0, 0);
  }

  function pagination() {
    return <nav aria-label={t("translation.galleryPagination")} className="flex shrink-0 items-center gap-1.5 text-xs text-morandi-text-secondary">
      <button type="button" className="icon-btn h-8 w-8" aria-label={t("translation.prevPage")} disabled={activePage === 0}
        onClick={() => changePage(activePage - 1)}><ChevronLeft aria-hidden="true" className="h-4 w-4" /></button>
      <select className="select-morandi w-auto px-2 tabular-nums" aria-label={t("translation.galleryPage")} value={activePage}
        onChange={(event) => changePage(Number(event.target.value))}>
        {Array.from({ length: pageCount }, (_, index) => (
          <option value={index} key={index}>{t("translation.galleryPageNumber", { page: index + 1, total: pageCount })}</option>
        ))}
      </select>
      <button type="button" className="icon-btn h-8 w-8" aria-label={t("translation.nextPage")} disabled={activePage === pageCount - 1}
        onClick={() => changePage(activePage + 1)}><ChevronRight aria-hidden="true" className="h-4 w-4" /></button>
    </nav>;
  }

  function changeFilters(next: ModListFilterState) {
    setFilters(next);
    setPage(0);
  }

  async function changeSort(mode: CatalogSortMode) {
    setSortMode(mode);
    setSortDirection(mode === "added" ? "desc" : "asc");
    setPage(0);
    setSortError(false);
    if (mode !== "added") return;
    setSortBusy(true);
    try {
      const game = useStore.getState().currentGame;
      const result = await window.api.refreshSubscriptionTimes();
      if (!result.ok) setSortError(true);
      else if (result.mods && useStore.getState().currentGame === game) {
        const details = new Map(result.mods.map((mod) => [mod.path, mod.subbedTime]));
        setMods(useStore.getState().mods.map((mod) => details.has(mod.path) && details.get(mod.path) !== mod.subbedTime
          ? { ...mod, subbedTime: details.get(mod.path) } : mod));
      }
    } catch {
      setSortError(true);
    } finally {
      setSortBusy(false);
    }
  }

  return (
    <main ref={scroll} className="translation-gallery min-h-0 flex-1 overflow-auto bg-morandi-page px-4 py-5 sm:px-7">
      <div className="w-full space-y-3">
        <header className="flex items-start gap-3">
          <div className="rounded-lg bg-morandi-accent-light p-2.5 text-morandi-accent"><Languages aria-hidden="true" className="h-5 w-5" /></div>
          <div>
            <h1 className="text-lg font-semibold text-morandi-text">{t("topbar.navTranslation")}</h1>
            <p className="mt-1 text-sm text-morandi-text-secondary">{t("translation.chooseModHint")}</p>
          </div>
        </header>
        <section aria-labelledby="translation-mod-gallery">
          <div className="sticky top-0 z-20 mb-3 flex flex-wrap items-start justify-between gap-x-5 gap-y-2 border-b border-morandi-border-light bg-morandi-page py-2">
            <h2 id="translation-mod-gallery" className="flex min-h-8 items-center gap-2 text-sm font-semibold text-morandi-text">
              {t("translation.translatableMods")}
              <span className="font-mono text-xs font-normal text-morandi-text-muted">{catalog ? translatable.length : "—"}</span>
            </h2>
            <ModListFiltersBar
              className="w-full min-w-0 sm:max-w-[36rem] sm:flex-1"
              filters={filters}
              onChange={changeFilters}
              availableTags={availableTags}
              sortMode={sortMode}
              onSortModeChange={changeSort}
              sortDirection={sortDirection}
              onSortDirectionChange={(direction) => { setSortDirection(direction); setPage(0); }}
              sortBusy={sortBusy}
            />
            {matches.length > 0 && <div className="flex flex-wrap items-center gap-2 text-xs text-morandi-text-muted">
              <span role="status">{t("translation.entryRange", { start: activePage * PAGE_SIZE + 1, end: Math.min((activePage + 1) * PAGE_SIZE, matches.length), count: matches.length })}</span>
              {pageCount > 1 && pagination()}
            </div>}
            {sortError && <p role="status" className="w-full text-xs text-morandi-text-secondary">{t("translation.subscriptionTimesFailed")}</p>}
          </div>
          {(catalogError || (catalog?.unreadable ?? 0) > 0 || (catalog && (scanning || checking))) && (
            <div className="mb-3 flex items-center gap-2 text-xs text-morandi-text-secondary">
              <p role="status">{catalogError ? t("translation.catalogFailed") : (scanning || checking) ? t("translation.checkingLocs") : t("translation.unreadablePacks", { count: catalog?.unreadable ?? 0 })}</p>
              {!checking && !scanning && <button type="button" className="link-accent" onClick={() => setScanAttempt((attempt) => attempt + 1)}>{t("common.refresh")}</button>}
            </div>
          )}
          {matches.length ? (
            <div className="translation-mod-grid grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-3 sm:gap-4">
              {matches.slice(activePage * PAGE_SIZE, (activePage + 1) * PAGE_SIZE).map((mod) => {
                const name = getModDisplayName(mod, workshopTitles, mod.name);
                return <button key={mod.path} type="button" onClick={() => setSelected(mod)}
                  title={name !== mod.name ? `${name} · ${mod.name}` : mod.name}
                  className="group flex min-w-0 flex-col overflow-hidden rounded-lg border border-morandi-border bg-morandi-card text-left hover:border-morandi-accent hover:bg-morandi-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-morandi-accent">
                  <ModCover mod={mod} />
                  <span className="flex w-full flex-1 items-start gap-2 p-3">
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="line-clamp-2 break-words text-sm font-semibold leading-5 text-morandi-text">{name}</span>
                      {name !== mod.name && <span className="mt-auto truncate font-mono text-xs text-morandi-text-muted">{mod.name}</span>}
                    </span>
                    <ArrowUpRight aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-morandi-text-muted group-hover:text-morandi-accent group-focus-visible:text-morandi-accent" />
                  </span>
                </button>;
              })}
            </div>
          ) : (
            <div className="space-y-2 rounded-lg border border-morandi-border-light bg-morandi-card px-4 py-10 text-center text-sm text-morandi-text-muted">
              <p role="status" className="flex items-center justify-center gap-2">
                {(scanning || checking) && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
                {t(scanning || checking ? "translation.checkingLocs" : catalogError ? "translation.catalogUnavailable" : translatable.length ? "translation.noMatchingMods" : "translation.noTranslatableMods")}
              </p>
              {filtersActive && <button type="button" className="link-accent" onClick={() => changeFilters(DEFAULT_MOD_LIST_FILTERS)}>{t("modlist.clearFilters")}</button>}
            </div>
          )}
          {pageCount > 1 && <div className="mt-3 flex items-center justify-end gap-2 border-t border-morandi-border-light py-2 text-xs text-morandi-text-muted">
            {pagination()}
          </div>}
        </section>
      </div>
      {selected && (
        <Suspense fallback={<p role="status" className="mt-3 text-center text-sm text-morandi-text-muted">{t("translation.loading")}</p>}>
          <TranslationModal mod={installed.find((mod) => mod.path === selected.path) ?? selected} onClose={() => setSelected(null)} backLabel={t("translation.backToGallery")} />
        </Suspense>
      )}
    </main>
  );
}
