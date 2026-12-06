/**
 * Pure unit-card formulas shared by the worker and the renderer.
 * Keep this file free of Node/`fs` imports so Vite can bundle it into the UI.
 */

export interface MissileCardInput {
  damage: number;
  apDamage: number;
  reloadSeconds: number;
  projectileCount: number;
  shotsPerVolley: number;
  burstSize: number;
  ammo: number;
  explosion: { damage: number; apDamage: number } | null;
}

/**
 * In-game unit-card missile strength: damage one model deals over 10 seconds.
 * `(base + AP + explosion) × projectiles × volley × burst × 10 ÷ reload`.
 */
export function cardMissileStrength(missile: MissileCardInput): number {
  const perShot =
    missile.damage +
    missile.apDamage +
    (missile.explosion ? missile.explosion.damage + missile.explosion.apDamage : 0);
  const pellets =
    Math.max(1, missile.projectileCount || 1) *
    Math.max(1, missile.shotsPerVolley || 1) *
    Math.max(1, missile.burstSize || 1);
  if (missile.reloadSeconds <= 0) return Math.round(perShot * pellets);
  return Math.round((perShot * pellets * 10) / missile.reloadSeconds);
}

/** Card ammunition counts volleys (`primary_ammo ÷ shots_per_volley`). */
export function cardAmmo(missile: Pick<MissileCardInput, "ammo" | "shotsPerVolley">): number {
  return Math.round(missile.ammo / Math.max(1, missile.shotsPerVolley || 1));
}
