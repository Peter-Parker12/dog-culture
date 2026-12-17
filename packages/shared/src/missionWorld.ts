import { HUB_LAYOUT, FOUNTAIN } from './hubLayout';
import type { AABB } from './movement';
import { MAX_HUMANS_PER_AREA } from './constants';
import { SUBURB_COLS, SUBURB_ROWS, WORLD_LAYOUT } from './outskirts';

/** Everything the human NPCs and the extra missions need from the (deterministic) hub layout. */

export interface Pt {
  id: string;
  x: number;
  z: number;
}

const obstacles: readonly AABB[] = HUB_LAYOUT.obstacles;

/** Nearest point to (x, z) that is at least `margin` m away from every obstacle. Deterministic. */
export function clearPoint(x: number, z: number, margin = 1.5): { x: number; z: number } {
  const free = (px: number, pz: number) =>
    !obstacles.some((o) => px > o.minX - margin && px < o.maxX + margin && pz > o.minZ - margin && pz < o.maxZ + margin);
  if (free(x, z)) return { x, z };
  for (let r = 1; r < 40; r += 1) {
    for (let a = 0; a < 16; a++) {
      const px = x + Math.cos((a / 16) * Math.PI * 2) * r;
      const pz = z + Math.sin((a / 16) * Math.PI * 2) * r;
      if (free(px, pz)) return { x: px, z: pz };
    }
  }
  return { x, z };
}

const pt = (id: string, x: number, z: number, margin = 1.5): Pt => ({ id, ...clearPoint(x, z, margin) });

/** Closed loops along each block's sidewalk (central plaza block excluded). Humans walk these. */
export const HUMAN_ROUTES: { x: number; z: number }[][] = HUB_LAYOUT.blocks
  .filter((b) => !(b.rect.minX < 0 && b.rect.maxX > 0 && b.rect.minZ < 0 && b.rect.maxZ > 0))
  .map((b) => {
    const i = 3.3; // sidewalk centre line: clear of lamps (0.9 m) and street trees (2.4 m)
    const { minX, maxX, minZ, maxZ } = b.rect;
    return [
      { x: minX + i, z: minZ + i },
      { x: maxX - i, z: minZ + i },
      { x: maxX - i, z: maxZ - i },
      { x: minX + i, z: maxZ - i },
    ];
  });

export type HumanRole = 'neighbor' | 'tourist' | 'vendor' | 'mailman' | 'thief' | 'owner' | 'camper' | 'trekker' | 'farmer';

export interface HumanSpec {
  role: HumanRole;
  name: string;
  /** Index into HUMAN_ROUTES (wraps). */
  route: number;
  /** Fraction (0..1) of the way round the loop to start at. */
  start: number;
  speed: number;
  /** 0..1: how often the human stops to look around. */
  idle: number;
  reverse?: boolean;
}

export const HUMAN_SPECS: HumanSpec[] = [
  { role: 'mailman', name: 'Mailman Moe', route: 4, start: 0.1, speed: 1.9, idle: 0.15 },
  { role: 'thief', name: 'Shady Stranger', route: 7, start: 0.5, speed: 1.7, idle: 0.1 },
  { role: 'tourist', name: 'Tourist', route: 1, start: 0.3, speed: 1.2, idle: 0.4 },
  { role: 'tourist', name: 'Tourist', route: 10, start: 0.7, speed: 1.2, idle: 0.4, reverse: true },
  { role: 'vendor', name: 'Hot Dog Vendor', route: 5, start: 0.0, speed: 0.9, idle: 0.75 },
  { role: 'owner', name: 'Stick Owner', route: 9, start: 0.2, speed: 1.4, idle: 0.3 },
  { role: 'neighbor', name: 'Neighbor', route: 0, start: 0.4, speed: 1.5, idle: 0.25 },
  { role: 'neighbor', name: 'Neighbor', route: 2, start: 0.6, speed: 1.4, idle: 0.3, reverse: true },
  { role: 'neighbor', name: 'Neighbor', route: 3, start: 0.2, speed: 1.6, idle: 0.2 },
  { role: 'neighbor', name: 'Neighbor', route: 6, start: 0.8, speed: 1.5, idle: 0.3 },
  { role: 'neighbor', name: 'Neighbor', route: 8, start: 0.35, speed: 1.3, idle: 0.35, reverse: true },
  { role: 'neighbor', name: 'Neighbor', route: 11, start: 0.55, speed: 1.5, idle: 0.25 },
  { role: 'neighbor', name: 'Neighbor', route: 12, start: 0.15, speed: 1.4, idle: 0.3 },
];

// Fill the streets: two more pedestrians per block loop (deterministic variety), capped per area.
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let r = 0; r < HUMAN_ROUTES.length; r++) {
    for (let k = 0; k < 2; k++) {
      HUMAN_SPECS.push({
        role: rnd() < 0.15 ? 'tourist' : 'neighbor',
        name: '',
        route: r,
        start: (r * 0.37 + k * 0.5 + rnd() * 0.2) % 1,
        speed: 1.1 + rnd() * 0.7,
        idle: 0.15 + rnd() * 0.35,
        reverse: k === 1,
      });
    }
  }
  HUMAN_SPECS.length = Math.min(HUMAN_SPECS.length, MAX_HUMANS_PER_AREA);
}

export const HUMAN_LABEL: Record<HumanRole, string> = {
  neighbor: 'Neighbor',
  tourist: 'Tourist',
  vendor: 'Food Vendor',
  mailman: 'Mailman',
  thief: 'Suspicious Stranger',
  owner: 'Stick Owner',
  camper: 'Camper',
  trekker: 'Trekker',
  farmer: 'Farmer',
};

