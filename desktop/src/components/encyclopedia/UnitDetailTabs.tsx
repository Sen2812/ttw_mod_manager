import { useState } from "react";
import clsx from "clsx";
import { useT, type TFunc } from "../../i18n";
import type { EncyclopediaSkinArt, EncyclopediaUnit } from "../../types";
import { stripGameMarkup } from "../../utils/game-markup";
import SkinIcon from "./SkinIcon";

/** One labelled value. `field` is the DB column it comes from (shown as a tooltip for modders). */
interface Cell {
  label: string;
  value: string;
  field?: string;
  icon?: EncyclopediaSkinArt;
  wide?: boolean;
  /** Dimmed text, used for "none" notes. */
  muted?: boolean;
}

interface Group {
  title: string;
  cells: Cell[];
}

interface Tag {
  label: string;
  hint?: string;
  icon?: EncyclopediaSkinArt;
}

type TabKey = "body" | "melee" | "missile" | "campaign";

const DASH = "—";

function fmt(value: number, digits = 0): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

/** A number that means "nothing" at 0 (caps, bonuses) renders as a dash. */
function orDash(value: number, suffix = "", digits = 0): string {
  return value ? `${fmt(value, digits)}${suffix}` : DASH;
}

/** Translate an enum value (`encyclopedia.size.very_large`); unknown values fall back to the raw key. */
function enumLabel(t: TFunc, prefix: string, key: string): string {
  if (!key) return DASH;
  const id = `${prefix}.${key}`;
  const text = t(id);
  return text === id ? key : text;
}

