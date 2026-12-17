import { HUB_CHAMPION_POS, HUB_LAYOUT, HUB_POLES } from './hubLayout';
import type { AABB, Bounds } from './movement';

/** Greybox hub (Doghouse Alley), world coordinates: x east, z south, y up. */
export const HUB_BOUNDS: Bounds = { minX: -150, maxX: 150, minZ: -150, maxZ: 150 };
export const HUB_SPAWN = { x: 0, z: 0 };

/** Colliders for every building and prop, generated in hubLayout.ts (shared by server and client). */
export const HUB_OBSTACLES: AABB[] = HUB_LAYOUT.obstacles;

export { HUB_POLES };

/** No combat inside these circles (DESIGN.md 5.4 SAFE_ volumes). */
export const HUB_SAFE_ZONES = [{ x: 0, z: 0, r: 12 }];
export function isInSafeZone(x: number, z: number): boolean {
  return HUB_SAFE_ZONES.some((s) => (x - s.x) ** 2 + (z - s.z) ** 2 <= s.r * s.r);
}
export const HUB_CHAMPION = { breedId: 'mutt', name: 'Captain Crumb', ...HUB_CHAMPION_POS };
