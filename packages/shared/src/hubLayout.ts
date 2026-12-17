import { CITY } from './city';
import type { AABB } from './movement';
import type { BuildingDef, FenceSeg, FoodPiece, PlacedLandmark, PropPoint } from './layoutTypes';

export * from './layoutTypes';
export { PLAZA_RADIUS, SHOP_SIGNS, generateCity, sampleAlong, obbOverlap } from './city';

/** The city around the spawn (Nguyen Hue walking street, District 1). Everything is generated in city.ts. */
export const HUB_POLES = CITY.poles;
export const HUB_CHAMPION_POS = CITY.champion;
export const FOUNTAIN = CITY.fountain;
/** Park with the statue and the agility course. */
export const PARK_CENTER = CITY.park;

/** The seven landmarks that sit in the walkable heart of District 1. */
export type HubLandmark = PlacedLandmark;
const HUB_IDS = ['ben_thanh', 'cathedral', 'bitexco', 'opera', 'city_hall', 'palace', 'post_office'];
export const HUB_LANDMARKS: HubLandmark[] = HUB_IDS.map((id) => CITY.landmarks.find((l) => l.id === id)!);

export interface HubLayout {
  trashCans: PropPoint[];
  food: FoodPiece[];
  buildings: BuildingDef[];
  trees: PropPoint[];
  lamps: PropPoint[];
  cars: PropPoint[];
  benches: PropPoint[];
  bins: PropPoint[];
  stalls: PropPoint[];
  streetStalls: PropPoint[];
  hydrants: PropPoint[];
  hurdles: PropPoint[];
  bikes: PropPoint[];
  landmarks: HubLandmark[];
  fences: FenceSeg[];
  obstacles: AABB[];
}

export const HUB_LAYOUT: HubLayout = {
  trashCans: CITY.trashCans,
  food: CITY.food,
  buildings: CITY.buildings,
  trees: CITY.trees,
  lamps: CITY.lamps,
  cars: CITY.cars,
  benches: CITY.benches,
  bins: CITY.bins,
  stalls: CITY.stalls,
  streetStalls: CITY.streetStalls,
  hydrants: CITY.hydrants,
  hurdles: CITY.hurdles,
  bikes: CITY.bikes,
  landmarks: HUB_LANDMARKS,
  fences: CITY.fences,
  obstacles: CITY.obstacles,
};
