import { HUB_LAYOUT, type BuildingDef, type BuildingStyle, type FenceSeg, type Rect, type Side } from './hubLayout';
import { buildObstacleGrid, type AABB, type Bounds } from './movement';

/**
 * Everything outside District 1, deterministic and shared by server (colliders) and client (rendering).
 * The world is Ho Chi Minh City's centre:
 *   centre            District 1 (the hub grid in hubLayout.ts)
 *   west              District 3: pagodas, the War Remnants Museum, Turtle Lake
 *   north of canal    Bình Thạnh: Landmark 81, Bà Chiểu Market, Văn Thánh Park (across the Thị Nghè canal)
 *   east of the river District 2 / Thủ Đức: Thảo Điền villas, Thủ Thiêm Eco Park, Cát Lái Port
 *   south             the Saigon riverside: Nhà Rồng wharf, Ba Son shipyard, Khánh Hội port
 * A road grid with a 75 m pitch carries on from the city's three roads and crosses the Saigon River on bridges.
 */
export const WORLD_HALF = 450;
export const WORLD_BOUNDS: Bounds = { minX: -WORLD_HALF, maxX: WORLD_HALF, minZ: -WORLD_HALF, maxZ: WORLD_HALF };

export type DistrictId = 'd1' | 'd3' | 'binh_thanh' | 'd2' | 'riverside';
export const DISTRICT_NAME: Record<DistrictId, string> = {
  d1: 'Sài Gòn · District 1',
  d3: 'District 3',
  binh_thanh: 'Bình Thạnh',
  d2: 'District 2 · Thủ Đức',
  riverside: 'Saigon Riverside',
};

