import {
  GEO_LANDMARKS,
  MAP_BOUNDS,
  PARKS,
  ROADS,
  WATER_RECTS,
  districtAt,
  inMap,
  isPark,
  isWater,
  nearestRoad,
  roadEdge,
  type DistrictId,
  type Road,
} from './geo';
import { frontOf, type BuildingDef, type BuildingStyle, type FenceSeg, type FoodPiece, type LandmarkKind, type PlacedLandmark, type PropPoint, type Side } from './layoutTypes';
import type { AABB } from './movement';

/**
 * Procedural Ho Chi Minh City on top of the real OSM street network (geo.ts): rough boxy buildings fill the
 * land between the streets; props, landmarks and mission anchors are placed deterministically so the server
 * and the client build the same world.
 */
export const SHOP_SIGNS = ['PHỞ 24', 'CÀ PHÊ SỮA', 'BÁNH MÌ', 'TIỆM THÚ CƯNG', 'BÚN BÒ HUẾ', 'CƠM TẤM', 'TRÀ ĐÁ', 'XE MÁY', 'HỦ TIẾU', 'BÚN RIÊU', 'CHÈ', 'NHÀ THUỐC', 'TẠP HÓA', 'SỬA XE', 'TIỆM VÀNG', 'QUÁN NHẬU', 'BÁNH XÈO', 'PHỞ BÒ', 'CƠM GÀ', 'TRÀ SỮA'];
export const PLAZA_RADIUS = 16;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class RectHash {
  readonly items: AABB[] = [];
  private readonly cells = new Map<number, number[]>();
  private static readonly C = 16;
  private key(cx: number, cz: number) {
    return (cx + 4096) * 8192 + (cz + 4096);
  }
  add(b: AABB) {
    const i = this.items.length;
    this.items.push(b);
    const C = RectHash.C;
    for (let cz = Math.floor(b.minZ / C); cz <= Math.floor(b.maxZ / C); cz++) {
      for (let cx = Math.floor(b.minX / C); cx <= Math.floor(b.maxX / C); cx++) {
        const k = this.key(cx, cz);
        const l = this.cells.get(k);
        if (l) l.push(i);
        else this.cells.set(k, [i]);
      }
    }
  }
  /** Indices of items whose cells touch the (grown) box. */
  query(b: AABB, margin: number): number[] {
    const C = RectHash.C;
    const out = new Set<number>();
    for (let cz = Math.floor((b.minZ - margin) / C); cz <= Math.floor((b.maxZ + margin) / C); cz++) {
      for (let cx = Math.floor((b.minX - margin) / C); cx <= Math.floor((b.maxX + margin) / C); cx++) {
        const l = this.cells.get(this.key(cx, cz));
        if (l) for (const i of l) out.add(i);
      }
    }
    return [...out];
  }
  hits(b: AABB, margin: number): boolean {
    const C = RectHash.C;
    for (let cz = Math.floor((b.minZ - margin) / C); cz <= Math.floor((b.maxZ + margin) / C); cz++) {
      for (let cx = Math.floor((b.minX - margin) / C); cx <= Math.floor((b.maxX + margin) / C); cx++) {
        const l = this.cells.get(this.key(cx, cz));
        if (!l) continue;
        for (const i of l) {
          const o = this.items[i];
          if (b.minX - margin < o.maxX && b.maxX + margin > o.minX && b.minZ - margin < o.maxZ && b.maxZ + margin > o.minZ) return true;
        }
      }
    }
    return false;
  }
}

export interface CityLayout {
  buildings: BuildingDef[];
  trees: PropPoint[];
  lamps: PropPoint[];
  cars: PropPoint[];
  bikes: PropPoint[];
  benches: PropPoint[];
  bins: PropPoint[];
  stalls: PropPoint[];
  /** Saigon pavement food: variant 0 cafe (stools + parasol), 1 banh mi cart, 2 hu tieu cart. */
  streetStalls: PropPoint[];
  hydrants: PropPoint[];
  hurdles: PropPoint[];
  trashCans: PropPoint[];
  food: FoodPiece[];
  fences: FenceSeg[];
  landmarks: PlacedLandmark[];
  poles: { id: string; x: number; z: number }[];
  champion: { x: number; z: number };
  fountain: { x: number; z: number; r: number };
  /** Park used for the statue and the agility course. */
  park: { x: number; z: number; name: string };
  obstacles: AABB[];
}

