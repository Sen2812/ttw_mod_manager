import { Fragment, useEffect } from "react";
import clsx from "clsx";
import { CircleCheck, CircleMinus, X } from "lucide-react";
import { cardAmmo, cardMissileStrength } from "@core/units/unit-card-stats";
import { useT, type TFunc } from "../../i18n";
import type { EncyclopediaUnit } from "../../types";
import UnitMonogram from "../units/UnitMonogram";
import GameImage from "../units/GameImage";
import { ENCYCLOPEDIA_SCOPE } from "./skin";

export const COMPARE_MAX = 4;

type Better = "higher" | "lower" | "none";

interface CompareRow {
  label: string;
  better: Better;
  cells: { text: string; score: number | null }[];
}

function dash(): { text: string; score: number | null } {
  return { text: "—", score: null };
}

function numCell(value: number | null | undefined, digits = 0): { text: string; score: number | null } {
  if (value == null || !Number.isFinite(value)) return dash();
  return {
    text: value.toLocaleString(undefined, { maximumFractionDigits: digits }),
    score: value,
  };
}

function buildRows(units: EncyclopediaUnit[], t: TFunc): { title: string; rows: CompareRow[] }[] {
  const campaign: CompareRow[] = [
    {
      label: t("encyclopedia.meta.recruit"),
      better: "lower",
      cells: units.map((u) => numCell(u.recruitmentCost)),
    },
    {
      label: t("encyclopedia.meta.upkeep"),
      better: "lower",
      cells: units.map((u) => numCell(u.upkeepCost)),
    },
    {
      label: t("encyclopedia.modelCount"),
      better: "higher",
      cells: units.map((u) => numCell(u.modelCount)),
    },
    {
      label: t("encyclopedia.healthTotal"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.health)),
    },
  ];

  const base: CompareRow[] = [
    {
      label: t("encyclopedia.healthPerModel"),
      better: "higher",
      cells: units.map((u) => numCell(u.body?.healthPerModel)),
    },
    {
      label: t("units.stat.armour"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.armour)),
    },
    {
      label: t("units.stat.block"),
      better: "higher",
      cells: units.map((u) => (u.stats.shieldBlockChance > 0 ? numCell(u.stats.shieldBlockChance) : dash())),
    },
    {
      label: t("units.stat.morale"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.morale)),
    },
    {
      label: t("encyclopedia.d.walk"),
      better: "higher",
      cells: units.map((u) => numCell(u.body?.walkSpeed, 1)),
    },
    {
      label: t("encyclopedia.d.run"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.runSpeed, 1)),
    },
    {
      label: t("encyclopedia.d.charge"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.chargeSpeed, 1)),
    },
    {
      label: t("units.stat.meleeAttack"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.meleeAttack)),
    },
    {
      label: t("units.stat.meleeDefence"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.meleeDefence)),
    },
    {
      label: t("units.stat.charge"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.chargeBonus)),
    },
  ];

  const melee: CompareRow[] = [
    {
      label: t("encyclopedia.meleeBase"),
      better: "higher",
      cells: units.map((u) => (u.melee ? numCell(u.melee.damage) : dash())),
    },
    {
      label: t("encyclopedia.meleeAp"),
      better: "higher",
      cells: units.map((u) => (u.melee ? numCell(u.melee.apDamage) : dash())),
    },
    {
      label: t("encyclopedia.meleeBonusInfantry"),
      better: "higher",
      cells: units.map((u) => (u.melee && u.melee.bonusVsInfantry > 0 ? numCell(u.melee.bonusVsInfantry) : dash())),
    },
    {
      label: t("encyclopedia.meleeBonusLarge"),
      better: "higher",
      cells: units.map((u) => (u.melee && u.melee.bonusVsLarge > 0 ? numCell(u.melee.bonusVsLarge) : dash())),
    },
    {
      label: t("encyclopedia.meleeAttackSpeed"),
      better: "lower",
      cells: units.map((u) => (u.melee && u.melee.attackInterval > 0 ? numCell(u.melee.attackInterval, 1) : dash())),
    },
  ];

  const missile: CompareRow[] = [
    {
      label: t("units.stat.range"),
      better: "higher",
      cells: units.map((u) => (u.missile ? numCell(u.missile.range) : dash())),
    },
    {
      label: t("units.stat.ammo"),
      better: "higher",
      cells: units.map((u) => (u.missile ? numCell(cardAmmo(u.missile)) : dash())),
    },
    {
      label: t("encyclopedia.missile.baseDamage"),
      better: "higher",
      cells: units.map((u) => (u.missile ? numCell(u.missile.damage) : dash())),
    },
    {
      label: t("encyclopedia.missile.apDamage"),
      better: "higher",
      cells: units.map((u) => (u.missile ? numCell(u.missile.apDamage) : dash())),
    },
    {
      label: t("units.stat.reload"),
      better: "lower",
      cells: units.map((u) => (u.missile && u.missile.reloadSeconds > 0 ? numCell(u.missile.reloadSeconds, 1) : dash())),
    },
    {
      label: t("units.stat.missile"),
      better: "higher",
      cells: units.map((u) => (u.missile ? numCell(cardMissileStrength(u.missile), 1) : dash())),
    },
  ];

  const resist: CompareRow[] = [
    {
      label: t("units.resist.physical"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.resistances.physical)),
    },
    {
      label: t("units.resist.missile"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.resistances.missile)),
    },
    {
      label: t("units.resist.magic"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.resistances.magic)),
    },
    {
      label: t("units.resist.fire"),
      better: "higher",
      cells: units.map((u) => numCell(u.stats.resistances.fire)),
    },
  ];

  return [
    { title: t("encyclopedia.campaign"), rows: campaign },
    { title: t("encyclopedia.stats"), rows: base },
    { title: t("encyclopedia.meleeWeapon"), rows: melee },
    { title: t("encyclopedia.missileWeapon"), rows: missile },
    { title: t("encyclopedia.compare.resistances"), rows: resist },
  ];
}

