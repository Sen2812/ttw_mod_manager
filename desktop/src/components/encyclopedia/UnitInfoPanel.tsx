import { Package } from "lucide-react";
import { useT } from "../../i18n";
import type { EncyclopediaSkinArt, EncyclopediaStatScale, EncyclopediaUnit } from "../../types";
import { stripGameMarkup } from "../../utils/game-markup";
import GameImage from "../units/GameImage";
import SkinIcon from "./SkinIcon";
import UnitDetailTabs from "./UnitDetailTabs";
import { ENCYCLOPEDIA_SCOPE, useSkinUrl } from "./skin";

/** Values the stat bars are scaled against (a high percentile over every unit). */
export type StatScale = EncyclopediaStatScale;

const RESISTANCE_ICON = {
  physical: "resistance_physical",
  missile: "resistance_missile",
  magic: "resistance_magic",
  fire: "resistance_fire",
  all: "icon_resistance",
} as const satisfies Record<string, EncyclopediaSkinArt>;

function StatRow({ icon, label, value, max, hint }: { icon: EncyclopediaSkinArt; label: string; value: number; max: number; hint?: string }) {
  const percent = max > 0 ? Math.max(2, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="grid grid-cols-[22px_1fr_auto] items-center gap-x-2 gap-y-0.5" title={hint ? `${label}: ${hint}` : label}>
      <SkinIcon name={icon} />
      <span className="text-xs truncate" style={{ color: "var(--wh-ink-dim)" }}>{label}</span>
      <span className="wh-stat-value text-sm text-right">{value.toLocaleString()}</span>
      <span />
      <div className="wh-enc-bar col-span-2"><i style={{ width: `${percent}%` }} /></div>
    </div>
  );
}

function Divider() {
  const url = useSkinUrl("separator_skull2");
  if (!url) return <div className="wh-divider my-3" />;
  return <div className="my-3 h-[14px] bg-center bg-no-repeat" style={{ backgroundImage: `url(${url})`, backgroundSize: "100% 14px" }} />;
}

