import type { AABB } from './movement';

/**
 * Procedural layout of the hub, "Doghouse Alley" (DESIGN.md section 4). Pure and seeded, so the
 * server (collision) and client (rendering) derive the exact same city from this one file.
 * World axes: x east, z south, y up. Bounds are +/-150 m.
 *
 * Grid: three roads each way (x or z = -75, 0, 75) split the hub into 4 x 4 blocks. Each block has a
 * 4 m sidewalk ring; buildings sit on the sidewalk line and leave courtyards open through alleys.
 */

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type BuildingStyle = 'brick' | 'stucco' | 'glass' | 'shop' | 'warehouse' | 'house' | 'tube';
export type Side = 'n' | 's' | 'e' | 'w';
export type BlockKind =
  | 'tower'
  | 'office'
  | 'apartments'
  | 'market'
  | 'shops'
  | 'diner'
  | 'houses'
  | 'park'
  | 'dogpark'
  | 'warehouse';

export interface RoadDef {
  /** Centerline (x for north-south roads, z for east-west roads). */
  c: number;
  /** Width in meters. */
  w: number;
}

export interface BlockInfo {
  i: number;
  j: number;
  kind: BlockKind;
  rect: Rect;
  /** Rect inside the sidewalk ring. */
  lot: Rect;
}

export interface BuildingDef extends AABB {
  id: string;
  style: BuildingStyle;
  floors: number;
  /** Palette index, for stable colors on both sides. */
  tint: number;
  front: Side;
  sign?: string;
  awning?: number;
}

export interface PropPoint {
  x: number;
  z: number;
  rot: number;
  variant: number;
}

export interface FenceSeg {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Visual height in meters. */
  h: number;
}

export const HUB_HALF = 150;
export const SIDEWALK_W = 4;
export const ROADS_X: RoadDef[] = [
  { c: -75, w: 12 },
  { c: 0, w: 16 },
  { c: 75, w: 12 },
];
export const ROADS_Z: RoadDef[] = ROADS_X.map((r) => ({ ...r }));
/** Pairs of [min, max] per block column/row: 4 blocks between 3 roads. */
export const BLOCK_EDGES = [-150, -81, -69, -8, 8, 69, 81, 150];

export const BLOCK_KINDS: BlockKind[][] = [
  ['tower', 'office', 'office', 'tower'],
  ['apartments', 'market', 'shops', 'diner'],
  ['apartments', 'houses', 'park', 'dogpark'],
  ['tower', 'warehouse', 'warehouse', 'tower'],
];

/** Peeable hydrants for the Mark Your Territory mission (DESIGN.md 4.4 POLE_). */
export const HUB_POLES = [
  { id: 'hub_pole_1', x: 11.5, z: -24 },
  { id: 'hub_pole_2', x: -11.5, z: 26 },
  { id: 'hub_pole_3', x: 30, z: 34 },
  { id: 'hub_pole_4', x: -42, z: -35 },
  { id: 'hub_pole_5', x: 30, z: -10.5 },
  { id: 'hub_pole_6', x: -30, z: 10.5 },
];
export const HUB_CHAMPION_POS = { x: -32, z: -35 };
export const FOUNTAIN = { x: 0, z: -9, r: 2.6 };
export const PLAZA_RADIUS = 16;
export const PARK_CENTER = { x: 38.5, z: 38.5 };

export const SHOP_SIGNS = ['PHỞ 24', 'CÀ PHÊ SỮA', 'BÁNH MÌ', 'TIỆM THÚ CƯNG', 'BÚN BÒ HUẾ', 'CƠM TẤM', 'TRÀ ĐÁ', 'XE MÁY'];

