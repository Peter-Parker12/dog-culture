import { sampleAlong } from './city';
import { ROADS, districtAt, inMap, type DistrictId, type Road } from './geo';
import { HUB_LAYOUT, HUB_LANDMARKS, FOUNTAIN } from './hubLayout';
import { frontOf } from './layoutTypes';
import type { AABB } from './movement';
import { WORLD_LAYOUT } from './outskirts';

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

// ---------------------------------------------------------------- pedestrians
export type HumanZone = DistrictId;
/** Closed loops: pavement walks along real streets, and rectangles round pagodas, museums and markets. */
export const HUMAN_ROUTES: { x: number; z: number }[][] = [];
export const ROUTE_ZONE: HumanZone[] = [];
export const HUMAN_SPECS: HumanSpec[] = [];

const SPAWN_AT = { x: 0, z: 0 };

/** Pavement walks along every street (about 9 m between points). */
export const WALK_PATHS: { x: number; z: number }[][] = [];
const WALK_CELL = 48;
const WALK_CELLS = new Map<number, number[]>();
const walkKey = (x: number, z: number) => (Math.floor(x / WALK_CELL) + 4096) * 8192 + (Math.floor(z / WALK_CELL) + 4096);

/** A random pavement point between rMin and rMax metres from (x, z), with the path it lies on. */
export function pavementSpot(x: number, z: number, rMin: number, rMax: number, rnd: () => number): { path: number; idx: number; x: number; z: number } | null {
  const pool: number[] = [];
  for (let cz = Math.floor((z - rMax) / WALK_CELL); cz <= Math.floor((z + rMax) / WALK_CELL); cz++) {
    for (let cx = Math.floor((x - rMax) / WALK_CELL); cx <= Math.floor((x + rMax) / WALK_CELL); cx++) {
      const l = WALK_CELLS.get((cx + 4096) * 8192 + (cz + 4096));
      if (!l) continue;
      for (const code of l) {
        const q = WALK_PATHS[Math.floor(code / 256)][code % 256];
        const d = Math.hypot(q.x - x, q.z - z);
        if (d >= rMin && d <= rMax) pool.push(code);
      }
    }
  }
  if (!pool.length) return null;
  const code = pool[Math.floor(rnd() * pool.length)];
  const path = Math.floor(code / 256);
  const idx = code % 256;
  return { path, idx, x: WALK_PATHS[path][idx].x, z: WALK_PATHS[path][idx].z };
}
const dist2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Pavement walks along one side of a street, cut into stretches of one district (at most 26 points, ~230 m, each). */
function walkChunks(r: Road, side: 1 | -1): { zone: DistrictId; pts: { x: number; z: number }[] }[] {
  const off = r.w / 2 + 1.5;
  const samples = sampleAlong(r.p, 9).map((s) => ({ x: s.x - s.dz * side * off, z: s.z + s.dx * side * off }));
  const out: { zone: DistrictId; pts: { x: number; z: number }[] }[] = [];
  let cur: { x: number; z: number }[] = [];
  let curZone: DistrictId | null = null;
  const flush = () => {
    if (curZone) for (let i = 0; i < cur.length; i += 26) if (cur.length - i >= 6) out.push({ zone: curZone, pts: cur.slice(i, i + 26) });
    cur = [];
  };
  for (const q of samples) {
    const d = inMap(q.x, q.z) ? districtAt(q.x, q.z) : null;
    if (d !== curZone) {
      flush();
      curZone = d;
    }
    if (d) cur.push(q);
  }
  flush();
  return out;
}

const loopOf = (pts: { x: number; z: number }[]) => [...pts, ...pts.slice(1, -1).reverse()];
const rectLoop = (x0: number, x1: number, z0: number, z1: number) => [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];

