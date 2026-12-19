import raw from './data/hcm.json';
import type { Bounds } from './movement';

/**
 * The city model's geometry (HCM_Map_Full.glb, read by tools/mapgen/build_glb.py), 1 game metre = 1 model metre.
 * Everything here is translated so that (0, 0) is the spawn point (the square in front of Notre-Dame).
 */
export const MAP_ATTRIBUTION: string = raw.attribution;

type RawLandmark = { id: string; name: string; kind: string; x: number; z: number; hx: number; hz: number; h: number; tint: number; rot?: number; turn?: number; node?: string };
const rawLandmarks = raw.landmarks as RawLandmark[];
const spawnLm = rawLandmarks.find((l) => l.id === 'nguyen_hue')!;
const OX = spawnLm.x;
const OZ = spawnLm.z;
/** Where the game's (0, 0) lies in the city model's own coordinates (the model is placed at -MODEL_ORIGIN). */
export const MODEL_ORIGIN = { x: OX, z: OZ };

const shift = (a: number[]): number[] => a.map((v, i) => Math.round((v - (i % 2 === 0 ? OX : OZ)) * 10) / 10);

export type RoadClass = 'trunk' | 'primary' | 'secondary' | 'tertiary' | 'residential' | 'living_street' | 'pedestrian' | string;
export interface Road {
  cls: RoadClass;
  w: number;
  name: string;
  bridge: boolean;
  oneway: boolean;
  /** Flat x, z, x, z... polyline. */
  p: number[];
}
export const ROADS: Road[] = (raw.roads as { c: string; w: number; n: string; b: number; o: number; p: number[] }[]).map((r) => ({
  cls: r.c,
  w: r.w,
  name: r.n,
  bridge: !!r.b,
  oneway: !!r.o,
  p: shift(r.p),
}));

export const MAP_BOUNDS: Bounds = {
  minX: raw.bounds.minX - OX,
  maxX: raw.bounds.maxX - OX,
  minZ: raw.bounds.minZ - OZ,
  maxZ: raw.bounds.maxZ - OZ,
};

/** True inside the playable map (with a margin from the edge). */
export const inMap = (x: number, z: number, m = 4) => x > MAP_BOUNDS.minX + m && x < MAP_BOUNDS.maxX - m && z > MAP_BOUNDS.minZ + m && z < MAP_BOUNDS.maxZ - m;

export interface GeoLandmark {
  id: string;
  name: string;
  kind: string;
  x: number;
  z: number;
  hx: number;
  hz: number;
  height: number;
  tint: number;
  /** Yaw of the footprint's local x axis (0 for places without a building). */
  rot: number;
  /** How far the model's own mesh of this landmark is turned (radians, about its centre) to face its street. */
  turn: number;
  /** Name of the landmark's node in the city model. */
  node?: string;
}
export const GEO_LANDMARKS: GeoLandmark[] = rawLandmarks.map((l) => ({
  id: l.id,
  name: l.name,
  kind: l.kind,
  x: Math.round((l.x - OX) * 10) / 10,
  z: Math.round((l.z - OZ) * 10) / 10,
  hx: l.hx,
  hz: l.hz,
  height: l.h,
  tint: l.tint,
  rot: l.rot ?? 0,
  turn: l.turn ?? 0,
  node: l.node,
}));

/** One oriented box per building of the model: centre, half extents (hw along local x), yaw, height, kind (0 plain, 1 glass tower, 2 landmark part, 3 loose box). */
export interface GeoBuilding {
  cx: number;
  cz: number;
  hw: number;
  hd: number;
  rot: number;
  h: number;
  k: number;
}
export const GEO_BUILDINGS: GeoBuilding[] = (raw.buildings as number[][]).map(([cx, cz, hw, hd, rot, h, k]) => ({
  cx: Math.round((cx - OX) * 10) / 10,
  cz: Math.round((cz - OZ) * 10) / 10,
  hw,
  hd,
  rot,
  h,
  k,
}));

export interface Park {
  name: string;
  /** Flat polygon. */
  p: number[];
}
export const PARKS: Park[] = (raw.parks as { n: string; p: number[] }[]).map((p) => ({ name: p.n, p: shift(p.p) }));
export const CANALS: { w: number; p: number[] }[] = (raw.canals as { w: number; p: number[] }[]).map((c) => ({ w: c.w, p: shift(c.p) }));
const WATER_RINGS: number[][][] = (raw.water as number[][][]).map((poly) => poly.map(shift));
const DISTRICT_POLYS: Record<string, number[]> = Object.fromEntries(Object.entries(raw.districts as Record<string, number[]>).map(([k, v]) => [k, shift(v)]));

// ------------------------------------------------------------------ road index

