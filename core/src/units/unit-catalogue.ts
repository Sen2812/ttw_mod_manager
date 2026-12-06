/**
 * Builds the list of units a mod adds or changes, with the numbers the in-game
 * unit card shows (health, armour, attack, speed, ...), resolved the way the game
 * resolves them: vanilla DB + dependencies + the mod, layered in load order.
 *
 * Warhammer III only. Read-only: no pack is modified.
 */

import * as fs from "fs";
import * as path from "path";
import { SchemaIndex } from "../db/schema";
import { Candidate, EffectiveRows, SourceSpec, Values, collectEffectiveRows, rowOf } from "./effective-tables";
import { collectLoc } from "./loc-collector";
import { ImageIndex } from "./image-index";
import {
  arcanumPortraitPaths,
  arcanumUnitCardPaths,
  baseUnitKeys,
  cardPortraitPaths,
  prologuePortraitCandidates,
  siblingMinspecPaths,
} from "./art-rules";

/**
 * Mod preview: "new" (the mod adds it), "override" (the mod replaces a vanilla row),
 * "stats" (another pack defines it). Encyclopedia: "vanilla" when no mod touches it.
 */
export type UnitOrigin = "new" | "override" | "stats" | "vanilla";

export interface UnitAbility {
  key: string;
  name: string;
  description: string;
  /** ui path of the ability icon (`ui/battle ui/ability_icons/<icon>.png`), "" when not found */
  icon: string;
}

export interface UnitAttribute {
  key: string;
  name: string;
  /** Tooltip text; may contain game markup such as `[[b]]`. */
  description: string;
  /** Passive icon on the unit card: `ui/battle ui/ability_icons/<key>.png`, "" when missing. */
  icon: string;
}

export interface UnitWeapon {
  damage: number;
  apDamage: number;
  bonusVsInfantry: number;
  bonusVsLarge: number;
  /** melee_weapon_type: sword, axe, spear, lance, knife, ... */
  weaponType: string;
  weaponLength: number;
  /** Seconds between two attacks. */
  attackInterval: number;
  /** Damage multiplier against buildings (gates, walls). */
  buildingDamage: number;
  magical: boolean;
  /** Ignition amount (flaming attacks when above 0). */
  ignition: number;
  /** Extra targets hit per swing: only set when the weapon can hit more than one target. */
  splash: { targetSize: string; maxTargets: number; powerMultiplier: number } | null;
  /** Charge/impact attack that hits several targets (monstrous collision). */
  collision: { maxTargets: number; cooldown: number } | null;
  /** Localised on-hit effect (poison, frostbite, ...), "" when none. May contain game markup. */
  contactEffect: string;
}

export interface UnitMissile {
  damage: number;
  apDamage: number;
  range: number;
  reloadSeconds: number;
  /** Pellets / fragments spawned by one shot (`projectile_number`). */
  projectileCount: number;
  shotsPerVolley: number;
  ammo: number;
  /** projectiles.category: arrow, musket, artillery, javelin, ... */
  category: string;
  shotType: string;
  /** Localised shot type, "" when the game has none. */
  shotTypeName: string;
  minRange: number;
  /** Marksmanship bonus and spread (accuracy of the projectile itself). */
  marksmanship: number;
  spread: number;
  muzzleVelocity: number;
  burstSize: number;
  bonusVsInfantry: number;
  bonusVsLarge: number;
  buildingDamage: number;
  magical: boolean;
  ignition: number;
  canDamageAllies: boolean;
  canTargetAirborne: boolean;
  canBounce: boolean;
  /** `projectile_penetration` key (`very_low`, `high_magic`, ...). */
  penetration: string;
  /** Max models one projectile can pass through; `-1` = unlimited. */
  penetrationMax: number;
  /** Size that stops the projectile (`small` / `medium` / `large`), "" when none. */
  penetrationSizeCap: string;
  /** Metres; `≤ 0` means the projectile has no shockwave. */
  shockwaveRadius: number;
  /** Area damage on impact, when the projectile detonates. */
  explosion: { damage: number; apDamage: number; radius: number; kind: string } | null;
}

/** The unit's body (battle entity: mount > engine > vehicle > man). */
export interface UnitBody {
  /** battle_entities.type: man, giant, horse, chariot, artillery, fauna, turret, ship */
  entityType: string;
  /** battle_entities.size: very_small .. very_large */
  size: string;
  shape: string;
  mass: number;
  /** Metres. */
  height: number;
  radius: number;
  /** Speeds are scaled x10 like the unit card. */
  walkSpeed: number;
  acceleration: number;
  turnSpeed: number;
  /** Hit points of one model (entity + bonus). */
  healthPerModel: number;
  /** Percent chance to ignore knock-down/knock-back interrupts and hit reactions. */
  knockImmunity: number;
  hitReactionIgnore: number;
  /** projectile_penetration_resistance: how many models a projectile may pass through. */
  penetrationResistance: number;
}