{
  let seed = 41;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const person = (role: HumanRole, route: number, speed: number, idle: number, k: number, n: number, name = '') =>
    HUMAN_SPECS.push({ role, name, route, start: (k / n + rnd() * 0.1) % 1, speed: speed * (0.85 + rnd() * 0.3), idle, reverse: k % 2 === 1 });
  const addRoute = (zone: HumanZone, pts: { x: number; z: number }[]) => {
    HUMAN_ROUTES.push(pts);
    ROUTE_ZONE.push(zone);
    return HUMAN_ROUTES.length - 1;
  };

  // Candidate pavements per district.
  const cands: Record<string, { pts: { x: number; z: number }[]; mid: { x: number; z: number } }[]> = {};
  for (const r of ROADS) {
    if (r.bridge || r.w < 7 || r.cls === 'trunk' || r.cls === 'trunk_link') continue;
    const first: 1 | -1 = rnd() < 0.5 ? 1 : -1;
    const second: 1 | -1 = first === 1 ? -1 : 1;
    // Every stretch of every street, both sides, is a place passers-by can be spawned on.
    for (const side of [first, second]) {
      for (const c of walkChunks(r, side)) {
        WALK_PATHS.push(c.pts);
        if (side === first) (cands[c.zone] ??= []).push({ pts: c.pts, mid: c.pts[Math.floor(c.pts.length / 2)] });
      }
    }
  }
  WALK_PATHS.forEach((pts, pi) => pts.forEach((q, vi) => {
    const k = walkKey(q.x, q.z);
    (WALK_CELLS.get(k) ?? WALK_CELLS.set(k, []).get(k)!).push(pi * 256 + vi);
  }));
  const PER_ZONE = 15;
  const anchor = (zone: string) => {
    if (zone === 'd1') return SPAWN_AT;
    const c = cands[zone] ?? [];
    const n = Math.max(1, c.length);
    return { x: c.reduce((a, q) => a + q.mid.x, 0) / n, z: c.reduce((a, q) => a + q.mid.z, 0) / n };
  };
  const zoneRoutes: Record<string, number[]> = {};
  for (const zone of ['d1', 'd3', 'binh_thanh', 'd2', 'riverside'] as const) {
    const pool = [...(cands[zone] ?? [])].sort((a, b) => dist2(a.mid, anchor(zone)) - dist2(b.mid, anchor(zone)));
    const chosen: typeof pool = [];
    for (const c of pool) {
      if (chosen.length >= PER_ZONE) break;
      if (chosen.every((o) => dist2(o.mid, c.mid) > 80)) chosen.push(c);
    }
    zoneRoutes[zone] = chosen.map((c) => addRoute(zone, loopOf(c.pts)));
  }

  // District 1 specials: the mailman, a thief, vendors by the market, tourists near the plaza, a stick owner.
  const d1 = zoneRoutes.d1;
  const nearest = (zone: string, to: { x: number; z: number }) =>
    [...(zoneRoutes[zone] ?? [])].sort((a, b) => dist2(HUMAN_ROUTES[a][0], to) - dist2(HUMAN_ROUTES[b][0], to));
  const bt = HUB_LANDMARKS.find((l) => l.id === 'ben_thanh')!;
  const park = HUB_LAYOUT.hurdles[0] ?? SPAWN_AT;
  if (d1.length) {
    person('mailman', d1[1 % d1.length], 1.9, 0.15, 0, 1, 'Mailman Moe');
    person('thief', d1[3 % d1.length], 1.7, 0.1, 0, 1, 'Shady Stranger');
    person('owner', nearest('d1', park)[0], 1.4, 0.3, 0, 1, 'Stick Owner');
    const vb = nearest('d1', bt);
    person('vendor', vb[0], 0.9, 0.75, 0, 2, 'Hot Dog Vendor');
    person('vendor', vb[0], 0.9, 0.75, 1, 2, 'Banh Mi Vendor');
    const tp = nearest('d1', SPAWN_AT);
    for (let k = 0; k < 4; k++) person('tourist', tp[k % tp.length], 1.2, 0.4, k, 4, 'Tourist');
  }

  // Landmark crowds: monks round the pagodas, tourists at museums, markets and churches, students and drivers about.
  const crowdPlaces = [...HUB_LANDMARKS.map((l) => ({ ...l, district: districtAt(l.x, l.z) })), ...WORLD_LAYOUT.districtLandmarks];
  for (const l of crowdPlaces) {
    const who: HumanRole[] =
      l.kind === 'pagoda' || l.kind === 'temple' ? ['monk', 'monk', 'tourist'] :
      l.kind === 'museum' || l.kind === 'church' || l.kind === 'monument' || l.kind === 'cathedral' || l.kind === 'palace' || l.kind === 'opera' || l.kind === 'cityhall' || l.kind === 'colonial' ? ['tourist', 'student', 'tourist'] :
      l.kind === 'market' ? ['vendor', 'tourist', 'driver'] :
      l.kind === 'wharf' || l.kind === 'gate' || l.kind === 'tower' ? ['tourist', 'driver'] : [];
    if (!who.length) continue;
    const ex = Math.abs(Math.cos(l.rot)) * l.hx + Math.abs(Math.sin(l.rot)) * l.hz;
    const ez = Math.abs(Math.sin(l.rot)) * l.hx + Math.abs(Math.cos(l.rot)) * l.hz;
    const route = addRoute(l.district, rectLoop(l.x - ex - 4.5, l.x + ex + 4.5, l.z - ez - 4.5, l.z + ez + 4.5));
    who.forEach((role, k) => person(role, route, role === 'monk' ? 0.8 : 1.1, role === 'monk' ? 0.6 : 0.4, k, who.length));
  }
}
/** Which area a spawn belongs to (the cap applies per area). */
export const humanZoneOf = (s: HumanSpec): HumanZone => ROUTE_ZONE[s.route % HUMAN_ROUTES.length];