function rankIndexes(cells: { score: number | null }[], better: Better): { best: Set<number>; worst: Set<number> } {
  const empty = { best: new Set<number>(), worst: new Set<number>() };
  if (better === "none") return empty;
  const scored = cells
    .map((cell, index) => ({ index, score: cell.score }))
    .filter((entry): entry is { index: number; score: number } => entry.score != null);
  if (scored.length < 2) return empty;
  const scores = scored.map((s) => s.score);
  const bestScore = better === "higher" ? Math.max(...scores) : Math.min(...scores);
  const worstScore = better === "higher" ? Math.min(...scores) : Math.max(...scores);
  if (bestScore === worstScore) return empty;
  // Unique best/worst only — ties stay neutral.
  const best = scored.filter((s) => s.score === bestScore);
  const worst = scored.filter((s) => s.score === worstScore);
  return {
    best: best.length === 1 ? new Set([best[0].index]) : new Set(),
    worst: worst.length === 1 ? new Set([worst[0].index]) : new Set(),
  };
}

export default function UnitCompareView({
  units,
  onClose,
  onRemove,
  onClear,
}: {
  units: EncyclopediaUnit[];
  onClose: () => void;
  onRemove: (key: string) => void;
  onClear: () => void;
}) {
  const t = useT();
  const groups = buildRows(units, t);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="wh-enc-compare" role="dialog" aria-modal="true" aria-label={t("encyclopedia.compare.title")}>
      <header className="wh-enc-compare-header">
        <div className="min-w-0">
          <h3 className="wh-title text-lg leading-tight">{t("encyclopedia.compare.title")}</h3>
          <p className="text-[11px] mt-0.5 wh-muted">
            {t("encyclopedia.compare.hint")}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" className="wh-enc-btn" onClick={onClear}>
            {t("encyclopedia.compare.clear")}
          </button>
          <button type="button" className="wh-enc-btn" onClick={onClose} aria-label={t("encyclopedia.compare.close")}>
            <X className="w-3.5 h-3.5" />
            {t("encyclopedia.compare.close")}
          </button>
        </div>
      </header>

      <div className="wh-enc-compare-scroll">
        <table className="wh-enc-compare-table">
          <thead>
            <tr>
              <th className="wh-enc-compare-label-col" scope="col">
                {t("encyclopedia.compare.stat")}
              </th>
              {units.map((unit) => (
                <th key={unit.key} scope="col" className="wh-enc-compare-unit-col">
                  <div className="wh-enc-compare-unit">
                    <GameImage
                      scope={ENCYCLOPEDIA_SCOPE}
                      path={unit.icon || unit.characterArt}
                      alt=""
                      className="wh-enc-compare-art"
                      fallback={<UnitMonogram name={unit.name} />}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="wh-title text-sm leading-snug break-words">{unit.name}</div>
                      {unit.mount?.name ? (
                        <div className="text-[10px] mt-0.5 truncate wh-muted">
                          {unit.mount.name}
                        </div>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="wh-enc-compare-remove"
                      onClick={() => onRemove(unit.key)}
                      title={t("encyclopedia.compare.remove")}
                      aria-label={t("encyclopedia.compare.remove")}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.title}>
                <tr className="wh-enc-compare-section">
                  <th colSpan={units.length + 1} scope="colgroup">
                    {group.title}
                  </th>
                </tr>
                {group.rows.map((row) => {
                  const { best, worst } = rankIndexes(row.cells, row.better);
                  return (
                    <tr key={`${group.title}:${row.label}`}>
                      <th scope="row" className="wh-enc-compare-label-col">
                        {row.label}
                      </th>
                      {row.cells.map((cell, index) => (
                        <td
                          key={`${row.label}:${index}`}
                          className={clsx(
                            "wh-enc-compare-value",
                            best.has(index) && "wh-enc-compare-best",
                            worst.has(index) && "wh-enc-compare-worst",
                          )}
                        >
                          {best.has(index) && (
                            <CircleCheck className="inline-block mr-1.5 w-3.5 h-3.5" role="img" aria-label={t("encyclopedia.compare.best")} />
                          )}
                          {worst.has(index) && (
                            <CircleMinus className="inline-block mr-1.5 w-3.5 h-3.5" role="img" aria-label={t("encyclopedia.compare.worst")} />
                          )}
                          {cell.text}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
