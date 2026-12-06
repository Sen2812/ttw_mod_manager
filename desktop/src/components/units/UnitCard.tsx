import { Package } from "lucide-react";
import { useT } from "../../i18n";
import type { UnitInfo } from "../../types";
import { stripGameMarkup } from "../../utils/game-markup";
import GameImage from "./GameImage";

const SKIN = "ui/skins/default";
const STAT_ICON = {
  health: `${SKIN}/icon_stat_health.png`,
  armour: `${SKIN}/icon_stat_armour.png`,
  morale: `${SKIN}/icon_stat_morale.png`,
  speed: `${SKIN}/icon_stat_speed.png`,
  attack: `${SKIN}/icon_stat_attack.png`,
  defence: `${SKIN}/icon_stat_defence.png`,
  charge: `${SKIN}/icon_stat_charge_bonus.png`,
  damage: `${SKIN}/icon_stat_damage.png`,
  block: `${SKIN}/icon_stat_missile_block_chance.png`,
  ammo: `${SKIN}/icon_stat_ammo.png`,
  range: `${SKIN}/icon_stat_range.png`,
  rangedDamage: `${SKIN}/icon_stat_ranged_damage.png`,
  reload: `${SKIN}/icon_stat_reload_time.png`,
  upkeep: `${SKIN}/icon_upkeep.png`,
  cost: `${SKIN}/icon_income.png`,
  resistance: `${SKIN}/icon_resistance.png`,
} as const;

interface StatProps {
  scope: string;
  icon: string;
  label: string;
  value: string | number;
  /** Small second line, e.g. the base / armour-piercing split. */
  hint?: string;
}

function Stat({ scope, icon, label, value, hint }: StatProps) {
  return (
    <div className="wh-stat" title={hint ? `${label}: ${hint}` : label}>
      <GameImage scope={scope} path={icon} className="w-6 h-6 shrink-0 inline-block" />
      <div className="min-w-0 leading-tight">
        <div className="wh-stat-label truncate">{label}</div>
        <div className="wh-stat-value text-sm">
          {value}
          {hint && <span className="wh-stat-label ml-1.5 font-normal">{hint}</span>}
        </div>
      </div>
    </div>
  );
}