/** Battlefield behaviour that is not part of the unit card. */
export interface UnitTactics {
  accuracy: number;
  rankDepth: number;
  spacing: string;
  canSkirmish: boolean;
  canBrace: boolean;
  spottingMin: number;
  spottingMax: number;
  spotTree: number;
  spotScrub: number;
  hiding: number;
  healingPower: number;
  spellMastery: number;
  ammoSecondary: number;
}

/** Campaign / multiplayer recruitment data from main_units. */
export interface UnitCampaign {
  /** unit_weights.key: light .. super_heavy */
  weight: string;
  recruitTurns: number;
  foodCost: number;
  meleeCp: number;
  missileCp: number;
  campaignCap: number;
  multiplayerCap: number;
  multiplayerQbCap: number;
  canSiege: boolean;
  monstrous: boolean;
  highThreat: boolean;
}

/**
 * Lord / hero mount variant. The game stores each mount as its own main_units row;
 * the on-screen mount name lives on the mount ancillary that points at that unit.
 */
export interface UnitMount {
  /** land_units.mount key (battle mount), "" when unset. */
  key: string;
  /** Localised ancillary name ("Chariot of the Gods", ...). */
  name: string;
  /** ancillaries.key that provides this unit as `provided_bodyguard_unit`. */
  ancillaryKey: string;
}

export interface UnitInfo {
  /** main_units.unit */
  key: string;
  landUnit: string;
  name: string;
  description: string;
  historicalDescription: string;
  caste: string;
  casteName: string;
  tier: number;
  /** ui_unit_group_land key (used for grouping in the UI) */
  group: string;
  origin: UnitOrigin;
  /** Pack that last defined the main_units row (the winner). */
  sourcePack: string;
  /** Every pack that defined a main_units/land_units row for this unit, lowest priority first. */
  sourceChain: string[];
  modelCount: number;
  /** DB field that holds the model count: num_men | num_mounts | num_engines */
  modelCountField: string;
  recruitmentCost: number;
  upkeepCost: number;
  multiplayerCost: number;
  stats: {
    health: number;
    armour: number;
    armourKey: string;
    morale: number;
    /** Panel speed: `run_speed` / `fly_speed` × 10, matching the in-game unit card. */
    speed: number;
    /** Same scale as `speed`; kept for the detailed movement tab. */
    runSpeed: number;
    /** Charge / flying-charge speed × 10; shown only in detailed data, not on the main card. */
    chargeSpeed: number;
    meleeAttack: number;
    meleeDefence: number;
    chargeBonus: number;
    shieldBlockChance: number;
    resistances: { physical: number; missile: number; magic: number; fire: number; all: number };
    visibilityRange: number;
    flying: boolean;
  };
  melee: UnitWeapon | null;
  missile: UnitMissile | null;
  /** Set for character mount variants (ancillary category `mount`); null for foot / regular units. */
  mount: UnitMount | null;
  body: UnitBody | null;
  tactics: UnitTactics;
  campaign: UnitCampaign;
  attributes: UnitAttribute[];
  abilities: UnitAbility[];
  /** Resolved ui path of the unit card icon / large portrait, "" when the art is not found. */
  icon: string;
  portrait: string;
  iconCandidates: string[];
  portraitCandidates: string[];
}

export interface BuildCatalogueOptions {
  schema: SchemaIndex;
  /** Game `data` folder (db.pack, ui*.pack, local_*.pack). */
  dataDir: string;
  /** UI language code (`zh`, `en`, ...). */
  language: string;
  /** Pack to inspect. Must be in `loadOrder`, or it is appended last. */
  focusPackPath: string;
  /**
   * Every pack the game loads besides vanilla, lowest priority first (the real
   * load order). Text, art and DB rows from any of them are visible to the panel.
   */
  loadOrder?: string[];
  /** Include every unit from vanilla/dependencies instead of only the mod's. Default false. */
  includeAll?: boolean;
  /** Skip image lookup. Default false. */
  skipImages?: boolean;
}

export interface UnitCatalogue {
  units: UnitInfo[];
  warnings: string[];
  /** Read art with `images.read(unit.icon)`. Call `close()` when done. */
  images: ImageIndex | null;
  close(): void;
}

