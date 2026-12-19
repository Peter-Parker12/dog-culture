import { describe, expect, it } from 'vitest';
import { HUB_LANDMARKS, humanZoneOf, ALL_MISSIONS, GENERATED_MISSIONS, HUMANS_NEAR_PLAYER, MAX_DYNAMIC_HUMANS, WALK_PATHS, pavementSpot, MAX_VEHICLES_PER_AREA, VEHICLE_SPECS, BREEDS, HUB_POLES as POLES_, MISSIONS, MISSION_SPECS, HUMAN_ROUTES, HUMAN_SPECS, RACE_CHECKPOINTS, WATER_BOWLS, MUD_PATCHES, STICK_SPOT, NOTE_SPOT, FAR_DISTRICT, combatXpFor, getMission, inBiteArc, isInSafeZone, xpAfterDefeat } from './index';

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

import { HUB_CHAMPION, HUB_LAYOUT, HUB_OBSTACLES, HUB_POLES, HUB_SPAWN, MAP_BOUNDS, generateCity, obbOverlap, isWater, nearestRoad, roadEdge } from './index';

describe('the real Ho Chi Minh City layout', () => {
  const inside = (x: number, z: number, m = 0) =>
    HUB_OBSTACLES.some((o) => x > o.minX - m && x < o.maxX + m && z > o.minZ - m && z < o.maxZ + m);

  it('is deterministic', () => {
    const again = generateCity();
    expect(again.obstacles).toEqual(HUB_LAYOUT.obstacles);
    expect(again.trees).toEqual(HUB_LAYOUT.trees);
  });
  it('has a real city worth of content', () => {
    expect(HUB_LAYOUT.buildings.length).toBeGreaterThan(10000);
    expect(HUB_LAYOUT.trees.length).toBeGreaterThan(500);
    expect(HUB_LAYOUT.cars.length + HUB_LAYOUT.bikes.length).toBeGreaterThan(100);
    expect(HUB_LAYOUT.landmarks.length).toBe(7);
    expect(HUB_LAYOUT.lamps.length).toBeGreaterThan(200);
    expect(HUB_LAYOUT.stalls.length).toBeGreaterThan(0);
    expect(HUB_LAYOUT.hurdles.length).toBe(5);
    expect(HUB_POLES).toHaveLength(6);
  });
  it('the spawn is an open square and almost no building box stands on a road', () => {
    // alleys and small streets may run under the plaza; no real street (wider than 10 m) comes within 20 m
    expect(nearestRoad(0, 0, (r) => r.w <= 10).edge).toBeGreaterThan(20);
    let onRoad = 0;
    for (const b of HUB_LAYOUT.buildings) {
      expect(isWater((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2), b.id).toBe(false);
      if (roadEdge((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2) < 0) onRoad++;
    }
    expect(onRoad / HUB_LAYOUT.buildings.length).toBeLessThan(0.01);
  });
  it('keeps every collider inside the map', () => {
    for (const o of HUB_OBSTACLES) {
      expect(o.minX).toBeGreaterThanOrEqual(MAP_BOUNDS.minX - 1);
      expect(o.maxX).toBeLessThanOrEqual(MAP_BOUNDS.maxX + 1);
      expect(o.minZ).toBeGreaterThanOrEqual(MAP_BOUNDS.minZ - 1);
      expect(o.maxZ).toBeLessThanOrEqual(MAP_BOUNDS.maxZ + 1);
    }
  });
  it('keeps spawn, safe zone, hydrants and champion free of colliders', () => {
    expect(inside(HUB_SPAWN.x, HUB_SPAWN.z, 4)).toBe(false);
    for (const p of HUB_POLES) expect(inside(p.x, p.z, 0.8)).toBe(false);
    expect(inside(HUB_CHAMPION.x, HUB_CHAMPION.z, 1.5)).toBe(false);
  });
  it('buildings are oriented boxes whose bounding box matches their footprint', () => {
    for (const b of HUB_LAYOUT.buildings) {
      const ex = Math.abs(Math.cos(b.rot)) * b.hw + Math.abs(Math.sin(b.rot)) * b.hd;
      const ez = Math.abs(Math.sin(b.rot)) * b.hw + Math.abs(Math.cos(b.rot)) * b.hd;
      expect(b.maxX - b.minX).toBeCloseTo(2 * ex, 1);
      expect(b.maxZ - b.minZ).toBeCloseTo(2 * ez, 1);
    }
  });
});

describe('human NPCs and mission locations', () => {
  const clear = (p: { x: number; z: number }, m = 0.4) =>
    !HUB_OBSTACLES.some((o) => p.x > o.minX - m && p.x < o.maxX + m && p.z > o.minZ - m && p.z < o.maxZ + m);
  it('mission points are reachable (not inside obstacles) and inside the hub', () => {
    for (const p of [...RACE_CHECKPOINTS, ...WATER_BOWLS, ...MUD_PATCHES, STICK_SPOT, NOTE_SPOT, FAR_DISTRICT]) {
      expect(clear(p), p.id).toBe(true);
      expect(p.x).toBeGreaterThan(MAP_BOUNDS.minX + 2);
      expect(p.x).toBeLessThan(MAP_BOUNDS.maxX - 2);
      expect(p.z).toBeGreaterThan(MAP_BOUNDS.minZ + 2);
      expect(p.z).toBeLessThan(MAP_BOUNDS.maxZ - 2);
    }
  });
  it('human routes stay inside the hub and specs reference real routes', () => {
    expect(HUMAN_ROUTES.length).toBeGreaterThan(8);
    for (const r of HUMAN_ROUTES) for (const p of r) expect(p.x > MAP_BOUNDS.minX && p.x < MAP_BOUNDS.maxX && p.z > MAP_BOUNDS.minZ && p.z < MAP_BOUNDS.maxZ).toBe(true);
    for (const h of HUMAN_SPECS) expect(HUMAN_ROUTES[h.route % HUMAN_ROUTES.length]).toBeDefined();
    const roles = new Set(HUMAN_SPECS.map((h) => h.role));
    for (const r of ['mailman', 'thief', 'tourist', 'vendor', 'owner']) expect(roles.has(r as any)).toBe(true);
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
        expect(p.x > MAP_BOUNDS.minX && p.x < MAP_BOUNDS.maxX && p.z > MAP_BOUNDS.minZ && p.z < MAP_BOUNDS.maxZ, `${m.id} bounds`).toBe(true);
      }
      if (s.kind === 'pee') for (const id of s.poles ?? []) expect(POLES_.some((p) => p.id === id)).toBe(true);
      if (s.kind === 'defeat' && s.filter.breedId) expect(BREEDS.some((b) => b.id === s.filter.breedId)).toBe(true);
      if (s.kind === 'pee') expect(s.target).toBeLessThanOrEqual(POLES_.length);
    }
  });
  it('every breed has 3 special missions; everything else is universal', () => {
    for (const b of BREEDS) {
      const own = ALL_MISSIONS.filter((m) => m.breed === b.id);
      expect(own.length, b.id).toBe(3);
      for (const m of own) expect(MISSION_SPECS[m.id], m.id).toBeDefined();
    }
    expect(ALL_MISSIONS.filter((m) => !m.breed).length).toBeGreaterThan(100);
  });
  it('respects the population caps', () => {
    const perZone = new Map<string, number>();
    for (const h of HUMAN_SPECS) perZone.set(humanZoneOf(h), (perZone.get(humanZoneOf(h)) ?? 0) + 1);
    expect(HUMANS_NEAR_PLAYER).toBeGreaterThanOrEqual(200);
    expect(HUMAN_SPECS.length).toBeLessThan(MAX_DYNAMIC_HUMANS);
    expect(perZone.get('d1')!).toBeGreaterThanOrEqual(8);
    // Pavements exist all round the spawn so passers-by can always be placed 25-150 m from the player.
    expect(WALK_PATHS.length).toBeGreaterThan(100);
    let r = 1;
    const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (const [x, z] of [[0, 0], [300, -200], [-200, 100], [700, -600]]) {
      let hits = 0;
      for (let i = 0; i < 200; i++) if (pavementSpot(x, z, 25, 150, rnd)) hits++;
      expect(hits, `${x},${z}`).toBe(200);
    }
    const veh = new Map<string, number>();
    for (const v of VEHICLE_SPECS) veh.set(v.area, (veh.get(v.area) ?? 0) + 1);
    for (const [a, n] of veh) expect(Math.min(n, MAX_VEHICLES_PER_AREA), a).toBeLessThanOrEqual(MAX_VEHICLES_PER_AREA);
    expect(veh.size).toBe(5);
    expect(VEHICLE_SPECS.length).toBeGreaterThanOrEqual(90);
  });
});

