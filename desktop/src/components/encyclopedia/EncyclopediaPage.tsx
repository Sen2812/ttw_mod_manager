import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Columns2, Loader2, RefreshCw, Search, X } from "lucide-react";
import { useI18nStore, useT } from "../../i18n";
import { useStore } from "../../store";
import type { EncyclopediaRace, EncyclopediaResult, EncyclopediaUnit, EncyclopediaUnitSummary, Mod } from "../../types";
import { clearGameImageCache } from "../../hooks/useGameImage";
import { enabledModsSignature } from "../../utils/enabled-mods-signature";
import UnitMonogram from "../units/UnitMonogram";
import GameImage from "../units/GameImage";
import RaceCrest from "./RaceCrest";
import RaceGrid from "./RaceGrid";
import RosterView, { type OriginFilter } from "./RosterView";
import UnitCompareView, { COMPARE_MAX } from "./UnitCompareView";
import { ENCYCLOPEDIA_SCOPE, SkinArtContext } from "./skin";

const UNASSIGNED_RACE = "unassigned";

function matches(unit: EncyclopediaUnitSummary, needle: string): boolean {
  return (
    unit.name.toLowerCase().includes(needle) ||
    unit.key.toLowerCase().includes(needle) ||
    (unit.mountName ? unit.mountName.toLowerCase().includes(needle) : false)
  );
}

/** Same inputs the worker uses for the encyclopedia session (enabled non-movie packs + order). */
function encyclopediaModsSignature(mods: Mod[]): string {
  return enabledModsSignature(mods.filter((mod) => !mod.isMovie));
}

