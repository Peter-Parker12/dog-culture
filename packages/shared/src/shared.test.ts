import { describe, expect, it } from 'vitest';
import {
  BREEDS,
  SIZE_CLASSES,
  addDominanceWins,
  addXp,
  checkPromotion,
  deriveStats,
  evaluateDominanceWin,
  getBreed,
  initialMoveState,
  nextBreed,
  stepMovement,
  type DominanceContext,
  type MoveInput,
} from './index';

const input = (o: Partial<MoveInput> = {}): MoveInput => ({
  seq: 1,
  dt: 0.05,
  moveX: 0,
  moveZ: 0,
  yaw: 0,
  sprint: false,
  jump: false,
  ...o,
});

describe('breeds data', () => {
  it('has 20 breeds with contiguous tiers and increasing xp', () => {
    expect(BREEDS).toHaveLength(20);
    BREEDS.forEach((b, i) => expect(b.tier).toBe(i + 1));
    for (let i = 1; i < BREEDS.length; i++) {
      expect(BREEDS[i].xpRequired).toBeGreaterThan(BREEDS[i - 1].xpRequired);
    }
  });
  it('requires 2 dominance wins into tiers 2-9 and 3 into 10-20', () => {
    for (const b of BREEDS) {
      if (b.tier === 1) expect(b.dominanceWinsRequired).toBe(0);
      else if (b.tier <= 9) expect(b.dominanceWinsRequired).toBe(2);
      else expect(b.dominanceWinsRequired).toBe(3);
    }
  });
  it('has unique ids, territories and valid stats', () => {
    expect(new Set(BREEDS.map((b) => b.id)).size).toBe(20);
    expect(new Set(BREEDS.map((b) => b.territory.id)).size).toBe(20);
    for (const b of BREEDS) {
      for (const v of Object.values(b.stats)) expect(v).toBeGreaterThanOrEqual(1);
      for (const v of Object.values(b.stats)) expect(v).toBeLessThanOrEqual(10);
      expect(SIZE_CLASSES[b.sizeClass]).toBeDefined();
    }
  });
  it('size classes never shrink as tiers rise past the starter', () => {
    const order = ['small', 'medium', 'large', 'giant'];
    for (let i = 2; i < BREEDS.length; i++) {
      expect(order.indexOf(BREEDS[i].sizeClass)).toBeGreaterThanOrEqual(
        order.indexOf(BREEDS[i - 1].sizeClass),
      );
    }
  });
});

describe('stat formulas (DESIGN.md 5.3)', () => {
  it('derives Mutt values', () => {
    const d = deriveStats(getBreed('mutt').stats);
    expect(d.runSpeed).toBe(7.5);
    expect(d.maxHp).toBe(175);
    expect(d.biteDamage).toBe(21);
    expect(d.staminaPool).toBe(120);
    expect(d.noseRadius).toBe(50);
    expect(d.detectionMultiplier).toBeCloseTo(1.0);
  });
});

describe('progression', () => {
  it('promotes via xp', () => {
    const r = addXp({ breedId: 'mutt', xp: 0, dominanceWins: 1 }, 300);
    expect(r.progress.breedId).toBe('pug');
    expect(r.progress.dominanceWins).toBe(0);
    expect(r.promotions).toEqual([{ breedId: 'pug', via: 'xp' }]);
  });
  it('chains multiple xp promotions', () => {
    const r = addXp({ breedId: 'mutt', xp: 0, dominanceWins: 0 }, 1200);
    expect(r.progress.breedId).toBe('dachshund');
    expect(r.promotions).toHaveLength(3);
  });
  it('promotes via dominance (2 wins into tier 2) and lifts xp to the threshold', () => {
    let r = addDominanceWins({ breedId: 'mutt', xp: 40, dominanceWins: 0 }, 1);
    expect(r.progress.breedId).toBe('mutt');
    r = addDominanceWins(r.progress, 1);
    expect(r.progress.breedId).toBe('pug');
    expect(r.progress.xp).toBe(300);
    expect(r.progress.dominanceWins).toBe(0);
    expect(r.promotions[0].via).toBe('dominance');
  });
  it('needs 3 wins from tier 9 onward and a Champion (2) plus 1 is enough', () => {
    let r = addDominanceWins({ breedId: 'bulldog', xp: 0, dominanceWins: 0 }, 2);
    expect(r.progress.breedId).toBe('bulldog');
    r = addDominanceWins(r.progress, 1);
    expect(r.progress.breedId).toBe('border_collie');
  });
  it('stops at the final breed', () => {
    const r = checkPromotion({ breedId: 'alpha_wolfdog', xp: 1e6, dominanceWins: 9 });
    expect(r.promotions).toHaveLength(0);
    expect(nextBreed('alpha_wolfdog')).toBeUndefined();
  });
});

