import { memo, type CSSProperties } from "react";
import type { EncyclopediaUnitSummary } from "../../types";
import UnitMonogram from "../units/UnitMonogram";
import GameImage from "../units/GameImage";
import { ENCYCLOPEDIA_SCOPE } from "./skin";

/** Fields the roster card needs; full units and summaries both satisfy this. */
export type UnitTileData = Pick<EncyclopediaUnitSummary, "key" | "name" | "mountName" | "icon" | "characterArt" | "categoryIcon" | "tierIcon" | "recruitmentCost">;

export interface UnitCardFrames {
  plain: string | null;
  hover: string | null;
  selected: string | null;
}

interface UnitTileProps {
  unit: UnitTileData;
  /** True when an enabled mod changes or adds this unit. */
  modded?: boolean;
  selected: boolean;
  onSelect: (key: string) => void;
  frames: UnitCardFrames;
}

/** A roster card like the game's: 60×130 unit card art in the vanilla frame, cost at the bottom. */
function UnitTile({ unit, modded = false, selected, onSelect, frames }: UnitTileProps) {
  return (
    <button
      className="wh-enc-card text-left"
      onClick={() => onSelect(unit.key)}
      aria-pressed={selected}
      title={unit.mountName ? `${unit.name} · ${unit.mountName}` : unit.name}
      data-unit={unit.key}
      style={
        {
          ["--enc-frame"]: frames.plain ? `url(${frames.plain})` : "none",
          ["--enc-frame-hover"]: frames.hover ? `url(${frames.hover})` : undefined,
          ["--enc-frame-selected"]: frames.selected ? `url(${frames.selected})` : undefined,
        } as CSSProperties
      }
    >
      <div className="wh-enc-card-art">
        <GameImage
          scope={ENCYCLOPEDIA_SCOPE}
          path={unit.icon || unit.characterArt}
          alt=""
          className={`absolute inset-0 w-full h-full object-cover${unit.icon ? "" : " object-center"}`}
          fallback={<UnitMonogram name={unit.name} />}
        />
        {unit.categoryIcon && (
          <GameImage scope={ENCYCLOPEDIA_SCOPE} path={unit.categoryIcon} className="absolute top-1 left-1 w-[18px] h-[18px] drop-shadow-[0_1px_1px_#000]" alt="" />
        )}
        {unit.tierIcon && <GameImage scope={ENCYCLOPEDIA_SCOPE} path={unit.tierIcon} className="absolute top-1 right-1 w-[18px] h-[18px]" alt="" />}
        {modded && <span className="wh-enc-card-modded" aria-hidden />}
        <span className="wh-enc-card-cost">{unit.recruitmentCost}</span>
        <span className="wh-enc-card-frame" aria-hidden />
      </div>
      <span className="wh-enc-card-name mt-1 block">
        <span className="block break-words line-clamp-2">{unit.name}</span>
        {unit.mountName ? (
          <span className="block truncate opacity-70 text-[10px] leading-[14px] mt-0.5">{unit.mountName}</span>
        ) : null}
      </span>
    </button>
  );
}

function tilePropsEqual(prev: UnitTileProps, next: UnitTileProps): boolean {
  return (
    prev.selected === next.selected &&
    prev.modded === next.modded &&
    prev.onSelect === next.onSelect &&
    prev.frames === next.frames &&
    prev.unit.key === next.unit.key &&
    prev.unit.name === next.unit.name &&
    prev.unit.mountName === next.unit.mountName &&
    prev.unit.icon === next.unit.icon &&
    prev.unit.characterArt === next.unit.characterArt &&
    prev.unit.categoryIcon === next.unit.categoryIcon &&
    prev.unit.tierIcon === next.unit.tierIcon &&
    prev.unit.recruitmentCost === next.unit.recruitmentCost
  );
}

export default memo(UnitTile, tilePropsEqual);
