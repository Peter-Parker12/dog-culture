import {
  BITE_RANGE_M,
  BASE_PLAYER_RADIUS,
  BREEDS,
  CHAMPION_STAT_BONUS,
  HUB_BOUNDS,
  HUB_OBSTACLES,
  NPC_LEASH_M,
  NPC_SIGHT_M,
  SIZE_CLASSES,
  detectionMultiplier,
  getBreed,
  initialMoveState,
  isInSafeZone,
  maxHp,
  type MoveInput,
} from '@dog/shared';
import { DogState } from '@dog/shared/schema';
import type { NpcActor, PlayerActor, Temperament } from './actors';

let counter = 0;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Stable pseudo-random in [0.9, 1.1] from an id (individual variation, DESIGN.md 8.7). */
function variation(id: string, salt: number): number {
  let h = salt;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 0.9 + ((h % 1000) / 1000) * 0.2;
}

const TEMPERAMENTS: [Temperament, number][] = [
  ['friendly', 0.35],
  ['neutral', 0.3],
  ['territorial', 0.25],
  ['aggressive', 0.1],
];
function pickTemperament(): Temperament {
  let r = Math.random();
  for (const [t, w] of TEMPERAMENTS) if ((r -= w) <= 0) return t;
  return 'neutral';
}

/** Hub pool: home breed 45%, otherwise tiers 1-10 (tier-appropriate pools; DESIGN.md 8.7 says all breeds roam later). */
function pickBreedId(): string {
  if (Math.random() < 0.45) return 'mutt';
  const pool = BREEDS.filter((b) => b.tier <= 10 && b.id !== 'mutt');
  return pool[Math.floor(Math.random() * pool.length)].id;
}

function pickSpawnPoint(): { x: number; z: number } {
  for (let i = 0; i < 40; i++) {
    const x = rand(HUB_BOUNDS.minX + 5, HUB_BOUNDS.maxX - 5);
    const z = rand(HUB_BOUNDS.minZ + 5, HUB_BOUNDS.maxZ - 5);
    if (isInSafeZone(x, z) || Math.hypot(x, z) < 30) continue;
    if (HUB_OBSTACLES.some((o) => x > o.minX - 2 && x < o.maxX + 2 && z > o.minZ - 2 && z < o.maxZ + 2)) continue;
    return { x, z };
  }
  return { x: 60, z: 60 };
}

export interface NpcSpec {
  breedId?: string;
  name?: string;
  champion?: boolean;
  x?: number;
  z?: number;
}

export function createNpc(spec: NpcSpec = {}): NpcActor {
  const breedId = spec.breedId ?? pickBreedId();
  const breed = getBreed(breedId);
  const id = `npc-${++counter}`;
  const pos = spec.x !== undefined && spec.z !== undefined ? { x: spec.x, z: spec.z } : pickSpawnPoint();
  const bonus = spec.champion ? CHAMPION_STAT_BONUS : 1;
  const hpMult = variation(id, 7) * bonus;

  const dog = new DogState();
  dog.id = id;
  dog.kind = 'npc';
  dog.name = spec.name ?? breed.name;
  dog.breedId = breedId;
  dog.maxHp = Math.round(maxHp(breed.stats.hp) * hpMult);
  dog.hp = dog.maxHp;
  dog.champion = !!spec.champion;
  const temperament: Temperament = spec.champion ? 'territorial' : pickTemperament();
  dog.temperament = temperament;

  return {
    id,
    kind: 'npc',
    dog,
    move: initialMoveState(pos.x, pos.z, breed.stats),
    dmgMult: variation(id, 13) * bonus,
    attackReadyAt: 0,
    pendingBiteAt: 0,
    animUntil: 0,
    invulnUntil: 0,
    downedUntil: 0,
    lastDamagedAt: 0,
    damageFrom: new Map(),
    ai: {
      temperament,
      home: pos,
      wanderUntil: 0,
      idleUntil: 0,
      aggroUntil: 0,
      fleeUntil: 0,
      intruderSince: 0,
    },
  };
}

export interface NpcDecision {
  input: Pick<MoveInput, 'moveX' | 'moveZ' | 'yaw' | 'sprint' | 'jump'>;
  wantBite: boolean;
  growl: boolean;
}

const scaleOf = (breedId: string) => SIZE_CLASSES[getBreed(breedId).sizeClass].modelScale;
const headingTo = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);
const STOP: NpcDecision['input'] = { moveX: 0, moveZ: 0, yaw: 0, sprint: false, jump: false };

