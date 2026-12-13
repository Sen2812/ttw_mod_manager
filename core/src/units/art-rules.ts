/**
 * Unit art path rules (explicit slots — no cross-type substitution).
 *
 * Catalogue resolves:
 * - `icon`          → `ui/units/icons/<unit_variants.unit_card>.png`
 * - `portrait`      → `ui/units/infopics/<unit_variants.unit_card>.png`
 * - `characterArt`  → lord/hero only: `general_portrait`, portrait-folder filename
 *                     match, prologue skin, then minspec portholes (never written into `icon`)
 *
 * Related chrome (not unit art slots):
 * - Category glyph: `ui/common ui/unit_category_icons/…`
 * - Ability icon:   `ui/battle ui/ability_icons/…`
 */

import type { ImageIndex } from "./image-index";

const PORTRAIT_FOLDERS = ["ui/portraits/units/", "ui/portraits/portholes/"];
const MONSTER_ARTS = "ui/skins/default/dlc27_monster_arcanum/monster_arts/";
const KISLEV_SKIN = "ui/skins/wh3_main_ksl_kislev_pro/";

/** CA prefixes that portrait files drop: `wh3_main_pro_nor_cha_skollden_0` is filed as `nor_cha_skollden_0`. */
const CA_PREFIX = /^wh\d*_(?:main|dlc\d+|pro\d+|cp\d+)_(?:pro_)?/;

/** Generic cards whose portrait is filed under another name (every generic captain shares the Empire captain figure). */
const CARD_PORTRAIT_ALIASES: Record<string, string[]> = {
  wh_main_emp_captain: ["emp_captains_campaign_01_0"],
};

const PROLOGUE_KISLEV = /^wh3_main_pro_ksl_cha_([a-z]+)_(\d+)$/;
const ARCANUM_MONSTER = /^wh3_dlc\d+_[a-z]+_mon_(.+)_monst_arcanum(?:_reward)?$/;
/** Longer suffixes first so `_monst_arcanum_reward` is not left as `_reward`. */
const VARIANT_SUFFIX = /_(?:monst_arcanum_reward|monst_arcanum|summoned|ror|mp|blessed|\d+)$/;

/**
 * Base keys of a variant unit, nearest first: `wh2_main_lzd_inf_saurus_spearmen_blessed_1` ->
 * `wh2_main_lzd_inf_saurus_spearmen_blessed`, `wh2_main_lzd_inf_saurus_spearmen`. Used only to reuse art.
 */
export function baseUnitKeys(key: string): string[] {
  const bases: string[] = [];
  let current = key;
  for (let depth = 0; depth < 4; depth++) {
    const next = current.replace(VARIANT_SUFFIX, "");
    if (next === current || next.length < 4) break;
    bases.push(next);
    current = next;
  }
  return bases;
}

/**
 * Sibling variants' minspec art for a variant with none of its own (`skycutter_ror` shows the
 * `skycutter_bows` / `skycutter_bolt_thrower` art). Last resort: only the base key is used.
 */
export function siblingMinspecPaths(images: ImageIndex, key: string): string[] {
  for (const base of baseUnitKeys(key)) {
    const hits = images
      .matching("ui/units/minspec_portholes/", new RegExp(`/${base}_[^/]*\\.png$`))
      .filter((path) => !path.includes("_mask"));
    if (hits.length > 0) return hits;
  }
  return [];
}

/** Portrait file names (without extension) a unit card may be filed under, most specific first. */
export function cardPortraitNames(card: string): string[] {
  const names = [card, ...(CARD_PORTRAIT_ALIASES[card] ?? [])];
  const stripped = card.replace(CA_PREFIX, "");
  if (stripped !== card) names.push(stripped);
  return [...new Set(names)];
}

/** Portraits for the unit's cards, found by file name in any portrait folder. */
export function cardPortraitPaths(images: ImageIndex, cards: string[]): string[] {
  const found: string[] = [];
  for (const card of cards) {
    for (const name of cardPortraitNames(card)) {
      const path = images.findByFileName(`${name}.png`, PORTRAIT_FOLDERS);
      if (path) found.push(path);
    }
  }
  return [...new Set(found)];
}

/**
 * Kislev prologue heroes (`wh3_main_pro_ksl_cha_yuri_2`): the boyar portrait `ksl_boyar_<name>_<n>`,
 * else the prologue skin portrait `<name>_00<n+1>_porthole_portrait` or `<name>_porthole_portrait`.
 */