const HIDDEN: Record<string, true> = { pedestrian: true };
const isMotor = (r: Road) => !HIDDEN[r.cls];

/** Points along a polyline every `step` metres: position, unit direction. */
export function sampleAlong(p: number[], step: number, offset = 0) {
  const out: { x: number; z: number; dx: number; dz: number; d: number }[] = [];
  let carry = offset;
  let total = 0;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    let s = carry;
    while (s < len) {
      out.push({ x: ax + dx * s, z: az + dz * s, dx, dz, d: total + s });
      s += step;
    }
    carry = s - len;
    total += len;
  }
  return out;
}

interface Obb {
  cx: number;
  cz: number;
  hw: number;
  hd: number;
  rot: number;
}
const axes = (o: Obb) => ({ ux: Math.cos(o.rot), uz: -Math.sin(o.rot), vx: Math.sin(o.rot), vz: Math.cos(o.rot) });
const corners = (o: Obb): [number, number][] => {
  const a = axes(o);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => [o.cx + a.ux * o.hw * i + a.vx * o.hd * j, o.cz + a.uz * o.hw * i + a.vz * o.hd * j]);
};
const bboxOf = (o: Obb, height: number): AABB => {
  const c = corners(o);
  const xs = c.map((p) => p[0]);
  const zs = c.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), height };
};
/** Separating-axis test between two oriented footprints, each grown by `margin / 2`. */
export function obbOverlap(a: Obb, b: Obb, margin = 0): boolean {
  const A = axes(a), B = axes(b);
  const ha = [a.hw + margin / 2, a.hd + margin / 2];
  const hb = [b.hw + margin / 2, b.hd + margin / 2];
  const dx = b.cx - a.cx, dz = b.cz - a.cz;
  for (const [ax, az] of [[A.ux, A.uz], [A.vx, A.vz], [B.ux, B.uz], [B.vx, B.vz]]) {
    const ra = ha[0] * Math.abs(A.ux * ax + A.uz * az) + ha[1] * Math.abs(A.vx * ax + A.vz * az);
    const rb = hb[0] * Math.abs(B.ux * ax + B.uz * az) + hb[1] * Math.abs(B.vx * ax + B.vz * az);
    if (Math.abs(dx * ax + dz * az) > ra + rb) return false;
  }
  return true;
}
/** Collider for a footprint: one box when it is axis-aligned, else a staircase of thin strips that covers it. */
function slicesOf(o: Obb, height: number): AABB[] {
  const bb = bboxOf(o, height);
  const s = Math.abs(Math.sin(2 * o.rot));
  if (s < 0.03) return [bb];
  const poly = corners(o);
  const out: AABB[] = [];
  const W = 2;
  for (let x = bb.minX; x < bb.maxX - 0.01; x += W) {
    const xa = x, xb = Math.min(bb.maxX, x + W);
    let pts = poly;
    for (const [keep, lim] of [[1, xa], [-1, xb]] as const) {
      const next: [number, number][] = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        const pin = keep * (p[0] - lim) >= 0, qin = keep * (q[0] - lim) >= 0;
        if (pin) next.push(p);
        if (pin !== qin) {
          const t = (lim - p[0]) / (q[0] - p[0]);
          next.push([lim, p[1] + (q[1] - p[1]) * t]);
        }
      }
      pts = next;
      if (!pts.length) break;
    }
    if (pts.length < 3) continue;
    const zs = pts.map((p) => p[1]);
    out.push({ minX: xa, maxX: xb, minZ: Math.min(...zs), maxZ: Math.max(...zs), height });
  }
  return out.length ? out : [bb];
}