const NEEDED_TABLES = [
  "main_units_tables",
  "land_units_tables",
  "unit_variants_tables",
  "unit_armour_types_tables",
  "unit_shield_types_tables",
  "melee_weapons_tables",
  "missile_weapons_tables",
  "projectiles_tables",
  "projectiles_explosions_tables",
  "battle_entities_tables",
  "mounts_tables",
  "battlefield_engines_tables",
  "land_unit_articulated_vehicles_tables",
  "unit_attributes_to_groups_junctions_tables",
  "land_units_to_unit_abilites_junctions_tables",
  "unit_abilities_tables",
  "units_custom_battle_permissions_tables",
  /** Mount ancillaries map character unit keys → localised mount names. */
  "ancillaries_tables",
  "projectile_penetration_junctions_tables",
];

const VANILLA_DB_PACKS = ["db.pack"];
const UI_PACK_PATTERN = /^ui\d*\.pack$/i;

function num(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  return 0;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function round(value: number, digits = 0): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

const LOC_REFERENCE = /\{\{tr:([^}]+)\}\}/g;

/**
 * Expand `{{tr:key}}`, which the game replaces with another loc entry (a full loc key,
 * or a ui_text_replacements key). Unknown references are left as they are.
 */
export function resolveLocReferences(text: string, loc: Map<string, string>, depth = 0): string {
  if (depth > 4 || !text.includes("{{tr:")) return text;
  return text.replace(LOC_REFERENCE, (match, key: string) => {
    const target = loc.get(key) ?? loc.get(`ui_text_replacements_localised_text_${key}`);
    return target === undefined ? match : resolveLocReferences(target, loc, depth + 1);
  });
}

