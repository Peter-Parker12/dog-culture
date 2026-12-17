import type { AABB } from './movement';

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type BuildingStyle = 'brick' | 'stucco' | 'glass' | 'shop' | 'warehouse' | 'house' | 'tube';
export type Side = 'n' | 's' | 'e' | 'w';

/** minX..maxZ is the bounding box of the (possibly rotated) footprint. */
export interface BuildingDef extends AABB {
  id: string;
  style: BuildingStyle;
  floors: number;
  /** Palette index, for stable colors on both sides. */
  tint: number;
  /** Nearest compass side of the street frontage (kept for convenience; the real orientation is `rot`). */
  front: Side;
  /** Footprint centre, half extents (hw across the facade, hd deep) and yaw. Local +x runs along the street, local +z faces it. */
  cx: number;
  cz: number;
  hw: number;
  hd: number;
  rot: number;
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

export interface FoodPiece {
  id: string;
  x: number;
  z: number;
  /** 0 burger, 1 bone, 2 pizza slice, 3 fish */
  kind: number;
}

export type LandmarkKind =
  | 'market' | 'cathedral' | 'colonial' | 'palace' | 'opera' | 'cityhall' | 'tower'
  | 'museum' | 'monument' | 'church' | 'pagoda' | 'temple' | 'gate' | 'wharf' | 'none';

/** A real landmark, nudged onto free ground. kind 'none' = a place (park, street, bridge) with no building. */
export interface PlacedLandmark {
  id: string;
  name: string;
  kind: LandmarkKind;
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** Yaw of the footprint: local +z (the front, where the mission point is) faces the street. */
  rot: number;
  height: number;
  tint: number;
}

/** Mission point 3 m in front of a landmark's front wall. */
export const frontOf = (l: { x: number; z: number; hz: number; rot: number }) => ({
  x: l.x + Math.sin(l.rot) * (l.hz + 3),
  z: l.z + Math.cos(l.rot) * (l.hz + 3),
});
