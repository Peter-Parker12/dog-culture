import { describe, expect, it } from 'vitest';
import { MISSIONS, combatXpFor, getMission, inBiteArc, isInSafeZone, xpAfterDefeat } from './index';

describe('bite arc', () => {
  const a = { x: 0, y: 0, z: 0, yaw: 0 }; // faces +z
  it('hits a target in front within reach', () => {
    expect(inBiteArc(a, 0.6, { x: 0, y: 0, z: 0.8, yaw: 0 }, 0.6)).toBe(true);
  });
  it('misses behind, beside-far, too far, or on another level', () => {
    expect(inBiteArc(a, 0.6, { x: 0, y: 0, z: -0.5, yaw: 0 }, 0.6)).toBe(false);
    expect(inBiteArc(a, 0.6, { x: 0, y: 0, z: 3, yaw: 0 }, 0.6)).toBe(false);
    expect(inBiteArc(a, 0.6, { x: 0, y: 3, z: 0.5, yaw: 0 }, 0.6)).toBe(false);
  });
  it('larger biters reach farther', () => {
    const t = { x: 0, y: 0, z: 1.5, yaw: 0 };
    expect(inBiteArc(a, 0.6, t, 0.6)).toBe(false);
    expect(inBiteArc(a, 1.7, t, 0.6)).toBe(true);
  });
  it('respects facing', () => {
    const east = { x: 0, y: 0, z: 0, yaw: Math.PI / 2 }; // faces +x
    expect(inBiteArc(east, 0.6, { x: 0.8, y: 0, z: 0, yaw: 0 }, 0.6)).toBe(true);
    expect(inBiteArc(east, 0.6, { x: 0, y: 0, z: 0.8, yaw: 0 }, 0.6)).toBe(false);
  });
});

describe('combat xp', () => {
  it('is 5% of the defeated tier threshold, min 5', () => {
    expect(combatXpFor('mutt')).toBe(5);
    expect(combatXpFor('beagle')).toBe(95);
    expect(combatXpFor('alpha_wolfdog')).toBe(5000);
  });
  it('defeat costs 2% but never below the tier threshold', () => {
    expect(xpAfterDefeat('pug', 1000)).toBe(980);
    expect(xpAfterDefeat('pug', 305)).toBe(300);
    expect(xpAfterDefeat('mutt', 0)).toBe(0);
  });
});

describe('world', () => {
  it('has a safe zone at the spawn', () => {
    expect(isInSafeZone(0, 0)).toBe(true);
    expect(isInSafeZone(50, 50)).toBe(false);
  });
});

describe('missions data', () => {
  it('has the 30 launch missions with unique ids and matching xp', () => {
    expect(MISSIONS).toHaveLength(30);
    expect(new Set(MISSIONS.map((m) => m.id)).size).toBe(30);
    expect(getMission('mark_territory').xp).toBe(20);
    expect(getMission('butcher_heist').xp).toBe(400);
    expect(getMission('butcher_heist').maxPlayers).toBe(4);
  });
  it('every mission has objectives and at least mark_territory is implemented', () => {
    for (const m of MISSIONS) expect(m.objectives.length).toBeGreaterThan(0);
    expect(MISSIONS.filter((m) => m.implemented).map((m) => m.id)).toEqual(['mark_territory']);
  });
});

import { BLOCK_KINDS, HUB_BOUNDS, HUB_CHAMPION, HUB_LAYOUT, HUB_OBSTACLES, HUB_POLES, HUB_SPAWN, generateHubLayout } from './index';

describe('hub layout', () => {
  const inside = (x: number, z: number, m = 0) =>
    HUB_OBSTACLES.some((o) => x > o.minX - m && x < o.maxX + m && z > o.minZ - m && z < o.maxZ + m);

  it('is deterministic', () => {
    const again = generateHubLayout();
    expect(again.obstacles).toEqual(HUB_LAYOUT.obstacles);
    expect(again.trees).toEqual(HUB_LAYOUT.trees);
  });
  it('has a real city worth of content', () => {
    expect(HUB_LAYOUT.blocks).toHaveLength(16);
    expect(BLOCK_KINDS.flat().filter((k) => k === 'park')).toHaveLength(1);
    expect(HUB_LAYOUT.buildings.length).toBeGreaterThan(40);
    expect(HUB_LAYOUT.trees.length).toBeGreaterThan(40);
    expect(HUB_LAYOUT.cars.length).toBeGreaterThan(15);
    expect(HUB_LAYOUT.lamps.length).toBeGreaterThan(20);
    expect(HUB_LAYOUT.stalls.length).toBeGreaterThan(4);
  });
  it('keeps every collider inside the hub bounds', () => {
    for (const o of HUB_OBSTACLES) {
      expect(o.minX).toBeGreaterThanOrEqual(HUB_BOUNDS.minX);
      expect(o.maxX).toBeLessThanOrEqual(HUB_BOUNDS.maxX);
      expect(o.minZ).toBeGreaterThanOrEqual(HUB_BOUNDS.minZ);
      expect(o.maxZ).toBeLessThanOrEqual(HUB_BOUNDS.maxZ);
    }
  });
  it('keeps spawn, safe zone, hydrants and champion free of colliders', () => {
    expect(inside(HUB_SPAWN.x, HUB_SPAWN.z, 4)).toBe(false);
    for (const p of HUB_POLES) expect(inside(p.x, p.z, 0.8)).toBe(false);
    expect(inside(HUB_CHAMPION.x, HUB_CHAMPION.z, 1.5)).toBe(false);
  });
  it('has a rear wall of buildings but open alleys: no two buildings overlap', () => {
    const b = HUB_LAYOUT.buildings;
    for (let i = 0; i < b.length; i++) {
      for (let j = i + 1; j < b.length; j++) {
        const overlap = b[i].minX < b[j].maxX && b[i].maxX > b[j].minX && b[i].minZ < b[j].maxZ && b[i].maxZ > b[j].minZ;
        expect(overlap).toBe(false);
      }
    }
  });
});
