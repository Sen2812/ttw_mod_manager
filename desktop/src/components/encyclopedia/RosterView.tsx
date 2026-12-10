import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import clsx from "clsx";
import { useT } from "../../i18n";
import type {
  EncyclopediaStatScale,
  EncyclopediaStatTooltips,
  EncyclopediaUnit,
  EncyclopediaUnitSummary,
  UnitInfo,
} from "../../types";
import UnitInfoPanel from "./UnitInfoPanel";
import UnitTile, { type UnitCardFrames } from "./UnitTile";
import { useSkinUrl } from "./skin";

/** Order of the sections in the game's roster. */
const SECTION_ORDER = [
  "lord",
  "hero",
  "infantry",
  "missile_infantry",
  "cavalry_chariots",
  "missile_cavalry_chariots",
  "monster_beasts",
  "missile_monster_beasts",
  "artillery_war_machines",
  "flying_war_machine",
  "campaign_exclusives",
];

export type OriginFilter = "all" | UnitInfo["origin"];
export const ORIGIN_FILTERS: OriginFilter[] = ["all", "vanilla", "override", "new"];

const CARD_WIDTH = 72;
const GAP_X = 12;
const GAP_Y = 16;
/** Art 156 + name gap/block 70 + row gap. Fixed so the virtualizer never needs dynamic measure. */
const ROW_HEIGHT = 156 + 70 + GAP_Y;
const HEADER_HEIGHT = 42;
const LIST_PADDING_X = 40; // px-5 on both sides

interface Section {
  key: string;
  name: string;
  units: EncyclopediaUnitSummary[];
}

type RosterItem =
  | { kind: "header"; key: string; section: Section }
  | { kind: "row"; key: string; units: EncyclopediaUnitSummary[] };

interface RosterViewProps {
  units: EncyclopediaUnitSummary[];
  section: string;
  onSectionChange: (section: string) => void;
  origin: OriginFilter;
  onOriginChange: (origin: OriginFilter) => void;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  /** Full unit for the open detail panel; null while it is still loading. */
  selectedUnit: EncyclopediaUnit | null;
  detailLoading: boolean;
  scale: EncyclopediaStatScale;
  tooltips: EncyclopediaStatTooltips;
  comparing: boolean;
  compareFull: boolean;
  onToggleCompare: () => void;
}

function SectionTitle({ section }: { section: Section }) {
  const background = useSkinUrl("parchment_divider_title");
  return (
    <h3 className="wh-enc-section-title" style={background ? { backgroundImage: `url(${background})` } : { background: "#1d140e" }}>
      <span className="wh-title text-sm">{section.name}</span>
      <span className="text-xs" style={{ color: "var(--wh-ink-dim)" }}>{section.units.length}</span>
    </h3>
  );
}

function columnCount(width: number): number {
  const inner = Math.max(CARD_WIDTH, width - LIST_PADDING_X);
  return Math.max(1, Math.floor((inner + GAP_X) / (CARD_WIDTH + GAP_X)));
}

function buildItems(sections: Section[], cols: number): RosterItem[] {
  const items: RosterItem[] = [];
  for (const section of sections) {
    items.push({ kind: "header", key: `h:${section.key}`, section });
    for (let index = 0; index < section.units.length; index += cols) {
      items.push({ kind: "row", key: `r:${section.key}:${index}`, units: section.units.slice(index, index + cols) });
    }
  }
  return items;
}