const RC = 16;
const bx0 = MAP_BOUNDS.minX - 40;
const bz0 = MAP_BOUNDS.minZ - 40;
const rcols = Math.ceil((MAP_BOUNDS.maxX - MAP_BOUNDS.minX + 80) / RC);
const rrows = Math.ceil((MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ + 80) / RC);
const roadCells: number[][] = Array.from({ length: rcols * rrows }, () => []);
/** Segment table: road index, x0, z0, x1, z1. */
const segs: number[] = [];
ROADS.forEach((r, ri) => {
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const id = segs.length / 5;
    segs.push(ri, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]);
    const pad = r.w / 2 + 4;
    const c0 = Math.max(0, Math.floor((Math.min(r.p[i], r.p[i + 2]) - pad - bx0) / RC));
    const c1 = Math.min(rcols - 1, Math.floor((Math.max(r.p[i], r.p[i + 2]) + pad - bx0) / RC));
    const r0 = Math.max(0, Math.floor((Math.min(r.p[i + 1], r.p[i + 3]) - pad - bz0) / RC));
    const r1 = Math.min(rrows - 1, Math.floor((Math.max(r.p[i + 1], r.p[i + 3]) + pad - bz0) / RC));
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) roadCells[cz * rcols + cx].push(id);
  }
});

export interface RoadHit {
  /** Distance from the road's edge (negative inside the carriageway). */
  edge: number;
  road: number;
  /** Nearest point on the centre line. */
  px: number;
  pz: number;
  /** Unit direction of the nearest segment. */
  tx: number;
  tz: number;
}
const MISS: RoadHit = { edge: Infinity, road: -1, px: 0, pz: 0, tx: 1, tz: 0 };

/** Nearest road edge. `ignore` skips some roads (e.g. footpaths). */
export function nearestRoad(x: number, z: number, ignore?: (r: Road) => boolean): RoadHit {
  const cx = Math.floor((x - bx0) / RC);
  const cz = Math.floor((z - bz0) / RC);
  if (cx < 0 || cz < 0 || cx >= rcols || cz >= rrows) return MISS;
  let best = MISS;
  for (const id of roadCells[cz * rcols + cx]) {
    const o = id * 5;
    const r = ROADS[segs[o]];
    if (ignore && ignore(r)) continue;
    const ax = segs[o + 1], az = segs[o + 2], bx = segs[o + 3], bz = segs[o + 4];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + dx * t, pz = az + dz * t;
    const edge = Math.hypot(x - px, z - pz) - r.w / 2;
    if (edge < best.edge) {
      const l = Math.sqrt(l2) || 1;
      best = { edge, road: segs[o], px, pz, tx: dx / l, tz: dz / l };
    }
  }
  return best;
}
/** Edge distance only. */
export const roadEdge = (x: number, z: number, ignore?: (r: Road) => boolean) => nearestRoad(x, z, ignore).edge;

// ------------------------------------------------------------------ rasters

class Raster {
  readonly cols: number;
  readonly rows: number;
  readonly data: Uint8Array;
  constructor(readonly cs: number, readonly x0: number, readonly z0: number, w: number, h: number) {
    this.cols = Math.ceil(w / cs);
    this.rows = Math.ceil(h / cs);
    this.data = new Uint8Array(this.cols * this.rows);
  }
  at(x: number, z: number): number {
    const c = Math.floor((x - this.x0) / this.cs);
    const r = Math.floor((z - this.z0) / this.cs);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? 0 : this.data[r * this.cols + c];
  }
  cx(c: number) {
    return this.x0 + (c + 0.5) * this.cs;
  }
  cz(r: number) {
    return this.z0 + (r + 0.5) * this.cs;
  }
  /** Even-odd scanline fill of the given rings. */
  fill(rings: number[][], value: number) {
    const xs: number[] = [];
    for (let r = 0; r < this.rows; r++) {
      const z = this.cz(r);
      xs.length = 0;
      for (const ring of rings) {
        const n = ring.length;
        for (let i = 0; i < n; i += 2) {
          const j = (i + 2) % n;
          const z0 = ring[i + 1], z1 = ring[j + 1];
          if ((z0 <= z && z1 > z) || (z1 <= z && z0 > z)) xs.push(ring[i] + ((z - z0) / (z1 - z0)) * (ring[j] - ring[i]));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] - this.x0) / this.cs - 0.5));
        const c1 = Math.min(this.cols - 1, Math.floor((xs[k + 1] - this.x0) / this.cs - 0.5));
        for (let c = c0; c <= c1; c++) this.data[r * this.cols + c] = value;
      }
    }
  }
  /** Stamps a thick polyline. */
  stroke(p: number[], halfW: number, value: number, only?: Raster, onlyValue = 1) {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz;
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - halfW - this.x0) / this.cs));
      const c1 = Math.min(this.cols - 1, Math.floor((Math.max(ax, bx) + halfW - this.x0) / this.cs));
      const r0 = Math.max(0, Math.floor((Math.min(az, bz) - halfW - this.z0) / this.cs));
      const r1 = Math.min(this.rows - 1, Math.floor((Math.max(az, bz) + halfW - this.z0) / this.cs));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = this.cx(c), z = this.cz(r);
          let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= halfW && (!only || only.data[r * only.cols + c] === onlyValue)) this.data[r * this.cols + c] = value;
        }
      }
    }
  }
}

