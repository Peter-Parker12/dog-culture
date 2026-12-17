import {
  HUB_POLES,
  MISSION_SPECS,
  getMission,
  type MissionSpec,
  type Pt,
  type Who,
} from '@dog/shared';
import type { HumanActor } from './humans';

export const STARTER_MISSION_ID = 'mark_territory';
const POLE_REACH_M = 2.5;
export const INTERACT_REACH_M = 3.5;
export const BARK_REACH_M = 8;
const NOTICE_DIST_M = 8;

export interface MissionRun {
  missionId: string;
  spec: MissionSpec;
  /** Ids already counted (poles, humans, points). */
  marked: Set<string>;
  progress: number;
  target: number;
  startedAt: number;
  /** fetch: carrying the item. */
  carrying: boolean;
  /** tail: seconds spent too close. */
  closeFor: number;
  /** Interaction cooldown (ms epoch). */
  readyAt: number;
  /** Ordered visits: next checkpoint index. */
  nextIdx: number;
}

export function targetFor(spec: MissionSpec): number {
  switch (spec.kind) {
    case 'pee':
    case 'interact':
    case 'befriend':
    case 'bark':
    case 'tail':
    case 'interactPoint':
      return spec.target;
    case 'visit':
      return spec.points.length;
    case 'fetch':
      return 2; // pick up, deliver
    case 'defeat_champion':
      return 1;
    case 'defeat':
    case 'counter':
      return spec.target;
  }
}

export function newRun(missionId = STARTER_MISSION_ID, now = Date.now()): MissionRun {
  const spec = MISSION_SPECS[missionId];
  if (!spec) throw new Error(`No spec for mission ${missionId}`);
  return {
    missionId,
    spec,
    marked: new Set(),
    progress: 0,
    target: targetFor(spec),
    startedAt: now,
    carrying: false,
    closeFor: 0,
    readyAt: 0,
    nextIdx: 0,
  };
}

export const canStart = (id: string) => !!MISSION_SPECS[id] && getMission(id).implemented;

export interface MissionEvent {
  /** State changed: resend the mission update. */
  changed: boolean;
  /** Short text to show the player (a human's reply, a hint). */
  say?: { text: string; humanId?: string };
  complete?: { xp: number };
  failed?: string;
  /** Poles/points that were just completed (client plays effects). */
  nothing?: never;
}

const NONE: MissionEvent = { changed: false };
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const matches = (who: Who, h: HumanActor) => who === 'any' || h.role === who;

function finish(run: MissionRun): MissionEvent {
  return { changed: true, complete: { xp: getMission(run.missionId).xp } };
}

// ---------------------------------------------------------------- actions

export type PeeResult =
  | { result: 'no_pole' }
  | { result: 'already' }
  | { result: 'marked'; count: number; target: number }
  | { result: 'complete'; count: number; target: number; xp: number };

export function tryPee(run: MissionRun, x: number, z: number): PeeResult {
  if (run.spec.kind !== 'pee') return { result: 'no_pole' };
  let best: { id: string; d: number } | null = null;
  for (const p of HUB_POLES) {
    if (run.spec.poles && !run.spec.poles.includes(p.id)) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d <= POLE_REACH_M && (!best || d < best.d)) best = { id: p.id, d };
  }
  if (!best) return { result: 'no_pole' };
  if (run.marked.has(best.id)) return { result: 'already' };
  run.marked.add(best.id);
  run.progress = run.marked.size;
  if (run.progress >= run.target) return { result: 'complete', count: run.progress, target: run.target, xp: getMission(run.missionId).xp };
  return { result: 'marked', count: run.progress, target: run.target };
}

function nearestHuman(humans: HumanActor[], x: number, z: number, reach: number, ok: (h: HumanActor) => boolean) {
  let best: HumanActor | null = null;
  let bd = reach;
  for (const h of humans) {
    if (!ok(h)) continue;
    const d = Math.hypot(h.x - x, h.z - z);
    if (d <= bd) {
      best = h;
      bd = d;
    }
  }
  return best;
}

