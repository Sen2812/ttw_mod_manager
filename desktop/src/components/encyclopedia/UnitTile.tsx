import { memo, useState } from "react";
import type { EncyclopediaUnitSummary } from "../../types";
import GameImage from "../units/GameImage";
import { ENCYCLOPEDIA_SCOPE, useSkinPath } from "./skin";

/** Fields the roster card needs; full units and summaries both satisfy this. */
export type UnitTileData = Pick<EncyclopediaUnitSummary, "key" | "name" | "icon" | "categoryIcon" | "tierIcon" | "recruitmentCost">;

interface UnitTileProps {
  unit: UnitTileData;
  selected: boolean;
  onSelect: () => void;
}

/** A roster card like the game's: 60×130 unit card art in the vanilla frame, cost at the bottom. */
function UnitTile({ unit, selected, onSelect }: UnitTileProps) {
  const [hover, setHover] = useState(false);
  const frame = useSkinPath("unit_card_frame_plain");
  const selectedFrame = useSkinPath("unit_card_selected");
  const hoverFrame = useSkinPath("unit_card_hover");
  const overlay = selected ? selectedFrame : hover ? hoverFrame : "";

  return (
    <button
      className="wh-enc-card text-left"
      onClick={onSelect}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      aria-pressed={selected}
      title={unit.name}
      data-unit={unit.key}
    >
      <div className="wh-enc-card-art">
        <GameImage
          scope={ENCYCLOPEDIA_SCOPE}
          path={unit.icon}
          alt={unit.name}
          className="absolute inset-0 w-full h-full object-cover"
          fallback={<span className="absolute inset-0 flex items-center justify-center text-2xl wh-title opacity-40">{unit.name.slice(0, 1)}</span>}
        />
        {unit.categoryIcon && (
          <GameImage scope={ENCYCLOPEDIA_SCOPE} path={unit.categoryIcon} className="absolute top-1 left-1 w-[18px] h-[18px] drop-shadow-[0_1px_1px_#000]" />
        )}
        {unit.tierIcon && <GameImage scope={ENCYCLOPEDIA_SCOPE} path={unit.tierIcon} className="absolute top-1 right-1 w-[18px] h-[18px]" />}
        <span className="wh-enc-card-cost">{unit.recruitmentCost}</span>
        {frame && <GameImage scope={ENCYCLOPEDIA_SCOPE} path={frame} className="wh-enc-card-overlay" />}
        {overlay && <GameImage scope={ENCYCLOPEDIA_SCOPE} path={overlay} className="wh-enc-card-overlay" />}
      </div>
      <span
        className="mt-1 block h-[28px] text-[11px] leading-[14px] line-clamp-2 break-words overflow-hidden"
        style={{ color: selected ? "#fff0cf" : "var(--wh-ink)" }}
      >
        {unit.name}
      </span>
    </button>
  );
}

export default memo(UnitTile);
