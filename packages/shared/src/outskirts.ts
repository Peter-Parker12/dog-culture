import { HUB_LAYOUT, type BuildingDef, type FenceSeg, type PropPoint, type Rect } from './hubLayout';
import { buildObstacleGrid, type AABB, type Bounds } from './movement';

/**
 * Everything outside the city, deterministic and shared by server (colliders) and client (rendering):
 *   east   - the forest, with a campsite and a pond, behind Paw Creek
 *   south  - the suburbs, then Whisker River, then farmland
 *   north / west - countryside: farms, fields, a windmill, Meadow Brook and a lake
 * Roads leave the city on the same lines as the city roads.
 */
export const WORLD_HALF = 450;
export const WORLD_BOUNDS: Bounds = { minX: -WORLD_HALF, maxX: WORLD_HALF, minZ: -WORLD_HALF, maxZ: WORLD_HALF };

export interface WaterBody {
  id: string;
  name: string;
  kind: 'river' | 'brook' | 'pond' | 'lake';
  /** Rivers and brooks are made of straight rectangles; ponds and lakes are circles. */
  rects: Rect[];
  circle?: { x: number; z: number; r: number };
}
export interface Bridge {
  id: string;
  rect: Rect;
  /** Direction of travel over the bridge. */
  axis: 'x' | 'z';
}
export interface RoadSeg {
  rect: Rect;
  kind: 'asphalt' | 'dirt';
}
export interface FieldDef {
  rect: Rect;
  /** 0 wheat, 1 corn, 2 plowed, 3 pasture */
  crop: number;
}
export interface TreePoint {
  x: number;
  z: number;
  s: number;
  variant: number;
}
export interface Landmark {
  id: string;
  name: string;
  x: number;
  z: number;
}
export interface OutskirtsLayout {
  trees: TreePoint[];
  /** Decorative trees along the world edge (no collision: the bounds stop you). */
  borderTrees: TreePoint[];
  rocks: { x: number; z: number; s: number }[];
  buildings: BuildingDef[];
  fences: FenceSeg[];
  water: WaterBody[];
  bridges: Bridge[];
  roads: RoadSeg[];
  fields: FieldDef[];
  haybales: PropPoint[];
  silos: { x: number; z: number; r: number; h: number }[];
  windmill: { x: number; z: number };
  campsite: { x: number; z: number; r: number };
  logs: PropPoint[];
  tents: PropPoint[];
  zones: { id: string; name: string; rect: Rect }[];
  landmarks: Landmark[];
  farms: { id: string; name: string; cx: number; cz: number }[];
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

const R = (minX: number, maxX: number, minZ: number, maxZ: number): Rect => ({ minX, maxX, minZ, maxZ });
const inRect = (r: Rect, x: number, z: number, m = 0) => x > r.minX - m && x < r.maxX + m && z > r.minZ - m && z < r.maxZ + m;
const rectsTouch = (a: Rect, b: Rect, m = 0) => a.minX - m < b.maxX && a.maxX + m > b.minX && a.minZ - m < b.maxZ && a.maxZ + m > b.minZ;
const WATER_H = 50;
const box = (x: number, z: number, hx: number, hz: number, height: number): AABB => ({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, height });

/** Suburb block grid (shared with the pedestrian routes). */
export const SUBURB_COLS: [number, number][] = [[-150, -81], [-69, -8], [8, 69], [81, 150]];
export const SUBURB_ROWS: [number, number][] = [[158, 185.5], [194.5, 240.5], [249.5, 295.5], [304.5, 330]];

export const CITY_RECT = R(-152, 152, -152, 152);
export const SUBURB_RECT = R(-152, 152, 152, 335);
export const FOREST_RECT = R(184, WORLD_HALF, -WORLD_HALF, WORLD_HALF);

export function generateOutskirts(seed = 20260702): OutskirtsLayout {
  const rng = mulberry32(seed);
  const rand = (a: number, b: number) => a + rng() * (b - a);
  const L: OutskirtsLayout = {
    trees: [], borderTrees: [], rocks: [], buildings: [], fences: [], water: [], bridges: [], roads: [], fields: [],
    haybales: [], silos: [], windmill: { x: -200, z: -250 }, campsite: { x: 330, z: 60, r: 17 }, logs: [], tents: [],
    zones: [], landmarks: [], farms: [], obstacles: [],
  };
  const obs = L.obstacles;

  L.zones.push(
    { id: 'city', name: 'Doghouse Alley', rect: CITY_RECT },
    { id: 'suburbs', name: 'Barkley Suburbs', rect: SUBURB_RECT },
    { id: 'forest', name: 'Whistling Woods', rect: FOREST_RECT },
  );

  // ------------------------------------------------------------ roads
  const road = (rect: Rect, kind: RoadSeg['kind']) => L.roads.push({ rect, kind });
  const CITY_ROADS: [number, number][] = [[-75, 12], [0, 16], [75, 12]];
  // Suburb avenues continue the city's three north-south roads; cross streets every ~55 m.
  for (const [c, w] of CITY_ROADS) road(R(c - w / 2, c + w / 2, 150, 342), 'asphalt');
  const crossZ = [190, 245, 300];
  for (const z of crossZ) road(R(-150, 150, z - 4.5, z + 4.5), 'asphalt');
  // City exits as dirt roads, north / west / east / south of the suburbs.
  for (const [c, w] of CITY_ROADS) {
    const hw = Math.min(w, 8) / 2;
    road(R(c - hw, c + hw, -WORLD_HALF, -150), 'dirt'); // north
    road(R(-WORLD_HALF, -150, c - hw, c + hw), 'dirt'); // west
    road(R(150, WORLD_HALF, c - hw, c + hw), 'dirt'); // east (through the creek bridges into the forest)
    road(R(c - hw, c + hw, 347, WORLD_HALF), 'dirt'); // south of the river
  }

  // ------------------------------------------------------------ water and bridges
  const waterRects: Rect[] = [];
  const addRiver = (id: string, name: string, kind: WaterBody['kind'], axis: 'x' | 'z', lo: number, hi: number, c0: number, c1: number, bridges: { c: number; w: number }[], fords: [number, number][] = []) => {
    // Water strip spanning [lo,hi] along `axis`, thickness c0..c1 across. Gaps for bridges and fords.
    const gaps = [...bridges.map((b) => [b.c - b.w / 2, b.c + b.w / 2] as [number, number]), ...fords].sort((a, b) => a[0] - b[0]);
    const rects: Rect[] = [];
    let cur = lo;
    for (const [g0, g1] of gaps) {
      if (g0 > cur) rects.push(axis === 'z' ? R(c0, c1, cur, g0) : R(cur, g0, c0, c1));
      cur = Math.max(cur, g1);
    }
    if (hi > cur) rects.push(axis === 'z' ? R(c0, c1, cur, hi) : R(cur, hi, c0, c1));
    for (const r of rects) obs.push({ ...r, height: WATER_H });
    // Visual water covers the full strip (bridges are drawn above it; fords are shallow water you can wade through).
    const full = axis === 'z' ? R(c0, c1, lo, hi) : R(lo, hi, c0, c1);
    L.water.push({ id, name, kind, rects: [full] });
    waterRects.push(full);
    for (const b of bridges) {
      const rect = axis === 'z' ? R(c0 - 2, c1 + 2, b.c - b.w / 2, b.c + b.w / 2) : R(b.c - b.w / 2, b.c + b.w / 2, c0 - 2, c1 + 2);
      L.bridges.push({ id: `${id}_br_${b.c}`, rect, axis: axis === 'z' ? 'x' : 'z' });
    }
  };
  // Paw Creek: north-south, between the city and the forest.
  const creekBridges = [-260, -160, -75, 0, 75, 150, 260].map((c) => ({ c, w: c === 0 ? 16 : Math.abs(c) === 75 ? 12 : 6 }));
  addRiver('paw_creek', 'Paw Creek', 'river', 'z', -WORLD_HALF, WORLD_HALF, 170, 182, creekBridges);
  // Whisker River: east-west, south of the suburbs; joins the creek.
  addRiver('whisker_river', 'Whisker River', 'river', 'x', -WORLD_HALF, 170, 335, 347, [-300, -75, 0, 75].map((c) => ({ c, w: c === 0 ? 16 : Math.abs(c) === 75 ? 12 : 6 })));
  // Meadow Brook: winds through the north-western countryside, with a ford you can wade across.
  addRiver('meadow_brook_1', 'Meadow Brook', 'brook', 'x', -WORLD_HALF, -117, -283, -277, []);
  addRiver('meadow_brook_2', 'Meadow Brook', 'brook', 'z', -283, -197, -123, -117, [], [[-243, -229]]);
  addRiver('meadow_brook_3', 'Meadow Brook', 'brook', 'x', -123, 170, -203, -197, [{ c: 0, w: 12 }, { c: 75, w: 12 }, { c: -75, w: 12 }]);
  // Round water: strips approximate the circle for collision.
  const addRound = (id: string, name: string, kind: 'pond' | 'lake', x: number, z: number, r: number) => {
    const step = 3;
    for (let dz = -r; dz < r; dz += step) {
      const zc = dz + step / 2;
      const hx = Math.sqrt(Math.max(0, r * r - zc * zc));
      if (hx > 0.5) obs.push({ minX: x - hx, maxX: x + hx, minZ: z + dz, maxZ: z + dz + step, height: WATER_H });
    }
    L.water.push({ id, name, kind, rects: [], circle: { x, z, r } });
  };
  addRound('whistle_pond', 'Whistle Pond', 'pond', 265, -110, 20);
  addRound('bone_lake', 'Bone Lake', 'lake', -300, 170, 40);

  const nearWater = (x: number, z: number, m: number) =>
    waterRects.some((r) => inRect(r, x, z, m)) ||
    L.water.some((w) => w.circle && Math.hypot(x - w.circle.x, z - w.circle.z) < w.circle.r + m);
  const nearRoad = (x: number, z: number, m: number) => L.roads.some((r) => inRect(r.rect, x, z, m));
  const nearBridge = (x: number, z: number, m: number) => L.bridges.some((b) => inRect(b.rect, x, z, m));
  const nearBuilding = (x: number, z: number, m: number) => L.buildings.some((b) => inRect(b, x, z, m));

  // ------------------------------------------------------------ suburbs: houses along the cross streets
  const cols = SUBURB_COLS;
  const rowBounds = SUBURB_ROWS;
  let hid = 0;
  const addHouse = (cx: number, cz: number, front: 'n' | 's', floors: number) => {
    const w = 9 + rng() * 2.5;
    const d = 8.5 + rng() * 1.5;
    const b: BuildingDef = {
      id: `sub_h${hid++}`, style: 'house', floors, tint: Math.floor(rng() * 6), front,
      minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, height: floors * 3 + 0.5,
    };
    L.buildings.push(b);
    obs.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, height: b.height });
    // Picket fence across the front yard with a gap for the path.
    const fz = front === 'n' ? b.minZ - 3 : b.maxZ + 3;
    const half = 6;
    for (const [x0, x1] of [[cx - half, cx - 1.6], [cx + 1.6, cx + half]]) {
      L.fences.push({ x0, z0: fz, x1, z1: fz, h: 0.75 });
    }
  };
  rowBounds.forEach(([z0, z1], ri) => {
    for (const [x0, x1] of cols) {
      // North edge row (faces the street above) and south edge row (faces the street below).
      for (let x = x0 + 8; x < x1 - 7; x += 13.5) {
        if (ri !== 0) addHouse(x, z0 + 4 + 4.5, 'n', rng() < 0.3 ? 2 : 1);
        if (ri !== 3) addHouse(x + 6, z1 - 4 - 4.5, 's', rng() < 0.3 ? 2 : 1);
      }
    }
  });

  // ------------------------------------------------------------ farms in the countryside
  interface Farm { id: string; name: string; cx: number; cz: number; spur: Rect }
  const farms: Farm[] = [
    { id: 'north_farm', name: 'Hollow Creek Farm', cx: 62, cz: -262, spur: R(4, 36, -266, -258) },
    { id: 'west_farm', name: 'Old Pawpaw Farm', cx: -255, cz: -42, spur: R(-262, -254, -42, -4) },
    { id: 'south_farm', name: 'Sunny Acres', cx: 62, cz: 400, spur: R(4, 36, 396, 404) },
    { id: 'far_west_farm', name: 'Lakeside Farm', cx: -345, cz: 48, spur: R(-352, -344, 4, 48) },
    { id: 'brook_farm', name: 'Brookside Farm', cx: -62, cz: -335, spur: R(-36, -4, -339, -331) },
  ];
  const yards: Rect[] = [];
  for (const f of farms) {
    const yard = R(f.cx - 27, f.cx + 27, f.cz - 22, f.cz + 22);
    yards.push(yard);
    road(f.spur, 'dirt');
    // barn, farmhouse, silo, hay bales
    const barn: BuildingDef = { id: `${f.id}_barn`, style: 'warehouse', floors: 2, tint: 2, front: 's', minX: f.cx - 20, maxX: f.cx - 4, minZ: f.cz - 16, maxZ: f.cz - 4, height: 8.5 };
    const house: BuildingDef = { id: `${f.id}_house`, style: 'house', floors: 2, tint: 1, front: 's', minX: f.cx + 6, maxX: f.cx + 17, minZ: f.cz - 14, maxZ: f.cz - 5, height: 6.5 };
    for (const b of [barn, house]) {
      L.buildings.push(b);
      obs.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, height: b.height });
    }
    L.silos.push({ x: f.cx - 24, z: f.cz - 10, r: 2.6, h: 14 });
    obs.push(box(f.cx - 24, f.cz - 10, 2.6, 2.6, 14));
    for (let i = 0; i < 6; i++) {
      const bx = f.cx - 12 + (i % 3) * 3.2;
      const bz = f.cz + 8 + Math.floor(i / 3) * 3.2;
      L.haybales.push({ x: bx, z: bz, rot: rng() * 0.4, variant: i % 2 });
      obs.push(box(bx, bz, 1.0, 0.9, 1.0));
    }
    // Rail fence around the yard with a gate on the side facing the spur.
    const gate = 5;
    const seg = (x0: number, z0: number, x1: number, z1: number) => L.fences.push({ x0, z0, x1, z1, h: 1.0 });
    const mx = f.cx;
    const mz = f.cz;
    // north and south sides full; west/east sides with a gate in the middle where the spur arrives.
    seg(yard.minX, yard.minZ, yard.maxX, yard.minZ);
    seg(yard.minX, yard.maxZ, mx - gate, yard.maxZ);
    seg(mx + gate, yard.maxZ, yard.maxX, yard.maxZ);
    seg(yard.minX, yard.minZ, yard.minX, mz - gate);
    seg(yard.minX, mz + gate, yard.minX, yard.maxZ);
    seg(yard.maxX, yard.minZ, yard.maxX, mz - gate);
    seg(yard.maxX, mz + gate, yard.maxX, yard.maxZ);
    L.landmarks.push({ id: f.id, name: f.name, x: f.cx, z: f.cz + 2 });
    L.farms.push({ id: f.id, name: f.name, cx: f.cx, cz: f.cz });
  }

  // Windmill
  obs.push(box(L.windmill.x, L.windmill.z, 3.2, 3.2, 20));

  // ------------------------------------------------------------ fields (countryside only)
  const blockedForField = (r: Rect) =>
    rectsTouch(r, CITY_RECT, 14) || rectsTouch(r, SUBURB_RECT, 14) || rectsTouch(r, FOREST_RECT, 10) ||
    L.roads.some((rd) => rectsTouch(r, rd.rect, 8)) ||
    waterRects.some((w) => rectsTouch(r, w, 8)) ||
    L.water.some((w) => w.circle && rectsTouch(r, R(w.circle.x - w.circle.r, w.circle.x + w.circle.r, w.circle.z - w.circle.r, w.circle.z + w.circle.r), 8)) ||
    yards.some((y) => rectsTouch(r, y, 10)) ||
    rectsTouch(r, R(L.windmill.x - 12, L.windmill.x + 12, L.windmill.z - 12, L.windmill.z + 12), 4) ||
    r.minX < -WORLD_HALF + 10 || r.maxX > WORLD_HALF - 10 || r.minZ < -WORLD_HALF + 10 || r.maxZ > WORLD_HALF - 10;
  for (let gz = -430; gz < 430; gz += 62) {
    for (let gx = -430; gx < 160; gx += 76) {
      const w = rand(46, 66);
      const d = rand(34, 48);
      const cx = gx + rand(0, 14) + w / 2;
      const cz = gz + rand(0, 10) + d / 2;
      const rect = R(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2);
      if (blockedForField(rect)) continue;
      L.fields.push({ rect, crop: Math.floor(rng() * 4) });
    }
  }

  // ------------------------------------------------------------ forest
  const camp = L.campsite;
  const trailZ = [-75, 0, 75];
  const forestClear = (x: number, z: number) =>
    nearRoad(x, z, 3.5) || nearWater(x, z, 4) || nearBridge(x, z, 3) || Math.hypot(x - camp.x, z - camp.z) < camp.r + 2 || x < FOREST_RECT.minX + 2;
  const CELL = 10;
  for (let x = FOREST_RECT.minX + 4; x < WORLD_HALF - 3; x += CELL) {
    for (let z = -WORLD_HALF + 4; z < WORLD_HALF - 3; z += CELL) {
      const tx = x + rand(0, CELL * 0.85);
      const tz = z + rand(0, CELL * 0.85);
      if (rng() < 0.18 || forestClear(tx, tz) || tx > WORLD_HALF - 4 || tz > WORLD_HALF - 4) continue;
      const s = 0.9 + rng() * 0.9;
      L.trees.push({ x: tx, z: tz, s, variant: Math.floor(rng() * 3) });
      obs.push(box(tx, tz, 0.35 * s, 0.35 * s, 6));
    }
  }
  // Campsite: logs round a fire, two tents.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const lx = camp.x + Math.cos(a) * 4.2;
    const lz = camp.z + Math.sin(a) * 4.2;
    L.logs.push({ x: lx, z: lz, rot: -a + Math.PI / 2, variant: 0 });
    obs.push(box(lx, lz, 1.0, 0.45, 0.55));
  }
  obs.push(box(camp.x, camp.z, 0.9, 0.9, 0.4)); // fire pit
  for (const [dx, dz] of [[-9, -6], [8, -8]] as const) {
    L.tents.push({ x: camp.x + dx, z: camp.z + dz, rot: rng() * 3, variant: 0 });
    obs.push(box(camp.x + dx, camp.z + dz, 1.8, 1.8, 2.2));
  }
  // Boulders by the water and in the woods.
  for (let i = 0; i < 140; i++) {
    const x = rand(-WORLD_HALF + 20, WORLD_HALF - 20);
    const z = rand(-WORLD_HALF + 20, WORLD_HALF - 20);
    if (inRect(CITY_RECT, x, z, 12) || inRect(SUBURB_RECT, x, z, 12) || nearRoad(x, z, 5) || nearBridge(x, z, 4) || nearBuilding(x, z, 8) || yards.some((y) => inRect(y, x, z, 6))) continue;
    if (nearWater(x, z, 2)) continue;
    if (Math.hypot(x - camp.x, z - camp.z) < camp.r + 4) continue;
    const s = 0.8 + rng() * 1.6;
    L.rocks.push({ x, z, s });
    obs.push(box(x, z, 0.8 * s, 0.8 * s, 1.1 * s));
  }
  // Lone trees and hedgerows through the countryside and along suburb streets.
  const tryTree = (x: number, z: number) => {
    if (Math.abs(x) > WORLD_HALF - 6 || Math.abs(z) > WORLD_HALF - 6) return;
    if (nearRoad(x, z, 4) || nearWater(x, z, 3) || nearBridge(x, z, 3) || nearBuilding(x, z, 3) || yards.some((y) => inRect(y, x, z, 3))) return;
    if (inRect(CITY_RECT, x, z, 2) || L.fields.some((f) => inRect(f.rect, x, z, 0))) return;
    if (L.rocks.some((r) => Math.hypot(r.x - x, r.z - z) < 2.5)) return;
    if (Math.hypot(x - L.windmill.x, z - L.windmill.z) < 8) return;
    const s = 0.9 + rng() * 0.7;
    L.trees.push({ x, z, s, variant: Math.floor(rng() * 3) });
    obs.push(box(x, z, 0.35 * s, 0.35 * s, 6));
  };
  for (let i = 0; i < 520; i++) {
    const x = rand(-WORLD_HALF, 175);
    const z = rand(-WORLD_HALF, WORLD_HALF);
    if (inRect(SUBURB_RECT, x, z, -1) || inRect(SUBURB_RECT, x, z, 2)) continue;
    tryTree(x, z);
  }
  // Suburb street trees
  for (const [c, w] of CITY_ROADS) {
    for (let z = 160; z < 330; z += 14) {
      tryTree(c - w / 2 - 3.5, z + rand(-2, 2));
      tryTree(c + w / 2 + 3.5, z + rand(-2, 2));
    }
  }
  for (const z of crossZ) for (let x = -140; x < 150; x += 16) {
    tryTree(x + rand(-2, 2), z - 8);
    tryTree(x + rand(-2, 2), z + 8);
  }
  // Treeline around the edge of the world (visual only).
  for (let t = -WORLD_HALF; t <= WORLD_HALF; t += 7) {
    for (const [x, z] of [[t, -WORLD_HALF + 1], [t, WORLD_HALF - 1], [-WORLD_HALF + 1, t], [WORLD_HALF - 1, t]] as const) {
      L.borderTrees.push({ x: x + rand(-2, 2), z: z + rand(-2, 2), s: 1.2 + rng() * 0.9, variant: Math.floor(rng() * 3) });
    }
  }

  // ------------------------------------------------------------ fence colliders
  for (const f of L.fences) {
    const t = 0.1;
    obs.push({ minX: Math.min(f.x0, f.x1) - t, maxX: Math.max(f.x0, f.x1) + t, minZ: Math.min(f.z0, f.z1) - t, maxZ: Math.max(f.z0, f.z1) + t, height: f.h });
  }

  // ------------------------------------------------------------ named places (mission targets)
  L.landmarks.push(
    { id: 'campsite', name: 'Whistling Woods Campsite', x: camp.x + 7, z: camp.z + 6 },
    { id: 'pond', name: 'Whistle Pond', x: 265, z: -86 },
    { id: 'creek_bridge', name: 'Paw Creek Bridge', x: 176, z: 0 },
    { id: 'river_bridge', name: 'Whisker River Bridge', x: 0, z: 341 },
    { id: 'suburb_main', name: 'Barkley Main Street', x: 0, z: 222 },
    { id: 'windmill', name: 'the Old Windmill', x: L.windmill.x + 6, z: L.windmill.z + 6 },
    { id: 'lake', name: 'Bone Lake shore', x: -300, z: 128 },
    { id: 'brook_ford', name: 'Meadow Brook Ford', x: -126, z: -222 },
  );
  return L;
}

/** Name of the area a position is in (for the "entering ..." banner). */
export function zoneAt(x: number, z: number): string {
  if (inRect(CITY_RECT, x, z)) return 'Doghouse Alley';
  if (inRect(SUBURB_RECT, x, z)) return 'Barkley Suburbs';
  if (inRect(FOREST_RECT, x, z)) return 'Whistling Woods';
  if (z < -152) return x < -152 ? 'Northwest Meadows' : 'Northern Farmland';
  if (z > 335) return 'Southern Farmland';
  if (x < -152) return 'Western Countryside';
  return 'Countryside';
}

export const WORLD_LAYOUT: OutskirtsLayout = generateOutskirts();
/** Every collider in the world: city plus outskirts. Server and client both use this. */
export const WORLD_OBSTACLES: readonly AABB[] = [...HUB_LAYOUT.obstacles, ...WORLD_LAYOUT.obstacles];
export const WORLD_GRID = buildObstacleGrid(WORLD_OBSTACLES, WORLD_BOUNDS, 12);