/** F: greet / beg / pose / deliver to a person / roll in mud. */
export function onInteract(run: MissionRun, x: number, z: number, humans: HumanActor[], now: number): MissionEvent {
  const s = run.spec;
  if (now < run.readyAt) return NONE;
  if (s.kind === 'interact') {
    const h = nearestHuman(humans, x, z, INTERACT_REACH_M, (h) => matches(s.who, h));
    if (!h) return { changed: false, say: { text: 'Nobody here to greet. Walk up to a person you can see.' } };
    run.readyAt = now + 800;
    if (s.distinct && run.marked.has(h.id)) return { changed: false, say: { text: 'You already did that one. Find someone else!', humanId: h.id } };
    run.marked.add(h.id);
    run.progress = run.marked.size;
    const say = { text: s.replies[(run.progress - 1) % s.replies.length], humanId: h.id };
    return run.progress >= run.target ? { ...finish(run), say } : { changed: true, say };
  }
  if (s.kind === 'interactPoint') {
    const p = s.points.find((q) => !run.marked.has(q.id) && Math.hypot(q.x - x, q.z - z) <= 3.5);
    if (!p) return { changed: false, say: { text: 'Nothing to do here. Look for the marker.' } };
    run.marked.add(p.id);
    run.progress = run.marked.size;
    run.readyAt = now + 800;
    const say = { text: s.reply };
    return run.progress >= run.target ? { ...finish(run), say } : { changed: true, say };
  }
  if (s.kind === 'fetch' && run.carrying && 'role' in s.deliver) {
    // Handing the item to a person also works with F.
    return deliverToHuman(run, x, z, humans);
  }
  return NONE;
}

/** Talks (K) needed before a person counts as a friend. */
export const FRIEND_TALKS = 3;
/** XP for each new friend (on top of any mission reward). */
export const FRIEND_XP = 10;

/** A new friendship was made while a befriend mission is active. */
export function onBefriend(run: MissionRun, h: HumanActor): MissionEvent {
  const s = run.spec;
  if (s.kind !== 'befriend' || !matches(s.who, h)) return NONE;
  run.marked.add(h.id);
  run.progress = run.marked.size;
  return run.progress >= run.target ? finish(run) : { changed: true };
}

/** Q: bark. */
export function onBark(run: MissionRun, x: number, z: number, humans: HumanActor[], now: number): MissionEvent {
  const s = run.spec;
  if (s.kind !== 'bark' || now < run.readyAt) return NONE;
  const h = nearestHuman(humans, x, z, BARK_REACH_M, (h) => matches(s.who, h));
  if (!h) return { changed: false, say: { text: 'Nobody close enough to hear you. Get within 8 m.' } };
  run.readyAt = now + 1200;
  if (s.distinct && run.marked.has(h.id)) return { changed: false, say: { text: 'They already heard you. Try someone new.', humanId: h.id } };
  run.marked.add(h.id + ':' + run.progress);
  run.progress++;
  const say = { text: s.replies[(run.progress - 1) % s.replies.length], humanId: h.id };
  return run.progress >= run.target ? { ...finish(run), say } : { changed: true, say };
}

function deliverToHuman(run: MissionRun, x: number, z: number, humans: HumanActor[]): MissionEvent {
  const s = run.spec;
  if (s.kind !== 'fetch' || !('role' in s.deliver)) return NONE;
  const role = s.deliver.role;
  const h = nearestHuman(humans, x, z, s.radius + 1.2, (h) => h.role === role);
  if (!h) return NONE;
  run.progress = 2;
  return { ...finish(run), say: { text: '"Good dog! You brought it back!"', humanId: h.id } };
}

/** The champion NPC dog was defeated by this player. */
export interface DefeatInfo {
  champion: boolean;
  isNpcDog: boolean;
  sizeClass: string;
  breedId: string;
  temperament: string;
}
export function onDefeat(run: MissionRun, v: DefeatInfo): MissionEvent {
  const s = run.spec;
  if (s.kind === 'defeat_champion') {
    if (!v.champion) return NONE;
    run.progress = 1;
    return finish(run);
  }
  if (s.kind !== 'defeat' || !v.isNpcDog) return NONE;
  const f = s.filter;
  if (f.size && f.size !== v.sizeClass) return NONE;
  if (f.temperament && f.temperament !== v.temperament) return NONE;
  if (f.breedId && f.breedId !== v.breedId) return NONE;
  run.progress++;
  const say = { text: `Defeated! ${run.progress}/${run.target}` };
  return run.progress >= run.target ? { ...finish(run), say } : { changed: true, say };
}

/** Fitness counters: metres travelled / sprinted, jumps, bites. `amount` is added to matching missions. */
export function onCounter(run: MissionRun, metric: 'travel' | 'sprint' | 'jumps' | 'bites', amount: number): MissionEvent {
  const s = run.spec;
  if (s.kind !== 'counter' || s.metric !== metric || amount <= 0) return NONE;
  const before = run.progress;
  run.progress = Math.min(run.target, run.progress + amount);
  if (run.progress >= run.target) return finish(run);
  // Resend only when the shown number moves a visible step, not every tick.
  const step = Math.max(1, Math.floor(run.target / 25));
  return Math.floor(run.progress / step) !== Math.floor(before / step) ? { changed: true } : NONE;
}