export function generateCity(seed = 20260901): CityLayout {
  const rng = mulberry32(seed);
  const rand = (a: number, b: number) => a + rng() * (b - a);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rng() * a.length)];
  const hash = new RectHash();
  const L: CityLayout = {
    buildings: [], trees: [], lamps: [], cars: [], bikes: [], benches: [], bins: [], stalls: [], streetStalls: [], hydrants: [], hurdles: [],
    trashCans: [], food: [], fences: [], landmarks: [], poles: [], champion: { x: 0, z: 0 }, fountain: { x: 0, z: -9, r: 2.6 },
    park: { x: 0, z: 0, name: '' }, obstacles: hash.items,
  };

  // Water is solid (bridges are carved out of it in geo.ts).
  for (const w of WATER_RECTS) hash.add({ ...w, height: 3 });

  const RES: { x: number; z: number; r: number }[] = [{ x: 0, z: 0, r: PLAZA_RADIUS + 3 }];
  const inBounds = (b: AABB) => b.minX > MAP_BOUNDS.minX + 2 && b.maxX < MAP_BOUNDS.maxX - 2 && b.minZ > MAP_BOUNDS.minZ + 2 && b.maxZ < MAP_BOUNDS.maxZ - 2;
  const reserved = (b: AABB) => RES.some((r) => b.minX - r.r < r.x && b.maxX + r.r > r.x && b.minZ - r.r < r.z && b.maxZ + r.r > r.z);
  const box = (x: number, z: number, hx: number, hz: number, h: number): AABB => ({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, height: h });
  /** Adds a collider if the spot is free (not on a road or water, not overlapping anything). */
  const tryAdd = (b: AABB, margin = 0.3, minEdge = 0.2): boolean => {
    if (!inBounds(b) || reserved(b) || hash.hits(b, margin)) return false;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    if (roadEdge(cx, cz) < minEdge || isWater(cx, cz)) return false;
    hash.add(b);
    return true;
  };
  /** Rect (corners + edge midpoints + centre) clear of roads, water and parks. */
  const clearOfRoads = (b: AABB, minEdge: number, parks = true): boolean => {
    const xs = [b.minX, (b.minX + b.maxX) / 2, b.maxX];
    const zs = [b.minZ, (b.minZ + b.maxZ) / 2, b.maxZ];
    for (const x of xs) {
      for (const z of zs) {
        if (isWater(x, z) || (parks && isPark(x, z)) || roadEdge(x, z) < minEdge) return false;
      }
    }
    return true;
  };

  // ---------------------------------------------------------------- landmarks
  const kindOf = (k: string): LandmarkKind => k as LandmarkKind;
  for (const g of GEO_LANDMARKS) {
    const lm: PlacedLandmark = { id: g.id, name: g.name, kind: kindOf(g.kind), x: g.x, z: g.z, hx: g.hx, hz: g.hz, rot: 0, height: g.height, tint: g.tint };
    if (g.hx > 0) {
      // Turn the building to face the nearest street, like every other building.
      const h0 = nearestRoad(g.x, g.z);
      let rot = Math.atan2(-h0.tz, h0.tx);
      if (Math.sin(rot) * (h0.px - g.x) + Math.cos(rot) * (h0.pz - g.z) < 0) rot += Math.PI;
      const quarter = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2);
      if (Math.abs(rot - quarter) < 0.05) rot = quarter;
      lm.rot = rot;
      const fits = (x: number, z: number) => {
        const o: Obb = { cx: x, cz: z, hw: g.hx + 1.5, hd: g.hz + 1.5, rot };
        const bb = bboxOf(o, 0);
        const a = axes(o);
        for (const i of [-1, 0, 1]) {
          for (const j of [-1, 0, 1]) {
            const px = x + a.ux * o.hw * i + a.vx * o.hd * j;
            const pz = z + a.uz * o.hw * i + a.vz * o.hd * j;
            if (isWater(px, pz) || roadEdge(px, pz) < 1.5) return false;
          }
        }
        return !hash.hits(bb, 2) && !reserved(bb) && inBounds(bb);
      };
      let done = false;
      for (let r = 0; r <= 40 && !done; r += 2) {
        for (let a = 0; a < (r === 0 ? 1 : 16) && !done; a++) {
          const x = g.x + Math.cos((a / 16) * Math.PI * 2) * r;
          const z = g.z + Math.sin((a / 16) * Math.PI * 2) * r;
          if (fits(x, z)) {
            lm.x = Math.round(x * 10) / 10;
            lm.z = Math.round(z * 10) / 10;
            done = true;
          }
        }
      }
      for (const sl of slicesOf({ cx: lm.x, cz: lm.z, hw: g.hx, hd: g.hz, rot }, g.height)) hash.add(sl);
      // Keep a lane from the front door to the nearest street free of buildings, so it can be reached on foot.
      const f = frontOf(lm);
      const road = nearestRoad(f.x, f.z);
      if (road.road >= 0 && road.edge < 80) {
        const dx = road.px - f.x, dz = road.pz - f.z;
        const len = Math.hypot(dx, dz);
        for (let t = 0; t < len; t += 3) RES.push({ x: f.x + (dx / len) * t, z: f.z + (dz / len) * t, r: 2.8 });
      }
    }
    L.landmarks.push(lm);
  }

  // ---------------------------------------------------------------- sidewalk candidates near the spawn
  const curbPoints: { x: number; z: number; r: number; ang: number }[] = [];
  for (const road of ROADS) {
    if (road.bridge) continue;
    for (const s of sampleAlong(road.p, 7)) {
      for (const side of [1, -1]) {
        const x = s.x - s.dz * side * (road.w / 2 + 0.9);
        const z = s.z + s.dx * side * (road.w / 2 + 0.9);
        const r = Math.hypot(x, z);
        if (r < 28 || r > 130) continue;
        if (roadEdge(x, z) < 0.3 || isWater(x, z) || hash.hits(box(x, z, 0.5, 0.5, 1), 1)) continue;
        curbPoints.push({ x, z, r, ang: Math.atan2(z, x) });
      }
    }
  }
  // Six hydrants for the Mark Your Territory mission, one per 60-degree sector, ~70 m out.
  for (let k = 0; k < 6; k++) {
    const lo = -Math.PI + (k / 6) * Math.PI * 2;
    const hi = lo + Math.PI / 3;
    const inSector = curbPoints.filter((c) => c.ang >= lo && c.ang < hi && L.poles.every((p) => Math.hypot(p.x - c.x, p.z - c.z) > 25));
    inSector.sort((a, b) => Math.abs(a.r - 70) - Math.abs(b.r - 70));
    const c = inSector[0] ?? curbPoints.filter((q) => L.poles.every((p) => Math.hypot(p.x - q.x, p.z - q.z) > 12))[k];
    if (c) {
      L.poles.push({ id: `hub_pole_${k + 1}`, x: Math.round(c.x * 10) / 10, z: Math.round(c.z * 10) / 10 });
      RES.push({ x: c.x, z: c.z, r: 2.5 });
    }
  }
  // The champion stands ~40 m from the spawn on a quiet kerb.
  {
    const c = curbPoints.filter((q) => L.poles.every((p) => Math.hypot(p.x - q.x, p.z - q.z) > 15)).sort((a, b) => Math.abs(a.r - 40) - Math.abs(b.r - 40))[0] ?? { x: 40, z: 0 };
    L.champion = { x: Math.round(c.x * 10) / 10, z: Math.round(c.z * 10) / 10 };
    RES.push({ x: c.x, z: c.z, r: 4 });
  }

  // ---------------------------------------------------------------- buildings
  const STEP = 6.5;
  const dens: Record<DistrictId, number> = { d1: 0.95, d3: 1, binh_thanh: 0.9, d2: 0.5, riverside: 0.85 };
  const style = (d: DistrictId, r: number): { style: BuildingStyle; floors: number } => {
    const roll = rng();
    const fl = (a: number, b: number) => Math.round(rand(a, b));
    switch (d) {
      case 'd1':
        if (r < 420) {
          if (roll < 0.22) return { style: 'glass', floors: fl(6, 14) };
          if (roll < 0.45) return { style: 'stucco', floors: fl(4, 7) };
          if (roll < 0.72) return { style: 'shop', floors: fl(3, 5) };
          return { style: 'brick', floors: fl(3, 6) };
        }
        return roll < 0.5 ? { style: 'tube', floors: fl(3, 5) } : roll < 0.8 ? { style: 'shop', floors: fl(3, 4) } : { style: 'stucco', floors: fl(4, 6) };
      case 'd3':
        return roll < 0.55 ? { style: 'tube', floors: fl(3, 5) } : roll < 0.7 ? { style: 'house', floors: fl(2, 3) } : roll < 0.9 ? { style: 'shop', floors: fl(3, 4) } : { style: 'stucco', floors: fl(3, 5) };
      case 'binh_thanh':
        return roll < 0.4 ? { style: 'tube', floors: fl(2, 4) } : roll < 0.65 ? { style: 'house', floors: fl(2, 3) } : roll < 0.8 ? { style: 'warehouse', floors: fl(1, 2) } : roll < 0.93 ? { style: 'shop', floors: fl(2, 4) } : { style: 'glass', floors: fl(8, 16) };
      case 'd2':
        return roll < 0.18 ? { style: 'glass', floors: fl(10, 22) } : roll < 0.5 ? { style: 'warehouse', floors: fl(1, 2) } : roll < 0.8 ? { style: 'shop', floors: fl(2, 4) } : { style: 'house', floors: fl(2, 3) };
      default:
        return roll < 0.45 ? { style: 'tube', floors: fl(3, 5) } : roll < 0.7 ? { style: 'shop', floors: fl(2, 4) } : roll < 0.85 ? { style: 'warehouse', floors: fl(1, 2) } : { style: 'house', floors: fl(2, 3) };
    }
  };
  let bi = 0;
  const CLEAR = 1.8;
  const obbs: Obb[] = [];
  const bhash = new RectHash();
  const pendingSlices: AABB[] = [];
  /** Footprint (corners, edge midpoints, centre) clear of roads, water and parks. */
  const footClear = (o: Obb): boolean => {
    const a = axes(o);
    for (const i of [-1, 0, 1]) {
      for (const j of [-1, 0, 1]) {
        const x = o.cx + a.ux * o.hw * i + a.vx * o.hd * j;
        const z = o.cz + a.uz * o.hw * i + a.vz * o.hd * j;
        if (isWater(x, z) || isPark(x, z) || roadEdge(x, z) < CLEAR) return false;
      }
    }
    return true;
  };
  const footFree = (o: Obb, height: number): boolean => {
    const bb = bboxOf(o, height);
    if (!inBounds(bb) || reserved(bb) || hash.hits(bb, 0.6) || !footClear(o)) return false;
    for (const i of bhash.query(bb, 2)) if (obbOverlap(o, obbs[i], 1.4)) return false;
    return true;
  };
  // Two interleaved passes: the second fills the gaps the first left between buildings.
  for (const pass of [0, 1]) for (let gx = MAP_BOUNDS.minX + 6 + pass * STEP * 0.5; gx < MAP_BOUNDS.maxX - 6; gx += STEP) {
    for (let gz = MAP_BOUNDS.minZ + 6 + pass * STEP * 0.5; gz < MAP_BOUNDS.maxZ - 6; gz += STEP) {
      const x = gx + rand(-1.4, 1.4);
      const z = gz + rand(-1.4, 1.4);
      if (isWater(x, z) || isPark(x, z)) continue;
      const hit = nearestRoad(x, z);
      if (hit.edge > 70) continue;
      const d = districtAt(x, z);
      const p = (hit.edge < 14 ? 0.95 : hit.edge < 30 ? 0.8 : 0.35) * dens[d];
      if (rng() > p) continue;
      // Orientation: facade parallel to the street, door facing it.
      let rot = Math.atan2(-hit.tz, hit.tx);
      const vx = Math.sin(rot), vz = Math.cos(rot);
      if (vx * (hit.px - x) + vz * (hit.pz - z) < 0) rot += Math.PI;
      const quarter = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2);
      if (Math.abs(rot - quarter) < 0.05) rot = quarter; // street already on the grid: stay exactly square
      const st = style(d, Math.hypot(x, z));
      const narrow = st.style === 'tube' || st.style === 'shop' || st.style === 'house';
      const fw = st.style === 'glass' ? rand(7, 9) : narrow ? rand(4.2, 6) : rand(6, 9);
      const dp = st.style === 'glass' ? rand(8, 10) : narrow ? rand(8, 11) : rand(7, 10);
      const floors = st.floors;
      const height = st.style === 'house' ? floors * 3 + 0.5 : Math.max(floors * (st.style === 'tube' ? 3.4 : 3.2), st.style === 'shop' || st.style === 'tube' ? 4.4 : 3.2);
      // Small lots first try a smaller footprint.
      let sc = 1;
      const at = (cx: number, cz: number): Obb => ({ cx, cz, hw: (fw * Math.max(sc, 0.8)) / 2, hd: (dp * sc) / 2, rot });
      let o = at(x, z);
      let fits = false;
      for (sc of [1, 0.75, 0.55]) {
        o = at(x, z);
        if (footFree(o, height)) {
          fits = true;
          break;
        }
      }
      if (!fits) continue;
      // Slide toward the street so the shopfronts line the kerb.
      const sx = Math.sin(rot), sz = Math.cos(rot);
      for (let k = 0; k < 14; k++) {
        const n = at(o.cx + sx * 0.6, o.cz + sz * 0.6);
        if (!footFree(n, height)) break;
        o = n;
      }
      const bb = bboxOf(o, height);
      const shop = st.style === 'shop' || st.style === 'tube';
      const front: Side = Math.abs(sx) > Math.abs(sz) ? (sx > 0 ? 'e' : 'w') : sz > 0 ? 's' : 'n';
      L.buildings.push({
        ...bb,
        id: `b${bi++}`,
        style: st.style,
        floors,
        tint: Math.floor(rng() * 6),
        front,
        cx: o.cx,
        cz: o.cz,
        hw: o.hw,
        hd: o.hd,
        rot: o.rot,
        sign: shop ? pick(SHOP_SIGNS) : undefined,
        awning: shop ? Math.floor(rng() * 5) : undefined,
      });
      obbs.push(o);
      bhash.add(bb);
      pendingSlices.push(...slicesOf(o, height));
    }
  }
  for (const sl of pendingSlices) hash.add(sl);

  // ---------------------------------------------------------------- park: trees, statue, agility course
  const polyInfo = PARKS.map((p) => {
    let a = 0, cx = 0, cz = 0;
    const n = p.p.length;
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n;
      const cr = p.p[i] * p.p[j + 1] - p.p[j] * p.p[i + 1];
      a += cr;
      cx += (p.p[i] + p.p[j]) * cr;
      cz += (p.p[i + 1] + p.p[j + 1]) * cr;
    }
    a /= 2;
    return { name: p.name, area: Math.abs(a), x: a ? cx / (6 * a) : p.p[0], z: a ? cz / (6 * a) : p.p[1] };
  });
  const candidates = polyInfo.filter((p) => p.area > 700 && isPark(p.x, p.z)).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  // Agility course: in the nearest park with room for a row of five hurdles on grass; the statue stands in the middle.
  let course: { x: number; z: number }[] = [];
  let chosen = candidates[0] ?? polyInfo[0];
  for (const cand of candidates) {
    let found: { x: number; z: number }[] | null = null;
    for (let r = 6; r < 40 && !found; r += 2) {
      for (let a = 0; a < 12 && !found; a++) {
        const x0 = cand.x + Math.cos((a / 12) * Math.PI * 2) * r;
        const z0 = cand.z + Math.sin((a / 12) * Math.PI * 2) * r;
        const spots = [0, 1, 2, 3, 4].map((k) => ({ x: x0 + k * 3.4, z: z0 }));
        if (spots.every((q) => isPark(q.x, q.z) && roadEdge(q.x, q.z) > 2 && !hash.hits(box(q.x, q.z, 1.2, 0.5, 1), 0.3))) found = spots;
      }
    }
    if (found && isPark(cand.x, cand.z) && !hash.hits(box(cand.x, cand.z, 2, 2, 1), 0.3)) {
      course = found;
      chosen = cand;
      break;
    }
  }
  L.park = { x: Math.round(chosen.x), z: Math.round(chosen.z), name: chosen.name || 'City Park' };
  for (const q of course) {
    hash.add(box(q.x, q.z, 0.9, 0.12, 0.5));
    L.hurdles.push({ x: q.x, z: q.z, rot: 0, variant: 0 });
  }
  RES.push({ x: L.park.x, z: L.park.z, r: 6 });
  hash.add(box(L.park.x, L.park.z, 1.6, 1.6, 5)); // statue plinth
  for (let gx = MAP_BOUNDS.minX; gx < MAP_BOUNDS.maxX; gx += 8) {
    for (let gz = MAP_BOUNDS.minZ; gz < MAP_BOUNDS.maxZ; gz += 8) {
      const x = gx + rand(-2, 2), z = gz + rand(-2, 2);
      if (!isPark(x, z) || roadEdge(x, z) < 3 || rng() > 0.45) continue;
      if (Math.hypot(x - L.park.x, z - L.park.z) < 30) continue;
      if (tryAdd(box(x, z, 0.3, 0.3, 4), 1.2)) L.trees.push({ x, z, rot: rng() * 6.28, variant: Math.floor(rng() * 3) });
    }
  }

  // ---------------------------------------------------------------- street furniture along the roads
  const curb = (road: Road, s: { x: number; z: number; dx: number; dz: number }, side: number, off: number) => ({
    x: s.x - s.dz * side * (road.w / 2 + off),
    z: s.z + s.dx * side * (road.w / 2 + off),
  });
  let flip = 0;
  for (const road of ROADS) {
    if (road.bridge) continue;
    const major = road.cls === 'trunk' || road.cls === 'primary' || road.cls === 'secondary' || road.cls === 'tertiary';
    for (const s of sampleAlong(road.p, major ? 22 : 30, rand(0, 10))) {
      const r = Math.hypot(s.x, s.z);
      flip++;
      const side = flip % 2 ? 1 : -1;
      if (major || r < 450) {
        if (r < 600 && flip % 3 !== 0) {
          const q = curb(road, s, side, 0.9);
          if (Math.hypot(q.x, q.z) > PLAZA_RADIUS + 3 && tryAdd(box(q.x, q.z, 0.2, 0.2, 5), 0.3, 0.3)) L.lamps.push({ x: q.x, z: q.z, rot: side > 0 ? Math.PI : 0, variant: 0 });
        }
        if (major && rng() < 0.55 && road.cls !== 'pedestrian') {
          const q = curb(road, s, -side, 1.1);
          if (tryAdd(box(q.x, q.z, 0.3, 0.3, 4), 0.6, 0.5)) L.trees.push({ x: q.x, z: q.z, rot: rng() * 6.28, variant: Math.floor(rng() * 3) });
        }
      }
    }
  }
  // Decorative hydrants, parked bikes and cars near the centre.
  for (const road of ROADS) {
    if (road.bridge || road.cls === 'trunk' || road.cls === 'primary') continue;
    const rot = (s: { dx: number; dz: number }) => Math.atan2(s.dx, s.dz);
    for (const s of sampleAlong(road.p, 36, rand(0, 20))) {
      const r = Math.hypot(s.x, s.z);
      if (r > 520 || r < 30) continue;
      const roll = rng();
      const side = rng() < 0.5 ? 1 : -1;
      if (roll < 0.2) {
        const q = curb(road, s, side, 0.8);
        if (tryAdd(box(q.x, q.z, 0.25, 0.25, 0.8), 0.3, 0.3)) L.hydrants.push({ x: q.x, z: q.z, rot: 0, variant: 0 });
      } else if (roll < 0.55) {
        const q = curb(road, s, side, 1.2);
        for (let m = 0; m < 3; m++) {
          const x = q.x + s.dx * m * 0.8, z = q.z + s.dz * m * 0.8;
          if (tryAdd(box(x, z, 0.5, 0.5, 1.0), 0.15, 0.3)) L.bikes.push({ x, z, rot: rot(s), variant: Math.floor(rng() * 8) });
        }
      } else if (roll < 0.66 && road.w >= 9) {
        const q = curb(road, s, side, 1.8);
        if (tryAdd(box(q.x, q.z, 1.4, 1.4, 1.5), 0.5, 0.2)) L.cars.push({ x: q.x, z: q.z, rot: rot(s), variant: Math.floor(rng() * 8) });
      }
    }
  }

  // ---------------------------------------------------------------- plaza: fountain, benches
  hash.add(box(L.fountain.x, L.fountain.z, L.fountain.r, L.fountain.r, 1.2));
  for (const [x, z] of [[-9, 6], [9, 6], [-9, -2], [9, -2], [0, 12], [0, -16]] as const) {
    const bb = box(x, z, 0.9, 0.35, 0.9);
    if (!hash.hits(bb, 0.3) && (hash.add(bb), true)) L.benches.push({ x, z, rot: z === 12 || z === -16 ? 0 : Math.PI / 2, variant: 0 });
  }

  // ---------------------------------------------------------------- market stalls round Ben Thanh
  const bt = L.landmarks.find((l) => l.id === 'ben_thanh');
  if (bt) {
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      const x = bt.x + Math.cos(a) * (bt.hx + 5.5);
      const z = bt.z + Math.sin(a) * (bt.hz + 5.5);
      if (tryAdd(box(x, z, 1.4, 1.0, 2.2), 0.6, 0.6)) L.stalls.push({ x, z, rot: Math.round(a / (Math.PI / 2)) * (Math.PI / 2), variant: k % 3 });
    }
  }

  // ---------------------------------------------------------------- Saigon street food on the pavements
  {
    const srng = mulberry32(seed + 7);
    let n = 0;
    for (const road of ROADS) {
      if (road.bridge || road.cls === 'trunk' || road.cls === 'trunk_link') continue;
      if (road.w < 6) continue;
      for (const s of sampleAlong(road.p, 34, srng() * 34)) {
        if (n >= 900) break;
        const r = Math.hypot(s.x, s.z);
        if (r < PLAZA_RADIUS + 6 || !inMap(s.x, s.z) || srng() > (r < 350 ? 0.8 : r < 900 ? 0.4 : 0.2)) continue;
        const side = srng() < 0.5 ? 1 : -1;
        const q = curb(road, s, side, 2.4);
        const variant = Math.floor(srng() * 3);
        if (tryAdd(box(q.x, q.z, 1.1, 1.1, 1.5), 0.4, 0.3)) {
          L.streetStalls.push({ x: q.x, z: q.z, rot: Math.atan2(s.dz * side, -s.dx * side), variant });
          n++;
        }
      }
    }
  }

  // ---------------------------------------------------------------- trash cans with food scraps
  {
    const crng = mulberry32(seed + 99);
    const cr = (a: number, b: number) => a + crng() * (b - a);
    const spots: { x: number; z: number }[] = [];
    for (const [x, z] of [[15.6, 4], [-15.6, -4], [4, 15.6], [-4, -15.6]] as const) spots.push({ x, z });
    let n = 0;
    for (const road of ROADS) {
      if (road.bridge || road.cls === 'trunk') continue;
      for (const s of sampleAlong(road.p, 45, cr(0, 30))) {
        if (Math.hypot(s.x, s.z) > 500) continue;
        const q = curb(road, s, n++ % 2 ? 1 : -1, 1.1);
        spots.push(q);
      }
    }
    spots.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    for (const s of spots.slice(0, 260)) {
      const can = box(s.x, s.z, 0.32, 0.32, 0.95);
      // The four plaza cans sit inside the reserved plaza circle, so they skip that check.
      const inPlaza = Math.hypot(s.x, s.z) < PLAZA_RADIUS + 1;
      if (inPlaza) {
        if (hash.hits(can, 0.4)) continue;
        hash.add(can);
      } else if (!tryAdd(can, 0.4, 0.3)) continue;
      const ci = L.trashCans.length;
      L.trashCans.push({ x: s.x, z: s.z, rot: crng() * 6.28, variant: ci % 3 });
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + cr(-0.4, 0.4);
        const d = cr(0.85, 1.35);
        const fx = s.x + Math.cos(a) * d;
        const fz = s.z + Math.sin(a) * d;
        if (hash.hits(box(fx, fz, 0.15, 0.15, 0.1), 0.1)) continue;
        L.food.push({ id: `food_${ci}_${k}`, x: fx, z: fz, kind: Math.floor(crng() * 4) });
      }
    }
  }
  return L;
}

export const CITY: CityLayout = generateCity();
export { isMotor };
