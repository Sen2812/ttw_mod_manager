/**
 * Unit encyclopedia: every unit the game shows once vanilla and all enabled mods are
 * loaded (load order applied), grouped by race (culture) and roster category.
 *
 * Warhammer III only. Read-only: no pack is modified.
 */

import { SchemaIndex } from "../db/schema";
import { Candidate, Values } from "./effective-tables";
import { DEFAULT_IMAGE_PREFIXES, ImageIndex } from "./image-index";
import { UnitInfo, buildUnitInfos, openCatalogueContext } from "./unit-catalogue";
const SKIN = "ui/skins/default/";

/** Skin art the encyclopedia page draws with (name -> ui path, "" when missing). */
export const ENCYCLOPEDIA_SKIN_ART = [
  "parchment_texture",
  "parchment_divider",
  "parchment_divider_title",
  "parchment_header_max",
  "parchment_row_selected",
  "panel_back_tile",
  "panel_back_frame",
  "separator_skull2",
  "unit_card",
  "unit_card_background",
  "unit_card_frame_plain",
  "unit_card_selected",
  "unit_card_hover",
  "race_select_frame",
  "button_frame_race_select",
  "tab_square_large_text_active",
  "tab_square_large_text_selected",
  "bar_back",
  "bar_frame",
  "icon_entity_large",
  "icon_entity_small",
  "icon_factions",
  "icon_army",
  "icon_resistance",
  "resistance_physical",
  "resistance_missile",
  "resistance_magic",
  "resistance_fire",
  "icon_income",
  "icon_upkeep",
  "icon_stat_health",
  "icon_stat_health_noframe",
  "icon_stat_armour",
  "icon_stat_morale",
  "icon_stat_speed",
  "icon_stat_attack",
  "icon_stat_defence",
  "icon_stat_charge_bonus",
  "icon_stat_damage",
  "icon_stat_damage_base",
  "icon_stat_missile_block_chance",
  "icon_stat_ammo",
  "icon_stat_range",
  "icon_stat_ranged_damage",
  "icon_stat_reload_time",
  "icon_stat_mass",
  "icon_stat_spotting",
  "icon_stat_ranged_damage_base",
  "icon_stat_bracing",
  "icon_stat_explosive_armour_piercing_damage",
  "modifier_icon_armour_piercing",
  "modifier_icon_armour_piercing_ranged",
  "modifier_icon_armour_break",
  "modifier_icon_bonus_vs_infantry",
  "modifier_icon_bonus_vs_large",
  "modifier_icon_flaming",
  "modifier_icon_magical",
  "ua_arrow_increase_1",
  "ua_arrow_decrease_1",
  "ability_icon_frame_small",
  "icon_toggle_unit_details",
] as const;

export type EncyclopediaSkinArt = (typeof ENCYCLOPEDIA_SKIN_ART)[number];

/** Per-type resistance icons live with the battle ability icons, not in the skin folder. */
const ART_PATHS: Partial<Record<EncyclopediaSkinArt, string>> = {
  resistance_physical: "ui/battle ui/ability_icons/resistance_physical.png",
  resistance_missile: "ui/battle ui/ability_icons/resistance_missile.png",
  resistance_magic: "ui/battle ui/ability_icons/resistance_magic.png",
  resistance_fire: "ui/battle ui/ability_icons/resistance_fire.png",
};

/** Units without any race go here. */
export const UNASSIGNED_RACE = "unassigned";
/** Mercenary/rogue faction pool: it collects votes from many groups, so it never wins a vote against a real race. */
const ROGUE_CULTURE = "wh2_main_rogue";
const PROLOGUE_RACE = "wh3_main_pro_ksl_kislev";

export interface EncyclopediaRace {
  /** cultures_tables key, or `unassigned` */
  key: string;
  name: string;
  /** The prologue campaign's Kislev, which shares its name with the real one. */
  prologue: boolean;
  count: number;
  /** Race select art (`ui/frontend ui/race_select_images/large/<culture>.png`), "" when missing. */
  image: string;
  /** Faction flag of a representative faction, "" when missing. */
  crest: string;
}

