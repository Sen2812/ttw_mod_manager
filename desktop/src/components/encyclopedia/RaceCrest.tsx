import {
  Anchor, Anvil, Axe, Biohazard, ChevronUp, CloudLightning, Cog, Crown,
  Droplet, Eclipse, Eye, Flame, Gem, Mountain, Moon, Orbit, PawPrint, Pyramid,
  Rat, Skull, Snowflake, Sun, Swords, Trees, Trophy, type LucideIcon,
} from "lucide-react";
import type { EncyclopediaRace } from "../../types";
import GameImage from "../units/GameImage";
import { ENCYCLOPEDIA_SCOPE } from "./skin";

// Use culture keys so the emblem stays the same across translations and searches.
const emblems: Record<string, LucideIcon> = {
  dwf: Anvil, brt: Trophy, emp: Crown, hef: Sun, def: Moon, chd: Cog,
  dae: Flame, chs: Swords, ksl: Snowflake, tze: Eye, kho: Droplet, grn: Axe,
  wef: Trees, nur: Biohazard, nor: Mountain, sla: Orbit, ogr: Gem, skv: Rat,
  tmb: Pyramid, vmp: Skull, cst: Anchor, lzd: Eclipse, bst: PawPrint, cth: CloudLightning,
};

export default function RaceCrest({ race, compact = false }: { race: EncyclopediaRace; compact?: boolean }) {
  const culture = race.key.split("_").find((part) => Object.prototype.hasOwnProperty.call(emblems, part));
  const Emblem = culture ? emblems[culture] : ChevronUp;
  return (
    <GameImage
      scope={ENCYCLOPEDIA_SCOPE}
      path={race.crest || ""}
      lazy={!compact}
      className={compact ? "race-crest w-9 h-9" : "race-crest w-12 h-12"}
      fallback={
        <span className="race-shield" aria-hidden="true">
          <Emblem strokeWidth={1.65} />
        </span>
      }
    />
  );
}