// ---------------------------------------------------------------- per-tick

/** Runs every server tick for the player's active mission (visits, tailing, fetching, timers). */
export function tickMission(run: MissionRun, x: number, z: number, humans: HumanActor[], now: number, dt: number): MissionEvent {
  const s = run.spec;
  if (s.timeLimitSec && now - run.startedAt > s.timeLimitSec * 1000) {
    return { changed: true, failed: 'Time is up! Mission failed.' };
  }

  if (s.kind === 'visit') {
    if (s.ordered) {
      const p = s.points[run.nextIdx];
      if (p && Math.hypot(p.x - x, p.z - z) <= s.radius) {
        run.marked.add(p.id);
        run.nextIdx++;
        run.progress = run.nextIdx;
        return run.progress >= run.target
          ? { ...finish(run), say: { text: `Finished with ${Math.max(0, Math.round(s.timeLimitSec! - (now - run.startedAt) / 1000))} s to spare!` } }
          : { changed: true };
      }
    } else {
      const p = s.points.find((q) => !run.marked.has(q.id) && Math.hypot(q.x - x, q.z - z) <= s.radius);
      if (p) {
        run.marked.add(p.id);
        run.progress = run.marked.size;
        return run.progress >= run.target ? { ...finish(run), say: { text: 'Slurp! All watered.' } } : { changed: true, say: { text: 'Slurp! Refreshing.' } };
      }
    }
    return NONE;
  }

  if (s.kind === 'fetch') {
    if (!run.carrying) {
      if (Math.hypot(s.item.x - x, s.item.z - z) <= s.radius + 0.7) {
        run.carrying = true;
        run.progress = 1;
        return { changed: true, say: { text: 'You picked it up! Now deliver it.' } };
      }
      return NONE;
    }
    if ('point' in s.deliver) {
      if (Math.hypot(s.deliver.point.x - x, s.deliver.point.z - z) <= s.radius) {
        run.progress = 2;
        return { ...finish(run), say: { text: 'Delivered!' } };
      }
      return NONE;
    }
    return deliverToHuman(run, x, z, humans);
  }

  if (s.kind === 'tail') {
    const h = humans.find((q) => q.role === s.who);
    if (!h) return NONE;
    const d = Math.hypot(h.x - x, h.z - z);
    const before = Math.floor(run.progress);
    if (d < NOTICE_DIST_M) {
      run.closeFor += dt;
      if (run.closeFor > 1.5) {
        run.closeFor = 0;
        const hadProgress = run.progress > 0;
        run.progress = 0;
        return { changed: true, say: { text: hadProgress ? 'He noticed you! Progress lost. Stay further back.' : 'Too close! Back off.', humanId: h.id } };
      }
    } else {
      run.closeFor = Math.max(0, run.closeFor - dt);
      if (d <= s.max) run.progress = Math.min(s.target, run.progress + dt);
    }
    if (run.progress >= s.target) return finish(run);
    return Math.floor(run.progress) !== before ? { changed: true } : NONE;
  }
  return NONE;
}

// ---------------------------------------------------------------- client description

export interface MissionTarget {
  id: string;
  x: number;
  z: number;
  done: boolean;
}

/** Static points the client should mark on the map and in the world. Humans are marked by role instead. */
export function pointsFor(run: MissionRun): MissionTarget[] {
  const s = run.spec;
  const mk = (p: Pt, done: boolean): MissionTarget => ({ id: p.id, x: p.x, z: p.z, done });
  switch (s.kind) {
    case 'pee':
      return HUB_POLES.filter((p) => !s.poles || s.poles.includes(p.id)).map((p) => mk(p, run.marked.has(p.id)));
    case 'visit':
      return s.points.map((p, i) => mk(p, run.marked.has(p.id) || (s.ordered && i < run.nextIdx)));
    case 'interactPoint':
      return s.points.map((p) => mk(p, run.marked.has(p.id)));
    case 'fetch':
      if (!run.carrying) return [mk(s.item, false)];
      return 'point' in s.deliver ? [mk(s.deliver.point, false)] : [];
    default:
      return [];
  }
}

/** Which human role(s) to highlight for this mission. */
export function targetRole(run: MissionRun): string | null {
  const s = run.spec;
  switch (s.kind) {
    case 'interact':
    case 'befriend':
    case 'bark':
      return s.who === 'any' ? 'any' : s.who;
    case 'tail':
      return s.who;
    case 'defeat_champion':
      return 'champion';
    case 'fetch':
      return run.carrying && 'role' in s.deliver ? s.deliver.role : null;
    default:
      return null;
  }
}