export interface EncyclopediaUnit extends UnitInfo {
  /** Culture keys the unit belongs to (never empty; `unassigned` when unknown). */
  races: string[];
  /** Roster section: `lord`, `hero`, or ui_unit_groupings.parent_group / caste. */
  section: string;
  sectionName: string;
  /** Localised ui_unit_groupings name ("Spearmen", "Monstrous Cavalry", ...). */
  categoryName: string;
  categoryIcon: string;
  tierIcon: string;
}

/**
 * Roster / search payload: enough to paint cards and filter, without abilities, body,
 * weapon details or art-candidate lists (those stay in the worker until a unit is opened).
 */
export interface EncyclopediaUnitSummary {
  key: string;
  name: string;
  /** Localised mount name for lord/hero mount variants; "" when on foot or not a character mount. */
  mountName: string;
  landUnit: string;
  origin: UnitInfo["origin"];
  races: string[];
  section: string;
  sectionName: string;
  categoryName: string;
  categoryIcon: string;
  tier: number;
  tierIcon: string;
  icon: string;
  portrait: string;
  recruitmentCost: number;
  upkeepCost: number;
  modelCount: number;
}

/**
 * Absolute ceilings for UI progress bars (`value / ceiling`, clamped to 100%).
 * Fixed so bars stay comparable across units / loadouts; not derived from the roster.
 */
export type EncyclopediaStatScale = Record<
  | "health"
  | "healthPerModel"
  | "modelCount"
  | "armour"
  | "morale"
  | "speed"
  | "movement"
  | "meleeAttack"
  | "meleeDefence"
  | "weapon"
  | "charge"
  | "ammo"
  | "range"
  | "missile"
  | "attackInterval",
  number
>;

/** Absolute bar ceilings used by the encyclopedia panel and unit cards. */
export const ENCYCLOPEDIA_STAT_SCALE: EncyclopediaStatScale = {
  // Unit HP pools and single-entity HP (lords / monsters sit near the top).
  health: 20_000,
  healthPerModel: 12_000,
  // Ultra infantry is ~120; leave headroom for oversized mods.
  modelCount: 160,
  armour: 200,
  morale: 120,
  speed: 120,
  // Walk / run / charge share one axis so their bars stay comparable.
  movement: 140,
  meleeAttack: 100,
  meleeDefence: 100,
  weapon: 200,
  charge: 100,
  ammo: 80,
  range: 450,
  // Card missile strength: 10-second DPS for one model.
  missile: 400,
  // Invert-bar reference: longer intervals fill less of the bar.
  attackInterval: 6,
};

/**
 * Panel tip slots filled from `unit_stat_localisations_tooltip_text_*` when present.
 * Missing / `n/a` keys stay absent so the UI can fall back to our own copy.
 */
export type EncyclopediaStatTipId =
  | "health"
  | "recruit"
  | "upkeep"
  | "entitySize"
  | "armour"
  | "morale"
  | "walk"
  | "run"
  | "chargeSpeed"
  | "meleeAttack"
  | "meleeDefence"
  | "meleeBase"
  | "meleeAp"
  | "bonusInfantry"
  | "bonusLarge"
  | "attackInterval"
  | "charge"
  | "range"
  | "minRange"
  | "reload"
  | "ammo"
  | "missileBase"
  | "missileAp"
  | "explosionBase"
  | "explosionAp"
  | "explosionRadius"
  | "shockwave"
  | "projectileCount"
  | "shotsPerVolley"
  | "burst"
  | "penetration"
  | "penetrationMax"
  | "penetrationSize"
  | "block";

export type EncyclopediaStatTooltips = Partial<Record<EncyclopediaStatTipId, string>>;

