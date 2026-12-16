import type { ReactNode } from "react";
import { cardAmmo } from "@core/units/unit-card-stats";
import { useT, type TFunc } from "../../i18n";
import type {
  EncyclopediaSkinArt,
  EncyclopediaStatScale,
  EncyclopediaStatTipId,
  EncyclopediaStatTooltips,
  EncyclopediaUnit,
} from "../../types";
import { stripGameMarkup } from "../../utils/game-markup";
import GameImage from "../units/GameImage";
import SkinIcon from "./SkinIcon";
import UnitPortrait from "./UnitPortrait";
import WhTooltip from "./WhTooltip";
import { COMPARE_MAX } from "./UnitCompareView";
import { useImageScope, useSkinPath } from "./skin";

/** Absolute ceilings the progress bars are scaled against. */
export type StatScale = EncyclopediaStatScale;

/**
 * Vanilla `unit_information` panel (see `ui/common ui/unit_information.twui.xml`):
 * name → category → health → models/cost → stats → passive/ability icons.
 * Attribute passives sit with abilities as framed icons (not green bullet text).
 */

function enumLabel(t: TFunc, prefix: string, key: string): string {
  if (!key) return "—";
  const id = `${prefix}.${key}`;
  const text = t(id);
  return text === id ? key : text;
}

/** Icon + label + plain value (no relative bar). */
function MetaRow({
  icon,
  label,
  value,
  hint,
}: {
  icon: EncyclopediaSkinArt;
  label: string;
  value: string;
  hint?: string;
}) {
  const row = (
    <div className="wh-enc-meta-item">
      <SkinIcon name={icon} className="w-5 h-5 shrink-0" />
      <span className="wh-enc-stat-label truncate">{label}</span>
      <span className="wh-stat-value wh-enc-stat-num shrink-0">{value}</span>
    </div>
  );
  if (!hint) return row;
  return (
    <WhTooltip title={label} body={hint}>
      {row}
    </WhTooltip>
  );
}

function StatRow({
  icon,
  label,
  value,
  max,
  hint,
  suffix,
  digits,
  invertBar,
  text,
}: {
  icon: EncyclopediaSkinArt;
  label: string;
  value?: number;
  max?: number;
  hint?: string;
  suffix?: ReactNode;
  /** Decimal places for the shown number (default: integer via toLocaleString). */
  digits?: number;
  /** When true, shorter values fill more of the bar (e.g. attack interval). */
  invertBar?: boolean;
  /** Plain text value (no progress bar), e.g. entity size. */
  text?: string;
}) {
  const hasBar = text == null && max != null && value != null;
  const ratio = hasBar && max > 0 ? (invertBar ? max / Math.max(value!, 0.01) : value! / max) : 0;
  const percent = Math.max(2, Math.min(100, ratio * 100));
  const shown =
    text ??
    (value != null
      ? digits != null
        ? value.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: digits })
        : value.toLocaleString()
      : "—");
  const row = (
    <div className="wh-enc-stat-row">
      <SkinIcon name={icon} className="w-5 h-5 shrink-0" />
      <span className="wh-enc-stat-label truncate">{label}</span>
      <span className="wh-stat-value wh-enc-stat-num shrink-0">
        {shown}
        {suffix}
      </span>
      {hasBar ? <div className="wh-enc-bar wh-enc-stat-bar"><i style={{ width: `${percent}%` }} /></div> : null}
    </div>
  );
  if (!hint) return row;
  return (
    <WhTooltip title={label} body={hint}>
      {row}
    </WhTooltip>
  );
}

interface SkillIcon {
  key: string;
  name: string;
  description: string;
  icon: string;
}

