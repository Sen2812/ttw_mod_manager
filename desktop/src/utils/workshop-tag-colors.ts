import type { ModSourceType } from "@core/mod-manager/mod-display";

export interface TagColorStyle {
  bg: string;
  text: string;
  border: string;
}

// Derive tag tints from the surrounding theme, including the detail dialog.
function tag(ink: string, strength = 7): TagColorStyle {
  return {
    bg: `color-mix(in srgb, ${ink} ${strength}%, var(--paper))`,
    text: ink,
    border: `color-mix(in srgb, ${ink} ${strength + 9}%, var(--paper))`,
  };
}

const stone = tag("var(--subtle)");
const gameplay = tag("var(--muted)");
const visual = tag("var(--ink)", 5);

const TAG_COLORS = new Map<string, TagColorStyle>();
for (const key of [
  "campaign", "battle", "battles", "map", "maps", "gameplay",
  "overhaul", "minor", "fix", "bugfix", "faction", "factions",
  "building", "buildings", "items", "item", "portrait", "portraits",
  "balance", "rebalance", "total_conversion", "submod", "patch", "names",
  "texture", "textures", "historical", "cheat", "quick_battle", "custom",
  "compilation", "compilations", "landscape", "character", "characters", "hero",
  "heroes", "lord", "lords", "difficulty", "mod",
]) TAG_COLORS.set(key, gameplay);
for (const key of [
  "graphical", "graphics", "ui", "interface", "audio", "sound",
  "music", "script", "scripting", "reskin", "reskins", "multiplayer",
  "ai", "weather", "vfx", "effects", "database", "db",
  "voice", "agent", "agents", "technology", "technologies", "spell",
  "spells",
]) TAG_COLORS.set(key, visual);

const SOURCE_COLORS: Record<ModSourceType, TagColorStyle> = {
  workshop: tag("var(--accent)", 10),
  local: tag("var(--pine)", 10),
};

export function getWorkshopTagColor(tag: string): TagColorStyle {
  return TAG_COLORS.get(tag.trim().toLowerCase().replace(/[\s-]+/g, "_")) ?? stone;
}

export function getModSourceColor(source: ModSourceType): TagColorStyle {
  return SOURCE_COLORS[source];
}