/** Loc suffixes under `unit_stat_localisations_tooltip_text_`, tried in order. */
const STAT_TIP_LOC_KEYS: Record<EncyclopediaStatTipId, string[]> = {
  health: ["stat_health"],
  recruit: [],
  upkeep: [],
  entitySize: [],
  armour: ["stat_armour"],
  morale: ["stat_morale"],
  walk: ["scalar_speed"],
  run: ["scalar_speed"],
  chargeSpeed: ["scalar_charge_speed", "scalar_speed"],
  meleeAttack: ["stat_melee_attack"],
  meleeDefence: ["stat_melee_defence"],
  meleeBase: ["stat_melee_damage_base", "stat_weapon_damage"],
  meleeAp: ["stat_melee_damage_ap", "stat_weapon_damage"],
  bonusInfantry: ["stat_bonus_vs_infantry"],
  bonusLarge: ["stat_bonus_vs_large"],
  attackInterval: [],
  charge: ["stat_charge_bonus"],
  range: ["scalar_missile_range"],
  minRange: ["stat_missile_minimum_range"],
  reload: ["stat_reloading"],
  ammo: ["stat_ammo"],
  missileBase: ["scalar_missile_damage_base"],
  missileAp: ["scalar_missile_damage_ap"],
  explosionBase: ["scalar_missile_explosion_damage_base"],
  explosionAp: ["scalar_missile_explosion_damage_ap"],
  explosionRadius: [],
  shockwave: [],
  projectileCount: [],
  shotsPerVolley: [],
  burst: [],
  penetration: [],
  penetrationMax: [],
  penetrationSize: [],
  block: ["stat_missile_block_chance"],
};

/** Resolve unit-card tip text from the game loc map (language packs already applied). */
export function encyclopediaStatTooltips(text: (...keys: string[]) => string): EncyclopediaStatTooltips {
  const out: EncyclopediaStatTooltips = {};
  for (const [id, keys] of Object.entries(STAT_TIP_LOC_KEYS) as [EncyclopediaStatTipId, string[]][]) {
    for (const key of keys) {
      const raw = text(`unit_stat_localisations_tooltip_text_${key}`).trim();
      if (!raw || /^n\/a$/i.test(raw)) continue;
      out[id] = raw;
      break;
    }
  }
  // Lab / debug string also explains projectile penetration for players.
  const pen = text("lab_settings_localised_tooltip_projectile_penetration").trim();
  if (pen) out.penetration = pen;
  return out;
}

export interface Encyclopedia {
  races: EncyclopediaRace[];
  units: EncyclopediaUnit[];
  art: Partial<Record<EncyclopediaSkinArt, string>>;
  /** Vanilla (language-pack) tips for the unit info panel rows. */
  tooltips: EncyclopediaStatTooltips;
  /** Pack names that were read, lowest priority first (db.pack first). */
  sources: string[];
  warnings: string[];
  images: ImageIndex | null;
  close(): void;
}

export function summarizeEncyclopediaUnit(unit: EncyclopediaUnit): EncyclopediaUnitSummary {
  return {
    key: unit.key,
    name: unit.name,
    mountName: unit.mount?.name ?? "",
    landUnit: unit.landUnit,
    origin: unit.origin,
    races: unit.races,
    section: unit.section,
    sectionName: unit.sectionName,
    categoryName: unit.categoryName,
    categoryIcon: unit.categoryIcon,
    tier: unit.tier,
    tierIcon: unit.tierIcon,
    icon: unit.icon,
    portrait: unit.portrait,
    recruitmentCost: unit.recruitmentCost,
    upkeepCost: unit.upkeepCost,
    modelCount: unit.modelCount,
  };
}

/** Drop fields the UI never reads, so the detail IPC stays smaller. */
export function trimEncyclopediaUnit(unit: EncyclopediaUnit): EncyclopediaUnit {
  return { ...unit, iconCandidates: [], portraitCandidates: [], historicalDescription: "" };
}

/** Bar scale is a fixed absolute ceiling table (units argument kept for call-site stability). */
export function encyclopediaStatScale(_units?: EncyclopediaUnit[]): EncyclopediaStatScale {
  return ENCYCLOPEDIA_STAT_SCALE;
}

export interface BuildEncyclopediaOptions {
  schema: SchemaIndex;
  dataDir: string;
  language: string;
  /** Enabled packs in load order, lowest priority first. */
  loadOrder: string[];
  skipImages?: boolean;
}

const EXTRA_TABLES = [
  "factions_tables",
  "cultures_subcultures_tables",
  "units_to_exclusive_faction_permissions_tables",
  "units_to_groupings_military_permissions_tables",
  "building_units_allowed_tables",
  "ui_unit_groupings_tables",
];

const IMAGE_PREFIXES = [...DEFAULT_IMAGE_PREFIXES, "ui/frontend ui/race_select_images/", "ui/frontend ui/race_strip_images/", "ui/flags/"];

