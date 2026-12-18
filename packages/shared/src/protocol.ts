/** Plain protocol types shared by client and server. No runtime dependencies. */

export type DogStatus = 'alive' | 'downed' | 'invulnerable' | 'stealth';
export type DogKind = 'player' | 'npc';

export interface JoinOptions {
  regionId?: string;
  name?: string;
  protocol?: number;
}

export type ActionType =
  | 'bite'
  | 'lunge'
  | 'bark'
  | 'dodge'
  | 'guard'
  | 'sniff'
  | 'pee'
  | 'dig'
  | 'interact'
  | 'ability'
  | 'emote';

export interface ActionMessage {
  type: ActionType;
  targetId?: string;
  emoteId?: string;
}

/** Client -> server message names. */
export const C2S = {
  input: 'input',
  action: 'action',
  duelChallenge: 'duel_challenge',
  duelResponse: 'duel_response',
  missionAccept: 'mission_accept',
  missionAbandon: 'mission_abandon',
  /** Skip the current mission: the server immediately starts the next one. */
  missionSkip: 'mission_skip',
  transferRequest: 'transfer_request',
} as const;

/** Server -> client event names. */
export const S2C = {
  hit: 'hit',
  downed: 'downed',
  respawn: 'respawn',
  xp: 'xp',
  dominanceWin: 'dominance_win',
  levelUp: 'level_up',
  missionUpdate: 'mission_update',
  missionComplete: 'mission_complete',
  duelRequest: 'duel_request',
  notice: 'notice',
  say: 'say',
  missionLog: 'mission_log',
  food: 'food',
} as const;

export function sanitizeName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 16) : '';
  return s || `Mutt-${Math.floor(1000 + Math.random() * 9000)}`;
}