export interface WaterBody {
  id: string;
  name: string;
  kind: 'river' | 'brook' | 'pond' | 'lake';
  rects: Rect[];
  circle?: { x: number; z: number; r: number };
}
export interface Bridge {
  id: string;
  name: string;
  rect: Rect;
  /** Direction of travel over the bridge. */
  axis: 'x' | 'z';
}
export interface RoadSeg {
  rect: Rect;
  kind: 'asphalt' | 'dirt';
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
export type CellKind = 'tube' | 'mid' | 'tower' | 'villa' | 'park' | 'port' | 'plaza';
export interface Cell {
  rect: Rect;
  kind: CellKind;
  district: DistrictId;
}
export type DLandmarkKind = 'market' | 'temple' | 'pagoda' | 'museum' | 'church' | 'monument' | 'tower' | 'portal' | 'wharf' | 'gate' | 'none';
export interface DistrictLandmark {
  id: string;
  name: string;
  kind: DLandmarkKind;
  district: DistrictId;
  x: number;
  z: number;
  hx: number;
  hz: number;
  height: number;
  /** Colour variant for the builder. */
  tint: number;
}
export interface OutskirtsLayout {
  trees: TreePoint[];
  /** Decorative trees along the world edge (no collision: the bounds stop you). */
  borderTrees: TreePoint[];
  buildings: BuildingDef[];
  fences: FenceSeg[];
  water: WaterBody[];
  bridges: Bridge[];
  roads: RoadSeg[];
  cells: Cell[];
  districtLandmarks: DistrictLandmark[];
  /** Mission targets (a clear spot in front of each landmark). */
  landmarks: Landmark[];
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
const WATER_H = 50;
const box = (x: number, z: number, hx: number, hz: number, height: number): AABB => ({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, height });
const overlaps = (a: AABB, b: AABB, m: number) => a.minX - m < b.maxX && a.maxX + m > b.minX && a.minZ - m < b.maxZ && a.maxZ + m > b.minZ;

export const CITY_RECT = R(-152, 152, -152, 152);
/** Centre lines of every road outside the city (the city's own roads sit on -75, 0, 75). */
export const ROAD_LINES = [-382, -307, -232, -157, -75, 0, 75, 157, 232, 307, 382];
export const OUT_ROAD_W = 10;
const CITY_LINES = [-75, 0, 75];
export const RIVER_X: [number, number] = [164, 184];
export const CANAL_Z: [number, number] = [-172, -164];

// Block intervals between the roads. West/east columns, then the north/city/south rows, plus the city's own columns.
const WEST_COLS: [number, number][] = [[-450, -387], [-377, -312], [-302, -237], [-227, -162]];
const EAST_COLS: [number, number][] = [[187, 227], [237, 302], [312, 377], [387, 450]];
const CITY_COLS: [number, number][] = [[-150, -81], [-69, -8], [8, 69], [81, 150]];
const NORTH_ROWS: [number, number][] = [[-450, -387], [-377, -312], [-302, -237], [-227, -162]];
const NORTH_ROWS_BT: [number, number][] = [[-450, -387], [-377, -312], [-302, -237], [-227, -177]];
const SOUTH_ROWS: [number, number][] = [[162, 227], [237, 302], [312, 377], [387, 450]];
const ALL_ROWS: [number, number][] = [...NORTH_ROWS, ...CITY_COLS, ...SOUTH_ROWS];

interface LmSpec {
  id: string;
  name: string;
  kind: DLandmarkKind;
  hx: number;
  hz: number;
  height: number;
  cell: CellKind;
  tint?: number;
  /** Pond radius at the cell centre (the landmark point sits beside it). */
  pond?: number;
}
const SPECIAL: Record<string, LmSpec> = {
  // District 3
  'd3:3:5': { id: 'war_museum', name: 'War Remnants Museum', kind: 'museum', hx: 14, hz: 8, height: 13, cell: 'plaza' },
  'd3:3:6': { id: 'turtle_lake', name: 'Turtle Lake (Hồ Con Rùa)', kind: 'monument', hx: 2, hz: 2, height: 14, cell: 'plaza', pond: 12 },
  'd3:3:4': { id: 'xa_loi', name: 'Xá Lợi Pagoda', kind: 'pagoda', hx: 8, hz: 8, height: 26, cell: 'plaza', tint: 0 },
  'd3:3:7': { id: 'tan_dinh_church', name: 'Tân Định Church', kind: 'church', hx: 6, hz: 11, height: 20, cell: 'plaza', tint: 1 },
  'd3:2:5': { id: 'vinh_nghiem', name: 'Vĩnh Nghiêm Pagoda', kind: 'pagoda', hx: 9, hz: 9, height: 32, cell: 'plaza', tint: 1 },
  // Bình Thạnh
  'binh_thanh:3:3': { id: 'landmark81', name: 'Landmark 81', kind: 'tower', hx: 6, hz: 6, height: 110, cell: 'tower', tint: 2 },
  'binh_thanh:3:2': { id: 'central_park', name: 'Vinhomes Central Park', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'park' },
  'binh_thanh:2:3': { id: 'saigon_pearl', name: 'Saigon Pearl', kind: 'tower', hx: 7, hz: 7, height: 72, cell: 'tower', tint: 0 },
  'binh_thanh:1:3': { id: 'ba_chieu_market', name: 'Bà Chiểu Market', kind: 'market', hx: 15, hz: 7, height: 9, cell: 'plaza' },
  'binh_thanh:1:2': { id: 'lang_ong', name: 'Lăng Ông Bà Chiểu', kind: 'temple', hx: 9, hz: 7, height: 10, cell: 'plaza' },
  'binh_thanh:0:2': { id: 'van_thanh', name: 'Văn Thánh Park', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'park', pond: 10 },
  'binh_thanh:0:3': { id: 'saigon_zoo', name: 'Saigon Zoo & Botanical Garden', kind: 'gate', hx: 9, hz: 2, height: 8, cell: 'park' },
  'binh_thanh:3:1': { id: 'binh_quoi', name: 'Bình Quới Tourist Village', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'park', pond: 12 },
  // District 2 / Thủ Đức
  'd2:0:2': { id: 'thao_dien_villas', name: 'Thảo Điền Riverside Villas', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'villa' },
  'd2:1:2': { id: 'masteri', name: 'Masteri Thảo Điền', kind: 'tower', hx: 7, hz: 7, height: 82, cell: 'tower', tint: 1 },
  'd2:1:5': { id: 'thu_thiem_park', name: 'Thủ Thiêm Eco Park', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'park', pond: 20 },
  'd2:0:5': { id: 'thu_thiem_tunnel', name: 'Thủ Thiêm Tunnel', kind: 'portal', hx: 8, hz: 5, height: 8, cell: 'plaza' },
  'd2:2:6': { id: 'sala', name: 'Sala Towers', kind: 'tower', hx: 7, hz: 7, height: 92, cell: 'tower', tint: 2 },
  'd2:1:6': { id: 'metropole', name: 'Metropole Thủ Thiêm', kind: 'tower', hx: 6, hz: 6, height: 62, cell: 'tower', tint: 0 },
  'd2:3:10': { id: 'cat_lai', name: 'Cát Lái Port', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'port' },
  'd2:2:10': { id: 'cat_lai_yard', name: 'Cát Lái Container Yard', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'port' },
  'd2:3:9': { id: 'an_phu_yard', name: 'An Phú Yard', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'port' },
  // Saigon riverside (south of District 1)
  'riverside:3:0': { id: 'nha_rong', name: 'Dragon House Wharf (Bến Nhà Rồng)', kind: 'wharf', hx: 13, hz: 7, height: 11, cell: 'plaza' },
  'riverside:2:0': { id: 'ba_son', name: 'Ba Son Shipyard', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'port' },
  'riverside:3:1': { id: 'bach_dang', name: 'Bạch Đằng Riverside Promenade', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'park' },
  'riverside:2:2': { id: 'khanh_hoi', name: 'Khánh Hội Container Port', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'port' },
  'riverside:3:2': { id: 'khanh_hoi_2', name: 'Khánh Hội Wharf', kind: 'none', hx: 0, hz: 0, height: 0, cell: 'port' },
};

export function generateOutskirts(seed = 20260702): OutskirtsLayout {
  const rng = mulberry32(seed);
  const rand = (a: number, b: number) => a + rng() * (b - a);
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)];
  const L: OutskirtsLayout = {
    trees: [], borderTrees: [], buildings: [], fences: [], water: [], bridges: [], roads: [], cells: [],
    districtLandmarks: [], landmarks: [], obstacles: [],
  };
  const obs = L.obstacles;
  const hubObs = HUB_LAYOUT.obstacles;

