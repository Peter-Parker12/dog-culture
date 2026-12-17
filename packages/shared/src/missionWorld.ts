import { HUB_LAYOUT, FOUNTAIN } from './hubLayout';
import type { AABB } from './movement';
import { MAX_HUMANS_PER_AREA } from './constants';
import { WORLD_LAYOUT, ROAD_LINES, type DistrictId } from './outskirts';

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

export type HumanRole = 'neighbor' | 'tourist' | 'vendor' | 'mailman' | 'thief' | 'owner' | 'monk' | 'student' | 'driver';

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
  monk: 'Monk',
  student: 'Student',
  driver: 'Xe Ôm Driver',
};

// ---- pedestrians in the other districts (each area has its own 50-person cap)
export type HumanZone = DistrictId;
export const ROUTE_ZONE: HumanZone[] = HUMAN_ROUTES.map(() => 'd1');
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
  const perZone: Record<string, number> = {};
  // Walkers on the kerb round most blocks (inset 2.2 m: between the street trees and the shopfronts).
  WORLD_LAYOUT.cells.forEach((c, i) => {
    if (c.kind === 'port' || c.kind === 'plaza') return;
    if ((i * 7 + 3) % 3 !== 0 && c.kind !== 'park') return; // roughly one block in three
    const n = perZone[c.district] ?? 0;
    if (n >= 40) return;
    const r = c.rect;
    const route = addRoute(c.district, rectLoop(r.minX + 2.2, r.maxX - 2.2, r.minZ + 2.2, r.maxZ - 2.2));
    const roles: HumanRole[] = c.kind === 'park' ? ['tourist', 'owner'] : c.kind === 'tower' ? ['student', 'tourist'] : ['neighbor', rnd() < 0.3 ? 'vendor' : rnd() < 0.5 ? 'driver' : 'neighbor'];
    roles.forEach((role, k) => person(role, route, role === 'driver' ? 1.6 : 1.3, 0.3, k, roles.length));
    perZone[c.district] = n + roles.length;
  });
  // Landmark crowds: monks round the pagodas, tourists at the museums, markets and wharf, students and drivers about.
  for (const l of WORLD_LAYOUT.districtLandmarks) {
    const loop = (rx: number, rz: number) => rectLoop(l.x - rx, l.x + rx, l.z - rz, l.z + rz);
    const who: HumanRole[] =
      l.kind === 'pagoda' || l.kind === 'temple' ? ['monk', 'monk', 'tourist'] :
      l.kind === 'museum' || l.kind === 'church' || l.kind === 'monument' ? ['tourist', 'tourist', 'student'] :
      l.kind === 'market' ? ['vendor', 'vendor', 'tourist', 'driver'] :
      l.kind === 'wharf' || l.kind === 'portal' || l.kind === 'gate' ? ['tourist', 'driver'] : [];
    if (!who.length) continue;
    if ((perZone[l.district] ?? 0) + who.length > 48) continue;
    const route = addRoute(l.district, loop(l.hx + 4.5, l.hz + 4.5));
    who.forEach((role, k) => person(role, route, role === 'monk' ? 0.8 : 1.1, role === 'monk' ? 0.6 : 0.4, k, who.length));
    perZone[l.district] = (perZone[l.district] ?? 0) + who.length;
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

/** Moving traffic. Vehicles loop along the roads of their area; the plaza roads stay clear for spawning. */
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
  /** Saigon runs on motorbikes. */
  type: 'car' | 'bike';
  /** The area (cap group) this vehicle counts against, and the stretch of road it drives. */
  area: DistrictId;
  min: number;
  max: number;
}
export const VEHICLE_LIMIT = 145;
export const VEHICLE_SPECS: VehicleSpec[] = (() => {
  const out: VehicleSpec[] = [];
  let n = 0;
  const add = (area: DistrictId, axis: 'x' | 'z', road: number, min: number, max: number, perDir: number) => {
    for (const dir of [1, -1] as const) {
      for (let k = 0; k < perDir; k++) {
        const span = max - min;
        out.push({
          axis,
          lane: road + (dir === 1 ? 2.2 : -2.2),
          dir,
          start: min + ((k * 97 + n * 41 + (dir === 1 ? 0 : 50)) % span),
          speed: k === 0 ? 7 + ((n * 7) % 5) : 9 + ((n * 7) % 5),
          variant: n,
          type: k === 0 ? 'car' : 'bike',
          area,
          min,
          max,
        });
        n++;
      }
    }
  };
  // District 1: the outer city ring (unchanged)
  for (const axis of ['x', 'z'] as const) for (const road of [-75, 75]) add('d1', axis, road, -VEHICLE_LIMIT, VEHICLE_LIMIT, 3);
  // The other districts: two long roads each, kept inside the district.
  add('d3', 'z', -232, -440, 440, 3); add('d3', 'z', -307, -440, 440, 3); add('d3', 'x', -232, -440, -170, 3); add('d3', 'x', 232, -440, -170, 2);
  add('binh_thanh', 'x', -232, -140, 150, 3); add('binh_thanh', 'x', -307, -140, 150, 3); add('binh_thanh', 'z', -75, -440, -180, 2); add('binh_thanh', 'z', 75, -440, -180, 2);
  add('d2', 'z', 232, -440, 440, 3); add('d2', 'z', 307, -440, 440, 3); add('d2', 'x', -232, 195, 440, 2); add('d2', 'x', 232, 195, 440, 2);
  add('riverside', 'x', 232, -140, 150, 3); add('riverside', 'x', 307, -140, 150, 3); add('riverside', 'z', -75, 180, 440, 2); add('riverside', 'z', 75, 180, 440, 2);
  void ROAD_LINES;
  return out;
})();