/** Ho Chi Minh City landmarks dropped into the grid (each is one solid collider). */
export interface HubLandmark {
  id: 'ben_thanh' | 'cathedral' | 'bitexco' | 'opera' | 'city_hall' | 'palace' | 'post_office';
  name: string;
  x: number;
  z: number;
  hx: number;
  hz: number;
  height: number;
}
export const HUB_LANDMARKS: HubLandmark[] = [
  { id: 'ben_thanh', name: 'Bến Thành Market', x: -37, z: -46, hx: 15, hz: 6, height: 9 },
  { id: 'cathedral', name: 'Notre-Dame Cathedral', x: -115.5, z: 38.5, hx: 7, hz: 9, height: 16 },
  { id: 'bitexco', name: 'Bitexco Tower', x: -115.5, z: -115.5, hx: 6, hz: 6, height: 66 },
  { id: 'opera', name: 'Saigon Opera House', x: -38.5, z: -114, hx: 9, hz: 6, height: 16 },
  { id: 'city_hall', name: 'Ho Chi Minh City Hall', x: 115.5, z: -38.5, hx: 10, hz: 6, height: 20 },
  { id: 'palace', name: 'Independence Palace', x: 38.5, z: 21, hx: 14, hz: 5, height: 11 },
  { id: 'post_office', name: 'Saigon Central Post Office', x: 38.5, z: -38.5, hx: 10, hz: 6, height: 12 },
];

export interface FoodPiece {
  id: string;
  x: number;
  z: number;
  /** 0 burger, 1 bone, 2 pizza slice, 3 fish */
  kind: number;
}

export interface HubLayout {
  trashCans: PropPoint[];
  food: FoodPiece[];
  blocks: BlockInfo[];
  buildings: BuildingDef[];
  trees: PropPoint[];
  lamps: PropPoint[];
  cars: PropPoint[];
  benches: PropPoint[];
  bins: PropPoint[];
  stalls: PropPoint[];
  hydrants: PropPoint[];
  hurdles: PropPoint[];
  /** Parked motorbikes (Saigon's favourite vehicle). */
  bikes: PropPoint[];
  landmarks: HubLandmark[];
  fences: FenceSeg[];
  obstacles: AABB[];
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface KindConfig {
  sides: Side[];
  depth: [number, number];
  floors: [number, number];
  styles: BuildingStyle[];
  setback?: number;
  fenced?: boolean;
}
const ALL: Side[] = ['n', 's', 'e', 'w'];
const KIND_CONFIG: Partial<Record<BlockKind, KindConfig>> = {
  tower: { sides: ALL, depth: [12, 15], floors: [7, 10], styles: ['glass', 'brick'] },
  office: { sides: ALL, depth: [11, 14], floors: [4, 6], styles: ['stucco', 'glass', 'brick'] },
  apartments: { sides: ALL, depth: [11, 13], floors: [4, 7], styles: ['tube', 'stucco', 'tube'] },
  market: { sides: ['n', 'w'], depth: [9, 11], floors: [1, 2], styles: ['shop'] },
  shops: { sides: ALL, depth: [10, 12], floors: [3, 5], styles: ['tube', 'tube', 'shop'] },
  diner: { sides: ALL, depth: [10, 12], floors: [3, 5], styles: ['tube', 'shop'] },
  houses: { sides: ALL, depth: [8, 10], floors: [3, 5], styles: ['tube'] },
  warehouse: { sides: ['n', 's'], depth: [16, 20], floors: [2, 3], styles: ['warehouse'] },
};

const insetRect = (r: Rect, m: number): Rect => ({ minX: r.minX + m, maxX: r.maxX - m, minZ: r.minZ + m, maxZ: r.maxZ - m });
const overlaps = (a: AABB, b: AABB, m: number) =>
  a.minX - m < b.maxX && a.maxX + m > b.minX && a.minZ - m < b.maxZ && a.maxZ + m > b.minZ;

/** Points that must stay clear of props: spawn, hydrants, champion. */
const RESERVED = [{ x: 0, z: 0, r: 14 }, { ...HUB_CHAMPION_POS, r: 3 }, ...HUB_POLES.map((p) => ({ x: p.x, z: p.z, r: 2.2 }))];

export function generateHubLayout(seed = 20260601): HubLayout {
  const rng = mulberry32(seed);
  const rand = (a: number, b: number) => a + rng() * (b - a);
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];

  const layout: HubLayout = {
    blocks: [],
    buildings: [],
    trees: [],
    lamps: [],
    cars: [],
    benches: [],
    bins: [],
    stalls: [],
    hydrants: [],
    trashCans: [],
    food: [],
    hurdles: [],
    bikes: [],
    landmarks: HUB_LANDMARKS,
    fences: [],
    obstacles: [],
  };
  const obs = layout.obstacles;
  for (const l of HUB_LANDMARKS) obs.push({ minX: l.x - l.hx, maxX: l.x + l.hx, minZ: l.z - l.hz, maxZ: l.z + l.hz, height: l.height });

