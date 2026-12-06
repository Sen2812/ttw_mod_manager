import { useCallback, useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { useT } from "../../i18n";
import type { EncyclopediaRace, EncyclopediaUnitSummary } from "../../types";
import GameImage from "../units/GameImage";
import { ENCYCLOPEDIA_SCOPE, useSkinUrl } from "./skin";
import UnitTile, { type UnitCardFrames } from "./UnitTile";

interface RaceGridProps {
  races: EncyclopediaRace[];
  /** Units matching the search box across every race (empty without a query). */
  unitMatches: EncyclopediaUnitSummary[];
  raceLabel: (race: EncyclopediaRace) => string;
  onSelectRace: (raceKey: string) => void;
  onSelectUnit: (unit: EncyclopediaUnitSummary) => void;
}

const MAX_UNIT_MATCHES = 120;

export default function RaceGrid({ races, unitMatches, raceLabel, onSelectRace, onSelectUnit }: RaceGridProps) {
  const t = useT();
  const framePlain = useSkinUrl("unit_card_frame_plain");
  const frameHover = useSkinUrl("unit_card_hover");
  const frameSelected = useSkinUrl("unit_card_selected");
  const cardFrames = useMemo<UnitCardFrames>(
    () => ({ plain: framePlain, hover: frameHover, selected: frameSelected }),
    [framePlain, frameHover, frameSelected],
  );
  const handleSelect = useCallback(
    (key: string) => {
      const unit = unitMatches.find((entry) => entry.key === key);
      if (unit) onSelectUnit(unit);
    },
    [onSelectUnit, unitMatches],
  );
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-6">
      <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(420px, 1fr))" }}>
        {races.map((race) => (
          <button key={race.key} className="wh-enc-race" onClick={() => onSelectRace(race.key)} data-race={race.key}>
            {race.image && (
              <GameImage scope={ENCYCLOPEDIA_SCOPE} path={race.image} lazy className="absolute inset-0 w-full h-full object-cover object-right" />
            )}
            <span className="wh-enc-race-shade" />
            <span className="absolute inset-y-0 left-3 right-4 flex items-center gap-3">
              {race.crest && (
                <GameImage scope={ENCYCLOPEDIA_SCOPE} path={race.crest} lazy className="w-12 h-12 shrink-0 object-contain drop-shadow-[0_2px_3px_rgba(0,0,0,0.9)]" />
              )}
              <span className="min-w-0 flex-1">
                <span className="wh-title block text-lg leading-tight truncate">{raceLabel(race)}</span>
                <span className="block text-xs mt-0.5" style={{ color: "var(--wh-ink-dim)" }}>{t("encyclopedia.unitCount", { n: race.count })}</span>
              </span>
              <ChevronRight className="w-5 h-5 shrink-0" style={{ color: "var(--wh-gold)" }} />
            </span>
          </button>
        ))}
      </div>
      {races.length === 0 && unitMatches.length === 0 && (
        <p className="text-sm text-center py-10" style={{ color: "var(--wh-ink-dim)" }}>{t("encyclopedia.noMatch")}</p>
      )}

      {unitMatches.length > 0 && (
        <section>
          <h3 className="wh-title text-sm mb-3">
            {t("encyclopedia.unitMatches", { n: unitMatches.length })}
            {unitMatches.length > MAX_UNIT_MATCHES && (
              <span className="ml-2 text-xs font-normal" style={{ color: "var(--wh-ink-dim)" }}>{t("encyclopedia.showingFirst", { n: MAX_UNIT_MATCHES })}</span>
            )}
          </h3>
          <div className="flex flex-wrap gap-3">
            {unitMatches.slice(0, MAX_UNIT_MATCHES).map((unit) => (
              <UnitTile key={unit.key} unit={unit} selected={false} onSelect={handleSelect} frames={cardFrames} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
