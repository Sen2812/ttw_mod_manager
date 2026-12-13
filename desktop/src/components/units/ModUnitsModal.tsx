import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Search, Swords, X } from "lucide-react";
import clsx from "clsx";
import { useI18nStore, useT } from "../../i18n";
import type { Mod, ModUnitsResult, UnitInfo } from "../../types";
import { getModDisplayName } from "@core/mod-manager/mod-display";
import { clearGameImageCache } from "../../hooks/useGameImage";
import GameImage from "./GameImage";
import UnitCard from "./UnitCard";

type OriginFilter = "all" | UnitInfo["origin"];
const ORIGIN_FILTERS: OriginFilter[] = ["all", "new", "override", "stats"];

interface ModUnitsModalProps {
  mod: Mod;
  onClose: () => void;
}

export default function ModUnitsModal({ mod, onClose }: ModUnitsModalProps) {
  const t = useT();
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
    const result: Record<OriginFilter, number> = { all: units.length, new: 0, override: 0, stats: 0, vanilla: 0 };
    for (const unit of units) result[unit.origin]++;
    return result;
  }, [units]);

  const errorText = result && !result.ok
    ? (result.errorCode ? t(`units.error.${result.errorCode}`) : result.error ?? t("units.error.READ_FAILED"))
    : null;

  return createPortal(
    <div className="modal-shell">
      <div className="modal-backdrop" onClick={onClose} />
      <div className="wh-panel relative z-10 w-[1040px] max-w-[calc(96vw/var(--ui-scale,1))] h-[720px] max-h-[calc(92vh/var(--ui-scale,1))] rounded-md flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3 shrink-0" style={{ borderBottom: "1px solid #3b2f1b" }}>
          <Swords className="w-4 h-4" style={{ color: "var(--wh-gold)" }} />
          <h2 className="wh-title text-base flex-1 truncate">
            {t("units.title", { name: getModDisplayName(mod) })}
          </h2>
          <button onClick={onClose} className="p-1.5 rounded hover:bg-white/10" aria-label={t("common.close")}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-1 min-h-0">
          <aside className="wh-panel-side w-[300px] shrink-0 flex flex-col min-h-0">
            <div className="p-3 space-y-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  className="wh-input pl-7"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("units.search")}
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {ORIGIN_FILTERS.map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setOrigin(filter)}
                    className={clsx("wh-chip", origin === filter && "!border-[#d9b867] !text-[#f3e8cc]")}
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
                >
                  <GameImage
                    scope={scope}
                    path={unit.icon}
                    lazy
                    className="w-8 h-8 shrink-0 inline-block object-contain"
                    fallback={<span className="w-8 h-8 inline-block rounded-sm bg-black/40" />}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs truncate">{unit.name}</span>
                    <span className="block text-[10px] truncate" style={{ color: "var(--wh-ink-dim)" }}>{unit.casteName}</span>
                  </span>
                </button>
              ))}
              {result?.ok && filtered.length === 0 && (
                <p className="text-xs text-center py-6" style={{ color: "var(--wh-ink-dim)" }}>
                  {units.length === 0 ? t("units.empty") : t("units.noMatch")}
                </p>
              )}
            </div>
          </aside>

          <main className="flex-1 min-w-0 overflow-y-auto p-5">
            {!result && (
              <div className="h-full flex flex-col items-center justify-center gap-2" style={{ color: "var(--wh-ink-dim)" }}>
                <Loader2 className="w-6 h-6 animate-spin" />
                <span className="text-xs">{t("units.loading")}</span>
              </div>
            )}
            {errorText && (
              <p className="text-sm" style={{ color: "#d6a08f" }}>{errorText}</p>
            )}
            {result?.ok && selected && <UnitCard scope={scope} unit={selected} />}
            {result?.ok && result.warnings.length > 0 && (
              <details className="mt-6 text-[11px]" style={{ color: "var(--wh-ink-dim)" }}>
                <summary className="cursor-pointer">{t("units.warnings", { n: result.warnings.length })}</summary>
                <ul className="mt-1 space-y-0.5 font-mono break-all">
                  {result.warnings.slice(0, 50).map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              </details>
            )}
          </main>
        </div>
      </div>
    </div>,
    document.body,
  );
}
