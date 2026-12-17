import { HUB_POLES, MISSIONS, getMission } from '@dog/shared';

/** First implemented mission. More objective types arrive with BE-7. */
export const STARTER_MISSION_ID = 'mark_territory';
const POLE_REACH_M = 2.5;

export interface MissionRun {
  missionId: string;
  marked: Set<string>;
}

export const newRun = (missionId = STARTER_MISSION_ID): MissionRun => ({ missionId, marked: new Set() });

export type PeeResult =
  | { result: 'no_pole' }
  | { result: 'already' }
  | { result: 'marked'; count: number; target: number }
  | { result: 'complete'; count: number; target: number; xp: number };

export function objectiveTarget(missionId: string): number {
  const obj = getMission(missionId).objectives[0];
  return obj.type === 'pee_on' ? obj.count : 0;
}

export function tryPee(run: MissionRun, x: number, z: number): PeeResult {
  let best: { id: string; d: number } | null = null;
  for (const p of HUB_POLES) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d <= POLE_REACH_M && (!best || d < best.d)) best = { id: p.id, d };
  }
  if (!best) return { result: 'no_pole' };
  if (run.marked.has(best.id)) return { result: 'already' };
  run.marked.add(best.id);
  const target = objectiveTarget(run.missionId);
  if (run.marked.size >= target) {
    return { result: 'complete', count: run.marked.size, target, xp: getMission(run.missionId).xp };
  }
  return { result: 'marked', count: run.marked.size, target };
}

export const implementedMissionIds = () => MISSIONS.filter((m) => m.implemented).map((m) => m.id);