function bodyTab(unit: EncyclopediaUnit, t: TFunc): { groups: Group[]; tags: Tag[] } {
  const { body, tactics, stats, mount } = unit;
  const groups: Group[] = [];
  if (body) {
    const buildCells: Cell[] = [
      { label: t("encyclopedia.d.entityType"), value: enumLabel(t, "encyclopedia.entity", body.entityType), field: "battle_entities_tables.type" },
      { label: t("encyclopedia.d.size"), value: enumLabel(t, "encyclopedia.size", body.size), field: "battle_entities_tables.size" },
      { label: t("encyclopedia.d.mass"), value: fmt(body.mass), field: "battle_entities_tables.mass", icon: "icon_stat_mass" },
      { label: t("encyclopedia.d.healthPerModel"), value: fmt(body.healthPerModel), field: "battle_entities_tables.hit_points + land_units_tables.bonus_hit_points" },
      { label: t("encyclopedia.d.height"), value: `${fmt(body.height, 1)} m`, field: "battle_entities_tables.height" },
      { label: t("encyclopedia.d.radius"), value: `${fmt(body.radius, 2)} m`, field: "battle_entities_tables.radius" },
    ];
    if (mount) {
      buildCells.unshift(
        { label: t("encyclopedia.d.mount"), value: mount.name, field: "ancillaries_tables.provided_bodyguard_unit" },
        { label: t("encyclopedia.d.mountKey"), value: mount.key || DASH, field: "land_units_tables.mount" },
      );
    }
    groups.push({
      title: t("encyclopedia.d.sec.build"),
      cells: buildCells,
    });
    groups.push({
      title: t("encyclopedia.d.sec.move"),
      cells: [
        { label: t("encyclopedia.d.walk"), value: fmt(body.walkSpeed), field: "battle_entities_tables.walk_speed ×10" },
        { label: stats.flying ? t("encyclopedia.d.fly") : t("encyclopedia.d.run"), value: fmt(stats.runSpeed), field: "battle_entities_tables.run_speed / fly_speed ×10" },
        { label: t("encyclopedia.d.charge"), value: fmt(stats.chargeSpeed), field: "battle_entities_tables.charge_speed / flying_charge_speed ×10" },
        { label: t("encyclopedia.d.acceleration"), value: fmt(body.acceleration, 1), field: "battle_entities_tables.acceleration" },
        { label: t("encyclopedia.d.turn"), value: `${fmt(body.turnSpeed)}°/s`, field: "battle_entities_tables.turn_speed" },
      ],
    });
    groups.push({
      title: t("encyclopedia.d.sec.stability"),
      cells: [
        { label: t("encyclopedia.d.knockImmunity"), value: `${fmt(body.knockImmunity)}%`, field: "battle_entities_tables.knock_interrupts_ignore_chance" },
        { label: t("encyclopedia.d.hitReaction"), value: `${fmt(body.hitReactionIgnore)}%`, field: "battle_entities_tables.hit_reactions_ignore_chance" },
        { label: t("encyclopedia.d.penetration"), value: fmt(body.penetrationResistance), field: "battle_entities_tables.projectile_penetration_resistance" },
      ],
    });
  }
  groups.push({
    title: t("encyclopedia.d.sec.recon"),
    cells: [
      { label: t("encyclopedia.d.spotting"), value: `${fmt(tactics.spottingMin)} – ${fmt(tactics.spottingMax)}`, field: "land_units_tables.visibility_spotting_range_min / max", icon: "icon_stat_spotting" },
      { label: t("encyclopedia.d.spotForest"), value: `${fmt(tactics.spotTree)} / ${fmt(tactics.spotScrub)}`, field: "land_units_tables.spot_dist_tree / spot_dist_scrub" },
      { label: t("encyclopedia.d.hiding"), value: `×${fmt(tactics.hiding, 2)}`, field: "land_units_tables.hiding_scalar" },
    ],
  });
  const drill: Cell[] = [
    { label: t("encyclopedia.d.accuracy"), value: fmt(tactics.accuracy), field: "land_units_tables.accuracy" },
    { label: t("encyclopedia.d.rankDepth"), value: fmt(tactics.rankDepth), field: "land_units_tables.rank_depth" },
  ];
  if (tactics.healingPower !== 1) drill.push({ label: t("encyclopedia.d.healingPower"), value: `×${fmt(tactics.healingPower, 2)}`, field: "land_units_tables.healing_power" });
  if (tactics.spellMastery !== 1) drill.push({ label: t("encyclopedia.d.spellMastery"), value: `×${fmt(tactics.spellMastery, 2)}`, field: "land_units_tables.spell_mastery" });
  groups.push({ title: t("encyclopedia.d.sec.drill"), cells: drill });

  const tags: Tag[] = [];
  if (tactics.canBrace) tags.push({ label: t("encyclopedia.d.canBrace"), hint: "land_units_tables.can_brace", icon: "icon_stat_bracing" });
  if (tactics.canSkirmish) tags.push({ label: t("encyclopedia.d.canSkirmish"), hint: "land_units_tables.can_skirmish" });
  if (stats.flying) tags.push({ label: t("encyclopedia.d.flying"), hint: "battle_entities_tables.fly_speed" });
  return { groups, tags };
}

