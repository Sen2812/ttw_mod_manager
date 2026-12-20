import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Search, Swords, X } from "lucide-react";
import clsx from "clsx";
import { useI18nStore, useT } from "../../i18n";
import type { EncyclopediaSkinArt, EncyclopediaStatScale, EncyclopediaUnit, Mod, ModUnitsResult } from "../../types";
import { useModDisplayName } from "../../hooks/useWorkshopTitles";
import { clearGameImageCache } from "../../hooks/useGameImage";
import UnitInfoPanel from "../encyclopedia/UnitInfoPanel";
import { ImageScopeContext, SkinArtContext } from "../encyclopedia/skin";
import UnitMonogram from "./UnitMonogram";
import GameImage from "./GameImage";

type OriginFilter = "all" | EncyclopediaUnit["origin"];
const ORIGIN_FILTERS: OriginFilter[] = ["all", "new", "override", "stats"];
const EMPTY_ART: Partial<Record<EncyclopediaSkinArt, string>> = {};
/** Mirror of core ENCYCLOPEDIA_STAT_SCALE — keep renderer free of Node-bound @core/units/encyclopedia. */
const FALLBACK_SCALE: EncyclopediaStatScale = {
  health: 20_000,
  healthPerModel: 12_000,
  modelCount: 160,
  armour: 200,
  morale: 120,
  speed: 120,
  movement: 140,
  meleeAttack: 100,
  meleeDefence: 100,
  weapon: 200,
  charge: 100,
  ammo: 80,
  range: 450,
  missile: 200,
  attackInterval: 5,
};

interface ModUnitsModalProps {
  mod: Mod;
  onClose: () => void;
}

export default function ModUnitsModal({ mod, onClose }: ModUnitsModalProps) {
  const t = useT();
  const displayName = useModDisplayName(mod);
  const locale = useI18nStore((s) => s.locale);
  const [result, setResult] = useState<ModUnitsResult | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [origin, setOrigin] = useState<OriginFilter>("all");
  const scope = `mod:${mod.name}`;

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    window.api
      .getModUnits(mod.name, locale)
      .then((next) => {
        if (cancelled) return;
        setResult(next);
        setSelectedKey(next.units[0]?.key ?? null);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setResult({ ok: false, error: error instanceof Error ? error.message : String(error), units: [], warnings: [] });
        }
      });
    return () => { cancelled = true; };
  }, [mod.name, locale]);

  useEffect(() => () => {
    clearGameImageCache(`mod:${mod.name}`);
    void window.api.releaseModUnits(mod.name);
  }, [mod.name]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const units = result?.units ?? [];
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return units.filter((unit) => {
      if (origin !== "all" && unit.origin !== origin) return false;
      if (!needle) return true;
      return unit.name.toLowerCase().includes(needle) || unit.key.toLowerCase().includes(needle);
    });
  }, [units, query, origin]);

  const selected = filtered.find((unit) => unit.key === selectedKey) ?? filtered[0] ?? null;
  const counts = useMemo(() => {
    const next: Record<OriginFilter, number> = { all: units.length, new: 0, override: 0, stats: 0, vanilla: 0 };
    for (const unit of units) next[unit.origin]++;
    return next;
  }, [units]);

  const errorText = result && !result.ok
    ? (result.errorCode ? t(`units.error.${result.errorCode}`) : result.error ?? t("units.error.READ_FAILED"))
    : null;

  const scale = result?.scale ?? FALLBACK_SCALE;
  const art = result?.art ?? EMPTY_ART;

  return createPortal(
    <div className="modal-shell">
      <div className="wh-backdrop" onClick={onClose} />
      <div className="wh-panel relative z-10 w-[1040px] max-w-[calc(96vw/var(--ui-scale,1))] h-[720px] max-h-[calc(92vh/var(--ui-scale,1))] flex flex-col overflow-hidden">
        <div className="wh-panel-header">
          <Swords className="w-4 h-4 wh-icon-gold shrink-0" />
          <h2 className="wh-title text-base flex-1 truncate">
            {t("units.title", { name: displayName })}
          </h2>
          <button type="button" onClick={onClose} className="wh-modal-close" aria-label={t("common.close")}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <ImageScopeContext.Provider value={scope}>
          <SkinArtContext.Provider value={art}>
            <div className="flex flex-1 min-h-0">
              <aside className="wh-panel-side w-[300px] shrink-0 flex flex-col min-h-0">
                <div className="p-3 space-y-2 shrink-0">
                  <div className="wh-input-wrap">
                    <Search className="wh-input-icon" aria-hidden />
                    <input
                      className="wh-input"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      aria-label={t("units.search")}
                      placeholder={t("units.search")}
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {ORIGIN_FILTERS.map((filter) => (
                      <button
                        key={filter}
                        onClick={() => setOrigin(filter)}
                        aria-pressed={origin === filter}
                        className={clsx("wh-chip", origin === filter && "wh-chip-active")}
                        title={filter === "all" ? undefined : t(`units.originHint.${filter}`)}
                      >
                        {t(`units.filter.${filter}`)} {counts[filter]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="wh-divider" />
                <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                  {filtered.map((unit) => (
                    <button
                      key={unit.key}
                      className={clsx("wh-row", selected?.key === unit.key && "wh-row-active")}
                      onClick={() => setSelectedKey(unit.key)}
                      aria-pressed={selected?.key === unit.key}
                    >
                      <GameImage
                        scope={scope}
                        path={unit.icon || unit.characterArt}
                        lazy
                        className="w-8 h-8 shrink-0 inline-block object-contain"
                        fallback={<UnitMonogram name={unit.name} />}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs truncate">{unit.name}</span>
                        <span className="block text-[10px] truncate wh-muted">
                          {unit.categoryName || unit.casteName}
                        </span>
                      </span>
                    </button>
                  ))}
                  {result?.ok && filtered.length === 0 && (
                    <p className="text-xs text-center py-6 wh-muted">
                      {units.length === 0 ? t("units.empty") : t("units.noMatch")}
                    </p>
                  )}
                </div>
              </aside>

              <main className="flex-1 min-w-0 overflow-y-auto p-5">
                {!result && (
                  <div className="h-full flex flex-col items-center justify-center gap-2 wh-muted">
                    <Loader2 className="w-6 h-6 animate-spin wh-icon-gold" />
                    <span className="text-xs">{t("units.loading")}</span>
                  </div>
                )}
                {errorText && (
                  <p className="text-sm wh-danger-text">{errorText}</p>
                )}
                {result?.ok && selected && (
                  <UnitInfoPanel unit={selected} scale={scale} />
                )}
                {result?.ok && result.warnings.length > 0 && (
                  <details className="mt-6 text-[11px] wh-muted">
                    <summary className="cursor-pointer">{t("units.warnings", { n: result.warnings.length })}</summary>
                    <ul className="mt-1 space-y-0.5 font-mono break-all">
                      {result.warnings.slice(0, 50).map((warning, index) => <li key={index}>{warning}</li>)}
                    </ul>
                  </details>
                )}
              </main>
            </div>
          </SkinArtContext.Provider>
        </ImageScopeContext.Provider>
      </div>
    </div>,
    document.body,
  );
}