function uiPackNames(dataDir: string): string[] {
  try {
    return fs
      .readdirSync(dataDir)
      .filter((name) => UI_PACK_PATTERN.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  } catch {
    return [];
  }
}

/** Entity that represents the unit's body: mount > engine > articulated vehicle > man. */
function bodyEntity(effective: EffectiveRows, land: Values): Values | undefined {
  const entities = effective.tables.get("battle_entities_tables");
  const entityOf = (table: string, field: string, landField: string): Values | undefined => {
    const ref = str(land[landField]);
    if (!ref) return undefined;
    const row = rowOf(effective, table, ref);
    if (row) return rowOf(effective, "battle_entities_tables", str(row.values[field]))?.values;
    return entities?.get(ref)?.values; // some third-party DBs store the entity key directly
  };
  return (
    entityOf("mounts_tables", "entity", "mount") ??
    entityOf("battlefield_engines_tables", "battle_entity", "engine") ??
    entityOf("land_unit_articulated_vehicles_tables", "articulated_entity", "articulated_record") ??
    entities?.get(str(land.man_entity))?.values
  );
}

function modelCount(main: Values, land: Values): { count: number; field: string } {
  const engines = num(land.num_engines);
  if (engines > 0) return { count: engines, field: "num_engines" };
  const mounts = num(land.num_mounts);
  if (mounts > 0) return { count: mounts, field: "num_mounts" };
  return { count: num(main.num_men), field: "num_men" };
}

function missileOf(effective: EffectiveRows, land: Values, text: (...keys: string[]) => string): UnitMissile | null {
  let weaponKey = str(land.primary_missile_weapon);
  if (!weaponKey) {
    // Artillery keeps the weapon on its engine row.
    weaponKey = str(rowOf(effective, "battlefield_engines_tables", str(land.engine))?.values.missile_weapon);
  }
  const weapon = rowOf(effective, "missile_weapons_tables", weaponKey);
  if (!weapon) return null;
  const projectile = rowOf(effective, "projectiles_tables", str(weapon.values.default_projectile))?.values;
  if (!projectile) return null;
  const explosionRow = rowOf(effective, "projectiles_explosions_tables", str(projectile.explosion_type))?.values;
  const explosion =
    explosionRow &&
    (num(explosionRow.detonation_damage) > 0 ||
      num(explosionRow.detonation_damage_ap) > 0 ||
      num(explosionRow.detonation_radius) > 0)
      ? {
          damage: round(num(explosionRow.detonation_damage)),
          apDamage: round(num(explosionRow.detonation_damage_ap)),
          radius: round(num(explosionRow.detonation_radius), 1),
          kind: str(explosionRow.detonation_type),
        }
      : null;
  const shotType = str(projectile.shot_type);
  const penetration = str(projectile.projectile_penetration);
  const penRow = penetration ? rowOf(effective, "projectile_penetration_junctions_tables", penetration)?.values : undefined;
  const shockwave = round(num(projectile.shockwave_radius), 1);
  return {
    damage: num(projectile.damage),
    apDamage: num(projectile.ap_damage),
    range: round(num(projectile.effective_range)),
    reloadSeconds: round(num(projectile.base_reload_time), 1),
    projectileCount: num(projectile.projectile_number),
    shotsPerVolley: num(projectile.shots_per_volley),
    ammo: num(land.primary_ammo),
    category: str(projectile.category),
    shotType,
    shotTypeName: shotType ? text(`projectile_shot_type_enum_onscreen_name_${shotType}`) : "",
    minRange: round(num(projectile.minimum_range)),
    marksmanship: round(num(projectile.marksmanship_bonus), 1),
    spread: round(num(projectile.spread), 1),
    muzzleVelocity: round(num(projectile.muzzle_velocity)),
    burstSize: num(projectile.burst_size),
    bonusVsInfantry: num(projectile.bonus_v_infantry),
    bonusVsLarge: num(projectile.bonus_v_large),
    buildingDamage: round(num(projectile.building_damage_multiplier), 2),
    magical: projectile.is_magical === true,
    ignition: round(num(projectile.ignition_amount), 1),
    canDamageAllies: projectile.can_damage_allies === true,
    canTargetAirborne: projectile.can_target_airborne === true,
    canBounce: projectile.can_bounce === true,
    penetration,
    penetrationMax: penRow ? num(penRow.max_penetration) : 0,
    penetrationSizeCap: penRow ? str(penRow.entity_size_cap) : "",
    shockwaveRadius: shockwave > 0 ? shockwave : 0,
    explosion,
  };
}

function meleeOf(effective: EffectiveRows, land: Values, text: (...keys: string[]) => string): UnitWeapon | null {
  const weapon = rowOf(effective, "melee_weapons_tables", str(land.primary_melee_weapon))?.values;
  if (!weapon) return null;
  const splashTargets = num(weapon.splash_attack_max_attacks);
  const splashSize = str(weapon.splash_attack_target_size);
  const collisionTargets = num(weapon.collision_attack_max_targets);
  const contact = str(weapon.contact_phase);
  return {
    damage: num(weapon.damage),
    apDamage: num(weapon.ap_damage),
    bonusVsInfantry: num(weapon.bonus_v_infantry),
    bonusVsLarge: num(weapon.bonus_v_large),
    weaponType: str(weapon.melee_weapon_type),
    weaponLength: round(num(weapon.weapon_length), 1),
    attackInterval: round(num(weapon.melee_attack_interval), 1),
    buildingDamage: round(num(weapon.building_damage_multiplier), 2),
    magical: weapon.is_magical === true,
    ignition: round(num(weapon.ignition_amount), 1),
    splash:
      splashSize && splashTargets > 1
        ? { targetSize: splashSize, maxTargets: splashTargets, powerMultiplier: round(num(weapon.splash_attack_power_multiplier), 2) }
        : null,
    collision: collisionTargets > 0 ? { maxTargets: collisionTargets, cooldown: num(weapon.collision_attack_max_targets_cooldown) } : null,
    contactEffect: contact ? text(`special_ability_phases_onscreen_name_${contact}`) || contact : "",
  };
}

function bodyOf(entity: Values | undefined, land: Values): UnitBody | null {
  if (!entity) return null;
  return {
    entityType: str(entity.type),
    size: str(entity.size),
    shape: str(entity.shape),
    mass: round(num(entity.mass)),
    height: round(num(entity.height), 1),
    radius: round(num(entity.radius), 2),
    walkSpeed: round(num(entity.walk_speed) * 10),
    acceleration: round(num(entity.acceleration), 1),
    turnSpeed: round(num(entity.turn_speed)),
    healthPerModel: num(land.bonus_hit_points) + num(entity.hit_points),
    knockImmunity: num(entity.knock_interrupts_ignore_chance),
    hitReactionIgnore: num(entity.hit_reactions_ignore_chance),
    penetrationResistance: num(entity.projectile_penetration_resistance),
  };
}

function tacticsOf(land: Values): UnitTactics {
  return {
    accuracy: num(land.accuracy),
    rankDepth: num(land.rank_depth),
    spacing: str(land.spacing),
    canSkirmish: land.can_skirmish === true,
    canBrace: land.can_brace === true,
    spottingMin: round(num(land.visibility_spotting_range_min)),
    spottingMax: round(num(land.visibility_spotting_range_max)),
    spotTree: num(land.spot_dist_tree),
    spotScrub: num(land.spot_dist_scrub),
    hiding: round(num(land.hiding_scalar), 2),
    healingPower: round(num(land.healing_power), 2),
    spellMastery: round(num(land.spell_mastery), 2),
    ammoSecondary: num(land.secondary_ammo),
  };
}

function campaignOf(main: Values): UnitCampaign {
  return {
    weight: str(main.weight),
    recruitTurns: num(main.create_time),
    foodCost: num(main.food_cost),
    meleeCp: round(num(main.melee_cp)),
    missileCp: round(num(main.missile_cp)),
    campaignCap: num(main.campaign_cap),
    multiplayerCap: num(main.multiplayer_cap),
    multiplayerQbCap: num(main.multiplayer_qb_cap),
    canSiege: main.can_siege === true,
    monstrous: main.is_monstrous === true,
    highThreat: main.is_high_threat === true,
  };
}

function addAll(map: Map<string, Set<string>>, key: string, values: string[]): void {
  const set = map.get(key) ?? new Set<string>();
  for (const value of values) set.add(value);
  map.set(key, set);
}

/** Group rows of a table by one field once, for junction lookups. */
function groupBy(effective: EffectiveRows, table: string, field: string): Map<string, Values[]> {
  const result = new Map<string, Values[]>();
  for (const candidate of effective.tables.get(table)?.values() ?? []) {
    const key = str(candidate.values[field]);
    const list = result.get(key);
    if (list) list.push(candidate.values);
    else result.set(key, [candidate.values]);
  }
  return result;
}

export interface CatalogueContextOptions {
  schema: SchemaIndex;
  dataDir: string;
  language: string;
  /** Every non-vanilla pack, lowest priority first. */
  packs: string[];
  /** Pack whose role is "mod" (the rest are "dependency"). */
  focusPackPath?: string;
  skipImages?: boolean;
  /** DB tables to load besides the ones the unit panel needs. */
  extraTables?: string[];
  imagePrefixes?: string[];
}

/** Effective DB rows, text and art for one set of packs; shared by the mod preview and the encyclopedia. */
export interface CatalogueContext {
  effective: EffectiveRows;
  loc: Map<string, string>;
  /** First non-empty loc text among `keys`, or "". */
  text(...keys: string[]): string;
  images: ImageIndex | null;
  warnings: string[];
}

export function openCatalogueContext(options: CatalogueContextOptions): CatalogueContext {
  const { schema, dataDir, packs, focusPackPath } = options;
  const sources: SourceSpec[] = [
    ...VANILLA_DB_PACKS.map((name) => ({ name, path: path.join(dataDir, name), role: "vanilla" as const })),
    ...packs.map((p) => ({
      name: path.basename(p),
      path: p,
      role: (p === focusPackPath ? "mod" : "dependency") as "mod" | "dependency",
    })),
  ];
  const effective = collectEffectiveRows(sources, schema, [...NEEDED_TABLES, ...(options.extraTables ?? [])]);
  const loc = collectLoc({ dataDir, language: options.language, packPaths: packs });
  const text = (...keys: string[]): string => {
    for (const key of keys) {
      const value = loc.get(key);
      if (value) return resolveLocReferences(value, loc);
    }
    return "";
  };
  const images = options.skipImages
    ? null
    : ImageIndex.build([...uiPackNames(dataDir).map((name) => path.join(dataDir, name)), ...packs], options.imagePrefixes);
  return { effective, loc, text, images, warnings: [...effective.warnings] };
}

export function buildUnitCatalogue(options: BuildCatalogueOptions): UnitCatalogue {
  const modPackPath = options.focusPackPath;
  const loadOrder = options.loadOrder ?? [];
  // The focus pack keeps its real position; if it is not enabled it goes last.
  const fullOrder = loadOrder.includes(modPackPath) ? [...loadOrder] : [...loadOrder, modPackPath];
  const ctx = openCatalogueContext({ ...options, packs: fullOrder });
  const { effective } = ctx;
  const modSourceIndex = effective.sources.findIndex((s) => s.path === modPackPath);

  const mains = effective.tables.get("main_units_tables")!;
  const mainChains = effective.chains.get("main_units_tables")!;
  const landChains = effective.chains.get("land_units_tables")!;

  const touchedByMod = (chain: Candidate[] | undefined): boolean => !!chain?.some((c) => c.sourceIndex === modSourceIndex);
  const modLandUnits = new Set<string>();
  for (const [key, chain] of landChains) if (touchedByMod(chain)) modLandUnits.add(key);

  const unitKeys: string[] = [];
  for (const [key, main] of mains) {
    const landKey = str(main.values.land_unit);
    if (options.includeAll || touchedByMod(mainChains.get(key)) || modLandUnits.has(landKey)) unitKeys.push(key);
  }

  const units = buildUnitInfos(ctx, unitKeys, (mainChain) =>
    !touchedByMod(mainChain) ? "stats" : mainChain.some((c) => c.fromVanilla) ? "override" : "new",
  );
  return {
    units,
    warnings: ctx.warnings,
    images: ctx.images,
    close: () => ctx.images?.close(),
  };
}

/**
 * Turn main_units keys into unit panels. Unknown land units are skipped with a warning.
 * `originOf` receives the main_units and land_units chains (lowest priority first).
 */
export function buildUnitInfos(
  ctx: CatalogueContext,
  unitKeys: Iterable<string>,
  originOf: (mainChain: Candidate[], landChain: Candidate[]) => UnitOrigin,
): UnitInfo[] {
  const { effective, text, images, warnings } = ctx;
  const mains = effective.tables.get("main_units_tables")!;
  const lands = effective.tables.get("land_units_tables")!;
  const mainChains = effective.chains.get("main_units_tables")!;
  const landChains = effective.chains.get("land_units_tables")!;

  const variantsByUnit = groupBy(effective, "unit_variants_tables", "unit");

  // Character portraits come from the permission rows (unit -> general_portrait).
  // Vanilla reuses some unit_card values across unrelated characters, so sharing is
  // only allowed when a name or card maps to exactly one portrait.
  const portraitsByUnit = new Map<string, string[]>();
  for (const row of groupBy(effective, "units_custom_battle_permissions_tables", "unit").values()) {
    for (const values of row) {
      const unit = str(values.unit);
      const portrait = str(values.general_portrait).replace(/\\/g, "/");
      if (!unit || !portrait) continue;
      const list = portraitsByUnit.get(unit) ?? [];
      if (!list.includes(portrait)) list.push(portrait);
      portraitsByUnit.set(unit, list);
    }
  }
  const portraitsByName = new Map<string, Set<string>>();
  const portraitsByCard = new Map<string, Set<string>>();
  for (const [unit, paths] of portraitsByUnit) {
    const landKey = str(mains.get(unit)?.values.land_unit);
    for (const variant of variantsByUnit.get(landKey) ?? []) {
      const name = str(variant.name);
      if (name) addAll(portraitsByName, name, paths);
      const card = str(variant.unit_card);
      if (card && !card.toLowerCase().includes("placeholder")) addAll(portraitsByCard, card, paths);
    }
  }
  const attributesByGroup = groupBy(effective, "unit_attributes_to_groups_junctions_tables", "attribute_group");
  const abilitiesByLand = new Map<string, Candidate[]>();
  for (const candidate of effective.tables.get("land_units_to_unit_abilites_junctions_tables")?.values() ?? []) {
    const landKey = str(candidate.values.land_unit);
    const list = abilitiesByLand.get(landKey);
    if (list) list.push(candidate);
    else abilitiesByLand.set(landKey, [candidate]);
  }

  // Character mount entities: ancillary.category == mount && provided_bodyguard_unit == unit key.
  const mountByUnit = new Map<string, { ancillaryKey: string; name: string }>();
  for (const candidate of effective.tables.get("ancillaries_tables")?.values() ?? []) {
    if (str(candidate.values.category) !== "mount") continue;
    const unitKey = str(candidate.values.provided_bodyguard_unit);
    if (!unitKey) continue;
    const ancillaryKey = str(candidate.values.key);
    const name = text(`ancillaries_onscreen_name_${ancillaryKey}`);
    if (!name) continue;
    mountByUnit.set(unitKey, { ancillaryKey, name });
  }

  const units: UnitInfo[] = [];
  for (const key of unitKeys) {
    const main = mains.get(key);
    if (!main) continue;
    const landKey = str(main.values.land_unit);
    const landRow = lands.get(landKey);
    if (!landRow) {
      warnings.push(`unit ${key}: land unit ${landKey || "(empty)"} not found`);
      continue;
    }
    const land = landRow.values;
    const mainChain = mainChains.get(key) ?? [];
    const landChain = landChains.get(landKey) ?? [];

    const origin = originOf(mainChain, landChain);

    const sourceChain: string[] = [];
    for (const candidate of [...mainChain, ...landChain]) {
      if (!sourceChain.includes(candidate.sourceName)) sourceChain.push(candidate.sourceName);
    }

    const { count, field } = modelCount(main.values, land);
    const entity = bodyEntity(effective, land);
    const flying = !!entity && num(entity.fly_speed) > 0 && num(entity.run_speed) <= 0;
    // In-game unit card speed is run/fly × 10. Charge speed is higher and only used while charging.
    const runSpeed = entity ? (flying ? num(entity.fly_speed) : num(entity.run_speed)) : 0;
    const chargeSpeed = entity
      ? flying
        ? num(entity.flying_charge_speed) || num(entity.fly_speed)
        : num(entity.charge_speed)
      : 0;
    const health = Math.round((num(land.bonus_hit_points) + num(entity?.hit_points)) * count);

    const armourKey = str(land.armour);
    const armourRow = rowOf(effective, "unit_armour_types_tables", armourKey)?.values;
    const shieldRow = rowOf(effective, "unit_shield_types_tables", str(land.shield))?.values;

    // Art: variants carry the unit card name; fall back to the land unit / unit key.
    // Characters often point at the generic `placeholder` card; the game shows their portrait instead.
    const cards: string[] = [];
    for (const variant of variantsByUnit.get(landKey) ?? []) {
      const card = str(variant.unit_card);
      if (card && !card.toLowerCase().includes("placeholder") && !cards.includes(card)) cards.push(card);
    }
    for (const fallback of [landKey, key]) if (!cards.includes(fallback)) cards.push(fallback);
    const iconCandidates = cards.map((card) => `ui/units/icons/${card}.png`);
    const portraitCandidates = cards.map((card) => `ui/units/infopics/${card}.png`);

    // Character portrait paths: this unit's own permissions first, then unambiguous shares.
    const ownPortraits = portraitsByUnit.get(key) ?? [];
    const sharedPortraits: string[] = [];
    for (const variant of variantsByUnit.get(landKey) ?? []) {
      const set = portraitsByName.get(str(variant.name));
      if (set && set.size === 1) sharedPortraits.push(...set);
    }
    if (sharedPortraits.length === 0) {
      for (const card of cards) {
        const set = portraitsByCard.get(card);
        if (set && set.size === 1) sharedPortraits.push(...set);
      }
    }
    const portraitPaths = [...new Set([...ownPortraits, ...sharedPortraits])];

    const attributes: UnitAttribute[] = [];
    for (const row of attributesByGroup.get(str(land.attribute_group)) ?? []) {
      const attr = str(row.attribute);
      if (!attr) continue;
      // Loc text is "Name||Tooltip". Icons share the battle ability_icons folder with passives.
      const [name, ...rest] = text(`unit_attributes_bullet_text_${attr}`).split("||");
      const icon = images ? images.resolve([`ui/battle ui/ability_icons/${attr}.png`]) : "";
      attributes.push({ key: attr, name: name || attr, description: rest.join("||"), icon });
    }

    const abilities: UnitAbility[] = [];
    for (const junction of abilitiesByLand.get(landKey) ?? []) {
      const abilityKey = str(junction.values.ability);
      if (abilities.some((a) => a.key === abilityKey)) continue;
      const abilityRow = rowOf(effective, "unit_abilities_tables", abilityKey);
      const ability = abilityRow?.values;
      if (ability && ability.is_hidden_in_ui === true) continue;
      // Vanilla abilities unlocked by an effect (mutations, spell unlocks) are not on the unit card;
      // a mod's row stays visible even when it copies the flag.
      if (ability?.requires_effect_enabling === true && junction.fromVanilla && abilityRow?.fromVanilla) continue;
      const iconName = ability ? str(ability.icon_name).replace(/\.png$/i, "") : "";
      const iconCandidates = [
        ...(iconName ? [`ui/battle ui/ability_icons/${iconName}.png`] : []),
        `ui/battle ui/ability_icons/${abilityKey}.png`,
      ];
      abilities.push({
        key: abilityKey,
        name: text(`unit_abilities_onscreen_name_${abilityKey}`) || abilityKey,
        description: text(`unit_abilities_tooltip_text_${abilityKey}`),
        icon: images ? images.resolve(iconCandidates) : "",
      });
    }

    // Art resolution order matches the game:
    //   icon     → ui/units/icons/<unit_card> (roster / army card)
    //   portrait → ui/units/infopics/<unit_card> (tall info art); never prefer square portholes first
    // Variants (blessed, Rise of Ruin, summoned, MP) often ship no art of their own; they reuse their base unit's.
    let resolvedPortrait = "";
    let resolvedIcon = "";
    if (images) {
      const family = [...new Set([landKey, key, ...baseUnitKeys(key), ...baseUnitKeys(landKey)])].filter(Boolean);
      const familyIcons = family.map((k) => `ui/units/icons/${k}.png`);
      const familyInfopics = family.map((k) => `ui/units/infopics/${k}.png`);
      const familyMinspec = family.flatMap((k) => [`ui/units/minspec_portholes/${k}.png`, `ui/units/minspec_portholes/${k}_0.png`]);
      const portraitFolders = ["ui/portraits/units/", "ui/portraits/portholes/"];
      const arcanumCards = arcanumUnitCardPaths(images, key);
      // Prefer real unit cards / infopics. Character portholes and hunt art are square and look broken
      // when stretched into the tall roster / detail frames.
      resolvedIcon = images.resolve(iconCandidates);
      resolvedPortrait = images.resolve(portraitCandidates);
      if (!resolvedIcon) resolvedIcon = images.resolve(familyIcons);
      if (!resolvedPortrait) resolvedPortrait = images.resolve(familyInfopics);
      if (!resolvedIcon) resolvedIcon = images.resolve(arcanumCards.icons);
      if (!resolvedPortrait) resolvedPortrait = images.resolve(arcanumCards.infopics);
      if (!resolvedPortrait) resolvedPortrait = images.resolve(portraitPaths);
      if (!resolvedPortrait) {
        resolvedPortrait = images.resolve(portraitPaths.map((p) => p.replace("/portholes/", "/units/")));
      }
      if (!resolvedPortrait) {
        for (const p of portraitPaths) {
          resolvedPortrait = images.findByFileName(p, portraitFolders);
          if (resolvedPortrait) break;
        }
      }
      if (!resolvedIcon) {
        resolvedIcon = images.resolve([
          ...portraitPaths.map((p) => p.replace("/portholes/", "/units/")),
          ...portraitPaths,
          `ui/units/minspec_portholes/${landKey}.png`,
        ]);
      }
      if (!resolvedIcon) resolvedIcon = images.resolve(familyMinspec);
      if (!resolvedIcon) resolvedIcon = siblingMinspecPaths(images, key)[0] ?? "";
      if (!resolvedPortrait) {
        resolvedPortrait = images.resolve([
          ...prologuePortraitCandidates(key),
          ...cardPortraitPaths(images, cards),
          ...arcanumPortraitPaths(images, key),
        ]);
      }
      if (!resolvedIcon) resolvedIcon = resolvedPortrait;
    }

    const caste = str(main.values.caste);
    const mountAnc = mountByUnit.get(key);
    const mountKey = str(land.mount);
    units.push({
      key,
      landUnit: landKey,
      name: text(`land_units_onscreen_name_${landKey}`) || key,
      description: text(`unit_description_short_texts_text_${str(land.short_description_text)}`),
      historicalDescription: text(`unit_description_historical_texts_text_${str(land.historical_description_text)}`),
      caste,
      casteName: text(`unit_castes_localised_name_${caste}`) || caste,
      tier: num(main.values.tier),
      group: str(main.values.ui_unit_group_land),
      origin,
      sourcePack: main.sourceName,
      sourceChain,
      modelCount: count,
      modelCountField: field,
      recruitmentCost: num(main.values.recruitment_cost),
      upkeepCost: num(main.values.upkeep_cost),
      multiplayerCost: num(main.values.multiplayer_cost),
      stats: {
        health,
        armour: num(armourRow?.armour_value),
        armourKey,
        morale: num(land.morale),
        speed: round(runSpeed * 10),
        runSpeed: round(runSpeed * 10),
        chargeSpeed: round(chargeSpeed * 10),
        meleeAttack: num(land.melee_attack),
        meleeDefence: num(land.melee_defence),
        chargeBonus: num(land.charge_bonus),
        shieldBlockChance: num(shieldRow?.missile_block_chance),
        resistances: {
          physical: num(land.damage_mod_physical),
          missile: num(land.damage_mod_missile),
          magic: num(land.damage_mod_magic),
          fire: num(land.damage_mod_flame),
          all: num(land.damage_mod_all),
        },
        visibilityRange: num(land.visibility_spotting_range_max),
        flying,
      },
      melee: meleeOf(effective, land, text),
      missile: missileOf(effective, land, text),
      mount: mountAnc
        ? { key: mountKey, name: mountAnc.name, ancillaryKey: mountAnc.ancillaryKey }
        : null,
      body: bodyOf(entity, land),
      tactics: tacticsOf(land),
      campaign: campaignOf(main.values),
      attributes,
      abilities,
      icon: resolvedIcon,
      portrait: resolvedPortrait,
      iconCandidates,
      portraitCandidates,
    });
  }

  units.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  // Drop icon paths that were not actually present in the indexed packs.
  if (images) {
    for (const unit of units) {
      for (const ability of unit.abilities) if (ability.icon && !images.has(ability.icon)) ability.icon = "";
      for (const attribute of unit.attributes) if (attribute.icon && !images.has(attribute.icon)) attribute.icon = "";
    }
  }
  return units;
}
