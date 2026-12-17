import { HUMAN_LABEL, HUMAN_ROUTES, HUMAN_SPECS, type HumanRole, type HumanSpec } from '@dog/shared';
import { DogState } from '@dog/shared/schema';

/**
 * Human NPCs: pedestrians that walk the sidewalk loops around the blocks. They are scenery with jobs
 * (missions talk to them); dogs cannot bite them and they do not collide with anything.
 */
export interface HumanActor {
  id: string;
  role: HumanRole;
  dog: DogState;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  idle: number;
  route: { x: number; z: number }[];
  /** Index of the waypoint being walked to. */
  next: number;
  dir: 1 | -1;
  pauseUntil: number;
  /** Set while reacting to a dog (greeting/barking): stops and faces it. */
  reactUntil: number;
}

let counter = 0;

export function createHuman(spec: HumanSpec): HumanActor {
  const route = HUMAN_ROUTES[spec.route % HUMAN_ROUTES.length];
  const dir: 1 | -1 = spec.reverse ? -1 : 1;
  // Start part-way round the loop.
  const seg = Math.floor(spec.start * route.length) % route.length;
  const a = route[seg];
  const b = route[(seg + 1) % route.length];
  const f = (spec.start * route.length) % 1;
  const id = `human-${++counter}`;
  const dog = new DogState();
  dog.id = id;
  dog.kind = 'human';
  dog.name = spec.name || HUMAN_LABEL[spec.role];
  dog.breedId = 'human';
  dog.temperament = spec.role; // role travels in this string field
  dog.hp = dog.maxHp = 1;
  return {
    id,
    role: spec.role,
    dog,
    x: a.x + (b.x - a.x) * f,
    z: a.z + (b.z - a.z) * f,
    yaw: 0,
    speed: spec.speed,
    idle: spec.idle,
    route,
    next: dir === 1 ? (seg + 1) % route.length : seg,
    dir,
    pauseUntil: 0,
    reactUntil: 0,
  };
}

export function spawnAllHumans(): HumanActor[] {
  return HUMAN_SPECS.map(createHuman);
}

export function stepHuman(h: HumanActor, dt: number, now: number) {
  if (now < h.reactUntil || now < h.pauseUntil) {
    h.dog.anim = now < h.reactUntil ? 'talk' : 'idle';
    return;
  }
  const t = h.route[h.next];
  const dx = t.x - h.x;
  const dz = t.z - h.z;
  const d = Math.hypot(dx, dz);
  const step = h.speed * dt;
  if (d <= step) {
    h.x = t.x;
    h.z = t.z;
    h.next = (h.next + h.dir + h.route.length) % h.route.length;
    // Corners are where people stop to look around.
    if (Math.random() < h.idle) h.pauseUntil = now + 1500 + Math.random() * 5000;
  } else {
    h.x += (dx / d) * step;
    h.z += (dz / d) * step;
    h.yaw = Math.atan2(dx, dz);
  }
  h.dog.anim = 'walk';
}

export function syncHuman(h: HumanActor) {
  h.dog.x = h.x;
  h.dog.y = 0;
  h.dog.z = h.z;
  h.dog.yaw = h.yaw;
}