export default function EncyclopediaPage({ active }: { active: boolean }) {
  const t = useT();
  const locale = useI18nStore((s) => s.locale);
  const enabledModCount = useStore((s) => s.mods.filter((m) => m.isEnabled && !m.isMovie).length);
  const modsSignature = useStore((s) => encyclopediaModsSignature(s.mods));
  const [result, setResult] = useState<EncyclopediaResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [raceKey, setRaceKey] = useState<string | null>(null);
  const [section, setSection] = useState("all");
  const [origin, setOrigin] = useState<OriginFilter>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedUnit, setSelectedUnit] = useState<EncyclopediaUnit | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const [compareUnits, setCompareUnits] = useState<EncyclopediaUnit[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [query, setQuery] = useState("");
  const generation = useRef<number | undefined>(undefined);
  const requestId = useRef(0);
  const detailRequestId = useRef(0);
  const compareRequestId = useRef(0);
  const detailCache = useRef(new Map<string, EncyclopediaUnit>());
  const seenModsSignature = useRef<string | null>(null);

  const load = useCallback(async (force = false) => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const next = await window.api.getUnitEncyclopedia(locale, force);
      if (id !== requestId.current) return;
      if (next.generation !== generation.current) {
        clearGameImageCache(ENCYCLOPEDIA_SCOPE);
        detailCache.current.clear();
        generation.current = next.generation;
        setSelectedUnit(null);
        setCompareKeys([]);
        setCompareUnits([]);
        setCompareOpen(false);
      }
      setResult(next);
    } catch (error) {
      if (id === requestId.current) setResult({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [locale]);

  // Reload when opened, and whenever the enabled load order changes (profile switch, toggles, reorder).
  useEffect(() => {
    if (!active) return;
    const modsChanged = seenModsSignature.current !== null && seenModsSignature.current !== modsSignature;
    seenModsSignature.current = modsSignature;
    if (modsChanged) {
      setResult(null);
      setRaceKey(null);
      setSelectedKey(null);
      setSelectedUnit(null);
      setCompareKeys([]);
      setCompareUnits([]);
      setCompareOpen(false);
      setQuery("");
      clearGameImageCache(ENCYCLOPEDIA_SCOPE);
      detailCache.current.clear();
      generation.current = undefined;
    }
    void load();
  }, [active, load, modsSignature]);

  const data = result?.ok ? result.data : undefined;
  const scale = data?.scale;
  const tooltips = data?.tooltips ?? {};
  const races = data?.races ?? [];
  const race = races.find((r) => r.key === raceKey) ?? null;

  useEffect(() => {
    if (data && raceKey && !race) setRaceKey(null);
  }, [data, raceKey, race]);

  // Fetch the full unit only when the detail panel needs it.
  useEffect(() => {
    if (!active || !selectedKey) {
      setSelectedUnit(null);
      setDetailLoading(false);
      return;
    }
    const cached = detailCache.current.get(selectedKey);
    if (cached) {
      setSelectedUnit(cached);
      setDetailLoading(false);
      return;
    }
    const id = ++detailRequestId.current;
    setDetailLoading(true);
    void window.api.getEncyclopediaUnit(selectedKey).then((unit) => {
      if (id !== detailRequestId.current) return;
      if (unit) detailCache.current.set(selectedKey, unit);
      setSelectedUnit(unit);
      setDetailLoading(false);
    }).catch(() => {
      if (id !== detailRequestId.current) return;
      setSelectedUnit(null);
      setDetailLoading(false);
    });
  }, [active, selectedKey, data?.units]);

  useEffect(() => {
    if (!active || compareKeys.length === 0) {
      setCompareUnits([]);
      setCompareLoading(false);
      return;
    }
    const id = ++compareRequestId.current;
    let cancelled = false;
    setCompareLoading(true);
    void (async () => {
      const units: EncyclopediaUnit[] = [];
      try {
        for (const key of compareKeys) {
          let unit = detailCache.current.get(key) ?? null;
          if (!unit) {
            unit = await window.api.getEncyclopediaUnit(key);
            if (unit) detailCache.current.set(key, unit);
          }
          if (unit) units.push(unit);
        }
      } catch {
        // Keep whatever was already resolved; button state uses compareUnits.length.
      }
      if (!cancelled && id === compareRequestId.current) {
        setCompareUnits(units);
        setCompareLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, compareKeys, data?.units]);

  const toggleCompare = useCallback((key: string) => {
    setCompareKeys((prev) => {
      if (prev.includes(key)) {
        const next = prev.filter((entry) => entry !== key);
        if (next.length < 2) setCompareOpen(false);
        return next;
      }
      if (prev.length >= COMPARE_MAX) return prev;
      return [...prev, key];
    });
  }, []);

  const clearCompare = useCallback(() => {
    setCompareKeys([]);
    setCompareUnits([]);
    setCompareOpen(false);
  }, []);

  const raceLabel = useCallback((r: EncyclopediaRace) => {
    if (r.key === UNASSIGNED_RACE) return t("encyclopedia.unassigned");
    return r.prologue ? t("encyclopedia.prologue", { name: r.name }) : r.name;
  }, [t]);

  const needle = query.trim().toLowerCase();
  const raceUnits = useMemo(() => {
    if (!data || !raceKey) return [];
    return data.units.filter((u) => u.races.includes(raceKey) && (!needle || matches(u, needle)));
  }, [data, raceKey, needle]);
  const filteredRaces = useMemo(
    () => (needle ? races.filter((r) => raceLabel(r).toLowerCase().includes(needle) || r.key.includes(needle)) : races),
    [races, needle, raceLabel],
  );
  const unitMatches = useMemo(
    () => (data && needle && !raceKey ? data.units.filter((u) => matches(u, needle)) : []),
    [data, needle, raceKey],
  );

  const openRace = (key: string) => {
    setRaceKey(key);
    setSection("all");
    setOrigin("all");
    setSelectedKey(null);
    setQuery("");
  };
  const openUnit = (unit: EncyclopediaUnitSummary) => {
    setRaceKey(unit.races[0]);
    setSection("all");
    setOrigin("all");
    setSelectedKey(unit.key);
    setQuery("");
  };
  const back = () => {
    setRaceKey(null);
    setQuery("");
  };

  const errorText = result && !result.ok
    ? (result.errorCode ? t(`encyclopedia.error.${result.errorCode}`) : result.error ?? t("encyclopedia.error.READ_FAILED"))
    : null;

  return (
    <SkinArtContext.Provider value={data?.art ?? {}}>
      <div className={active ? "wh-enc relative flex-1 min-h-0 flex flex-col" : "hidden"}>
        <header className="wh-enc-header panel-toolbar shrink-0 flex flex-wrap items-center gap-x-3 gap-y-2 !px-5 !py-2.5 min-h-14">
          {race ? (
            <button className="wh-enc-btn" onClick={back}>
              <ChevronLeft className="w-3.5 h-3.5" />
              {t("encyclopedia.back")}
            </button>
          ) : null}
          {race && <RaceCrest race={race} compact />}
          <div className="min-w-0 flex-1 basis-[12rem]">
            <h2 className="wh-title text-lg leading-tight truncate">{race ? raceLabel(race) : t("encyclopedia.title")}</h2>
            <p className="text-[11px] truncate wh-muted">
              {data
                ? t("encyclopedia.summary", { mods: result?.modCount ?? 0, units: data.units.length, races: races.length })
                : t("encyclopedia.subtitle")}
            </p>
          </div>
          <div className="wh-input-wrap w-full max-w-[280px] min-w-[10rem] flex-1">
            <Search className="wh-input-icon" aria-hidden />
            <input
              className="wh-input"
              aria-label={race ? t("encyclopedia.searchUnits") : t("encyclopedia.searchAll")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={race ? t("encyclopedia.searchUnits") : t("encyclopedia.searchAll")}
              disabled={!data}
            />
          </div>
          {compareKeys.length > 0 && (
            <button
              className="wh-enc-btn"
              onClick={() => setCompareOpen(true)}
              disabled={compareLoading || compareUnits.length < 2}
              title={
                compareLoading
                  ? t("encyclopedia.compare.loading")
                  : compareKeys.length < 2
                    ? t("encyclopedia.compare.needTwo")
                    : compareUnits.length < 2
                      ? t("encyclopedia.compare.loadFailed")
                      : t("encyclopedia.compare.open", { n: compareKeys.length })
              }
            >
              {compareLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Columns2 className="w-3.5 h-3.5" />}
              {t("encyclopedia.compare.open", { n: compareKeys.length })}
            </button>
          )}
          <button className="wh-enc-btn" onClick={() => void load(true)} disabled={loading} title={t("encyclopedia.refreshHint")}>
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {t("encyclopedia.refresh")}
          </button>
        </header>

        {!data && !errorText && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 wh-muted">
            <Loader2 className="w-7 h-7 animate-spin wh-icon-gold" />
            <span className="text-sm">{t("encyclopedia.loading", { n: enabledModCount })}</span>
            <span className="text-xs opacity-70">{t("encyclopedia.loadingHint")}</span>
          </div>
        )}
        {errorText && !data && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3">
            <p className="text-sm wh-danger-text">{errorText}</p>
            <button className="wh-enc-btn" onClick={() => void load(true)}>{t("encyclopedia.retry")}</button>
          </div>
        )}

        {data && !race && (
          <RaceGrid races={filteredRaces} unitMatches={unitMatches} raceLabel={raceLabel} onSelectRace={openRace} onSelectUnit={openUnit} />
        )}
        {data && race && scale && (
          <RosterView
            units={raceUnits}
            section={section}
            onSectionChange={setSection}
            origin={origin}
            onOriginChange={setOrigin}
            selectedKey={selectedKey}
            onSelect={setSelectedKey}
            selectedUnit={selectedUnit}
            detailLoading={detailLoading}
            scale={scale}
            tooltips={tooltips}
            comparing={!!selectedKey && compareKeys.includes(selectedKey)}
            compareFull={compareKeys.length >= COMPARE_MAX}
            onToggleCompare={() => {
              if (selectedKey) toggleCompare(selectedKey);
            }}
          />
        )}

        {compareKeys.length > 0 && !compareOpen && (
          <div className="wh-enc-compare-tray shrink-0">
            <div className="wh-enc-compare-tray-list">
              {compareKeys.map((key) => {
                const unit = compareUnits.find((entry) => entry.key === key) ?? data?.units.find((entry) => entry.key === key);
                return (
                  <div key={key} className="wh-enc-compare-tray-item">
                    <GameImage
                      scope={ENCYCLOPEDIA_SCOPE}
                      path={unit?.icon || unit?.characterArt || ""}
                      className="w-8 h-10 shrink-0 object-cover rounded"
                      fallback={<UnitMonogram name={unit?.name ?? key} />}
                    />
                    <span className="truncate text-[11px] max-w-[88px]">{unit?.name ?? key}</span>
                    <button
                      type="button"
                      className="wh-enc-compare-remove"
                      onClick={() => toggleCompare(key)}
                      title={t("encyclopedia.compare.remove")}
                      aria-label={t("encyclopedia.compare.remove")}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                className="wh-enc-btn"
                disabled={compareLoading || compareUnits.length < 2}
                title={
                  compareLoading
                    ? t("encyclopedia.compare.loading")
                    : compareKeys.length < 2
                      ? t("encyclopedia.compare.needTwo")
                      : compareUnits.length < 2
                        ? t("encyclopedia.compare.loadFailed")
                        : undefined
                }
                onClick={() => setCompareOpen(true)}
              >
                {compareLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Columns2 className="w-3.5 h-3.5" />}
                {t("encyclopedia.compare.open", { n: compareKeys.length })}
              </button>
              <button type="button" className="wh-enc-btn" onClick={clearCompare}>
                {t("encyclopedia.compare.clear")}
              </button>
            </div>
          </div>
        )}

        {compareOpen && compareUnits.length >= 2 && (
          <UnitCompareView
            units={compareUnits}
            onClose={() => setCompareOpen(false)}
            onRemove={toggleCompare}
            onClear={clearCompare}
          />
        )}
      </div>
    </SkinArtContext.Provider>
  );
}