function meleeTab(unit: EncyclopediaUnit, t: TFunc): { groups: Group[]; tags: Tag[] } {
  const melee = unit.melee!;
  const groups: Group[] = [
    {
      title: t("encyclopedia.d.sec.weapon"),
      cells: [
        { label: t("encyclopedia.d.weaponType"), value: enumLabel(t, "encyclopedia.weapon", melee.weaponType), field: "melee_weapons_tables.melee_weapon_type" },
        { label: t("encyclopedia.d.attackInterval"), value: `${fmt(melee.attackInterval, 1)} s`, field: "melee_weapons_tables.melee_attack_interval" },
        { label: t("encyclopedia.d.baseDamage"), value: fmt(melee.damage), field: "melee_weapons_tables.damage", icon: "icon_stat_damage_base" },
        { label: t("encyclopedia.d.apDamage"), value: fmt(melee.apDamage), field: "melee_weapons_tables.ap_damage", icon: "modifier_icon_armour_piercing" },
        { label: t("encyclopedia.d.totalDamage"), value: fmt(melee.damage + melee.apDamage), icon: "icon_stat_damage" },
        { label: t("encyclopedia.d.weaponLength"), value: fmt(melee.weaponLength, 1), field: "melee_weapons_tables.weapon_length" },
      ],
    },
  ];
  groups.push({
    title: t("encyclopedia.d.sec.splash"),
    cells: melee.splash
      ? [
          { label: t("encyclopedia.d.splashSize"), value: `≤ ${enumLabel(t, "encyclopedia.size", melee.splash.targetSize)}`, field: "melee_weapons_tables.splash_attack_target_size" },
          { label: t("encyclopedia.d.splashTargets"), value: fmt(melee.splash.maxTargets), field: "melee_weapons_tables.splash_attack_max_attacks" },
          { label: t("encyclopedia.d.splashPower"), value: `×${fmt(melee.splash.powerMultiplier, 2)}`, field: "melee_weapons_tables.splash_attack_power_multiplier" },
        ]
      : [{ label: t("encyclopedia.d.splash"), value: t("encyclopedia.d.none"), wide: true, muted: true, field: "melee_weapons_tables.splash_attack_max_attacks" }],
  });
  if (melee.collision) {
    groups.push({
      title: t("encyclopedia.d.sec.collision"),
      cells: [
        { label: t("encyclopedia.d.collisionTargets"), value: fmt(melee.collision.maxTargets), field: "melee_weapons_tables.collision_attack_max_targets" },
        { label: t("encyclopedia.d.collisionCooldown"), value: `${fmt(melee.collision.cooldown)} s`, field: "melee_weapons_tables.collision_attack_max_targets_cooldown" },
      ],
    });
  }
  const bonus: Cell[] = [];
  if (melee.bonusVsInfantry > 0) bonus.push({ label: t("encyclopedia.d.vsInfantry"), value: `+${fmt(melee.bonusVsInfantry)}`, field: "melee_weapons_tables.bonus_v_infantry", icon: "modifier_icon_bonus_vs_infantry" });
  if (melee.bonusVsLarge > 0) bonus.push({ label: t("encyclopedia.d.vsLarge"), value: `+${fmt(melee.bonusVsLarge)}`, field: "melee_weapons_tables.bonus_v_large", icon: "modifier_icon_bonus_vs_large" });
  bonus.push({ label: t("encyclopedia.d.vsBuilding"), value: `×${fmt(melee.buildingDamage, 2)}`, field: "melee_weapons_tables.building_damage_multiplier" });
  groups.push({ title: t("encyclopedia.d.sec.bonus"), cells: bonus });
  if (melee.contactEffect) {
    groups.push({
      title: t("encyclopedia.d.sec.contact"),
      cells: [{ label: t("encyclopedia.d.contactEffect"), value: stripGameMarkup(melee.contactEffect).replace(/\s+/g, " "), wide: true, field: "melee_weapons_tables.contact_phase" }],
    });
  }
  const tags: Tag[] = [];
  if (melee.magical) tags.push({ label: t("encyclopedia.d.magical"), hint: "melee_weapons_tables.is_magical", icon: "modifier_icon_magical" });
  if (melee.ignition > 0) tags.push({ label: t("encyclopedia.d.flaming"), hint: "melee_weapons_tables.ignition_amount", icon: "modifier_icon_flaming" });
  return { groups, tags };
}

