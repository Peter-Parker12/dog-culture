import { CITY } from './city';
import { MAP_BOUNDS, districtAt, isWater, zoneNameAt, type DistrictId } from './geo';
import { HUB_LANDMARKS } from './hubLayout';
import type { LandmarkKind } from './layoutTypes';
import { buildObstacleGrid, type AABB, type Bounds } from './movement';


/** The whole playable map: the real street network of central Ho Chi Minh City (see geo.ts). */
export const WORLD_BOUNDS: Bounds = MAP_BOUNDS;

export const DISTRICT_NAME: Record<DistrictId, string> = {
  d1: 'Sài Gòn · District 1',
  d3: 'District 3',
  binh_thanh: 'Bình Thạnh',
  d2: 'District 2 · Thủ Thiêm',
  riverside: 'Phú Nhuận · District 4 · District 10',
};

export interface Landmark {
  id: string;
  name: string;
  x: number;
  z: number;
  hx: number;
  hz: number;
  rot: number;
  district: DistrictId;
}
export interface DistrictLandmark {
  id: string;
  name: string;
  kind: LandmarkKind;
  district: DistrictId;
  x: number;
  z: number;
  hx: number;
  hz: number;
  rot: number;
  height: number;
  tint: number;
}
export interface OutskirtsLayout {
  /** Landmarks outside the hub set that have a building (pagodas, churches, markets, towers...). */
  districtLandmarks: DistrictLandmark[];
  /** Every named place outside the hub set (including parks, bridges and streets): mission targets. */
  landmarks: Landmark[];
}

const hubIds = new Set(HUB_LANDMARKS.map((l) => l.id));
const others = CITY.landmarks.filter((l) => !hubIds.has(l.id) && l.id !== 'nguyen_hue' && !l.id.endsWith('_bridge'));
export const WORLD_LAYOUT: OutskirtsLayout = {
  districtLandmarks: others
    .filter((l) => l.kind !== 'none')
    .map((l) => ({ id: l.id, name: l.name, kind: l.kind, district: districtAt(l.x, l.z), x: l.x, z: l.z, hx: l.hx, hz: l.hz, rot: l.rot, height: l.height, tint: l.tint })),
  landmarks: others.map((l) => ({ id: l.id, name: l.name, x: l.x, z: l.z, hx: l.hx, hz: l.hz, rot: l.rot, district: districtAt(l.x, l.z) })),
};

/** Name of the area a position is in (for the "entering ..." banner). */
export function zoneAt(x: number, z: number): string {
  if (isWater(x, z)) return 'Saigon River';
  const d = districtAt(x, z);
  if (d === 'riverside') return zoneNameAt(x, z) || DISTRICT_NAME.riverside;
  return DISTRICT_NAME[d];
}

/** Every collider in the world. Server and client both use this. */
export const WORLD_OBSTACLES: readonly AABB[] = CITY.obstacles;
export const WORLD_GRID = buildObstacleGrid(WORLD_OBSTACLES, WORLD_BOUNDS, 12);
