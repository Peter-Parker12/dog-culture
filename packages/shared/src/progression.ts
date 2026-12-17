import { getBreed, nextBreed } from './breeds';

export interface PlayerProgress {
  breedId: string;
  xp: number;
  dominanceWins: number;
}

export interface PromotionResult {
  progress: PlayerProgress;
  promotions: { breedId: string; via: 'xp' | 'dominance' }[];
}

/**
 * DESIGN.md 6.1: each tier has two bars; the first to fill promotes.
 * On a Dominance promotion xp is raised to the new breed's threshold and wins reset.
 * XP can chain through several tiers at once.
 */
export function checkPromotion(input: PlayerProgress): PromotionResult {
  const progress = { ...input };
  const promotions: PromotionResult['promotions'] = [];
  for (;;) {
    const next = nextBreed(progress.breedId);
    if (!next) break;
    if (progress.xp >= next.xpRequired) {
      progress.breedId = next.id;
      progress.dominanceWins = 0;
      promotions.push({ breedId: next.id, via: 'xp' });
    } else if (progress.dominanceWins >= next.dominanceWinsRequired) {
      progress.breedId = next.id;
      progress.dominanceWins = 0;
      progress.xp = Math.max(progress.xp, next.xpRequired);
      promotions.push({ breedId: next.id, via: 'dominance' });
    } else break;
  }
  return { progress, promotions };
}

export function addXp(p: PlayerProgress, amount: number): PromotionResult {
  return checkPromotion({ ...p, xp: Math.max(0, p.xp + Math.max(0, amount)) });
}

export function addDominanceWins(p: PlayerProgress, weight: number): PromotionResult {
  return checkPromotion({ ...p, dominanceWins: p.dominanceWins + Math.max(0, weight) });
}

/** Dominance and XP progress toward the next breed, for the HUD. */
export function progressBars(p: PlayerProgress) {
  const cur = getBreed(p.breedId);
  const next = nextBreed(p.breedId);
  if (!next) return null;
  return {
    xp: { from: cur.xpRequired, value: p.xp, to: next.xpRequired },
    dominance: { value: p.dominanceWins, to: next.dominanceWinsRequired },
    nextBreedId: next.id,
  };
}