function missileTab(unit: EncyclopediaUnit, t: TFunc): { groups: Group[]; tags: Tag[] } {
  const m = unit.missile!;
  const shot = m.shotTypeName ? stripGameMarkup(m.shotTypeName) : enumLabel(t, "encyclopedia.shot", m.shotType);
  const groups: Group[] = [
    {
      title: t("encyclopedia.d.sec.projectile"),
      cells: [
        { label: t("encyclopedia.d.shotType"), value: shot, field: "projectiles_tables.shot_type" },
        { label: t("encyclopedia.d.category"), value: enumLabel(t, "encyclopedia.projectile", m.category), field: "projectiles_tables.category" },
        { label: t("units.stat.range"), value: fmt(m.range), field: "projectiles_tables.effective_range", icon: "icon_stat_range" },
        { label: t("encyclopedia.d.minRange"), value: orDash(m.minRange), field: "projectiles_tables.minimum_range" },
        { label: t("units.stat.reload"), value: `${fmt(m.reloadSeconds, 1)} s`, field: "projectiles_tables.base_reload_time", icon: "icon_stat_reload_time" },
        { label: t("units.stat.ammo"), value: fmt(m.ammo), field: "land_units_tables.primary_ammo", icon: "icon_stat_ammo" },
        { label: t("encyclopedia.d.projectileCount"), value: fmt(m.projectileCount), field: "projectiles_tables.projectile_number" },
        { label: t("encyclopedia.d.shotsPerVolley"), value: fmt(m.shotsPerVolley), field: "projectiles_tables.shots_per_volley" },
        ...(m.burstSize > 1 ? [{ label: t("encyclopedia.d.burst"), value: fmt(m.burstSize), field: "projectiles_tables.burst_size" }] : []),
      ],
    },
    {
      title: t("encyclopedia.d.sec.aim"),
      cells: [
        { label: t("encyclopedia.d.marksmanship"), value: fmt(m.marksmanship, 1), field: "projectiles_tables.marksmanship_bonus" },
        { label: t("encyclopedia.d.spread"), value: fmt(m.spread, 1), field: "projectiles_tables.spread" },
        { label: t("encyclopedia.d.muzzleVelocity"), value: fmt(m.muzzleVelocity), field: "projectiles_tables.muzzle_velocity" },
        { label: t("encyclopedia.d.accuracy"), value: fmt(unit.tactics.accuracy), field: "land_units_tables.accuracy" },
        { label: t("encyclopedia.d.friendlyFire"), value: m.canDamageAllies ? t("encyclopedia.d.yes") : t("encyclopedia.d.no"), field: "projectiles_tables.can_damage_allies" },
        { label: t("encyclopedia.d.antiAir"), value: m.canTargetAirborne ? t("encyclopedia.d.yes") : t("encyclopedia.d.no"), field: "projectiles_tables.can_target_airborne" },
      ],
    },
  ];
  const damage: Cell[] = [
    { label: t("encyclopedia.missile.perShot"), value: fmt(m.damage + m.apDamage), icon: "icon_stat_ranged_damage" },
    { label: t("encyclopedia.d.baseDamage"), value: fmt(m.damage), field: "projectiles_tables.damage", icon: "icon_stat_ranged_damage_base" },
    { label: t("encyclopedia.d.apDamage"), value: fmt(m.apDamage), field: "projectiles_tables.ap_damage", icon: "modifier_icon_armour_piercing_ranged" },
  ];
  if (m.bonusVsInfantry > 0) damage.push({ label: t("encyclopedia.d.vsInfantry"), value: `+${fmt(m.bonusVsInfantry)}`, field: "projectiles_tables.bonus_v_infantry", icon: "modifier_icon_bonus_vs_infantry" });
  if (m.bonusVsLarge > 0) damage.push({ label: t("encyclopedia.d.vsLarge"), value: `+${fmt(m.bonusVsLarge)}`, field: "projectiles_tables.bonus_v_large", icon: "modifier_icon_bonus_vs_large" });
  damage.push({ label: t("encyclopedia.d.vsBuilding"), value: `×${fmt(m.buildingDamage, 2)}`, field: "projectiles_tables.building_damage_multiplier" });
  groups.push({ title: t("encyclopedia.d.sec.damage"), cells: damage });

  const penetrationValue =
    !m.penetration
      ? t("encyclopedia.d.none")
      : m.penetrationMax < 0
        ? t("encyclopedia.missile.penetrationUnlimited")
        : m.penetrationSizeCap
          ? t("encyclopedia.missile.penetrationDetail", { n: m.penetrationMax, size: enumLabel(t, "encyclopedia.size", m.penetrationSizeCap) })
          : t("encyclopedia.missile.penetrationModels", { n: m.penetrationMax });
  groups.push({
    title: t("encyclopedia.missile.penetration"),
    cells: [
      { label: t("encyclopedia.missile.penetration"), value: penetrationValue, field: "projectiles_tables.projectile_penetration" },
      { label: t("encyclopedia.missile.penetrationKey"), value: m.penetration || DASH, field: "projectile_penetration_junctions_tables.key" },
      ...(m.shockwaveRadius > 0
        ? [{ label: t("encyclopedia.missile.shockwave"), value: `${fmt(m.shockwaveRadius, 1)} m`, field: "projectiles_tables.shockwave_radius" }]
        : []),
    ],
  });

  if (m.explosion) {
    groups.push({
      title: t("encyclopedia.d.sec.explosion"),
      cells: [
        { label: t("encyclopedia.d.baseDamage"), value: fmt(m.explosion.damage), field: "projectiles_explosions_tables.detonation_damage", icon: "icon_stat_explosive_armour_piercing_damage" },
        { label: t("encyclopedia.d.apDamage"), value: fmt(m.explosion.apDamage), field: "projectiles_explosions_tables.detonation_damage_ap", icon: "modifier_icon_armour_piercing_ranged" },
        { label: t("encyclopedia.d.explosionRadius"), value: `${fmt(m.explosion.radius, 1)} m`, field: "projectiles_explosions_tables.detonation_radius" },
        { label: t("encyclopedia.d.explosionKind"), value: enumLabel(t, "encyclopedia.explosion", m.explosion.kind), field: "projectiles_explosions_tables.detonation_type" },
      ],
    });
  }
  const tags: Tag[] = [];
  if (m.magical) tags.push({ label: t("encyclopedia.d.magical"), hint: "projectiles_tables.is_magical", icon: "modifier_icon_magical" });
  if (m.ignition > 0) tags.push({ label: t("encyclopedia.d.flaming"), hint: "projectiles_tables.ignition_amount", icon: "modifier_icon_flaming" });
  if (m.canBounce) tags.push({ label: t("encyclopedia.missile.bounce"), hint: "projectiles_tables.can_bounce" });
  return { groups, tags };
}