// ---- mission locations (all verified clear of obstacles by tests)
const ringPoint = (id: string, deg: number, r: number, margin = 0.8): Pt => {
  const a = (deg * Math.PI) / 180;
  return pt(id, Math.cos(a) * r, Math.sin(a) * r, margin);
};
export const RACE_CHECKPOINTS: Pt[] = [ringPoint('cp1', 0, 70), ringPoint('cp2', 90, 70), ringPoint('cp3', 180, 70), ringPoint('cp4', 270, 70)];
export const WATER_BOWLS: Pt[] = [pt('bowl1', 0, -13.5), ringPoint('bowl2', 20, 85, 0.5), ringPoint('bowl3', 200, 85, 0.5)];
export const MUD_PATCHES: Pt[] = [ringPoint('mud1', 45, 40, 2)];
export const STICK_SPOT: Pt = pt('stick', 10, 7, 1.5);
export const NOTE_SPOT: Pt = pt('note', -10, 8, 1.5);
export const FAR_DISTRICT: Pt = (() => {
  const l = WORLD_LAYOUT.landmarks.find((q) => q.id === 'landmark81');
  return l ? pt('far_district', frontOf(l).x, frontOf(l).z, 1.5) : pt('far_district', 112, 112, 1.5);
})();
void FOUNTAIN;

// ---------------------------------------------------------------- traffic
/** Moving traffic: a vehicle drives a polyline (right-hand lane of a real street) and wraps to its start. */
export interface VehicleSpec {
  /** Flat x, z, x, z... in driving direction. */
  path: number[];
  /** Total length in metres. */
  len: number;
  /** Start distance along the path. */
  start: number;
  speed: number;
  variant: number;
  /** Saigon runs on motorbikes. */
  type: 'car' | 'bike';
  /** The area (cap group) this vehicle counts against. */
  area: DistrictId;
}
export const VEHICLE_SPECS: VehicleSpec[] = (() => {
  const out: VehicleSpec[] = [];
  let n = 0;
  const reversePoly = (p: number[]) => {
    const o: number[] = [];
    for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]);
    return o;
  };
  /** Right-hand lane of a road driven in the direction of `poly`, cut to its longest stretch inside one district. */
  const lane = (poly: number[], w: number) => {
    let best: number[] = [];
    let bestA: DistrictId = 'd1';
    let cur: number[] = [];
    let curA: DistrictId | null = null;
    const close = () => {
      if (curA && cur.length > best.length) {
        best = cur;
        bestA = curA;
      }
    };
    for (const q of sampleAlong(poly, 6)) {
      const x = q.x - q.dz * -1 * (w / 4), z = q.z + q.dx * -1 * (w / 4);
      const a = inMap(x, z) ? districtAt(x, z) : null;
      if (a !== curA) {
        close();
        cur = [];
        curA = a;
      }
      if (a) cur.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10);
    }
    close();
    return { pts: best, area: bestA, len: (best.length / 2 - 1) * 6 };
  };
  const byArea = new Map<DistrictId, { lanes: number[][]; len: number; mid: { x: number; z: number } }[]>();
  for (const r of ROADS) {
    if (r.bridge || r.w < 9 || !(r.cls === 'trunk' || r.cls === 'primary' || r.cls === 'secondary' || r.cls === 'tertiary')) continue;
    const f = lane(r.p, r.w);
    if (f.len < 70) continue;
    const lanes = [f.pts];
    if (!r.oneway) {
      const b = lane(reversePoly(r.p), r.w);
      if (b.len >= 70 && b.area === f.area) lanes.push(b.pts);
    }
    const mi = Math.floor(f.pts.length / 4) * 2;
    const list = byArea.get(f.area) ?? [];
    list.push({ lanes, len: f.len, mid: { x: f.pts[mi], z: f.pts[mi + 1] } });
    byArea.set(f.area, list);
  }
  for (const [area, list] of byArea) {
    const anchor = area === 'd1' ? { x: 0, z: 0 } : { x: list.reduce((a, q) => a + q.mid.x, 0) / list.length, z: list.reduce((a, q) => a + q.mid.z, 0) / list.length };
    list.sort((a, b) => Math.hypot(a.mid.x - anchor.x, a.mid.z - anchor.z) - Math.hypot(b.mid.x - anchor.x, b.mid.z - anchor.z));
    const picked: typeof list = [];
    for (const c of list) {
      if (picked.length >= 9) break;
      if (picked.every((o) => Math.hypot(o.mid.x - c.mid.x, o.mid.z - c.mid.z) > 90)) picked.push(c);
    }
    for (const c of picked) {
      for (const path of c.lanes) {
        const len = (path.length / 2 - 1) * 6;
        for (let k = 0; k < 2; k++) {
          out.push({
            path,
            len,
            start: (k * 0.5 + ((n * 0.37) % 0.4)) * len,
            speed: k === 0 ? 7 + ((n * 7) % 5) : 9 + ((n * 7) % 5),
            variant: n,
            type: k === 0 ? 'car' : 'bike',
            area,
          });
          n++;
        }
      }
    }
  }
  return out;
})();