  /** Adds a prop collider unless it overlaps something or a reserved point. */
  const tryAdd = (b: AABB, margin = 0.4): boolean => {
    if (b.minX < -HUB_HALF + 1 || b.maxX > HUB_HALF - 1 || b.minZ < -HUB_HALF + 1 || b.maxZ > HUB_HALF - 1) return false;
    for (const r of RESERVED) {
      if (b.minX - r.r < r.x && b.maxX + r.r > r.x && b.minZ - r.r < r.z && b.maxZ + r.r > r.z) return false;
    }
    if (obs.some((o) => overlaps(b, o, margin))) return false;
    obs.push(b);
    return true;
  };
  const box = (x: number, z: number, hx: number, hz: number, height: number): AABB => ({
    minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, height,
  });

  // ---- blocks and buildings
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const rect: Rect = { minX: BLOCK_EDGES[2 * i], maxX: BLOCK_EDGES[2 * i + 1], minZ: BLOCK_EDGES[2 * j], maxZ: BLOCK_EDGES[2 * j + 1] };
      const kind = BLOCK_KINDS[j][i];
      const lot = insetRect(rect, SIDEWALK_W);
      layout.blocks.push({ i, j, kind, rect, lot });
      const cfg = KIND_CONFIG[kind];
      if (!cfg) continue;

      const setback = cfg.setback ?? 0;
      const depth: Record<Side, number> = {
        n: rand(...cfg.depth), s: rand(...cfg.depth), e: rand(...cfg.depth), w: rand(...cfg.depth),
      };
      const has = (s: Side) => cfg.sides.includes(s);
      const zStart = lot.minZ + (has('n') ? depth.n + setback + 3 : 0);
      const zEnd = lot.maxZ - (has('s') ? depth.s + setback + 3 : 0);
      let count = 0;

      const place = (side: Side, a: number, b: number) => {
        const doorGaps: number[] = [];
        let pos = a;
        let n = 0;
        while (pos < b - 8) {
          let w = rand(10, 18);
          if (pos + w > b - 8) w = b - pos;
          const style = pick(cfg.styles);
          const floors = Math.round(rand(...cfg.floors));
          const d = depth[side];
          let r: Rect;
          if (side === 'n') r = { minX: pos, maxX: pos + w, minZ: lot.minZ + setback, maxZ: lot.minZ + setback + d };
          else if (side === 's') r = { minX: pos, maxX: pos + w, minZ: lot.maxZ - setback - d, maxZ: lot.maxZ - setback };
          else if (side === 'w') r = { minX: lot.minX + setback, maxX: lot.minX + setback + d, minZ: pos, maxZ: pos + w };
          else r = { minX: lot.maxX - setback - d, maxX: lot.maxX - setback, minZ: pos, maxZ: pos + w };
          const height = style === 'house' ? floors * 3 + 0.5 : Math.max(floors * (style === 'tube' ? 3.4 : 3.2), style === 'shop' || style === 'tube' ? 4.4 : 3.2);
          if (RESERVED.some((q) => r.minX - q.r < q.x && r.maxX + q.r > q.x && r.minZ - q.r < q.z && r.maxZ + q.r > q.z)) {
            pos += w + 3.5; // keep hydrants, spawn and the champion clear of walls
            n++;
            continue;
          }
          const bld: BuildingDef = {
            ...r,
            height,
            id: `b${i}${j}_${count++}`,
            style,
            floors,
            tint: Math.floor(rng() * 6),
            front: side,
            sign: style === 'shop' || style === 'tube' ? pick(SHOP_SIGNS) : undefined,
            awning: style === 'shop' || style === 'tube' ? Math.floor(rng() * 5) : undefined,
          };
          layout.buildings.push(bld);
          obs.push({ minX: r.minX, maxX: r.maxX, minZ: r.minZ, maxZ: r.maxZ, height });
          doorGaps.push(side === 'n' || side === 's' ? (r.minX + r.maxX) / 2 : (r.minZ + r.maxZ) / 2);
          pos += w + (n === 1 ? 6 : 3.5); // one wider lane per side
          n++;
        }
        return doorGaps;
      };