export default function UnitInfoPanel({ unit, scale }: { unit: EncyclopediaUnit; scale: StatScale }) {
  const t = useT();
  const { stats, melee, missile } = unit;
  const abilities = unit.abilities.filter((a) => a.name !== a.key || a.description);
  const resistances = (
    [
      ["physical", stats.resistances.physical],
      ["missile", stats.resistances.missile],
      ["magic", stats.resistances.magic],
      ["fire", stats.resistances.fire],
      ["all", stats.resistances.all],
    ] as const
  ).filter(([, value]) => value !== 0);
  const missileStrength = missile ? (missile.damage + missile.apDamage) * Math.max(1, missile.projectileCount) : 0;

  return (
    <div className="p-4 text-[13px]">
      <div className="flex gap-3">
        <div className="wh-portrait w-[120px] h-[260px] shrink-0 overflow-hidden flex items-center justify-center">
          <GameImage
            scope={ENCYCLOPEDIA_SCOPE}
            path={unit.portrait}
            alt={unit.name}
            className="w-full h-full object-cover"
            fallback={
              <GameImage
                scope={ENCYCLOPEDIA_SCOPE}
                path={unit.icon}
                alt={unit.name}
                className="w-[60px] h-[130px] object-contain"
                fallback={<Package className="w-10 h-10 opacity-30" />}
              />
            }
          />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start gap-1.5">
            {unit.tierIcon && (
              <GameImage scope={ENCYCLOPEDIA_SCOPE} path={unit.tierIcon} className="w-6 h-6 shrink-0 mt-0.5" alt={t("units.tier", { n: unit.tier })} />
            )}
            <h3 className="wh-title text-lg leading-snug break-words">{unit.name}</h3>
          </div>
          <div className="flex items-center gap-1.5 text-xs" style={{ color: "var(--wh-ink)" }}>
            {unit.categoryIcon && <GameImage scope={ENCYCLOPEDIA_SCOPE} path={unit.categoryIcon} className="w-[22px] h-[22px] shrink-0" />}
            <span className="truncate">{unit.categoryName}</span>
          </div>
          <div className="space-y-1 text-xs" style={{ color: "var(--wh-ink-dim)" }}>
            <div className="flex items-center gap-1.5">
              <SkinIcon name="icon_entity_small" />
              {t("units.models", { n: unit.modelCount })}
            </div>
            <div className="flex items-center gap-1.5">
              <SkinIcon name="icon_income" />
              {t("units.cost.recruit")} <b className="wh-stat-value">{unit.recruitmentCost}</b>
            </div>
            <div className="flex items-center gap-1.5">
              <SkinIcon name="icon_upkeep" />
              {t("units.cost.upkeep")} <b className="wh-stat-value">{unit.upkeepCost}</b>
            </div>
          </div>
          <span className="wh-chip inline-block" title={t(`encyclopedia.originHint.${unit.origin}`)}>
            {t(`encyclopedia.origin.${unit.origin}`)}
          </span>
        </div>
      </div>

      {unit.description && (
        <p className="mt-3 text-xs leading-relaxed whitespace-pre-line" style={{ color: "var(--wh-ink)" }}>
          {stripGameMarkup(unit.description)}
        </p>
      )}

      <Divider />

      <div className="flex items-center gap-2 mb-2">
        <SkinIcon name="icon_stat_health_noframe" className="w-6 h-6" />
        <span className="text-xs" style={{ color: "var(--wh-ink-dim)" }}>{t("units.stat.health")}</span>
        <b className="wh-stat-value text-base ml-auto">{stats.health.toLocaleString()}</b>
      </div>
      <div className="wh-enc-bar mb-3"><i style={{ width: `${Math.max(2, Math.min(100, (stats.health / scale.health) * 100))}%` }} /></div>

      <div className="space-y-2">
        <StatRow icon="icon_stat_armour" label={t("units.stat.armour")} value={stats.armour} max={scale.armour} />
        <StatRow icon="icon_stat_morale" label={t("units.stat.morale")} value={stats.morale} max={scale.morale} />
        <StatRow icon="icon_stat_speed" label={t("units.stat.speed")} value={stats.speed} max={scale.speed} />
        <StatRow icon="icon_stat_attack" label={t("units.stat.meleeAttack")} value={stats.meleeAttack} max={scale.meleeAttack} />
        <StatRow icon="icon_stat_defence" label={t("units.stat.meleeDefence")} value={stats.meleeDefence} max={scale.meleeDefence} />
        {melee && (
          <StatRow
            icon="icon_stat_damage"
            label={t("units.stat.weapon")}
            value={melee.damage + melee.apDamage}
            max={scale.weapon}
            hint={t("units.stat.split", { base: melee.damage, ap: melee.apDamage })}
          />
        )}
        <StatRow icon="icon_stat_charge_bonus" label={t("units.stat.charge")} value={stats.chargeBonus} max={scale.charge} />
        {missile && (
          <>
            <StatRow icon="icon_stat_ammo" label={t("units.stat.ammo")} value={missile.ammo} max={scale.ammo} />
            <StatRow icon="icon_stat_range" label={t("units.stat.range")} value={missile.range} max={scale.range} />
            <StatRow
              icon="icon_stat_ranged_damage"
              label={t("units.stat.missile")}
              value={missileStrength}
              max={scale.missile}
              hint={t("units.stat.split", { base: missile.damage, ap: missile.apDamage })}
            />
          </>
        )}
      </div>

      {(melee || missile || stats.shieldBlockChance > 0) && (
        <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]" style={{ color: "var(--wh-ink-dim)" }}>
          {melee && <span className="wh-chip">{t("encyclopedia.meleeSplit", { base: melee.damage, ap: melee.apDamage })}</span>}
          {melee && melee.bonusVsInfantry > 0 && <span className="wh-chip">{t("encyclopedia.bonusVsInfantry", { n: melee.bonusVsInfantry })}</span>}
          {melee && melee.bonusVsLarge > 0 && <span className="wh-chip">{t("encyclopedia.bonusVsLarge", { n: melee.bonusVsLarge })}</span>}
          {missile && <span className="wh-chip">{t("encyclopedia.missileSplit", { base: missile.damage, ap: missile.apDamage })}</span>}
          {missile && <span className="wh-chip">{t("units.stat.reload")} {missile.reloadSeconds}s</span>}
          {stats.shieldBlockChance > 0 && <span className="wh-chip">{t("units.stat.block")} {stats.shieldBlockChance}%</span>}
        </div>
      )}

      {resistances.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
          {resistances.map(([kind, value]) => (
            <span key={kind} className="wh-chip inline-flex items-center gap-1">
              <SkinIcon name={RESISTANCE_ICON[kind]} className="w-4 h-4" />
              {t(`units.resist.${kind}`)} {value > 0 ? "+" : ""}{value}%
            </span>
          ))}
        </div>
      )}

      <Divider />
      <UnitDetailTabs unit={unit} />

      {(unit.attributes.length > 0 || abilities.length > 0) && <Divider />}

      {unit.attributes.length > 0 && (
        <section className="mb-3">
          <h4 className="wh-title text-xs mb-1.5">{t("units.attributes")}</h4>
          <div className="flex flex-wrap gap-1.5">
            {unit.attributes.map((attribute) => (
              <span key={attribute.key} className="wh-chip" title={stripGameMarkup(attribute.description)}>{attribute.name}</span>
            ))}
          </div>
        </section>
      )}

      {abilities.length > 0 && (
        <section>
          <h4 className="wh-title text-xs mb-1.5">{t("units.abilities")}</h4>
          <div className="space-y-1.5">
            {abilities.map((ability) => (
              <div key={ability.key} className="wh-stat items-start" title={stripGameMarkup(ability.description)}>
                {ability.icon && <GameImage scope={ENCYCLOPEDIA_SCOPE} path={ability.icon} className="w-8 h-8 shrink-0 rounded-sm" />}
                <div className="min-w-0 leading-tight">
                  <div className="text-xs font-semibold">{ability.name}</div>
                  {ability.description && <div className="wh-stat-label line-clamp-2">{stripGameMarkup(ability.description)}</div>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <Divider />
      <details className="text-[11px]" style={{ color: "var(--wh-ink-dim)" }}>
        <summary className="cursor-pointer">{t("encyclopedia.source")}</summary>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {unit.sourceChain.map((pack, index) => (
            <span key={pack} className="wh-chip font-mono">{index > 0 ? "→ " : ""}{pack}</span>
          ))}
        </div>
        <div className="mt-1.5 font-mono break-all opacity-70">{unit.key}</div>
      </details>
    </div>
  );
}