const W = MAP_BOUNDS.maxX - MAP_BOUNDS.minX;
const H = MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ;
const WATER_CS = 4;
const rawWater = new Raster(WATER_CS, MAP_BOUNDS.minX, MAP_BOUNDS.minZ, W, H);
for (const poly of WATER_RINGS) rawWater.fill(poly, 1);
const canalMask = new Raster(WATER_CS, MAP_BOUNDS.minX, MAP_BOUNDS.minZ, W, H);
for (const c of CANALS) canalMask.stroke(c.p, c.w / 2, 1);
for (let i = 0; i < canalMask.data.length; i++) if (canalMask.data[i]) rawWater.data[i] = 1;

/** Wide river (>= 40 m of water in a row): everything east of it is Thu Thiem (District 2). */
const riverEnd = new Float32Array(rawWater.rows).fill(Infinity);
for (let r = 0; r < rawWater.rows; r++) {
  let run = 0;
  for (let c = 0; c < rawWater.cols; c++) {
    if (rawWater.data[r * rawWater.cols + c]) run++;
    else {
      if (run * WATER_CS >= 40) {
        riverEnd[r] = rawWater.cx(c);
        break;
      }
      run = 0;
    }
  }
}

// Bridges: carve the roads that cross water (and any road over a canal) so they stay walkable.
const water = new Raster(WATER_CS, MAP_BOUNDS.minX, MAP_BOUNDS.minZ, W, H);
water.data.set(rawWater.data);
for (const r of ROADS) {
  if (r.bridge) water.stroke(r.p, r.w / 2 + 1, 0, rawWater, 1);
  else if (r.w >= 7) water.stroke(r.p, r.w / 2 + 0.5, 0, canalMask, 1);
}
export const isWater = (x: number, z: number) => water.at(x, z) === 1;

export interface WaterRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
/** Water as rectangles (rows merged horizontally, then vertically): used for collision and drawing. */
export const WATER_RECTS: WaterRect[] = (() => {
  const out: WaterRect[] = [];
  let open = new Map<string, WaterRect>();
  for (let r = 0; r < water.rows; r++) {
    const next = new Map<string, WaterRect>();
    let c = 0;
    while (c < water.cols) {
      if (!water.data[r * water.cols + c]) {
        c++;
        continue;
      }
      let e = c;
      while (e + 1 < water.cols && water.data[r * water.cols + e + 1]) e++;
      const minX = water.x0 + c * WATER_CS;
      const maxX = water.x0 + (e + 1) * WATER_CS;
      const key = `${c}:${e}`;
      const prev = open.get(key);
      if (prev) {
        prev.maxZ = water.z0 + (r + 1) * WATER_CS;
        next.set(key, prev);
      } else {
        const rect = { minX, maxX, minZ: water.z0 + r * WATER_CS, maxZ: water.z0 + (r + 1) * WATER_CS };
        out.push(rect);
        next.set(key, rect);
      }
      c = e + 1;
    }
    open = next;
  }
  return out;
})();

const parkRaster = new Raster(4, MAP_BOUNDS.minX, MAP_BOUNDS.minZ, W, H);
for (const p of PARKS) parkRaster.fill([p.p], 1);
export const isPark = (x: number, z: number) => parkRaster.at(x, z) === 1;

// ------------------------------------------------------------------ districts

export type DistrictId = 'd1' | 'd3' | 'binh_thanh' | 'd2' | 'riverside';
const DCS = 8;
const districtRaster = new Raster(DCS, MAP_BOUNDS.minX, MAP_BOUNDS.minZ, W, H);
const DIST_CODE: Record<string, number> = { d1: 1, d3: 2, binh_thanh: 3, phu_nhuan: 4, d4: 5, d10: 6 };
for (const [name, ring] of Object.entries(DISTRICT_POLYS)) {
  const code = DIST_CODE[name];
  if (code) districtRaster.fill([ring], code);
}
const NAME_BY_CODE: Record<number, DistrictId> = { 1: 'd1', 2: 'd3', 3: 'binh_thanh', 4: 'riverside', 5: 'riverside', 6: 'riverside' };
const SUB_NAME: Record<number, string> = { 4: 'Phú Nhuận', 5: 'District 4', 6: 'District 10' };

export function districtAt(x: number, z: number): DistrictId {
  const code = districtRaster.at(x, z);
  if (code) return NAME_BY_CODE[code];
  const r = Math.floor((z - rawWater.z0) / WATER_CS);
  if (r >= 0 && r < rawWater.rows && x > riverEnd[r]) return 'd2';
  return 'riverside';
}
/** Neighbourhood label for the HUD banner. */
export function zoneNameAt(x: number, z: number): string {
  const code = districtRaster.at(x, z);
  if (code && SUB_NAME[code]) return SUB_NAME[code];
  return '';
}
