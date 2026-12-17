import { BASE_PLAYER_RADIUS, BITE_CONE_COS, BITE_RANGE_M, DEATH_XP_LOSS_FRACTION } from './constants';
import { getBreed } from './breeds';

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Can `attacker` bite `target`? Range scales with the biter's size; cone is in front. */
export function inBiteArc(attacker: Pose, attackerScale: number, target: Pose, targetScale: number): boolean {
  const dx = target.x - attacker.x;
  const dz = target.z - attacker.z;
  const dist = Math.hypot(dx, dz);
  const reach = BITE_RANGE_M * attackerScale + BASE_PLAYER_RADIUS * targetScale;
  if (dist > reach) return false;
  if (Math.abs(target.y - attacker.y) > 1.2) return false;
  if (dist < 1e-6) return true;
  const fx = Math.sin(attacker.yaw);
  const fz = Math.cos(attacker.yaw);
  return (fx * dx + fz * dz) / dist >= BITE_CONE_COS;
}

/** XP for defeating a dog: 5% of its tier's XP threshold, minimum 5 (DESIGN.md 6.3). */
export function combatXpFor(defeatedBreedId: string): number {
  return Math.max(5, Math.round(getBreed(defeatedBreedId).xpRequired * 0.05));
}

/** Death costs 2% of current XP but never drops below the current tier's threshold. */
export function xpAfterDefeat(breedId: string, xp: number): number {
  const floor = getBreed(breedId).xpRequired;
  return Math.max(floor, xp - Math.round(xp * DEATH_XP_LOSS_FRACTION));
}