function campaignTab(unit: EncyclopediaUnit, t: TFunc): { groups: Group[]; tags: Tag[] } {
  const c = unit.campaign;
  const groups: Group[] = [
    {
      title: t("encyclopedia.d.sec.recruit"),
      cells: [
        { label: t("units.cost.recruit"), value: fmt(unit.recruitmentCost), field: "main_units_tables.recruitment_cost", icon: "icon_income" },
        { label: t("units.cost.upkeep"), value: fmt(unit.upkeepCost), field: "main_units_tables.upkeep_cost", icon: "icon_upkeep" },
        { label: t("units.cost.multiplayer"), value: fmt(unit.multiplayerCost), field: "main_units_tables.multiplayer_cost" },
        { label: t("encyclopedia.d.recruitTurns"), value: fmt(c.recruitTurns), field: "main_units_tables.create_time" },
        ...(c.foodCost > 0 ? [{ label: t("encyclopedia.d.food"), value: fmt(c.foodCost), field: "main_units_tables.food_cost" }] : []),
        { label: t("encyclopedia.d.weight"), value: enumLabel(t, "encyclopedia.weightClass", c.weight), field: "main_units_tables.weight" },
      ],
    },
    {
      title: t("encyclopedia.d.sec.caps"),
      cells: [
        { label: t("encyclopedia.d.campaignCap"), value: c.campaignCap < 0 ? t("encyclopedia.d.unlimited") : orDash(c.campaignCap), field: "main_units_tables.campaign_cap" },
        { label: t("encyclopedia.d.multiplayerCap"), value: c.multiplayerCap <= 0 ? t("encyclopedia.d.unlimited") : fmt(c.multiplayerCap), field: "main_units_tables.multiplayer_cap" },
        { label: t("encyclopedia.d.questBattleCap"), value: orDash(c.multiplayerQbCap), field: "main_units_tables.multiplayer_qb_cap" },
      ],
    },
    {
      title: t("encyclopedia.d.sec.power"),
      cells: [
        { label: t("encyclopedia.d.meleePower"), value: fmt(c.meleeCp), field: "main_units_tables.melee_cp" },
        { label: t("encyclopedia.d.missilePower"), value: fmt(c.missileCp), field: "main_units_tables.missile_cp" },
      ],
    },
  ];
  const tags: Tag[] = [];
  if (c.canSiege) tags.push({ label: t("encyclopedia.d.canSiege"), hint: "main_units_tables.can_siege" });
  if (c.monstrous) tags.push({ label: t("encyclopedia.d.monstrous"), hint: "main_units_tables.is_monstrous" });
  if (c.highThreat) tags.push({ label: t("encyclopedia.d.highThreat"), hint: "main_units_tables.is_high_threat" });
  return { groups, tags };
}