describe('dominance rules (DESIGN.md 6.2)', () => {
  const now = 1_000_000_000_000;
  const base = (): DominanceContext => ({
    player: { kind: 'player', id: 'p1', breedId: 'beagle', accountId: 'a1', deviceId: 'd1' },
    opponent: { kind: 'npc', id: 'npc-1', breedId: 'beagle' },
    dealtMostDamage: true,
    now,
    recent: [],
    opponentWinsAgainstPlayer24h: 0,
  });

  it('counts a same-size win', () => {
    expect(evaluateDominanceWin(base())).toEqual({ counted: true, weight: 1, reason: 'ok' });
  });
  it('counts larger opponents, rejects smaller ones', () => {
    const big = base();
    big.opponent.breedId = 'rottweiler';
    expect(evaluateDominanceWin(big).counted).toBe(true);
    const small = base();
    small.player.breedId = 'bulldog'; // medium
    small.opponent.breedId = 'pug'; // small
    expect(evaluateDominanceWin(small)).toMatchObject({ counted: false, reason: 'opponent_smaller' });
  });
  it('double weight for champions', () => {
    const c = base();
    c.opponent.isChampion = true;
    expect(evaluateDominanceWin(c).weight).toBe(2);
  });
  it('rejects repeats within 24h but allows after', () => {
    const c = base();
    c.recent = [{ opponentId: 'npc-1', counted: true, at: now - 3_600_000 }];
    expect(evaluateDominanceWin(c).reason).toBe('repeat_within_24h');
    c.recent = [{ opponentId: 'npc-1', counted: true, at: now - 25 * 3_600_000 }];
    expect(evaluateDominanceWin(c).counted).toBe(true);
  });
  it('rejects party members, same account and same device', () => {
    const party = base();
    party.player.partyId = 'x';
    party.opponent = { kind: 'player', id: 'p2', breedId: 'beagle', partyId: 'x' };
    expect(evaluateDominanceWin(party).reason).toBe('same_party');
    const acct = base();
    acct.opponent = { kind: 'player', id: 'p2', breedId: 'beagle', accountId: 'a1' };
    expect(evaluateDominanceWin(acct).reason).toBe('same_account');
    const dev = base();
    dev.opponent = { kind: 'player', id: 'p2', breedId: 'beagle', deviceId: 'd1' };
    expect(evaluateDominanceWin(dev).reason).toBe('same_device');
  });
  it('rejects when not top damage', () => {
    const c = base();
    c.dealtMostDamage = false;
    expect(evaluateDominanceWin(c).reason).toBe('not_top_damage');
  });
  it('detects win trading between a pair', () => {
    const c = base();
    c.opponent = { kind: 'player', id: 'p2', breedId: 'beagle' };
    c.opponentWinsAgainstPlayer24h = 4;
    expect(evaluateDominanceWin(c).reason).toBe('win_trading');
  });
});

describe('movement', () => {
  const mutt = getBreed('mutt');
  const params = { stats: mutt.stats, modelScale: 0.6 };

  it('moves forward at run speed and faces +z at yaw 0', () => {
    let s = initialMoveState(0, 0, mutt.stats);
    for (let i = 0; i < 20; i++) s = stepMovement(s, input({ moveZ: 1 }), params);
    expect(s.z).toBeCloseTo(7.5, 1); // 20 * 0.05 s * 7.5 m/s
    expect(s.x).toBeCloseTo(0, 5);
    expect(s.yaw).toBeCloseTo(0);
  });
  it('right is -x when facing +z', () => {
    let s = initialMoveState(0, 0, mutt.stats);
    s = stepMovement(s, input({ moveX: 1 }), params);
    expect(s.x).toBeLessThan(0);
  });
  it('normalises diagonal speed and clamps inflated input', () => {
    let s = initialMoveState(0, 0, mutt.stats);
    s = stepMovement(s, input({ moveX: 50, moveZ: 50, dt: 999 }), params);
    expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(7.5 * 0.05 + 1e-6);
  });
  it('sprints faster and drains stamina, then falls back to running', () => {
    let s = initialMoveState(0, 0, mutt.stats);
    s = stepMovement(s, input({ moveZ: 1, sprint: true }), params);
    expect(s.z).toBeGreaterThan(7.5 * 0.05);
    expect(s.stamina).toBeLessThan(120);
    s = { ...s, stamina: 0 };
    const before = s.z;
    s = stepMovement(s, input({ moveZ: 1, sprint: true }), params);
    expect(s.z - before).toBeCloseTo(7.5 * 0.05, 5);
  });
  it('jumps and lands', () => {
    let s = initialMoveState(0, 0, mutt.stats);
    s = stepMovement(s, input({ jump: true }), params);
    expect(s.y).toBeGreaterThan(0);
    for (let i = 0; i < 40; i++) s = stepMovement(s, input(), params);
    expect(s.y).toBe(0);
  });
  it('is blocked by tall obstacles but can jump a low one', () => {
    const wall = { minX: -5, maxX: 5, minZ: 2, maxZ: 3, height: 10 };
    let s = initialMoveState(0, 0, mutt.stats);
    for (let i = 0; i < 40; i++) s = stepMovement(s, input({ moveZ: 1 }), { ...params, obstacles: [wall] });
    expect(s.z).toBeLessThan(2);

    const fence = { minX: -5, maxX: 5, minZ: 2, maxZ: 2.2, height: 0.6 };
    s = initialMoveState(0, 0, mutt.stats);
    for (let i = 0; i < 80; i++) {
      s = stepMovement(s, input({ moveZ: 1, jump: s.z > 0.8 && s.z < 1.6 }), { ...params, obstacles: [fence] });
    }
    expect(s.z).toBeGreaterThan(3);
  });
  it('picket fences block walking but can be jumped; walls cannot', () => {
    const run = (h: number, jump: boolean) => {
      const fence = { minX: -5, maxX: 5, minZ: 2, maxZ: 2.2, height: h };
      let st = initialMoveState(0, 0, mutt.stats);
      for (let i = 0; i < 120; i++) {
        st = stepMovement(st, input({ moveZ: 1, jump: jump && st.z > 0.9 && st.z < 1.6 }), { ...params, obstacles: [fence] });
      }
      return st.z;
    };
    expect(run(0.75, false)).toBeLessThan(2);
    expect(run(0.75, true)).toBeGreaterThan(3);
    expect(run(3, true)).toBeLessThan(2);
  });
  it('stays inside bounds', () => {
    let s = initialMoveState(0, 0, mutt.stats);
    const bounds = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
    for (let i = 0; i < 100; i++) s = stepMovement(s, input({ moveZ: 1 }), { ...params, bounds });
    expect(s.z).toBeLessThanOrEqual(1);
  });
});