export function prologuePortraitCandidates(key: string): string[] {
  const match = PROLOGUE_KISLEV.exec(key);
  if (!match) return [];
  const [, name, index] = match;
  const slot = Number(index);
  return [
    `ui/portraits/units/no_culture/ksl_boyar_${name}_${slot}.png`,
    `ui/portraits/portholes/no_culture/ksl_boyar_${name}_${slot}.png`,
    `${KISLEV_SKIN}${name}_${String(slot + 1).padStart(3, "0")}_porthole_portrait.png`,
    `${KISLEV_SKIN}${name}_porthole_portrait.png`,
  ];
}

/** Paths derived from one `general_portrait` string (folder swap + filename rematch). */
export function characterArtFromPortrait(images: ImageIndex, generalPortrait: string): string[] {
  const candidates: string[] = [];
  const normalized = generalPortrait.replace(/\\/g, "/").trim();
  if (!normalized) return candidates;
  candidates.push(normalized);
  if (normalized.includes("/portholes/")) candidates.push(normalized.replace("/portholes/", "/units/"));
  if (normalized.includes("/units/")) candidates.push(normalized.replace("/units/", "/portholes/"));
  const byName = images.findByFileName(normalized, PORTRAIT_FOLDERS);
  if (byName) candidates.push(byName);
  return candidates;
}

export interface CharacterArtLookup {
  unitKey: string;
  landKey: string;
  /** Own + unambiguously shared `general_portrait` paths. */
  generalPortraits: string[];
  /** Non-placeholder unit_card names for portrait-folder filename search. */
  cards: string[];
}

/**
 * Explicit lord/hero portrait candidates, in order:
 * 1. `general_portrait` (+ portholes/units rematch)
 * 2. portrait files named like the unit / land / card (CA prefix stripped)
 * 3. Kislev prologue skin paths
 * 4. `ui/units/minspec_portholes/` for this unit family
 *
 * Never returns unit-card icons or infopics — those stay on `icon` / `portrait`.
 */
export function characterArtCandidates(images: ImageIndex, lookup: CharacterArtLookup): string[] {
  const candidates: string[] = [];
  for (const portrait of lookup.generalPortraits) {
    candidates.push(...characterArtFromPortrait(images, portrait));
  }

  const keys = [...new Set([lookup.unitKey, lookup.landKey, ...baseUnitKeys(lookup.unitKey), ...baseUnitKeys(lookup.landKey)])].filter(Boolean);
  for (const key of keys) {
    for (const name of cardPortraitNames(key)) {
      const found = images.findByFileName(`${name}.png`, PORTRAIT_FOLDERS);
      if (found) candidates.push(found);
    }
    candidates.push(`ui/units/minspec_portholes/${key}.png`, `ui/units/minspec_portholes/${key}_0.png`);
  }
  for (const card of lookup.cards) {
    candidates.push(...cardPortraitPaths(images, [card]));
  }
  candidates.push(...prologuePortraitCandidates(lookup.unitKey));
  candidates.push(...siblingMinspecPaths(images, lookup.unitKey));
  return [...new Set(candidates.filter(Boolean))];
}

/** First existing character-portrait path, or "". */
export function resolveCharacterArt(images: ImageIndex, lookup: CharacterArtLookup): string {
  return images.resolve(characterArtCandidates(images, lookup));
}

/** The monster name in a Monster Arcanum unit key (`wh3_dlc27_nor_mon_chimera_monst_arcanum` -> `chimera`). */
export function arcanumMonsterCore(key: string): string | null {
  return ARCANUM_MONSTER.exec(key)?.[1] ?? null;
}

/**
 * Monster Arcanum monsters ship a hunt portrait named after the monster, sometimes with a prefix
 * (`chimera` -> `monster_hunt_wh_dlc27_bloodshriek_chimera_portrait.png`).
 * Hunt art is square campaign art — prefer {@link arcanumUnitCardPaths} for roster cards.
 */
export function arcanumPortraitPaths(images: ImageIndex, key: string): string[] {
  const core = arcanumMonsterCore(key);
  if (!core) return [];
  return images.matching(MONSTER_ARTS, new RegExp(`monster_hunt_wh_dlc27_(?:[a-z_]+_)?${core}_portrait\\.png$`));
}

/**
 * Normal unit-card / infopic art for a Monster Arcanum entry, matched by the monster name
 * (`toad_dragon` -> `ui/units/icons/wh3_dlc25_nur_mon_toad_dragon.png`). Prefer these over hunt portraits.
 */
export function arcanumUnitCardPaths(images: ImageIndex, key: string): { icons: string[]; infopics: string[] } {
  const core = arcanumMonsterCore(key);
  if (!core) return { icons: [], infopics: [] };
  // Paths look like `ui/units/icons/wh3_dlc25_nur_mon_toad_dragon.png` — match the monster name at the end.
  const pattern = new RegExp(`${core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.png$`);
  return {
    icons: images.matching("ui/units/icons/", pattern),
    infopics: images.matching("ui/units/infopics/", pattern),
  };
}