function CellView({ cell, showIcon }: { cell: Cell; showIcon: boolean }) {
  return (
    <div className={clsx("wh-enc-cell", cell.wide && "col-span-2")} title={cell.field ? `${cell.label} · ${cell.field}` : cell.label}>
      {showIcon && cell.icon && <SkinIcon name={cell.icon} className="w-5 h-5" />}
      <div className="min-w-0">
        <div className="wh-enc-cell-label truncate">{cell.label}</div>
        <div className={clsx("wh-enc-cell-value", cell.muted && "wh-enc-cell-muted", cell.wide ? "whitespace-normal" : "truncate")}>{cell.value}</div>
      </div>
    </div>
  );
}

/**
 * Data the unit card does not show, grouped in tabs so the vanilla-style card on top stays compact:
 * body (size, mass, movement, stability, recon), melee (splash, collision, on-hit effect), missile
 * (projectile, accuracy, explosion) and campaign (recruitment, caps, combat power).
 */
export default function UnitDetailTabs({ unit }: { unit: EncyclopediaUnit }) {
  const t = useT();
  const [requested, setRequested] = useState<TabKey>("body");

  const tabs: { key: TabKey; label: string }[] = [
    { key: "body", label: t("encyclopedia.d.tab.body") },
    ...(unit.melee ? [{ key: "melee" as const, label: t("encyclopedia.d.tab.melee") }] : []),
    ...(unit.missile ? [{ key: "missile" as const, label: t("encyclopedia.d.tab.missile") }] : []),
    { key: "campaign", label: t("encyclopedia.d.tab.campaign") },
  ];
  // The chosen tab sticks while browsing units; a unit without that tab (e.g. no missile weapon) shows the first one.
  const active = tabs.some((tab) => tab.key === requested) ? requested : "body";

  const { groups, tags } =
    active === "melee" ? meleeTab(unit, t) : active === "missile" ? missileTab(unit, t) : active === "campaign" ? campaignTab(unit, t) : bodyTab(unit, t);

  return (
    <section aria-label={t("encyclopedia.d.title")}>
      <h4 className="wh-enc-section-label">{t("encyclopedia.d.title")}</h4>
      <div className="flex items-center gap-1 mb-4 overflow-x-auto" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            role="tab"
            aria-selected={active === tab.key}
            className={clsx("wh-enc-tab", active === tab.key && "wh-enc-tab-active")}
            onClick={() => setRequested(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {groups
        .filter((group) => group.cells.length > 0)
        .map((group) => {
          // Icons only when the whole group has them, so the cells of one block stay aligned.
          const showIcons = group.cells.every((cell) => cell.icon);
          return (
            <div key={group.title} className="mb-4">
              <h5 className="wh-enc-group">{group.title}</h5>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                {group.cells.map((cell) => (
                  <CellView key={cell.label} cell={cell} showIcon={showIcons} />
                ))}
              </div>
            </div>
          );
        })}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {tags.map((tag) => (
            <span key={tag.label} className="wh-chip inline-flex items-center gap-1" title={tag.hint}>
              {tag.icon && <SkinIcon name={tag.icon} className="w-4 h-4" />}
              {tag.label}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
