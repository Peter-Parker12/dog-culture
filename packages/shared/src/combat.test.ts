import { describe, expect, it } from 'vitest';
import { humanZoneOf, ALL_MISSIONS, GENERATED_MISSIONS, MAX_HUMANS_PER_AREA, MAX_VEHICLES_PER_AREA, VEHICLE_SPECS, BREEDS, HUB_POLES as POLES_, MISSIONS, MISSION_SPECS, HUMAN_ROUTES, HUMAN_SPECS, RACE_CHECKPOINTS, WATER_BOWLS, MUD_PATCHES, STICK_SPOT, NOTE_SPOT, FAR_DISTRICT, combatXpFor, getMission, inBiteArc, isInSafeZone, xpAfterDefeat } from './index';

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
    // Every playable mission needs a runtime spec, and every spec belongs to a playable mission.
    const playable = ALL_MISSIONS.filter((m) => m.implemented).map((m) => m.id).sort();
    expect(playable).toEqual(Object.keys(MISSION_SPECS).sort());
    expect(playable).toContain('mark_territory');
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

describe('human NPCs and mission locations', () => {
  const clear = (p: { x: number; z: number }, m = 0.4) =>
    !HUB_OBSTACLES.some((o) => p.x > o.minX - m && p.x < o.maxX + m && p.z > o.minZ - m && p.z < o.maxZ + m);
  it('mission points are reachable (not inside obstacles) and inside the hub', () => {
    for (const p of [...RACE_CHECKPOINTS, ...WATER_BOWLS, ...MUD_PATCHES, STICK_SPOT, NOTE_SPOT, FAR_DISTRICT]) {
      expect(clear(p), p.id).toBe(true);
      expect(Math.abs(p.x)).toBeLessThan(HUB_BOUNDS.maxX - 2);
      expect(Math.abs(p.z)).toBeLessThan(HUB_BOUNDS.maxZ - 2);
    }
  });
  it('human routes stay inside the hub and specs reference real routes', () => {
    expect(HUMAN_ROUTES.length).toBeGreaterThan(8);
    for (const r of HUMAN_ROUTES) for (const p of r) expect(Math.abs(p.x) < 445 && Math.abs(p.z) < 445).toBe(true);
    for (const h of HUMAN_SPECS) expect(HUMAN_ROUTES[h.route % HUMAN_ROUTES.length]).toBeDefined();
    const roles = new Set(HUMAN_SPECS.map((h) => h.role));
    for (const r of ['mailman', 'thief', 'tourist', 'vendor', 'owner', 'neighbor']) expect(roles.has(r as any)).toBe(true);
  });
});

describe('mission catalog and population caps', () => {
  it('has 100+ generated missions, all different', () => {
    expect(GENERATED_MISSIONS.length).toBeGreaterThanOrEqual(100);
    expect(ALL_MISSIONS.length).toBeGreaterThanOrEqual(130);
    expect(new Set(ALL_MISSIONS.map((m) => m.id)).size).toBe(ALL_MISSIONS.length);
    expect(new Set(GENERATED_MISSIONS.map((m) => m.name)).size).toBe(GENERATED_MISSIONS.length);
    // Same text + same target would mean two identical missions.
    expect(new Set(GENERATED_MISSIONS.map((m) => m.description)).size).toBe(GENERATED_MISSIONS.length);
    for (const m of GENERATED_MISSIONS) expect(m.xp).toBeGreaterThan(0);
  });
  it('every generated mission is playable: points reachable, filters valid', () => {
    const clearOf = (p: { x: number; z: number }) => !WORLD_OBSTACLES.some((o) => p.x > o.minX - 0.3 && p.x < o.maxX + 0.3 && p.z > o.minZ - 0.3 && p.z < o.maxZ + 0.3);
    for (const m of GENERATED_MISSIONS) {
      const s: any = MISSION_SPECS[m.id];
      expect(s, m.id).toBeDefined();
      const pts: any[] = [...(s.points ?? []), ...(s.item ? [s.item] : []), ...(s.deliver?.point ? [s.deliver.point] : [])];
      for (const p of pts) {
        expect(clearOf(p), `${m.id} ${p.id}`).toBe(true);
        expect(Math.abs(p.x) < 448 && Math.abs(p.z) < 448, `${m.id} bounds`).toBe(true);
      }
      if (s.kind === 'pee') for (const id of s.poles ?? []) expect(POLES_.some((p) => p.id === id)).toBe(true);
      if (s.kind === 'defeat' && s.filter.breedId) expect(BREEDS.some((b) => b.id === s.filter.breedId)).toBe(true);
      if (s.kind === 'pee') expect(s.target).toBeLessThanOrEqual(POLES_.length);
    }
  });
  it('respects the population caps', () => {
    const perZone = new Map<string, number>();
    for (const h of HUMAN_SPECS) perZone.set(humanZoneOf(h), (perZone.get(humanZoneOf(h)) ?? 0) + 1);
    for (const [z, n] of perZone) expect(n, z).toBeLessThanOrEqual(MAX_HUMANS_PER_AREA);
    expect([...perZone.keys()].sort()).toEqual(['city', 'country', 'forest', 'suburbs']);
    expect(perZone.get('forest')!).toBeGreaterThanOrEqual(15);
    expect(HUMAN_SPECS.length).toBeGreaterThanOrEqual(90);
    expect(VEHICLE_SPECS.length).toBeLessThanOrEqual(MAX_VEHICLES_PER_AREA);
    expect(VEHICLE_SPECS.length).toBeGreaterThanOrEqual(20);
  });
});

