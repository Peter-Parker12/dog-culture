import { VEHICLE_SPECS, MAX_VEHICLES_PER_AREA, type VehicleSpec } from '@dog/shared';
import { DogState } from '@dog/shared/schema';

/** Moving traffic: cars loop along the outer roads and hurt dogs they hit (not inside the safe zone). */
export interface VehicleActor {
  id: string;
  dog: DogState;
  spec: VehicleSpec;
  /** Distance driven along the path. */
  s: number;
  x: number;
  z: number;
  yaw: number;
  /** Per-player hit cooldown (ms epoch). */
  hitUntil: Map<string, number>;
}

export const VEHICLE_RADIUS = 1.3;
let counter = 0;

export function spawnVehicles(): VehicleActor[] {
  const perArea = new Map<string, number>();
  const specs = VEHICLE_SPECS.filter((s) => {
    const n = perArea.get(s.area) ?? 0;
    perArea.set(s.area, n + 1);
    return n < MAX_VEHICLES_PER_AREA;
  });
  return specs.map((spec) => {
    const id = `veh-${++counter}`;
    const dog = new DogState();
    dog.id = id;
    dog.kind = 'vehicle';
    dog.name = `${spec.type}${spec.variant}`;
    dog.breedId = 'car';
    dog.hp = dog.maxHp = 1;
    const v: VehicleActor = { id, dog, spec, s: spec.start, x: 0, z: 0, yaw: 0, hitUntil: new Map() };
    place(v);
    return v;
  });
}

/** Position and heading at distance `s` along the path (segments are ~6 m). */
function place(v: VehicleActor) {
  const p = v.spec.path;
  const segs = p.length / 2 - 1;
  const seg = Math.min(segs - 1, Math.floor(v.s / (v.spec.len / segs)));
  const segLen = v.spec.len / segs;
  const t = Math.min(1, Math.max(0, (v.s - seg * segLen) / segLen));
  const ax = p[seg * 2], az = p[seg * 2 + 1], bx = p[seg * 2 + 2], bz = p[seg * 2 + 3];
  v.x = ax + (bx - ax) * t;
  v.z = az + (bz - az) * t;
  v.yaw = Math.atan2(bx - ax, bz - az);
  v.dog.x = v.x;
  v.dog.y = 0;
  v.dog.z = v.z;
  v.dog.yaw = v.yaw;
  v.dog.anim = 'drive';
}

export function stepVehicle(v: VehicleActor, dt: number) {
  v.s += v.spec.speed * dt;
  if (v.s >= v.spec.len) v.s -= v.spec.len;
  place(v);
}