/** Behavior per DESIGN.md 8.7: wander -> (warn) -> chase -> fight, with leash and flee. */
export function thinkNpc(npc: NpcActor, players: PlayerActor[], now: number): NpcDecision {
  const ai = npc.ai;
  const me = npc.move;
  const myScale = scaleOf(npc.dog.breedId);
  const targetable = (p: PlayerActor) =>
    p.dog.status === 'alive' && !isInSafeZone(p.move.x, p.move.z);

  // Fleeing (friendly dogs that were attacked)
  if (ai.fleeId && now < ai.fleeUntil) {
    const threat = players.find((p) => p.id === ai.fleeId);
    if (threat) {
      const away = headingTo(threat.move.x, threat.move.z, me.x, me.z);
      return { input: { moveX: 0, moveZ: 1, yaw: away, sprint: true, jump: false }, wantBite: false, growl: false };
    }
  }

  // Resolve current aggro target, dropping it when invalid.
  let target = ai.aggroId ? players.find((p) => p.id === ai.aggroId) : undefined;
  if (target) {
    const tooFarFromHome = Math.hypot(target.move.x - ai.home.x, target.move.z - ai.home.z) > NPC_LEASH_M;
    if (now > ai.aggroUntil || !targetable(target) || tooFarFromHome) {
      ai.aggroId = undefined;
      target = undefined;
    }
  }

  let growl = false;
  if (!target) {
    if (ai.temperament === 'aggressive') {
      let best: { p: PlayerActor; d: number } | null = null;
      for (const p of players) {
        if (!targetable(p)) continue;
        const sight = NPC_SIGHT_M * detectionMultiplier(getBreed(p.dog.breedId).stats.stl);
        const d = Math.hypot(p.move.x - me.x, p.move.z - me.z);
        if (d <= sight && (!best || d < best.d)) best = { p, d };
      }
      if (best) {
        ai.aggroId = best.p.id;
        ai.aggroUntil = now + 15_000;
        target = best.p;
      }
    } else if (ai.temperament === 'territorial') {
      let near: PlayerActor | undefined;
      let nd = 8;
      for (const p of players) {
        if (!targetable(p)) continue;
        const d = Math.hypot(p.move.x - me.x, p.move.z - me.z);
        if (d < nd) {
          nd = d;
          near = p;
        }
      }
      if (near) {
        if (ai.intruderId !== near.id) {
          ai.intruderId = near.id;
          ai.intruderSince = now;
        } else if (now - ai.intruderSince >= 3000) {
          ai.aggroId = near.id;
          ai.aggroUntil = now + 10_000;
          target = near;
        }
        growl = !target;
        if (growl) {
          const face = headingTo(me.x, me.z, near.move.x, near.move.z);
          return { input: { ...STOP, yaw: face }, wantBite: false, growl: true };
        }
      } else ai.intruderId = undefined;
    }
  }

  if (target) {
    const dx = target.move.x - me.x;
    const dz = target.move.z - me.z;
    const dist = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const reach = BITE_RANGE_M * myScale + BASE_PLAYER_RADIUS * scaleOf(target.dog.breedId);
    if (dist <= reach * 0.85) return { input: { ...STOP, yaw }, wantBite: true, growl: false };
    return { input: { moveX: 0, moveZ: 1, yaw, sprint: false, jump: dist > 8 && Math.random() < 0.01 }, wantBite: false, growl };
  }

  // Wander
  if (now < ai.idleUntil) return { input: STOP, wantBite: false, growl: false };
  const t = ai.wanderTarget;
  if (!t || now > ai.wanderUntil || Math.hypot(t.x - me.x, t.z - me.z) < 1.5) {
    ai.idleUntil = now + rand(1000, 4000);
    ai.wanderUntil = now + 8000;
    ai.wanderTarget = {
      x: Math.min(HUB_BOUNDS.maxX - 5, Math.max(HUB_BOUNDS.minX + 5, ai.home.x + rand(-25, 25))),
      z: Math.min(HUB_BOUNDS.maxZ - 5, Math.max(HUB_BOUNDS.minZ + 5, ai.home.z + rand(-25, 25))),
    };
    return { input: STOP, wantBite: false, growl: false };
  }
  return {
    input: { moveX: 0, moveZ: 0.4, yaw: headingTo(me.x, me.z, t.x, t.z), sprint: false, jump: false },
    wantBite: false,
    growl: false,
  };
}