  // ------------------------------------------------------------ roads
  const road = (rect: Rect) => L.roads.push({ rect, kind: 'asphalt' });
  const hw = OUT_ROAD_W / 2;
  for (const c of ROAD_LINES) {
    if (CITY_LINES.includes(c)) {
      road(R(c - hw, c + hw, -WORLD_HALF, -152)); road(R(c - hw, c + hw, 152, WORLD_HALF));
      road(R(-WORLD_HALF, -152, c - hw, c + hw)); road(R(152, WORLD_HALF, c - hw, c + hw));
    } else {
      road(R(c - hw, c + hw, -WORLD_HALF, WORLD_HALF));
      road(R(-WORLD_HALF, WORLD_HALF, c - hw, c + hw));
    }
  }

  // ------------------------------------------------------------ water and bridges
  const waterRects: Rect[] = [];
  const addRiver = (id: string, name: string, kind: WaterBody['kind'], axis: 'x' | 'z', lo: number, hi: number, c0: number, c1: number, bridges: { c: number; w: number; name: string }[]) => {
    const gaps = bridges.map((b) => [b.c - b.w / 2, b.c + b.w / 2] as [number, number]).sort((a, b) => a[0] - b[0]);
    const rects: Rect[] = [];
    let cur = lo;
    for (const [g0, g1] of gaps) {
      if (g0 > cur) rects.push(axis === 'z' ? R(c0, c1, cur, g0) : R(cur, g0, c0, c1));
      cur = Math.max(cur, g1);
    }
    if (hi > cur) rects.push(axis === 'z' ? R(c0, c1, cur, hi) : R(cur, hi, c0, c1));
    for (const r of rects) obs.push({ ...r, height: WATER_H });
    const full = axis === 'z' ? R(c0, c1, lo, hi) : R(lo, hi, c0, c1);
    L.water.push({ id, name, kind, rects: [full] });
    waterRects.push(full);
    for (const b of bridges) {
      const rect = axis === 'z' ? R(c0 - 2, c1 + 2, b.c - b.w / 2, b.c + b.w / 2) : R(b.c - b.w / 2, b.c + b.w / 2, c0 - 2, c1 + 2);
      L.bridges.push({ id: `${id}_br_${b.c}`, name: b.name, rect, axis: axis === 'z' ? 'x' : 'z' });
    }
  };
  const BRIDGE_NAMES: Record<number, string> = {
    [-382]: 'Rạch Chiếc Bridge', [-307]: 'Saigon Bridge', [-232]: 'Bình Triệu Bridge', [-157]: 'Thị Nghè Bridge',
    [-75]: 'Văn Thánh Bridge', [0]: 'Thủ Thiêm Bridge', [75]: 'Ba Son Bridge', [157]: 'Thủ Thiêm 2 Bridge',
    [232]: 'Phú Mỹ Bridge', [307]: 'Cát Lái Bridge', [382]: 'Nhơn Trạch Bridge',
  };
  addRiver('saigon_river', 'Saigon River', 'river', 'z', -WORLD_HALF, WORLD_HALF, RIVER_X[0], RIVER_X[1], ROAD_LINES.map((c) => ({ c, w: OUT_ROAD_W, name: BRIDGE_NAMES[c] })));
  addRiver('thi_nghe_canal', 'Thị Nghè Canal', 'brook', 'x', -162, RIVER_X[0], CANAL_Z[0], CANAL_Z[1], [-157, -75, 0, 75, 157].map((c) => ({ c, w: OUT_ROAD_W, name: `Thị Nghè Canal bridge (${c})` })));
  const addRound = (id: string, name: string, kind: 'pond' | 'lake', x: number, z: number, r: number) => {
    const step = 3;
    for (let dz = -r; dz < r; dz += step) {
      const zc = dz + step / 2;
      const hx = Math.sqrt(Math.max(0, r * r - zc * zc));
      if (hx > 0.5) obs.push({ minX: x - hx, maxX: x + hx, minZ: z + dz, maxZ: z + dz + step, height: WATER_H });
    }
    L.water.push({ id, name, kind, rects: [], circle: { x, z, r } });
  };

