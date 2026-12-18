import type { Client } from '@colyseus/core';
import type { DominanceLogEntry, MoveInput, MoveState, PlayerProgress } from '@dog/shared';
import type { DogState } from '@dog/shared/schema';
import type { MissionRun } from './missionEngine';

export interface Actor {
  id: string;
  kind: 'player' | 'npc';
  dog: DogState;
  move: MoveState;
  /** Damage multiplier (champions, individual variation). */
  dmgMult: number;
  attackReadyAt: number;
  /** When the current bite lands (0 = none pending). */
  pendingBiteAt: number;
  animUntil: number;
  invulnUntil: number;
  downedUntil: number;
  lastDamagedAt: number;
  damageFrom: Map<string, { dmg: number; at: number }>;
}

export interface PlayerActor extends Actor {
  kind: 'player';
  client: Client;
  queue: MoveInput[];
  /** Simulated-time allowance so a client cannot out-run the server clock. */
  budget: number;
  lastSeq: number;
  msgCount: number;
  msgWindowStart: number;
  progress: PlayerProgress;
  /** DESIGN.md 6.2 log of recent Dominance outcomes (Postgres dominance_log later). */
  recent: DominanceLogEntry[];
  /** Times each opponent defeated this player (win-trading check). */
  lostTo: Map<string, number[]>;
  peeReadyAt: number;
  /** Active mission, or null when the player has none (pick one with M). */
  mission: MissionRun | null;
  /** Mission ids this player has completed (this session). */
  completed: Set<string>;
  /** Missions skipped this round (not offered again until the pool runs dry). */
  skipped: Set<string>;
  /** When to auto-start the next mission (ms epoch), or 0. */
  nextMissionAt: number;
  /** Talks (K) so far per person; a person becomes a friend after FRIEND_TALKS. */
  talks: Map<string, number>;
  friends: Set<string>;
  /** Input flag: sprinted during the last movement update. */
  sprinted?: boolean;
}

export type Temperament = 'friendly' | 'neutral' | 'territorial' | 'aggressive';

export interface NpcAi {
  temperament: Temperament;
  home: { x: number; z: number };
  wanderTarget?: { x: number; z: number };
  wanderUntil: number;
  idleUntil: number;
  aggroId?: string;
  aggroUntil: number;
  fleeId?: string;
  fleeUntil: number;
  intruderId?: string;
  intruderSince: number;
  /** Stuck detection: position sampled every ~0.5 s while trying to move. */
  stuckAt?: number;
  stuckX?: number;
  stuckZ?: number;
}

export interface NpcActor extends Actor {
  kind: 'npc';
  ai: NpcAi;
}