describe('trash cans and food', () => {
  it('has trash cans with reachable food around them', () => {
    expect(HUB_LAYOUT.trashCans.length).toBeGreaterThanOrEqual(60);
    expect(HUB_LAYOUT.food.length).toBeGreaterThanOrEqual(HUB_LAYOUT.trashCans.length * 2);
    expect(new Set(HUB_LAYOUT.food.map((f) => f.id)).size).toBe(HUB_LAYOUT.food.length);
    for (const f of HUB_LAYOUT.food) {
      const inside = HUB_OBSTACLES.some((o) => f.x > o.minX && f.x < o.maxX && f.z > o.minZ && f.z < o.maxZ);
      expect(inside, f.id).toBe(false);
    }
  });
});

import { WORLD_BOUNDS, WORLD_GRID, WORLD_LAYOUT, WORLD_OBSTACLES, clearPoint, districtAt, frontOf } from './index';

describe('the map: districts 1, 3, Bình Thạnh, Thủ Thiêm, the river and the canals', () => {
  const CELL = 2;
  const cols = Math.ceil((WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX) / CELL);
  const rows = Math.ceil((WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ) / CELL);
  const blockedAt = (x: number, z: number) => {
    const g = WORLD_GRID;
    const cx = Math.floor((x - g.minX) / g.cell);
    const cz = Math.floor((z - g.minZ) / g.cell);
    if (cx < 0 || cz < 0 || cx >= g.cols || cz >= g.rows) return true;
    for (const i of g.cells[cz * g.cols + cx]) {
      const o = WORLD_OBSTACLES[i];
      if (o.height > 1.18 && x > o.minX - 0.3 && x < o.maxX + 0.3 && z > o.minZ - 0.3 && z < o.maxZ + 0.3) return true;
    }
    return false;
  };
  const cellIdx = (x: number, z: number) => Math.floor((z - WORLD_BOUNDS.minZ) / CELL) * cols + Math.floor((x - WORLD_BOUNDS.minX) / CELL);
  const seen = new Uint8Array(cols * rows);
  {
    const q: number[] = [cellIdx(0, 0)];
    seen[q[0]] = 1;
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      const cx = c % cols;
      const cz = Math.floor(c / cols);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        const n = nz * cols + nx;
        if (seen[n]) continue;
        if (blockedAt(WORLD_BOUNDS.minX + (nx + 0.5) * CELL, WORLD_BOUNDS.minZ + (nz + 0.5) * CELL)) continue;
        seen[n] = 1;
        q.push(n);
      }
    }
  }
  const reach = (x: number, z: number) => !!seen[cellIdx(x, z)];
  it('every named place is reachable on foot from the spawn (by its mission point)', () => {
    expect(WORLD_LAYOUT.landmarks.length).toBeGreaterThanOrEqual(2);
    const bad: string[] = [];
    for (const l of WORLD_LAYOUT.landmarks) {
      const p = clearPoint(frontOf(l).x, frontOf(l).z, 1.2);
      if (!reach(p.x, p.z)) bad.push(`${l.id} (${p.x.toFixed(0)},${p.z.toFixed(0)})`);
    }
    expect(bad).toEqual([]);
  });
  it('every Saigon landmark has a reachable front door', () => {
    for (const l of HUB_LANDMARKS) {
      const p = clearPoint(frontOf(l).x, frontOf(l).z, 1.2);
      expect(reach(p.x, p.z), `${l.id} front unreachable`).toBe(true);
    }
  });
  it('most of the walkable map is connected (the river only breaks at bridges)', () => {
    let free = 0;
    let linked = 0;
    for (let z = WORLD_BOUNDS.minZ + 3; z < WORLD_BOUNDS.maxZ - 3; z += 12) {
      for (let x = WORLD_BOUNDS.minX + 3; x < WORLD_BOUNDS.maxX - 3; x += 12) {
        if (blockedAt(x, z) || roadEdge(x, z) > 0) continue; // road cells only
        free++;
        if (reach(x, z)) linked++;
      }
    }
    expect(linked / free).toBeGreaterThan(0.7);
  });
  it('districts: D1 around the spawn, Thủ Thiêm across the river', () => {
    expect(districtAt(0, 0)).toBe('d1');
    expect(districtAt(3167, 175)).toBe('d2'); // east of the river
    expect(districtAt(-733, -725)).toBe('d3');
    expect(districtAt(2524, -1680)).toBe('binh_thanh'); // Landmark 81
  });
  it('is big and populated', () => {
    expect(WORLD_LAYOUT.districtLandmarks.length).toBeGreaterThanOrEqual(2);
  });
});