describe('trash cans and food', () => {
  it('has trash cans with reachable food around them', () => {
    expect(HUB_LAYOUT.trashCans.length).toBeGreaterThanOrEqual(25);
    expect(HUB_LAYOUT.food.length).toBeGreaterThanOrEqual(HUB_LAYOUT.trashCans.length * 2);
    expect(new Set(HUB_LAYOUT.food.map((f) => f.id)).size).toBe(HUB_LAYOUT.food.length);
    for (const f of HUB_LAYOUT.food) {
      const inside = HUB_OBSTACLES.some((o) => f.x > o.minX && f.x < o.maxX && f.z > o.minZ && f.z < o.maxZ);
      expect(inside, f.id).toBe(false);
    }
  });
});

import { WORLD_BOUNDS, WORLD_GRID, WORLD_LAYOUT, WORLD_OBSTACLES, MAX_HUMANS_PER_AREA as _cap } from './index';

describe('the wider world (forest, suburbs, countryside, rivers)', () => {
  void _cap;
  const CELL = 2;
  const cols = Math.ceil((WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX) / CELL);
  const blockedAt = (x: number, z: number) => {
    const g = WORLD_GRID;
    const cx = Math.floor((x - g.minX) / g.cell);
    const cz = Math.floor((z - g.minZ) / g.cell);
    if (cx < 0 || cz < 0 || cx >= g.cols || cz >= g.rows) return true;
    for (const i of g.cells[cz * g.cols + cx]) {
      const o = WORLD_OBSTACLES[i];
      if (o.height > 1.18 && x > o.minX - 0.4 && x < o.maxX + 0.4 && z > o.minZ - 0.4 && z < o.maxZ + 0.4) return true;
    }
    return false;
  };
  const reach = (() => {
    const seen = new Uint8Array(cols * cols);
    const idx = (x: number, z: number) => Math.floor((z - WORLD_BOUNDS.minZ) / CELL) * cols + Math.floor((x - WORLD_BOUNDS.minX) / CELL);
    const q: number[] = [idx(0, 0)];
    seen[q[0]] = 1;
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      const cx = c % cols;
      const cz = Math.floor(c / cols);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= cols) continue;
        const n = nz * cols + nx;
        if (seen[n]) continue;
        if (blockedAt(WORLD_BOUNDS.minX + (nx + 0.5) * CELL, WORLD_BOUNDS.minZ + (nz + 0.5) * CELL)) continue;
        seen[n] = 1;
        q.push(n);
      }
    }
    return (x: number, z: number) => !!seen[idx(x, z)];
  })();
  it('every named landmark is on open ground and reachable on foot from the spawn', () => {
    expect(WORLD_LAYOUT.landmarks.length).toBeGreaterThanOrEqual(12);
    for (const l of WORLD_LAYOUT.landmarks) {
      expect(blockedAt(l.x, l.z), `${l.id} blocked`).toBe(false);
      expect(reach(l.x, l.z), `${l.id} unreachable`).toBe(true);
    }
  });
  it('rivers are crossable only at bridges and fords', () => {
    // Walk along the creek: reachable cells on both banks only near bridges.
    expect(reach(176, 0)).toBe(true); // on the bridge
    expect(reach(176, 30)).toBe(false); // in the water
    expect(reach(300, 0)).toBe(true); // forest trail, far side
    expect(reach(0, 341)).toBe(true); // Whisker bridge
    expect(reach(0, 420)).toBe(true); // farmland beyond it
    expect(reach(-122, -236)).toBe(true); // brook ford
  });
  it('is big and populated', () => {
    expect(WORLD_LAYOUT.trees.length).toBeGreaterThan(1000);
    expect(WORLD_LAYOUT.buildings.length).toBeGreaterThan(60);
    expect(WORLD_LAYOUT.fields.length).toBeGreaterThan(20);
    expect(WORLD_LAYOUT.water.length).toBeGreaterThanOrEqual(7);
    expect(WORLD_LAYOUT.bridges.length).toBeGreaterThanOrEqual(10);
  });
});
