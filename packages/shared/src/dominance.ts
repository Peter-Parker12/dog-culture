import { DOMINANCE_PAIR_LIMIT, DOMINANCE_REPEAT_WINDOW_MS } from './constants';
import { getBreed, sizeRank } from './breeds';

export interface DominanceActor {
  kind: 'player' | 'npc';
  /** Account uuid for players, individual id for NPC dogs. */
  id: string;
  breedId: string;
  accountId?: string;
  deviceId?: string;
  partyId?: string;
  isChampion?: boolean;
}

export interface DominanceLogEntry {
  opponentId: string;
  counted: boolean;
  at: number;
}

export interface DominanceContext {
  player: DominanceActor;
  opponent: DominanceActor;
  /** The player must have dealt the most damage to the opponent in that fight. */
  dealtMostDamage: boolean;
  now: number;
  /** The player's own recent log. */
  recent: DominanceLogEntry[];
  /** Times this opponent has defeated this player in the last 24h (win-trading check). */
  opponentWinsAgainstPlayer24h: number;
}

export interface DominanceVerdict {
  counted: boolean;
  weight: number;
  reason: string;
}

/** DESIGN.md 6.2. Every rejection is returned with a reason so it can be logged. */
export function evaluateDominanceWin(c: DominanceContext): DominanceVerdict {
  const reject = (reason: string): DominanceVerdict => ({ counted: false, weight: 0, reason });

  if (!c.dealtMostDamage) return reject('not_top_damage');

  const mine = sizeRank(getBreed(c.player.breedId).sizeClass);
  const theirs = sizeRank(getBreed(c.opponent.breedId).sizeClass);
  if (theirs < mine) return reject('opponent_smaller');

  if (c.player.partyId && c.player.partyId === c.opponent.partyId) return reject('same_party');
  if (c.opponent.kind === 'player') {
    if (c.player.accountId && c.player.accountId === c.opponent.accountId) return reject('same_account');
    if (c.player.deviceId && c.player.deviceId === c.opponent.deviceId) return reject('same_device');
  }

  const repeat = c.recent.some(
    (e) => e.counted && e.opponentId === c.opponent.id && c.now - e.at < DOMINANCE_REPEAT_WINDOW_MS,
  );
  if (repeat) return reject('repeat_within_24h');

  if (c.opponent.kind === 'player') {
    const pairWins =
      c.recent.filter(
        (e) => e.opponentId === c.opponent.id && c.now - e.at < DOMINANCE_REPEAT_WINDOW_MS,
      ).length + c.opponentWinsAgainstPlayer24h;
    if (pairWins > DOMINANCE_PAIR_LIMIT) return reject('win_trading');
  }

  return { counted: true, weight: c.opponent.isChampion ? 2 : 1, reason: 'ok' };
}
