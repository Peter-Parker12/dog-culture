import type { AABB, Bounds } from './movement';

/** Greybox hub (Doghouse Alley), world coordinates: x east, z south, y up. */
export const HUB_BOUNDS: Bounds = { minX: -150, maxX: 150, minZ: -150, maxZ: 150 };
export const HUB_SPAWN = { x: 0, z: 0 };

export const HUB_OBSTACLES: AABB[] = [
  // Perimeter buildings
  { minX: -140, maxX: -90, minZ: -140, maxZ: -95, height: 14 },
  { minX: -40, maxX: 40, minZ: -145, maxZ: -110, height: 18 },
  { minX: 90, maxX: 140, minZ: -140, maxZ: -90, height: 12 },
  { minX: -145, maxX: -105, minZ: -30, maxZ: 30, height: 10 },
  { minX: 105, maxX: 145, minZ: -30, maxZ: 30, height: 16 },
  { minX: -140, maxX: -90, minZ: 95, maxZ: 140, height: 12 },
  { minX: -40, maxX: 40, minZ: 110, maxZ: 145, height: 20 },
  { minX: 90, maxX: 140, minZ: 90, maxZ: 140, height: 14 },
  // Inner crates and a low fence (jumpable)
  { minX: -20, maxX: -12, minZ: -40, maxZ: -32, height: 1.2 },
  { minX: 14, maxX: 22, minZ: 30, maxZ: 38, height: 1.2 },
  { minX: -60, maxX: -30, minZ: 50, maxZ: 51, height: 0.6 },
];

/** Peeable poles (DESIGN.md 4.4 POLE_ nodes), used by missions later. */
export const HUB_POLES = [
  { id: 'hub_pole_1', x: -30, z: -20 },
  { id: 'hub_pole_2', x: 30, z: -25 },
  { id: 'hub_pole_3', x: -55, z: 25 },
  { id: 'hub_pole_4', x: 55, z: 20 },
  { id: 'hub_pole_5', x: 0, z: 60 },
  { id: 'hub_pole_6', x: 0, z: -70 },
];