export default function UnitCard({ scope, unit }: { scope: string; unit: UnitInfo }) {
  const t = useT();
  const { stats, melee, missile } = unit;
  // An ability with no localised name is shown as its key; keep those out of the main grid.
  const withText = unit.abilities.filter((a) => a.name !== a.key || a.description);
  const withoutText = unit.abilities.filter((a) => a.name === a.key && !a.description);
  const resistances = (
    [
      ["physical", stats.resistances.physical],
      ["missile", stats.resistances.missile],
      ["magic", stats.resistances.magic],
      ["fire", stats.resistances.fire],
      ["all", stats.resistances.all],
    ] as const
  ).filter(([, value]) => value !== 0);

  return (
    <div className="space-y-4">
      <div className="flex gap-4">
        <div className="wh-portrait w-[200px] h-[260px] shrink-0 flex items-center justify-center overflow-hidden rounded-sm">
          <GameImage
            scope={scope}
            path={unit.portrait}
            alt={unit.name}
            className="w-full h-full object-contain"
            fallback={
              <GameImage
                scope={scope}
                path={unit.icon}
                alt={unit.name}
                className="w-24 h-24 object-contain opacity-80"
                fallback={<Package className="w-12 h-12 opacity-30" />}
              />
            }
          />
        </div>

        <div className="flex-1 min-w-0">
          <h3 className="wh-title text-xl leading-tight break-words">{unit.name}</h3>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs" style={{ color: "var(--wh-ink-dim)" }}>
            <span>{unit.casteName}</span>
            {unit.tier > 0 && <span>{t("units.tier", { n: unit.tier })}</span>}
            <span>{t("units.models", { n: unit.modelCount })}</span>
            {unit.mount?.name && <span>{t("encyclopedia.mount", { name: unit.mount.name })}</span>}
          </div>
          <div className="wh-divider my-2" />
          {unit.description && (
            <p className="text-xs leading-relaxed whitespace-pre-line" style={{ color: "var(--wh-ink)" }}>
              {stripGameMarkup(unit.description)}
            </p>
          )}
          <div className="flex flex-wrap gap-2 mt-3">
            <span className="wh-chip">{t(`units.origin.${unit.origin}`)}</span>
            {unit.sourceChain.map((pack) => (
              <span key={pack} className="wh-chip font-mono">{pack}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="wh-divider" />

      <div className="grid grid-cols-3 gap-2">
        <Stat scope={scope} icon={STAT_ICON.health} label={t("units.stat.health")} value={stats.health.toLocaleString()} />
        <Stat scope={scope} icon={STAT_ICON.armour} label={t("units.stat.armour")} value={stats.armour} />
        <Stat scope={scope} icon={STAT_ICON.morale} label={t("units.stat.morale")} value={stats.morale} />
        <Stat scope={scope} icon={STAT_ICON.speed} label={t("units.stat.speed")} value={stats.speed} />
        <Stat scope={scope} icon={STAT_ICON.attack} label={t("units.stat.meleeAttack")} value={stats.meleeAttack} />
        <Stat scope={scope} icon={STAT_ICON.defence} label={t("units.stat.meleeDefence")} value={stats.meleeDefence} />
        <Stat scope={scope} icon={STAT_ICON.charge} label={t("units.stat.charge")} value={stats.chargeBonus} />
        {melee && (
          <Stat
            scope={scope}
            icon={STAT_ICON.damage}
            label={t("units.stat.weapon")}
            value={melee.damage + melee.apDamage}
            hint={t("units.stat.split", { base: melee.damage, ap: melee.apDamage })}
          />
        )}
        {stats.shieldBlockChance > 0 && (
          <Stat scope={scope} icon={STAT_ICON.block} label={t("units.stat.block")} value={`${stats.shieldBlockChance}%`} />
        )}
      </div>

      {missile && (
        <>
          <div className="wh-divider" />
          <div className="grid grid-cols-3 gap-2">
            <Stat
              scope={scope}
              icon={STAT_ICON.rangedDamage}
              label={t("units.stat.missile")}
              value={
                missile.damage +
                missile.apDamage +
                (missile.explosion ? missile.explosion.damage + missile.explosion.apDamage : 0)
              }
              hint={t("units.stat.split", { base: missile.damage, ap: missile.apDamage })}
            />
            <Stat scope={scope} icon={STAT_ICON.range} label={t("units.stat.range")} value={missile.range} />
            <Stat
              scope={scope}
              icon={STAT_ICON.ammo}
              label={t("units.stat.ammo")}
              value={Math.round(missile.ammo / Math.max(1, missile.shotsPerVolley || 1))}
            />
            <Stat scope={scope} icon={STAT_ICON.reload} label={t("units.stat.reload")} value={`${missile.reloadSeconds}s`} />
          </div>
        </>
      )}

      {resistances.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <GameImage scope={scope} path={STAT_ICON.resistance} className="w-5 h-5 inline-block" />
          {resistances.map(([kind, value]) => (
            <span key={kind} className="wh-chip">{t(`units.resist.${kind}`)} {value > 0 ? "+" : ""}{value}%</span>
          ))}
        </div>
      )}

      {unit.attributes.length > 0 && (
        <section>
          <h4 className="wh-title text-xs uppercase mb-1.5">{t("units.attributes")}</h4>
          <div className="flex flex-wrap gap-1.5">
            {unit.attributes.map((attribute) => (
              <span key={attribute.key} className="wh-chip" title={stripGameMarkup(attribute.description)}>
                {attribute.name}
              </span>
            ))}
          </div>
        </section>
      )}

      {withText.length > 0 && (
        <section>
          <h4 className="wh-title text-xs uppercase mb-1.5">{t("units.abilities")}</h4>
          <div className="grid grid-cols-2 gap-2">
            {withText.map((ability) => (
              <div key={ability.key} className="wh-stat items-start" title={stripGameMarkup(ability.description)}>
                {ability.icon && (
                  <GameImage scope={scope} path={ability.icon} className="w-8 h-8 shrink-0 inline-block rounded-sm" />
                )}
                <div className="min-w-0 leading-tight">
                  <div className="text-xs font-semibold truncate">{ability.name}</div>
                  {ability.description && (
                    <div className="wh-stat-label line-clamp-2">{stripGameMarkup(ability.description)}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {withoutText.length > 0 && (
        <details className="text-[11px]" style={{ color: "var(--wh-ink-dim)" }}>
          <summary className="cursor-pointer">{t("units.abilitiesNoText", { n: withoutText.length })}</summary>
          <ul className="mt-1 space-y-0.5 font-mono break-all">
            {withoutText.map((ability) => <li key={ability.key}>{ability.key}</li>)}
          </ul>
        </details>
      )}

      <div className="wh-divider" />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <GameImage scope={scope} path={STAT_ICON.cost} className="w-5 h-5 inline-block" />
          {t("units.cost.recruit")} <b className="wh-stat-value">{unit.recruitmentCost}</b>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <GameImage scope={scope} path={STAT_ICON.upkeep} className="w-5 h-5 inline-block" />
          {t("units.cost.upkeep")} <b className="wh-stat-value">{unit.upkeepCost}</b>
        </span>
        <span>
          {t("units.cost.multiplayer")} <b className="wh-stat-value">{unit.multiplayerCost}</b>
        </span>
        <span className="font-mono opacity-60 truncate" title={unit.key}>{unit.key}</span>
      </div>
    </div>
  );
}