// ---- pedestrians outside the city: suburbs, forest, countryside (each area has its own 50-person cap)
export type HumanZone = 'city' | 'suburbs' | 'forest' | 'country';
export const ROUTE_ZONE: HumanZone[] = HUMAN_ROUTES.map(() => 'city');
const addRoute = (zone: HumanZone, pts: { x: number; z: number }[]) => {
  HUMAN_ROUTES.push(pts);
  ROUTE_ZONE.push(zone);
  return HUMAN_ROUTES.length - 1;
};
const rectLoop = (x0: number, x1: number, z0: number, z1: number) => [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];
{
  let seed = 41;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const person = (role: HumanRole, route: number, speed: number, idle: number, k: number, n: number) =>
    HUMAN_SPECS.push({ role, name: '', route, start: (k / n + rnd() * 0.1) % 1, speed: speed * (0.85 + rnd() * 0.3), idle, reverse: k % 2 === 1 });
  // Suburbs: neighbors stroll along the street edge round every block.
  for (const [x0, x1] of SUBURB_COLS) {
    for (const [z0, z1] of SUBURB_ROWS) {
      const r = addRoute('suburbs', rectLoop(x0 - 0.8, x1 + 0.8, z0 - 0.8, z1 + 0.8));
      for (let k = 0; k < 2; k++) person('neighbor', r, 1.35, 0.3, k, 2);
    }
  }
  // Forest: trekkers on the three trails, tourists near the creek, campers round the fire.
  for (const [i, tz] of [-75, 0, 75].entries()) {
    const r = addRoute('forest', rectLoop(196, 425, tz - 1.4, tz + 1.4));
    for (let k = 0; k < 3; k++) person('trekker', r, 1.7, 0.2, k, 3);
    if (i === 1) {
      const t = addRoute('forest', rectLoop(190, 245, -1.6, 1.6));
      for (let k = 0; k < 4; k++) person('tourist', t, 1.1, 0.5, k, 4);
    }
  }
  const camp = WORLD_LAYOUT.campsite;
  const ring = addRoute('forest', Array.from({ length: 10 }, (_, i) => ({ x: camp.x + Math.cos((i / 10) * Math.PI * 2) * 7.5, z: camp.z + Math.sin((i / 10) * Math.PI * 2) * 7.5 })));
  for (let k = 0; k < 6; k++) person('camper', ring, 0.7, 0.75, k, 6);
  // Countryside: farmers working each farmyard, hikers on the dirt roads.
  for (const f of WORLD_LAYOUT.farms) {
    const r = addRoute('country', rectLoop(f.cx - 4, f.cx + 24, f.cz - 1, f.cz + 18));
    for (let k = 0; k < 2; k++) person('farmer', r, 1.0, 0.55, k, 2);
  }
  for (const [x0, x1, z0, z1] of [[-1.5, 1.5, -430, -170], [-430, -170, -1.5, 1.5], [-1.5, 1.5, 360, 430]] as const) {
    const r = addRoute('country', rectLoop(x0, x1, z0, z1));
    for (let k = 0; k < 2; k++) person('trekker', r, 1.6, 0.2, k, 2);
  }
}
/** Which area a spawn belongs to (the cap applies per area). */
export const humanZoneOf = (s: HumanSpec): HumanZone => ROUTE_ZONE[s.route % HUMAN_ROUTES.length];

// ---- mission locations (all verified clear of obstacles by tests)
export const RACE_CHECKPOINTS: Pt[] = [
  pt('cp1', 0, -45, 0.5),
  pt('cp2', -45, -75, 0.5),
  pt('cp3', -75, -45, 0.5),
  pt('cp4', -75, 0, 0.5),
];
export const WATER_BOWLS: Pt[] = [
  pt('bowl1', 0, -13.5),
  pt('bowl2', 75, -10, 0.5),
  pt('bowl3', -30, 75, 0.5),
];
export const MUD_PATCHES: Pt[] = [pt('mud1', 46, 30, 2)];
export const STICK_SPOT: Pt = pt('stick', 10, 7, 1.5);
export const NOTE_SPOT: Pt = pt('note', -10, 8, 1.5);
export const FAR_DISTRICT: Pt = pt('far_district', 112, 112, 1.5);
void FOUNTAIN;

/** Moving traffic. Cars loop along the four outer roads (the plaza roads stay clear for spawning). */
export interface VehicleSpec {
  /** 'x': drives along x at constant z. 'z': drives along z at constant x. */
  axis: 'x' | 'z';
  /** Constant coordinate of the lane centre. */
  lane: number;
  dir: 1 | -1;
  /** Start position along the axis. */
  start: number;
  speed: number;
  variant: number;
}
export const VEHICLE_LIMIT = 145;
export const VEHICLE_SPECS: VehicleSpec[] = (() => {
  const out: VehicleSpec[] = [];
  let n = 0;
  for (const axis of ['x', 'z'] as const) {
    for (const road of [-75, 75]) {
      for (const dir of [1, -1] as const) {
        for (let k = 0; k < 3; k++) {
          out.push({
            axis,
            lane: road + (dir === 1 ? 2.2 : -2.2),
            dir,
            start: -VEHICLE_LIMIT + ((k * 97 + n * 41 + (dir === 1 ? 0 : 50)) % (VEHICLE_LIMIT * 2)),
            speed: 7 + ((n * 7) % 5),
            variant: n,
          });
          n++;
        }
      }
    }
  }
  return out;
})();