export default function RosterView({
  units,
  section,
  onSectionChange,
  origin,
  onOriginChange,
  selectedKey,
  onSelect,
  selectedUnit,
  detailLoading,
  scale,
  tooltips,
  comparing,
  compareFull,
  onToggleCompare,
}: RosterViewProps) {
  const t = useT();
  const listRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(8);
  // Shared frame art loaded once for the whole roster (CSS variables on each card).
  const framePlain = useSkinUrl("unit_card_frame_plain");
  const frameHover = useSkinUrl("unit_card_hover");
  const frameSelected = useSkinUrl("unit_card_selected");
  const frames = useMemo<UnitCardFrames>(
    () => ({ plain: framePlain, hover: frameHover, selected: frameSelected }),
    [framePlain, frameHover, frameSelected],
  );

  const handleSelect = useCallback((key: string) => onSelect(key), [onSelect]);

  useEffect(() => {
    const node = listRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setCols(columnCount(node.clientWidth)));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  const originCounts = useMemo(() => {
    const counts: Record<OriginFilter, number> = { all: units.length, vanilla: 0, override: 0, new: 0, stats: 0 };
    for (const unit of units) counts[unit.origin]++;
    return counts;
  }, [units]);

  const sections = useMemo(() => {
    const byKey = new Map<string, Section>();
    for (const unit of units) {
      if (origin !== "all" && unit.origin !== origin) continue;
      let entry = byKey.get(unit.section);
      if (!entry) {
        entry = { key: unit.section, name: unit.sectionName, units: [] };
        byKey.set(unit.section, entry);
      }
      entry.units.push(unit);
    }
    const rank = (key: string) => {
      const index = SECTION_ORDER.indexOf(key);
      return index >= 0 ? index : SECTION_ORDER.length;
    };
    return [...byKey.values()].sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name));
  }, [units, origin]);

  const activeSection = sections.some((s) => s.key === section) ? section : "all";
  const visibleSections = activeSection === "all" ? sections : sections.filter((s) => s.key === activeSection);
  const items = useMemo(() => buildItems(visibleSections, cols), [visibleSections, cols]);
  const unitCount = visibleSections.reduce((sum, entry) => sum + entry.units.length, 0);
  const selectedSummary = units.find((unit) => unit.key === selectedKey) ?? visibleSections[0]?.units[0] ?? null;
  const selectedTileKey = selectedSummary?.key ?? null;
  const panelUnit = selectedUnit && selectedUnit.key === selectedTileKey ? selectedUnit : null;
  // Remount only when the grid geometry / filters change — not on every units array refresh.
  const listKey = `${activeSection}|${origin}|${cols}`;

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => listRef.current,
    estimateSize: (index) => (items[index]?.kind === "header" ? HEADER_HEIGHT : ROW_HEIGHT),
    getItemKey: (index) => items[index]?.key ?? index,
    overscan: 4,
    // Fixed sizes: skip measure passes while scrolling.
    measureElement: undefined,
  });

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
    virtualizer.scrollToOffset(0);
  }, [listKey]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the roster identity changes

  return (
    <div className="flex-1 min-h-0 flex">
      <aside className="wh-enc-detail w-[380px] shrink-0 overflow-y-auto">
        {panelUnit ? (
          <UnitInfoPanel
            unit={panelUnit}
            scale={scale}
            tooltips={tooltips}
            comparing={comparing}
            compareFull={compareFull}
            onToggleCompare={onToggleCompare}
          />
        ) : selectedSummary && detailLoading ? (
          <p className="p-6 text-sm" style={{ color: "var(--wh-ink-dim)" }}>{t("encyclopedia.loadingDetail")}</p>
        ) : (
          <p className="p-6 text-sm" style={{ color: "var(--wh-ink-dim)" }}>{t("encyclopedia.selectUnit")}</p>
        )}
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <div className="shrink-0 px-5 pt-3 pb-2 space-y-2" style={{ borderBottom: "1px solid #2b2116" }}>
          <div className="flex items-center gap-1 overflow-x-auto" role="tablist">
            {[{ key: "all", name: t("encyclopedia.allSections"), count: sections.reduce((n, s) => n + s.units.length, 0) }, ...sections.map((s) => ({ key: s.key, name: s.name, count: s.units.length }))].map((tab) => (
              <button
                key={tab.key}
                role="tab"
                aria-selected={activeSection === tab.key}
                className={clsx("wh-enc-tab", activeSection === tab.key && "wh-enc-tab-active")}
                onClick={() => onSectionChange(tab.key)}
              >
                {tab.name} <span className="opacity-60">{tab.count}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {ORIGIN_FILTERS.map((filter) => (
              <button
                key={filter}
                onClick={() => onOriginChange(filter)}
                disabled={filter !== "all" && originCounts[filter] === 0}
                className={clsx("wh-chip disabled:opacity-40", origin === filter && "!border-[#d9b867] !text-[#fff0cf]")}
                title={filter === "all" ? undefined : t(`encyclopedia.originHint.${filter}`)}
              >
                {t(`encyclopedia.filter.${filter}`)} {originCounts[filter]}
              </button>
            ))}
          </div>
        </div>

        <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          {unitCount === 0 ? (
            <p className="text-sm text-center py-10" style={{ color: "var(--wh-ink-dim)" }}>{t("encyclopedia.noMatch")}</p>
          ) : (
            <div key={listKey} className="relative w-full" style={{ height: `${virtualizer.getTotalSize()}px` }}>
              {virtualizer.getVirtualItems().map((row) => {
                const item = items[row.index];
                if (!item) return null;
                return (
                  <div
                    key={row.key}
                    data-index={row.index}
                    className="wh-enc-virtual-row absolute left-0 top-0 w-full"
                    style={{ height: `${row.size}px`, transform: `translate3d(0, ${row.start}px, 0)` }}
                  >
                    {item.kind === "header" ? (
                      <SectionTitle section={item.section} />
                    ) : (
                      <div className="flex flex-nowrap items-start gap-x-3">
                        {item.units.map((unit) => (
                          <UnitTile
                            key={unit.key}
                            unit={unit}
                            selected={selectedTileKey === unit.key}
                            onSelect={handleSelect}
                            frames={frames}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
