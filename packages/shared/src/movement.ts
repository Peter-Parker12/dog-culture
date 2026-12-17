import {
  BASE_PLAYER_RADIUS,
  GRAVITY,
  JUMP_VELOCITY,
  MAX_INPUT_DT,
  STAMINA_DRAIN_PER_SEC,
  STAMINA_REGEN_PER_SEC,
} from './constants';
import { runSpeed, sprintSpeed, staminaPool } from './stats';
import type { BreedStats } from './breeds';

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
export interface AABB extends Bounds {
  /** Top of the obstacle. A dog whose feet are above this is not blocked. */
  height: number;
}

export interface MoveState {
  x: number;
  y: number;
  z: number;
  vy: number;
  /** Facing. 0 faces +z; forward vector is (sin yaw, cos yaw). */
  yaw: number;
  stamina: number;
}

export interface MoveInput {
  seq: number;
  dt: number;
  /** -1 left .. +1 right, relative to camera yaw */
  moveX: number;
  /** -1 back .. +1 forward, relative to camera yaw */
  moveZ: number;
  /** Camera yaw (same convention as MoveState.yaw) */
  yaw: number;
  sprint: boolean;
  jump: boolean;
}

export interface MoveParams {
  stats: BreedStats;
  modelScale: number;
  bounds?: Bounds;
  obstacles?: readonly AABB[];
}

const finite = (n: unknown, fallback = 0) => (typeof n === 'number' && Number.isFinite(n) ? n : fallback);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Strip untrusted fields to safe ranges. Used by the server on every input. */
export function sanitizeInput(i: Partial<MoveInput>): MoveInput {
  let mx = clamp(finite(i.moveX), -1, 1);
  let mz = clamp(finite(i.moveZ), -1, 1);
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  return {
    seq: Math.trunc(finite(i.seq)),
    dt: clamp(finite(i.dt), 0, MAX_INPUT_DT),
    moveX: mx,
    moveZ: mz,
    yaw: finite(i.yaw),
    sprint: !!i.sprint,
    jump: !!i.jump,
  };
}

export function initialMoveState(x: number, z: number, stats: BreedStats): MoveState {
  return { x, y: 0, z, vy: 0, yaw: 0, stamina: staminaPool(stats.sta) };
}

function pushOutOfBox(s: MoveState, r: number, b: AABB) {
  if (s.y >= b.height) return;
  const cx = clamp(s.x, b.minX, b.maxX);
  const cz = clamp(s.z, b.minZ, b.maxZ);
  let dx = s.x - cx;
  let dz = s.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    s.x = cx + (dx / d) * r;
    s.z = cz + (dz / d) * r;
  } else {
    // Center is inside the box: push out through the nearest face.
    const left = s.x - b.minX;
    const right = b.maxX - s.x;
    const up = s.z - b.minZ;
    const down = b.maxZ - s.z;
    const m = Math.min(left, right, up, down);
    if (m === left) s.x = b.minX - r;
    else if (m === right) s.x = b.maxX + r;
    else if (m === up) s.z = b.minZ - r;
    else s.z = b.maxZ + r;
  }
}

/** Deterministic movement step shared by client prediction and the server. */
export function stepMovement(prev: MoveState, rawInput: MoveInput, p: MoveParams): MoveState {
  const i = sanitizeInput(rawInput);
  const s: MoveState = { ...prev };
  const dt = i.dt;
  const radius = BASE_PLAYER_RADIUS * p.modelScale;

  // Camera-relative direction. forward = (sin yaw, cos yaw), right = (-cos yaw, sin yaw)
  const sy = Math.sin(i.yaw);
  const cy = Math.cos(i.yaw);
  let dx = sy * i.moveZ - cy * i.moveX;
  let dz = cy * i.moveZ + sy * i.moveX;
  const mag = Math.hypot(dx, dz);
  const moving = mag > 1e-6;
  if (moving) {
    dx /= mag;
    dz /= mag;
    s.yaw = Math.atan2(dx, dz);
  }

  const maxStamina = staminaPool(p.stats.sta);
  const sprinting = i.sprint && moving && s.stamina > 0;
  const speed = sprinting ? sprintSpeed(p.stats.spd) : runSpeed(p.stats.spd);
  const analog = Math.min(1, Math.hypot(i.moveX, i.moveZ));
  if (moving) {
    s.x += dx * speed * analog * dt;
    s.z += dz * speed * analog * dt;
  }
  s.stamina = clamp(
    s.stamina + (sprinting ? -STAMINA_DRAIN_PER_SEC : STAMINA_REGEN_PER_SEC) * dt,
    0,
    maxStamina,
  );

  // Vertical
  const grounded = s.y <= 0 && s.vy <= 0;
  if (grounded && i.jump) s.vy = JUMP_VELOCITY;
  s.vy -= GRAVITY * dt;
  s.y += s.vy * dt;
  if (s.y < 0) {
    s.y = 0;
    s.vy = 0;
  }

  // Collision
  if (p.obstacles) {
    for (let pass = 0; pass < 2; pass++) for (const b of p.obstacles) pushOutOfBox(s, radius, b);
  }
  if (p.bounds) {
    s.x = clamp(s.x, p.bounds.minX + radius, p.bounds.maxX - radius);
    s.z = clamp(s.z, p.bounds.minZ + radius, p.bounds.maxZ - radius);
  }
  return s;
}