      const doors: Partial<Record<Side, number[]>> = {};
      if (has('n')) doors.n = place('n', lot.minX, lot.maxX);
      if (has('s')) doors.s = place('s', lot.minX, lot.maxX);
      if (has('w')) doors.w = place('w', zStart, zEnd);
      if (has('e')) doors.e = place('e', zStart, zEnd);

      // Picket fences in front of houses, broken at the doors.
      if (cfg.fenced) {
        const fenceLine = (side: Side, fixed: number, lo: number, hi: number, gaps: number[]) => {
          let start = lo;
          for (const g of [...gaps].sort((p, q) => p - q)) {
            if (g - 1.3 > start) pushFence(side, fixed, start, g - 1.3);
            start = g + 1.3;
          }
          if (hi > start) pushFence(side, fixed, start, hi);
        };
        const pushFence = (side: Side, fixed: number, a: number, b: number) => {
          const f: FenceSeg = side === 'n' || side === 's'
            ? { x0: a, z0: fixed, x1: b, z1: fixed, h: 0.75 }
            : { x0: fixed, z0: a, x1: fixed, z1: b, h: 0.75 };
          layout.fences.push(f);
        };
        if (has('n')) fenceLine('n', lot.minZ + 0.4, lot.minX, lot.maxX, doors.n ?? []);
        if (has('s')) fenceLine('s', lot.maxZ - 0.4, lot.minX, lot.maxX, doors.s ?? []);
        if (has('w')) fenceLine('w', lot.minX + 0.4, zStart, zEnd, doors.w ?? []);
        if (has('e')) fenceLine('e', lot.maxX - 0.4, zStart, zEnd, doors.e ?? []);
      }