  // ------------------------------------------------------------ blocks
  const lmPoints: { x: number; z: number }[] = [];
  const tryAdd = (b: AABB, m = 0.4): boolean => {
    if (b.minX < -WORLD_HALF + 1 || b.maxX > WORLD_HALF - 1 || b.minZ < -WORLD_HALF + 1 || b.maxZ > WORLD_HALF - 1) return false;
    if (obs.some((o) => overlaps(b, o, m))) return false;
    obs.push(b);
    return true;
  };
  const addBuilding = (b: BuildingDef) => {
    L.buildings.push(b);
    obs.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, height: b.height });
  };
  let bid = 0;
  const OUT: Record<Side, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
  void OUT;

  interface RingCfg {
    styles: BuildingStyle[];
    w: [number, number];
    d: [number, number];
    floors: [number, number];
    gap: number;
    setback?: number;
    sparse?: boolean;
    perFloor?: number;
  }
  const ring = (rect: Rect, cfg: RingCfg, tag: string) => {
    const inset = 3;
    const lot = R(rect.minX + inset, rect.maxX - inset, rect.minZ + inset, rect.maxZ - inset);
    const sb = cfg.setback ?? 0;
    const depth: Record<Side, number> = { n: rand(...cfg.d), s: rand(...cfg.d), e: rand(...cfg.d), w: rand(...cfg.d) };
    const zStart = lot.minZ + depth.n + sb + 3;
    const zEnd = lot.maxZ - depth.s - sb - 3;
    const place = (side: Side, a: number, b: number) => {
      let pos = a;
      let n = 0;
      while (pos < b - 6) {
        let w = rand(...cfg.w);
        if (pos + w > b - 6) w = b - pos;
        if (w < 5) break;
        const d = depth[side];
        let r: Rect;
        if (side === 'n') r = R(pos, pos + w, lot.minZ + sb, lot.minZ + sb + d);
        else if (side === 's') r = R(pos, pos + w, lot.maxZ - sb - d, lot.maxZ - sb);
        else if (side === 'w') r = R(lot.minX + sb, lot.minX + sb + d, pos, pos + w);
        else r = R(lot.maxX - sb - d, lot.maxX - sb, pos, pos + w);
        const style = pick(cfg.styles);
        const floors = Math.round(rand(...cfg.floors));
        const per = style === 'house' ? 3 : style === 'tube' ? 3.4 : style === 'glass' ? 3.6 : 3.2;
        addBuilding({
          ...r,
          height: style === 'house' ? floors * 3 + 0.5 : Math.max(floors * per, 4.4),
          id: `${tag}_${bid++}`,
          style,
          floors,
          tint: Math.floor(rng() * 6),
          front: side,
        });
        pos += w + (cfg.sparse ? rand(14, 26) : n === 1 ? 6 : cfg.gap);
        n++;
      }
    };
    place('n', lot.minX, lot.maxX);
    place('s', lot.minX, lot.maxX);
    place('w', zStart, zEnd);
    place('e', zStart, zEnd);
    return { lot, depth, sb };
  };

  const cellTrees = (rect: Rect, n: number, inner = 8) => {
    for (let k = 0, tries = 0; k < n && tries < n * 14; tries++) {
      const x = rand(rect.minX + inner, rect.maxX - inner);
      const z = rand(rect.minZ + inner, rect.maxZ - inner);
      if (lmPoints.some((p) => Math.hypot(p.x - x, p.z - z) < 5)) continue;
      if (tryAdd(box(x, z, 0.3, 0.3, 5), 1.0)) {
        L.trees.push({ x, z, s: 0.9 + rng() * 0.6, variant: Math.floor(rng() * 3) });
        k++;
      }
    }
  };

  const cellKinds: Record<DistrictId, { k: CellKind; p: number }[]> = {
    d1: [],
    d3: [{ k: 'tube', p: 0.7 }, { k: 'mid', p: 0.25 }, { k: 'park', p: 0.05 }],
    binh_thanh: [{ k: 'tube', p: 0.5 }, { k: 'mid', p: 0.3 }, { k: 'tower', p: 0.2 }],
    d2: [{ k: 'tower', p: 0.4 }, { k: 'mid', p: 0.3 }, { k: 'park', p: 0.15 }, { k: 'villa', p: 0.15 }],
    riverside: [{ k: 'tube', p: 0.5 }, { k: 'mid', p: 0.5 }],
  };
  const chooseKind = (district: DistrictId): CellKind => {
    let r = rng();
    for (const { k, p } of cellKinds[district]) {
      if (r < p) return k;
      r -= p;
    }
    return 'tube';
  };

  // Landmark footprints first, so that buildings and trees keep clear of them.
  const cellList: { district: DistrictId; ci: number; ri: number; rect: Rect; lm?: LmSpec }[] = [];
  const addCells = (district: DistrictId, cols: [number, number][], rows: [number, number][]) => {
    rows.forEach(([z0, z1], ri) =>
      cols.forEach(([x0, x1], ci) => {
        const rect = R(x0, x1, z0, z1);
        cellList.push({ district, ci, ri, rect, lm: SPECIAL[`${district}:${ci}:${ri}`] });
      }),
    );
  };
  addCells('d3', WEST_COLS, ALL_ROWS);
  addCells('d2', EAST_COLS, ALL_ROWS);
  addCells('binh_thanh', CITY_COLS, NORTH_ROWS_BT);
  addCells('riverside', CITY_COLS, SOUTH_ROWS);

  for (const c of cellList) {
    if (!c.lm) continue;
    const cx = (c.rect.minX + c.rect.maxX) / 2;
    const cz = (c.rect.minZ + c.rect.maxZ) / 2;
    const l = c.lm;
    L.districtLandmarks.push({ id: l.id, name: l.name, kind: l.kind, district: c.district, x: cx, z: cz, hx: l.hx, hz: l.hz, height: l.height, tint: l.tint ?? 0 });
    if (l.hx > 0) obs.push(box(cx, cz, l.hx, l.hz, l.height));
    if (l.pond) addRound(`${l.id}_pond`, l.id === 'turtle_lake' ? 'Turtle Lake' : l.name, 'pond', cx, cz, l.pond);
    const front = (l.pond ? Math.max(l.pond, l.hz) : l.hz) + 3;
    const p = { x: cx, z: cz + front };
    lmPoints.push(p);
    L.landmarks.push({ id: l.id, name: l.name, ...p });
  }

  const cityKinds: CellKind[] = [];
  void cityKinds;
  for (const c of cellList) {
    let kind: CellKind = c.lm ? c.lm.cell : chooseKind(c.district);
    if (!c.lm && c.rect.maxX - c.rect.minX < 50 && (kind === 'tower' || kind === 'mid' || kind === 'tube')) kind = 'villa';
    L.cells.push({ rect: c.rect, kind, district: c.district });
    const r = c.rect;
    const tag = `${c.district[0]}${c.ci}${c.ri}`;
    if (kind === 'tube') {
      ring(r, { styles: ['tube', 'tube', 'tube', 'shop'], w: [9, 16], d: [10, 12], floors: [3, 5], gap: 0.8 }, tag);
      cellTrees(r, 4);
    } else if (kind === 'mid') {
      ring(r, { styles: ['stucco', 'shop', 'brick', 'tube'], w: [12, 20], d: [11, 14], floors: [3, 6], gap: 3 }, tag);
      cellTrees(r, 5);
    } else if (kind === 'tower') {
      ring(r, { styles: ['glass', 'glass', 'stucco'], w: [12, 17], d: [12, 15], floors: [8, 15], gap: 4, sparse: true }, tag);
    } else if (kind === 'villa') {
      ring(r, { styles: ['house'], w: [10, 12], d: [9, 10], floors: [2, 3], gap: 6, setback: 4 }, tag);
      cellTrees(r, 12, 12);
    } else if (kind === 'park') {
      cellTrees(r, 26, 5);
    } else if (kind === 'port') {
      // container stacks with 4 m aisles
      for (let x = r.minX + 6; x + 12 < r.maxX - 4; x += 16) {
        for (let z = r.minZ + 6; z + 2.6 < r.maxZ - 4; z += (Math.round((z - r.minZ) / 6) % 4 === 3 ? 11 : 6.2)) {
          if (rng() < 0.12) continue;
          const stack = 1 + Math.floor(rng() * 3);
          addBuilding({ minX: x, maxX: x + 12, minZ: z, maxZ: z + 2.6, height: stack * 2.7, id: `${tag}_c${bid++}`, style: 'warehouse', floors: 1, tint: Math.floor(rng() * 6), front: 's' });
        }
      }
    } else {
      // plaza: open ground around a landmark
      cellTrees(r, 10, 6);
    }
    // street trees along the kerb (inset 1.2 m), away from the corners
    if (kind !== 'port') {
      for (const side of ['n', 's', 'w', 'e'] as const) {
        const horizontal = side === 'n' || side === 's';
        const lo = (horizontal ? r.minX : r.minZ) + 8;
        const hi = (horizontal ? r.maxX : r.maxZ) - 8;
        for (let t = lo; t < hi; t += 13) {
          if (rng() < 0.4) continue;
          const x = horizontal ? t : side === 'w' ? r.minX + 1.2 : r.maxX - 1.2;
          const z = horizontal ? (side === 'n' ? r.minZ + 1.2 : r.maxZ - 1.2) : t;
          if (tryAdd(box(x, z, 0.3, 0.3, 5), 0.6)) L.trees.push({ x, z, s: 0.9 + rng() * 0.5, variant: Math.floor(rng() * 3) });
        }
      }
    }
  }

  // Plain, un-walled blocks along the city's edge: a few trees on the sidewalks beside the hub.
  void hubObs;

  // Treeline around the edge of the world (visual only).
  for (let t = -WORLD_HALF; t <= WORLD_HALF; t += 9) {
    for (const [x, z] of [[t, -WORLD_HALF + 1], [t, WORLD_HALF - 1], [-WORLD_HALF + 1, t], [WORLD_HALF - 1, t]] as const) {
      L.borderTrees.push({ x: x + rand(-2, 2), z: z + rand(-2, 2), s: 1.1 + rng() * 0.8, variant: Math.floor(rng() * 3) });
    }
  }

  // ------------------------------------------------------------ named places (mission targets)
  L.landmarks.push(
    { id: 'saigon_river', name: 'the Saigon River (Thủ Thiêm Bridge)', x: 174, z: 4 },
    { id: 'thi_nghe', name: 'Thị Nghè Canal', x: 0, z: -156 },
    { id: 'saigon_bridge', name: 'Saigon Bridge', x: 174, z: -307 },
  );
  // keep mission targets off the water and out of obstacles
  for (const l of L.landmarks) {
    const bad = (x: number, z: number) => obs.some((o) => x > o.minX - 1.2 && x < o.maxX + 1.2 && z > o.minZ - 1.2 && z < o.maxZ + 1.2);
    if (!bad(l.x, l.z)) continue;
    for (let r = 1; r < 30; r++) {
      let done = false;
      for (let a = 0; a < 16 && !done; a++) {
        const x = l.x + Math.cos((a / 16) * 6.283) * r;
        const z = l.z + Math.sin((a / 16) * 6.283) * r;
        if (!bad(x, z)) { l.x = x; l.z = z; done = true; }
      }
      if (done) break;
    }
  }
  return L;
}