export default function UnitInfoPanel({
  unit,
  scale,
  tooltips = {},
  comparing = false,
  compareFull = false,
  onToggleCompare,
  showModdedMark = false,
}: {
  unit: EncyclopediaUnit;
  scale: StatScale;
  tooltips?: EncyclopediaStatTooltips;
  comparing?: boolean;
  compareFull?: boolean;
  onToggleCompare?: () => void;
  /** Encyclopedia only: mark units touched by an enabled mod. Never labels vanilla. */
  showModdedMark?: boolean;
}) {
  const t = useT();
  const scope = useImageScope();
  const { stats, melee, missile } = unit;
  const description = unit.description ? stripGameMarkup(unit.description) : "";
  const mountName = unit.mount?.name ?? "";
  const modded = showModdedMark && unit.origin !== "vanilla";
  // Path into the ui packs (not a blob URL) — GameImage resolves it in the active scope.
  const abilityFrame = useSkinPath("ability_icon_frame_small");
  const tip = (id: EncyclopediaStatTipId, fallback?: string) => {
    const raw = tooltips[id];
    if (raw) return stripGameMarkup(raw);
    return fallback;
  };

  const ammo = missile ? cardAmmo(missile) : 0;

  // Passives (attributes) first, then active/special abilities — same icon strip as the game card.
  const skills: SkillIcon[] = [];
  const seen = new Set<string>();
  for (const attribute of unit.attributes) {
    if (seen.has(attribute.key)) continue;
    seen.add(attribute.key);
    skills.push({
      key: attribute.key,
      name: attribute.name,
      description: attribute.description,
      icon: attribute.icon,
    });
  }
  for (const ability of unit.abilities) {
    if (seen.has(ability.key)) continue;
    if (ability.name === ability.key && !ability.description && !ability.icon) continue;
    seen.add(ability.key);
    skills.push({
      key: ability.key,
      name: ability.name,
      description: ability.description,
      icon: ability.icon,
    });
  }

  return (
    <div className="wh-enc-panel">
      <header className="wh-enc-info-header">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1 text-center">
            <h3 className="wh-title text-[18px] leading-snug break-words">{unit.name}</h3>
            <div className="mt-1.5 flex items-center justify-center gap-1.5 text-[12px]">
              {unit.categoryIcon && <GameImage scope={scope} path={unit.categoryIcon} className="w-5 h-5 shrink-0" />}
              <span className="truncate tracking-wide">{unit.categoryName}</span>
            </div>
            {mountName && (
              <WhTooltip body={unit.mount?.key || undefined}>
                <div className="mt-1 text-[11px] wh-muted">
                  {t("encyclopedia.mount", { name: mountName })}
                </div>
              </WhTooltip>
            )}
          </div>
          {unit.tierIcon && (
            <GameImage
              scope={scope}
              path={unit.tierIcon}
              className="w-7 h-7 shrink-0 mt-0.5"
              alt={t("units.tier", { n: unit.tier })}
            />
          )}
        </div>
        {onToggleCompare && (
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              className="wh-enc-btn"
              onClick={onToggleCompare}
              disabled={!comparing && compareFull}
              title={
                comparing
                  ? t("encyclopedia.compare.remove")
                  : compareFull
                    ? t("encyclopedia.compare.full", { n: COMPARE_MAX })
                    : t("encyclopedia.compare.add")
              }
            >
              {comparing ? t("encyclopedia.compare.remove") : t("encyclopedia.compare.add")}
            </button>
          </div>
        )}
      </header>

      <UnitPortrait
        scope={scope}
        icon={unit.icon}
        portrait={unit.portrait}
        characterArt={unit.characterArt}
        categoryIcon={unit.categoryIcon}
        tierIcon={unit.tierIcon}
        alt={unit.name}
      />

      {description && <p className="wh-enc-desc">{description}</p>}

      <div className="wh-enc-info-rule" aria-hidden />

      <section className="wh-enc-panel-stats">
        <h4 className="wh-enc-section-label">{t("encyclopedia.campaign")}</h4>
        <div className="wh-enc-meta-list">
          <MetaRow
            icon="icon_income"
            label={t("encyclopedia.meta.recruit")}
            value={unit.recruitmentCost.toLocaleString()}
            hint={tip("recruit", t("encyclopedia.meta.recruitHint"))}
          />
          <MetaRow
            icon="icon_upkeep"
            label={t("encyclopedia.meta.upkeep")}
            value={unit.upkeepCost.toLocaleString()}
            hint={tip("upkeep", t("encyclopedia.meta.upkeepHint"))}
          />
          {unit.modelCount > 1 && (
            <MetaRow
              icon="icon_entity_small"
              label={t("encyclopedia.modelCount")}
              value={unit.modelCount.toLocaleString()}
              hint={t("encyclopedia.tip.modelCount")}
            />
          )}
          <MetaRow
            icon="icon_stat_health_noframe"
            label={unit.modelCount > 1 ? t("encyclopedia.healthTotal") : t("encyclopedia.health")}
            value={stats.health.toLocaleString()}
            hint={unit.modelCount > 1 ? t("encyclopedia.tip.healthTotal") : t("encyclopedia.tip.health")}
          />
        </div>

        <h4 className="wh-enc-section-label mt-1">{t("encyclopedia.stats")}</h4>

        <div className="wh-enc-stat-list">
          {unit.modelCount > 1 && (unit.body?.healthPerModel ?? 0) > 0 && (
            <StatRow
              icon="icon_stat_health_noframe"
              label={t("encyclopedia.healthPerModel")}
              value={unit.body!.healthPerModel}
              max={scale.healthPerModel}
              hint={t("encyclopedia.tip.healthPerModel")}
            />
          )}
          {unit.body?.size && (
            <StatRow
              icon="icon_entity_small"
              label={t("encyclopedia.meta.entitySize")}
              text={enumLabel(t, "encyclopedia.size", unit.body.size)}
              hint={tip("entitySize", t("encyclopedia.meta.entitySizeHint"))}
            />
          )}
          <StatRow
            icon="icon_stat_armour"
            label={t("units.stat.armour")}
            value={stats.armour}
            max={scale.armour}
            hint={tip("armour")}
          />
          {stats.shieldBlockChance > 0 && (
            <StatRow
              icon="icon_stat_missile_block_chance"
              label={t("units.stat.block")}
              value={stats.shieldBlockChance}
              max={100}
              suffix={<span className="ml-0.5 text-[11px] opacity-80">%</span>}
              hint={tip("block")}
            />
          )}
          <StatRow icon="icon_stat_morale" label={t("units.stat.morale")} value={stats.morale} max={scale.morale} hint={tip("morale")} />
          {(unit.body?.walkSpeed ?? 0) > 0 && (
            <StatRow
              icon="icon_stat_speed"
              label={t("encyclopedia.d.walk")}
              value={unit.body!.walkSpeed}
              max={scale.movement}
              hint={tip("walk", t("encyclopedia.tip.walk"))}
            />
          )}
          {stats.runSpeed > 0 && (
            <StatRow
              icon="icon_stat_speed"
              label={stats.flying ? t("encyclopedia.d.fly") : t("encyclopedia.d.run")}
              value={stats.runSpeed}
              max={scale.movement}
              hint={tip("run", stats.flying ? t("encyclopedia.tip.fly") : t("encyclopedia.tip.run"))}
            />
          )}
          {stats.chargeSpeed > 0 && (
            <StatRow
              icon="icon_stat_charge_bonus"
              label={t("encyclopedia.d.charge")}
              value={stats.chargeSpeed}
              max={scale.movement}
              hint={tip("chargeSpeed", t("encyclopedia.d.chargeSpeedHint"))}
            />
          )}
          <StatRow
            icon="icon_stat_attack"
            label={t("units.stat.meleeAttack")}
            value={stats.meleeAttack}
            max={scale.meleeAttack}
            hint={tip("meleeAttack")}
          />
          <StatRow
            icon="icon_stat_defence"
            label={t("units.stat.meleeDefence")}
            value={stats.meleeDefence}
            max={scale.meleeDefence}
            hint={tip("meleeDefence")}
          />
          <StatRow
            icon="icon_stat_charge_bonus"
            label={t("units.stat.charge")}
            value={stats.chargeBonus}
            max={scale.charge}
            hint={tip("charge")}
          />
        </div>
      </section>

      {melee && (
        <section className="mt-4">
          <h4 className="wh-enc-section-label">{t("encyclopedia.meleeWeapon")}</h4>
          <div className="wh-enc-meta-list">
            <MetaRow
              icon="icon_stat_damage_base"
              label={t("encyclopedia.meleeBase")}
              value={melee.damage.toLocaleString()}
              hint={tip("meleeBase")}
            />
            <MetaRow
              icon="modifier_icon_armour_piercing"
              label={t("encyclopedia.meleeAp")}
              value={melee.apDamage.toLocaleString()}
              hint={tip("meleeAp")}
            />
            {melee.bonusVsInfantry > 0 && (
              <MetaRow
                icon="modifier_icon_bonus_vs_infantry"
                label={t("encyclopedia.meleeBonusInfantry")}
                value={`+${melee.bonusVsInfantry.toLocaleString()}`}
                hint={tip("bonusInfantry")}
              />
            )}
            {melee.bonusVsLarge > 0 && (
              <MetaRow
                icon="modifier_icon_bonus_vs_large"
                label={t("encyclopedia.meleeBonusLarge")}
                value={`+${melee.bonusVsLarge.toLocaleString()}`}
                hint={tip("bonusLarge")}
              />
            )}
            {melee.attackInterval > 0 && (
              <MetaRow
                icon="icon_stat_reload_time"
                label={t("encyclopedia.meleeAttackSpeed")}
                value={`${melee.attackInterval.toLocaleString(undefined, { maximumFractionDigits: 1 })} s`}
                hint={tip("attackInterval", t("encyclopedia.meleeAttackSpeedHint"))}
              />
            )}
            {melee.splash && (
              <>
                <MetaRow
                  icon="icon_entity_small"
                  label={t("encyclopedia.d.splashSize")}
                  value={`≤ ${enumLabel(t, "encyclopedia.size", melee.splash.targetSize)}`}
                  hint={t("encyclopedia.tip.splashSize")}
                />
                <MetaRow
                  icon="icon_stat_damage"
                  label={t("encyclopedia.d.splashTargets")}
                  value={melee.splash.maxTargets.toLocaleString()}
                  hint={t("encyclopedia.tip.splashTargets")}
                />
                <MetaRow
                  icon="icon_stat_damage"
                  label={t("encyclopedia.d.splashPower")}
                  value={`×${melee.splash.powerMultiplier.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
                  hint={t("encyclopedia.tip.splashPower")}
                />
              </>
            )}
          </div>
        </section>
      )}

      {missile && (
        <section className="mt-4">
          <h4 className="wh-enc-section-label">{t("encyclopedia.missileWeapon")}</h4>
          <div className="wh-enc-meta-list">
            <MetaRow
              icon="icon_stat_range"
              label={t("units.stat.range")}
              value={missile.range.toLocaleString()}
              hint={tip("range")}
            />
            {missile.minRange > 0 && (
              <MetaRow
                icon="icon_stat_range"
                label={t("encyclopedia.missile.minRange")}
                value={missile.minRange.toLocaleString()}
                hint={tip("minRange", t("encyclopedia.tip.minRange"))}
              />
            )}
            {missile.reloadSeconds > 0 && (
              <MetaRow
                icon="icon_stat_reload_time"
                label={t("units.stat.reload")}
                value={`${missile.reloadSeconds.toLocaleString(undefined, { maximumFractionDigits: 1 })} s`}
                hint={tip("reload", t("encyclopedia.tip.reload"))}
              />
            )}
            <MetaRow
              icon="icon_stat_ammo"
              label={t("units.stat.ammo")}
              value={ammo.toLocaleString()}
              hint={tip("ammo")}
            />
            <MetaRow
              icon="icon_stat_ranged_damage_base"
              label={t("encyclopedia.missile.baseDamage")}
              value={missile.damage.toLocaleString()}
              hint={tip("missileBase", t("encyclopedia.tip.missileBase"))}
            />
            <MetaRow
              icon="modifier_icon_armour_piercing_ranged"
              label={t("encyclopedia.missile.apDamage")}
              value={missile.apDamage.toLocaleString()}
              hint={tip("missileAp", t("encyclopedia.tip.missileAp"))}
            />
            {missile.explosion && (
              <>
                <MetaRow
                  icon="icon_stat_explosive_armour_piercing_damage"
                  label={t("encyclopedia.missile.explosionBase")}
                  value={missile.explosion.damage.toLocaleString()}
                  hint={tip("explosionBase", t("encyclopedia.tip.explosionBase"))}
                />
                <MetaRow
                  icon="icon_stat_explosive_armour_piercing_damage"
                  label={t("encyclopedia.missile.explosionAp")}
                  value={missile.explosion.apDamage.toLocaleString()}
                  hint={tip("explosionAp", t("encyclopedia.tip.explosionAp"))}
                />
                <MetaRow
                  icon="icon_stat_explosive_armour_piercing_damage"
                  label={t("encyclopedia.missile.explosionRadius")}
                  value={`${missile.explosion.radius.toLocaleString(undefined, { maximumFractionDigits: 1 })} m`}
                  hint={tip("explosionRadius", t("encyclopedia.tip.explosionRadius"))}
                />
              </>
            )}
            {missile.projectileCount > 0 && (
              <MetaRow
                icon="icon_stat_ammo"
                label={t("encyclopedia.d.projectileCount")}
                value={missile.projectileCount.toLocaleString()}
                hint={tip("projectileCount", t("encyclopedia.tip.projectileCount"))}
              />
            )}
            {missile.shotsPerVolley > 0 && (
              <MetaRow
                icon="icon_stat_ammo"
                label={t("encyclopedia.missile.shotsPerVolley")}
                value={missile.shotsPerVolley.toLocaleString()}
                hint={tip("shotsPerVolley", t("encyclopedia.tip.shotsPerVolley"))}
              />
            )}
            {missile.burstSize > 1 && (
              <MetaRow
                icon="icon_stat_ammo"
                label={t("encyclopedia.missile.burst")}
                value={missile.burstSize.toLocaleString()}
                hint={tip("burst", t("encyclopedia.tip.burst"))}
              />
            )}
            {missile.bonusVsInfantry > 0 && (
              <MetaRow
                icon="modifier_icon_bonus_vs_infantry"
                label={t("encyclopedia.d.vsInfantry")}
                value={`+${missile.bonusVsInfantry.toLocaleString()}`}
                hint={tip("bonusInfantry")}
              />
            )}
            {missile.bonusVsLarge > 0 && (
              <MetaRow
                icon="modifier_icon_bonus_vs_large"
                label={t("encyclopedia.d.vsLarge")}
                value={`+${missile.bonusVsLarge.toLocaleString()}`}
                hint={tip("bonusLarge")}
              />
            )}
            {missile.shockwaveRadius > 0 && (
              <MetaRow
                icon="icon_stat_explosive_armour_piercing_damage"
                label={t("encyclopedia.missile.shockwave")}
                value={`${missile.shockwaveRadius.toLocaleString(undefined, { maximumFractionDigits: 1 })} m`}
                hint={tip("shockwave", t("encyclopedia.tip.shockwave"))}
              />
            )}
            {missile.penetration && (
              <>
                <MetaRow
                  icon="icon_stat_ranged_damage"
                  label={t("encyclopedia.missile.penetrationMax")}
                  value={
                    missile.penetrationMax < 0
                      ? t("encyclopedia.missile.penetrationUnlimited")
                      : missile.penetrationMax.toLocaleString()
                  }
                  hint={tip("penetration", tip("penetrationMax", t("encyclopedia.tip.penetrationMax")))}
                />
                {missile.penetrationSizeCap && (
                  <MetaRow
                    icon="icon_entity_small"
                    label={t("encyclopedia.missile.penetrationSize")}
                    value={enumLabel(t, "encyclopedia.size", missile.penetrationSizeCap)}
                    hint={tip("penetrationSize", t("encyclopedia.tip.penetrationSize"))}
                  />
                )}
              </>
            )}
          </div>
        </section>
      )}

      {skills.length > 0 && (
        <section className="mt-4">
          <h4 className="wh-enc-section-label">{t("units.abilities")}</h4>
          <div className="wh-enc-ability-icons">
            {skills.map((skill) => (
              <WhTooltip
                key={skill.key}
                title={skill.name}
                body={stripGameMarkup(skill.description)}
              >
                <div className="wh-enc-ability-icon">
                  {skill.icon ? (
                    <GameImage scope={scope} path={skill.icon} className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-[10px] opacity-50 px-0.5 text-center leading-tight">{skill.name.slice(0, 4)}</span>
                  )}
                  {abilityFrame && (
                    <GameImage scope={scope} path={abilityFrame} className="wh-enc-ability-frame" />
                  )}
                </div>
              </WhTooltip>
            ))}
          </div>
        </section>
      )}

      {modded && (
        <div className="mt-4 flex items-center justify-between gap-2">
          <WhTooltip body={t("encyclopedia.moddedHint")}>
            <span className="wh-chip">{t("encyclopedia.modded")}</span>
          </WhTooltip>
        </div>
      )}
    </div>
  );
}