      // Courtyard dressing
      const courtyard: Rect = {
        minX: lot.minX + (has('w') ? depth.w + setback + 2 : 2),
        maxX: lot.maxX - (has('e') ? depth.e + setback + 2 : 2),
        minZ: lot.minZ + (has('n') ? depth.n + setback + 2 : 2),
        maxZ: lot.maxZ - (has('s') ? depth.s + setback + 2 : 2),
      };
      if (courtyard.maxX > courtyard.minX + 4 && courtyard.maxZ > courtyard.minZ + 4) {
        const nBins = kind === 'warehouse' ? 8 : kind === 'houses' ? 2 : 4;
        for (let k = 0; k < nBins; k++) {
          const x = rand(courtyard.minX + 2, courtyard.maxX - 2);
          const z = rand(courtyard.minZ + 2, courtyard.maxZ - 2);
          const variant = kind === 'warehouse' ? (rng() < 0.6 ? 1 : 0) : 0; // 1 = crate, 0 = dumpster
          const hx = variant === 1 ? 0.8 : 1.1;
          const hz = variant === 1 ? 0.8 : 0.6;
          if (tryAdd(box(x, z, hx, hz, variant === 1 ? 1.4 : 1.3))) layout.bins.push({ x, z, rot: 0, variant });
        }
        const nTrees = kind === 'houses' ? 3 : kind === 'warehouse' ? 0 : 5;
        for (let k = 0; k < nTrees; k++) {
          const x = rand(courtyard.minX + 2, courtyard.maxX - 2);
          const z = rand(courtyard.minZ + 2, courtyard.maxZ - 2);
          if (tryAdd(box(x, z, 0.3, 0.3, 4))) layout.trees.push({ x, z, rot: rng() * 6.28, variant: Math.floor(rng() * 3) });
        }
        if (kind === 'market') {
          // Two rows of market stalls with a walkway between them.
          for (const zRow of [courtyard.minZ + 8, courtyard.minZ + 28]) {
            for (let x = courtyard.minX + 6; x <= courtyard.maxX - 3; x += 10) {
              if (tryAdd(box(x, zRow, 1.8, 1.0, 1.0), 0.2)) layout.stalls.push({ x, z: zRow, rot: 0, variant: Math.floor(rng() * 5) });
            }
          }
        }
      }
    }
  }

  // ---- landmarks and parks
  obs.push({ minX: FOUNTAIN.x - FOUNTAIN.r, maxX: FOUNTAIN.x + FOUNTAIN.r, minZ: FOUNTAIN.z - FOUNTAIN.r, maxZ: FOUNTAIN.z + FOUNTAIN.r, height: 1.2 });

  const parkBlock = layout.blocks.find((b) => b.kind === 'park')!;
  const dogBlock = layout.blocks.find((b) => b.kind === 'dogpark')!;
  obs.push(box(PARK_CENTER.x, PARK_CENTER.z, 1.8, 1.8, 3)); // bone statue plinth

  const fenceRing = (r: Rect, h: number) => {
    const midX = (r.minX + r.maxX) / 2;
    const midZ = (r.minZ + r.maxZ) / 2;
    const gate = 4;
    const seg = (x0: number, z0: number, x1: number, z1: number) => layout.fences.push({ x0, z0, x1, z1, h });
    seg(r.minX, r.minZ, midX - gate, r.minZ); seg(midX + gate, r.minZ, r.maxX, r.minZ);
    seg(r.minX, r.maxZ, midX - gate, r.maxZ); seg(midX + gate, r.maxZ, r.maxX, r.maxZ);
    seg(r.minX, r.minZ, r.minX, midZ - gate); seg(r.minX, midZ + gate, r.minX, r.maxZ);
    seg(r.maxX, r.minZ, r.maxX, midZ - gate); seg(r.maxX, midZ + gate, r.maxX, r.maxZ);
  };
  fenceRing(parkBlock.lot, 0.75);
  fenceRing(dogBlock.lot, 1.1);

  const scatterTrees = (r: Rect, n: number, avoidCenter?: { x: number; z: number; r: number }) => {
    for (let k = 0, tries = 0; k < n && tries < n * 12; tries++) {
      const x = rand(r.minX + 3, r.maxX - 3);
      const z = rand(r.minZ + 3, r.maxZ - 3);
      if (avoidCenter && Math.hypot(x - avoidCenter.x, z - avoidCenter.z) < avoidCenter.r) continue;
      // keep the cross paths clear
      if (Math.abs(x - (r.minX + r.maxX) / 2) < 2.5 || Math.abs(z - (r.minZ + r.maxZ) / 2) < 2.5) continue;
      if (tryAdd(box(x, z, 0.3, 0.3, 4), 1.2)) {
        layout.trees.push({ x, z, rot: rng() * 6.28, variant: Math.floor(rng() * 3) });
        k++;
      }
    }
  };
  scatterTrees(parkBlock.lot, 22, { ...PARK_CENTER, r: 6 });
  scatterTrees(dogBlock.lot, 12);

  // Park benches around the statue and along the cross paths
  for (const [dx, dz, rot] of [[7, 0, -Math.PI / 2], [-7, 0, Math.PI / 2], [0, 7, Math.PI], [0, -7, 0], [18, 3, Math.PI], [-18, -3, 0]] as const) {
    const x = PARK_CENTER.x + dx;
    const z = PARK_CENTER.z + dz;
    const along = Math.abs(Math.cos(rot)) < 0.5;
    if (tryAdd(box(x, z, along ? 0.35 : 0.95, along ? 0.95 : 0.35, 0.55), 0.2)) layout.benches.push({ x, z, rot, variant: 0 });
  }
  // Plaza benches
  for (const [x, z] of [[12.5, 12.5], [-12.5, 12.5], [12.5, -12.5], [-12.5, -12.5]] as const) {
    if (tryAdd(box(x, z, 0.95, 0.35, 0.55), 0.2)) layout.benches.push({ x, z, rot: z > 0 ? Math.PI : 0, variant: 1 });
  }
  // Dog park agility hurdles
  const dc = { x: (dogBlock.lot.minX + dogBlock.lot.maxX) / 2, z: (dogBlock.lot.minZ + dogBlock.lot.maxZ) / 2 };
  for (const [dx, dz] of [[-12, -10], [-4, -10], [4, -10], [12, -10]] as const) {
    const x = dc.x + dx;
    const z = dc.z + dz;
    if (tryAdd(box(x, z, 0.9, 0.12, 0.5), 0.2)) layout.hurdles.push({ x, z, rot: 0, variant: 0 });
  }

  // ---- street furniture along the roads
  const nearIntersection = (t: number, clear: number) => ROADS_X.some((r) => Math.abs(t - r.c) < clear);
  const roadSides = (road: RoadDef, axis: 'x' | 'z') => {
    const half = road.w / 2;
    return [-1, 1].map((s) => ({ s, curb: road.c + s * half, axis }));
  };
  // North-south roads first, then east-west roads (same rules, axes swapped).
  {
    const axis = 'x' as const; // north-south roads (constant x)
    for (const road of ROADS_X) {
      for (const { s, curb } of roadSides(road, axis)) {
        // lamps and trees on the sidewalk, cars in the parking lane
        for (let t = -HUB_HALF + 12; t <= HUB_HALF - 12; t += 22) {
          if (nearIntersection(t, 12)) continue;
          const central = road.c === 0 && Math.abs(t) < 50;
          const lampT = t + (s > 0 ? 11 : 0);
          if (!nearIntersection(lampT, 12) && Math.abs(lampT) > 16) {
            const lx = axis === 'x' ? curb + s * 0.9 : lampT;
            const lz = axis === 'x' ? lampT : curb + s * 0.9;
            if (tryAdd(box(lx, lz, 0.2, 0.2, 5), 0.3)) layout.lamps.push({ x: lx, z: lz, rot: s > 0 ? -Math.PI / 2 : Math.PI / 2, variant: 0 });
          }
          if (!central && rng() < 0.55) {
            const tt = t + 5;
            if (!nearIntersection(tt, 12) && Math.abs(tt) > 20) {
              const tx = axis === 'x' ? curb + s * 2.4 : tt;
              const tz = axis === 'x' ? tt : curb + s * 2.4;
              if (tryAdd(box(tx, tz, 0.3, 0.3, 4), 0.6)) layout.trees.push({ x: tx, z: tz, rot: rng() * 6.28, variant: Math.floor(rng() * 3) });
            }
          }
        }
        for (let t = -HUB_HALF + 18; t <= HUB_HALF - 18; t += 11.5) {
          if (nearIntersection(t, 14)) continue;
          if (road.c === 0 && Math.abs(t) < 55) continue; // keep the avenues near the plaza clear
          if (rng() > 0.4) continue;
          const lane = curb - s * 1.5;
          const x = axis === 'x' ? lane : t + rand(-1.5, 1.5);
          const z = axis === 'x' ? t + rand(-1.5, 1.5) : lane;
          const alongZ = axis === 'x';
          if (rng() < 0.7) {
            // a row of parked motorbikes along the kerb
            for (let m = 0; m < 3; m++) {
              const bx = alongZ ? x : x + m * 0.8;
              const bz = alongZ ? z + m * 0.8 : z;
              if (tryAdd(box(bx, bz, alongZ ? 0.3 : 0.9, alongZ ? 0.9 : 0.3, 1.0), 0.15)) layout.bikes.push({ x: bx, z: bz, rot: alongZ ? 0 : Math.PI / 2, variant: Math.floor(rng() * 8) });
            }
          } else if (tryAdd(box(x, z, alongZ ? 1.0 : 2.2, alongZ ? 2.2 : 1.0, 1.5), 0.5)) {
            layout.cars.push({ x, z, rot: alongZ ? 0 : Math.PI / 2, variant: Math.floor(rng() * 8) });
          }
        }
      }
    }
  }
  // East-west roads (same logic with axes swapped)
  for (const road of ROADS_Z) {
    for (const s of [-1, 1]) {
      const curb = road.c + s * (road.w / 2);
      for (let t = -HUB_HALF + 12; t <= HUB_HALF - 12; t += 22) {
        if (nearIntersection(t, 12)) continue;
        const central = road.c === 0 && Math.abs(t) < 50;
        const lampT = t + (s > 0 ? 11 : 0);
        if (!nearIntersection(lampT, 12) && Math.abs(lampT) > 16) {
          const lx = lampT;
          const lz = curb + s * 0.9;
          if (tryAdd(box(lx, lz, 0.2, 0.2, 5), 0.3)) layout.lamps.push({ x: lx, z: lz, rot: s > 0 ? Math.PI : 0, variant: 0 });
        }
        if (!central && rng() < 0.55) {
          const tt = t + 5;
          if (!nearIntersection(tt, 12) && Math.abs(tt) > 20) {
            const tx = tt;
            const tz = curb + s * 2.4;
            if (tryAdd(box(tx, tz, 0.3, 0.3, 4), 0.6)) layout.trees.push({ x: tx, z: tz, rot: rng() * 6.28, variant: Math.floor(rng() * 3) });
          }
        }
      }
      for (let t = -HUB_HALF + 18; t <= HUB_HALF - 18; t += 11.5) {
        if (nearIntersection(t, 14)) continue;
        if (road.c === 0 && Math.abs(t) < 55) continue;
        if (rng() > 0.4) continue;
        const x = t + rand(-1.5, 1.5);
        const z = curb - s * 1.5;
        if (rng() < 0.7) {
          for (let m = 0; m < 3; m++) {
            if (tryAdd(box(x + m * 0.8, z, 0.9, 0.3, 1.0), 0.15)) layout.bikes.push({ x: x + m * 0.8, z, rot: Math.PI / 2, variant: Math.floor(rng() * 8) });
          }
        } else if (tryAdd(box(x, z, 2.2, 1.0, 1.5), 0.5)) layout.cars.push({ x, z, rot: Math.PI / 2, variant: Math.floor(rng() * 8) });
      }
    }
  }
  // Trash cans along the sidewalks and around the plaza, each with food scraps lying around it.
  {
    const crng = mulberry32(seed + 99);
    const cr = (a: number, b: number) => a + crng() * (b - a);
    const spots: { x: number; z: number }[] = [];
    layout.blocks.forEach((b, bi) => {
      const r = b.rect;
      const inset = 1.65;
      for (let k = 0; k < 2; k++) {
        const side = (bi + k * 2 + (bi % 3)) % 4;
        const t = cr(0.2, 0.8);
        if (side === 0) spots.push({ x: r.minX + (r.maxX - r.minX) * t, z: r.minZ + inset });
        else if (side === 1) spots.push({ x: r.minX + (r.maxX - r.minX) * t, z: r.maxZ - inset });
        else if (side === 2) spots.push({ x: r.minX + inset, z: r.minZ + (r.maxZ - r.minZ) * t });
        else spots.push({ x: r.maxX - inset, z: r.minZ + (r.maxZ - r.minZ) * t });
      }
    });
    for (const [x, z] of [[15.6, 4], [-15.6, -4], [4, 15.6], [-4, -15.6]] as const) spots.push({ x, z });
    for (const s of spots) {
      if (!tryAdd(box(s.x, s.z, 0.32, 0.32, 0.95), 0.7)) continue;
      const ci = layout.trashCans.length;
      layout.trashCans.push({ x: s.x, z: s.z, rot: crng() * 6.28, variant: ci % 3 });
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + cr(-0.4, 0.4);
        const d = cr(0.85, 1.35);
        const fx = s.x + Math.cos(a) * d;
        const fz = s.z + Math.sin(a) * d;
        if (obs.some((o) => overlaps(box(fx, fz, 0.15, 0.15, 0.1), o, 0.1))) continue;
        layout.food.push({ id: `food_${ci}_${k}`, x: fx, z: fz, kind: Math.floor(crng() * 4) });
      }
    }
  }
  // Decorative hydrants on block corners
  for (const bx of [-75, 0, 75]) {
    for (const bz of [-75, 0, 75]) {
      const cx = bx + (bx === 0 ? 9.2 : 7.2);
      const cz = bz + (bz === 0 ? 9.2 : 7.2);
      if (Math.hypot(cx, cz) > 20) layout.hydrants.push({ x: cx, z: cz, rot: 0, variant: 0 });
    }
  }
  // Fences block movement (thin boxes). Low ones can be jumped over; tall ones only via the gates.
  for (const f of layout.fences) {
    const t = 0.1;
    obs.push({
      minX: Math.min(f.x0, f.x1) - t,
      maxX: Math.max(f.x0, f.x1) + t,
      minZ: Math.min(f.z0, f.z1) - t,
      maxZ: Math.max(f.z0, f.z1) + t,
      height: f.h,
    });
  }
  return layout;
}

export const HUB_LAYOUT: HubLayout = generateHubLayout();
