import { VEHICLE_LIMIT, VEHICLE_SPECS, MAX_VEHICLES_PER_AREA, type VehicleSpec } from '@dog/shared';
import { DogState } from '@dog/shared/schema';

/** Moving traffic: cars loop along the outer roads and hurt dogs they hit (not inside the safe zone). */
export interface VehicleActor {
  id: string;
  dog: DogState;
  spec: VehicleSpec;
  /** Position along the driving axis. */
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
  return VEHICLE_SPECS.slice(0, MAX_VEHICLES_PER_AREA).map((spec) => {
    const id = `veh-${++counter}`;
    const dog = new DogState();
    dog.id = id;
    dog.kind = 'vehicle';
    dog.name = `car${spec.variant}`;
    dog.breedId = 'car';
    dog.hp = dog.maxHp = 1;
    const yaw = spec.axis === 'z' ? (spec.dir === 1 ? 0 : Math.PI) : spec.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
    const v: VehicleActor = { id, dog, spec, s: spec.start, x: 0, z: 0, yaw, hitUntil: new Map() };
    place(v);
    return v;
  });
}

function place(v: VehicleActor) {
  if (v.spec.axis === 'z') {
    v.x = v.spec.lane;
    v.z = v.s;
  } else {
    v.x = v.s;
    v.z = v.spec.lane;
  }
  v.dog.x = v.x;
  v.dog.y = 0;
  v.dog.z = v.z;
  v.dog.yaw = v.yaw;
  v.dog.anim = 'drive';
}

export function stepVehicle(v: VehicleActor, dt: number) {
  v.s += v.spec.dir * v.spec.speed * dt;
  if (v.s > VEHICLE_LIMIT) v.s = -VEHICLE_LIMIT;
  else if (v.s < -VEHICLE_LIMIT) v.s = VEHICLE_LIMIT;
  place(v);
}
