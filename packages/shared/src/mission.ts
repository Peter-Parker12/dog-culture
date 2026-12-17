import data from '../../../data/missions.json';

/** DESIGN.md 7.1 */
export type Objective =
  | { id: string; type: 'pee_on'; count: number; targetPrefix: 'POLE_' }
  | { id: string; type: 'sniff_follow'; trailId: string }
  | { id: string; type: 'dig'; spotId: string }
  | { id: string; type: 'interact_npc'; npcId: string; count?: number }
  | { id: string; type: 'bark_at'; npcId: string; count: number }
  | { id: string; type: 'fetch_item'; itemId: string; deliverTo: string }
  | { id: string; type: 'deliver'; itemId: string; to: string }
  | { id: string; type: 'tail_target'; npcId: string; maxDistM: number; minDistM: number }
  | { id: string; type: 'escort'; npcId: string; to: string }
  | { id: string; type: 'race'; checkpoints: string[] }
  | { id: string; type: 'defeat_npc'; npcId: string }
  | { id: string; type: 'hold_zone'; zoneIds: string[]; holdSec: number }
  | { id: string; type: 'collect'; itemPrefix: string; count: number }
  | { id: string; type: 'trick_sequence'; tricks: string[] }
  | { id: string; type: 'stay_undetected'; durationSec: number };

export interface MissionDef {
  id: string;
  name: string;
  description: string;
  difficulty: 'easy' | 'medium' | 'hard';
  mode: 'solo' | 'coop' | 'competitive';
  maxPlayers: number;
  xp: number;
  bones: number;
  timeLimitSec?: number;
  suggestedTerritory?: string;
  /** false until the MissionEngine can run every objective type in this mission. */
  implemented: boolean;
  objectives: Objective[];
}

export const MISSIONS: readonly MissionDef[] = data.missions as unknown as MissionDef[];
const byId = new Map(MISSIONS.map((m) => [m.id, m]));
export function getMission(id: string): MissionDef {
  const m = byId.get(id);
  if (!m) throw new Error(`Unknown mission: ${id}`);
  return m;
}