/** District a position belongs to. The river itself counts as the riverside. */
export function districtAt(x: number, z: number): DistrictId {
  if (inRect(CITY_RECT, x, z)) return 'd1';
  if (x > RIVER_X[1]) return 'd2';
  if (x < -152) return 'd3';
  if (z < -152) return 'binh_thanh';
  if (z > 152) return 'riverside';
  return 'd1';
}

/** Name of the area a position is in (for the "entering ..." banner). */
export function zoneAt(x: number, z: number): string {
  if (inRect(CITY_RECT, x, z)) return DISTRICT_NAME.d1;
  if (x >= RIVER_X[0] && x <= RIVER_X[1]) return 'Saigon River';
  if (x > RIVER_X[1]) return z < -157 ? 'District 2 · Thảo Điền' : z < 157 ? 'District 2 · Thủ Thiêm' : 'District 2 · An Phú & Cát Lái';
  if (x < -152) return DISTRICT_NAME.d3;
  if (z < -152) return z > -176 && z < -160 ? 'Thị Nghè Canal' : DISTRICT_NAME.binh_thanh;
  if (z > 152) return 'Saigon Riverside · Bến Nghé';
  return DISTRICT_NAME.d1;
}

export const WORLD_LAYOUT: OutskirtsLayout = generateOutskirts();
/** Every collider in the world: city plus outskirts. Server and client both use this. */
export const WORLD_OBSTACLES: readonly AABB[] = [...HUB_LAYOUT.obstacles, ...WORLD_LAYOUT.obstacles];
export const WORLD_GRID = buildObstacleGrid(WORLD_OBSTACLES, WORLD_BOUNDS, 12);
