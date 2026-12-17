import { SPRINT_MULTIPLIER } from './constants';
import type { BreedStats } from './breeds';

/** Formulas from DESIGN.md section 5.3. Server and client must both use these. */
export const runSpeed = (spd: number) => 5 + 0.5 * spd;
export const sprintSpeed = (spd: number) => runSpeed(spd) * SPRINT_MULTIPLIER;
export const staminaPool = (sta: number) => 60 + 12 * sta;
export const maxHp = (hp: number) => 50 + 25 * hp;
export const biteDamage = (bite: number) => 6 + 3 * bite;
export const noseRadius = (nose: number) => 10 + 8 * nose;
export const detectionMultiplier = (stl: number) => 1.4 - 0.08 * stl;

export function deriveStats(s: BreedStats) {
  return {
    runSpeed: runSpeed(s.spd),
    sprintSpeed: sprintSpeed(s.spd),
    staminaPool: staminaPool(s.sta),
    maxHp: maxHp(s.hp),
    biteDamage: biteDamage(s.bite),
    noseRadius: noseRadius(s.nose),
    detectionMultiplier: detectionMultiplier(s.stl),
  };
}