function str(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function rowsOf(candidates: Map<string, Candidate> | undefined): Values[] {
  return [...(candidates?.values() ?? [])].map((c) => c.values);
}

export function buildEncyclopedia(options: BuildEncyclopediaOptions): Encyclopedia {
  const ctx = openCatalogueContext({
    schema: options.schema,
    dataDir: options.dataDir,
    language: options.language,
    packs: options.loadOrder,
    skipImages: options.skipImages,
    extraTables: EXTRA_TABLES,
    imagePrefixes: IMAGE_PREFIXES,
  });
  const { effective, text, images, loc } = ctx;
  const table = (name: string) => effective.tables.get(name);
  const resolve = (...paths: string[]) => (images ? images.resolve(paths) : "");

  // Culture names exist only for real cultures; they also anchor key-prefix matching.
  const cultureNames = new Map<string, string>();
  for (const [key, value] of loc) if (key.startsWith("cultures_name_") && value) cultureNames.set(key.slice(14), value);
  const sortedCultures = [...cultureNames.keys()].sort();

  const subcultureCulture = new Map<string, string>();
  for (const row of rowsOf(table("cultures_subcultures_tables"))) subcultureCulture.set(str(row.subculture), str(row.culture));
  const factionCulture = new Map<string, string>();
  const militaryGroupCultures = new Map<string, Set<string>>();
  const cultureFactions = new Map<string, Values[]>();
  for (const row of rowsOf(table("factions_tables"))) {
    const culture = subcultureCulture.get(str(row.subculture)) ?? "";
    if (!culture) continue;
    factionCulture.set(str(row.key), culture);
    const group = str(row.military_group);
    if (group) {
      const set = militaryGroupCultures.get(group) ?? new Set<string>();
      set.add(culture);
      militaryGroupCultures.set(group, set);
    }
    const list = cultureFactions.get(culture) ?? [];
    list.push(row);
    cultureFactions.set(culture, list);
  }

  const exclusiveFaction = new Map<string, string>();
  for (const row of rowsOf(table("units_to_exclusive_faction_permissions_tables"))) {
    if (row.allowed === false) continue;
    const unit = str(row.key);
    if (!exclusiveFaction.has(unit)) exclusiveFaction.set(unit, str(row.faction));
  }
  const unitMilitaryGroups = new Map<string, string[]>();
  for (const row of rowsOf(table("units_to_groupings_military_permissions_tables"))) {
    const unit = str(row.unit);
    const list = unitMilitaryGroups.get(unit) ?? [];
    list.push(str(row.military_group));
    unitMilitaryGroups.set(unit, list);
  }
  const permissionCultures = new Map<string, Set<string>>();
  for (const row of rowsOf(table("units_custom_battle_permissions_tables"))) {
    const culture = factionCulture.get(str(row.faction));
    if (!culture) continue;
    const unit = str(row.unit);
    const set = permissionCultures.get(unit) ?? new Set<string>();
    set.add(culture);
    permissionCultures.set(unit, set);
  }
  const recruitable = new Set<string>([...permissionCultures.keys(), ...exclusiveFaction.keys(), ...unitMilitaryGroups.keys()]);
  for (const row of rowsOf(table("building_units_allowed_tables"))) recruitable.add(str(row.unit));

  const raceOf = (unitKey: string): string[] => {
    const exclusive = factionCulture.get(exclusiveFaction.get(unitKey) ?? "");
    if (exclusive) return [exclusive];
    // CA keys share the culture prefix: wh_main_emp_* -> wh_main_emp_empire.
    const prefix = unitKey.split("_").slice(0, 3).join("_");
    if (prefix.length > 3) {
      const match = sortedCultures.find((culture) => culture.startsWith(`${prefix}_`));
      if (match) return [match];
    }
    // Explicit custom-battle permissions outrank military-group votes, so a unit that a race
    // can recruit is not pulled elsewhere by the many mercenary groups it also belongs to.
    const permitted = [...(permissionCultures.get(unitKey) ?? [])].sort();
    const races = permitted.filter((culture) => culture !== ROGUE_CULTURE);
    if (races.length > 0) return races;
    // Recruitable only by rogue factions (mercenaries): they belong to the rogue pool.
    if (permitted.length > 0) return [ROGUE_CULTURE];
    const votes = castVotes(unitKey, false);
    if (votes.size > 0) {
      const best = [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      return [best];
    }
    // Votes alone can only point at the rogue pool when no real race claims the unit.
    if (castVotes(unitKey, true).size > 0) return [ROGUE_CULTURE];
    return [UNASSIGNED_RACE];
  };

  function castVotes(unitKey: string, includeRogue: boolean): Map<string, number> {
    const votes = new Map<string, number>();
    for (const group of unitMilitaryGroups.get(unitKey) ?? []) {
      for (const culture of militaryGroupCultures.get(group) ?? []) {
        if (!cultureNames.has(culture) || (!includeRogue && culture === ROGUE_CULTURE)) continue;
        votes.set(culture, (votes.get(culture) ?? 0) + 1);
      }
    }
    return votes;
  }

  const mains = table("main_units_tables")!;
  const keys: string[] = [];
  for (const [key, main] of mains) {
    // Naval stubs and hidden campaign helpers are not roster entries.
    if (main.values.is_naval === true) continue;
    if (main.values.in_encyclopedia === false && !recruitable.has(key)) continue;
    keys.push(key);
  }

  const infos = buildUnitInfos(ctx, keys, (mainChain, landChain) => {
    const modded = [...mainChain, ...landChain].some((c) => !c.fromVanilla);
    if (!modded) return "vanilla";
    return mainChain.some((c) => c.fromVanilla) ? "override" : "new";
  });

  const groupings = table("ui_unit_groupings_tables");
  const groupingChains = effective.chains.get("ui_unit_groupings_tables");
  // Roster sections are the top-level groups vanilla uses; mods sometimes point at keys that have no row.
  const vanillaSections = new Set<string>();
  for (const chain of groupingChains?.values() ?? []) {
    const vanilla = chain.find((c) => c.fromVanilla);
    const parent = vanilla ? str(vanilla.values.parent_group) : "";
    if (parent) vanillaSections.add(parent);
  }
  const sectionOf = (unit: UnitInfo): string => {
    if (unit.caste === "lord" || unit.caste === "hero") return unit.caste;
    let parent = str(groupings?.get(unit.group)?.values.parent_group);
    for (let depth = 0; depth < 8 && parent && !vanillaSections.has(parent); depth++) {
      const next = str(groupings?.get(parent)?.values.parent_group);
      if (!next || next === parent) break;
      parent = next;
    }
    return vanillaSections.has(parent) ? parent : "";
  };
  const sections = new Map(infos.map((unit) => [unit.key, sectionOf(unit)]));
  // Unknown sections follow the most common section of the same caste.
  const casteVotes = new Map<string, Map<string, number>>();
  for (const unit of infos) {
    const section = sections.get(unit.key);
    if (!section) continue;
    const votes = casteVotes.get(unit.caste) ?? new Map<string, number>();
    votes.set(section, (votes.get(section) ?? 0) + 1);
    casteVotes.set(unit.caste, votes);
  }
  const casteSection = new Map<string, string>();
  for (const [caste, votes] of casteVotes) casteSection.set(caste, [...votes].sort((a, b) => b[1] - a[1])[0][0]);

  const races = new Map<string, EncyclopediaRace>();
  const units: EncyclopediaUnit[] = infos.map((unit) => {
    const raceKeys = raceOf(unit.key);
    for (const key of raceKeys) {
      let race = races.get(key);
      if (!race) {
        // The prologue art is stamped PLACEHOLDER; use the released Kislev art.
        const artKey = key === PROLOGUE_RACE ? "wh3_main_ksl_kislev" : key;
        race = {
          key,
          name: cultureNames.get(key) ?? key,
          prologue: key === PROLOGUE_RACE,
          count: 0,
          image: resolve(
            `ui/frontend ui/race_select_images/large/${artKey}.png`,
            `ui/frontend ui/race_strip_images/${artKey}_large.png`,
            `ui/frontend ui/race_strip_images/${artKey}.png`,
          ),
          crest: cultureCrest(artKey, cultureFactions.get(artKey) ?? cultureFactions.get(key) ?? [], resolve),
        };
        races.set(key, race);
      }
      race.count++;
    }

    const grouping = groupings?.get(unit.group)?.values;
    const section = sections.get(unit.key) || casteSection.get(unit.caste) || "other";
    const sectionName =
      section === unit.caste ? unit.casteName : text(`ui_unit_groupings_onscreen_${section}`, `ui_unit_group_parents_onscreen_name_${section}`);
    const iconName = str(grouping?.icon) || unit.group;
    return {
      ...unit,
      races: raceKeys,
      section,
      sectionName: sectionName || section,
      categoryName: text(`ui_unit_groupings_onscreen_${unit.group}`) || unit.casteName,
      categoryIcon: resolve(`ui/common ui/unit_category_icons/${iconName.replace(/\.png$/i, "")}.png`),
      tierIcon: unit.tier >= 1 && unit.tier <= 5 ? resolve(`${SKIN}unit_tier_${unit.tier}.png`) : "",
    };
  });
  fillArtBySameName(units);
  units.sort((a, b) => a.recruitmentCost - b.recruitmentCost || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));

  const art: Partial<Record<EncyclopediaSkinArt, string>> = {};
  for (const name of ENCYCLOPEDIA_SKIN_ART) art[name] = resolve(ART_PATHS[name] ?? `${SKIN}${name}.png`);

  return {
    races: [...races.values()].sort((a, b) => Number(a.key === UNASSIGNED_RACE) - Number(b.key === UNASSIGNED_RACE) || a.name.localeCompare(b.name)),
    units,
    art,
    tooltips: encyclopediaStatTooltips(text),
    sources: effective.sources.map((s) => s.name),
    warnings: ctx.warnings,
    images,
    close: () => images?.close(),
  };
}

/**
 * Variants that ship no art anywhere (e.g. Norse-chaos sorcerers) show the art of a unit with the same
 * display name, as the game reuses one character's portrait across its variants.
 */
function fillArtBySameName(units: EncyclopediaUnit[]): void {
  // "混沌术士（金属系）-融合混沌战马" is the same character as "混沌术士（金属系）": compare the part before a mount suffix.
  const nameOf = (unit: EncyclopediaUnit) => unit.name.split("-")[0].trim();
  const artByName = new Map<string, { icon: string; portrait: string }>();
  for (const unit of units) {
    if (!nameOf(unit) || (!unit.icon && !unit.portrait) || artByName.has(nameOf(unit))) continue;
    artByName.set(nameOf(unit), { icon: unit.icon, portrait: unit.portrait });
  }
  for (const unit of units) {
    if (unit.icon || unit.portrait) continue;
    const donor = artByName.get(nameOf(unit));
    if (donor) {
      unit.icon = donor.icon;
      unit.portrait = donor.portrait;
    }
  }
}

/** Flag of the faction that best represents a culture (main faction, not rebels or quest factions). */
function cultureCrest(culture: string, factions: Values[], resolve: (...paths: string[]) => string): string {
  if (culture === UNASSIGNED_RACE) return resolve(`${SKIN}icon_factions.png`);
  if (culture === "wh2_main_rogue") return resolve(`${SKIN}icon_army.png`, `${SKIN}icon_factions.png`);
  const preferred = [culture, `${culture}_mp`];
  const rank = (row: Values) => {
    const index = preferred.indexOf(str(row.key));
    return [index >= 0 ? index : 2, row.is_rebel === true ? 1 : 0, row.is_quest_faction === true ? 1 : 0];
  };
  const sorted = [...factions].sort((a, b) => {
    const x = rank(a);
    const y = rank(b);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || str(a.key).localeCompare(str(b.key));
  });
  for (const faction of sorted) {
    // Many cultures point at another folder (Cathay -> Northern Provinces), so use flags_path.
    const folder = str(faction.flags_path).replace(/\\/g, "/").replace(/\/+$/, "");
    if (!folder || folder.toLowerCase().includes("placeholder")) continue;
    const found = resolve(`${folder}/mon_64.png`, `${folder}/mon_256.png`, `${folder}/mon_24.png`, `${folder}/mon_icon.png`);
    if (found) return found;
  }
  return resolve(`${SKIN}icon_factions.png`);
}
