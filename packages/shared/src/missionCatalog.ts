import { BREEDS } from './breeds';
import { ROADS } from './geo';
import { frontOf } from './layoutTypes';
import { HUB_LANDMARKS, HUB_POLES } from './hubLayout';
import type { MissionDef, Objective } from './mission';
import type { MissionSpec } from './missionSpecs';
import { WATER_BOWLS, clearPoint, type Pt } from './missionWorld';
import { WORLD_LAYOUT } from './outskirts';

/**
 * 100+ extra missions generated from templates (deterministic, so server and client agree).
 * Every mission differs in target, place, count, role or time limit. Hand-written ones live in missions.json.
 */
export type MissionCategory = 'Explore' | 'Races' | 'Social' | 'Tailing' | 'Deliveries' | 'Combat' | 'Fitness' | 'Hydrants' | 'Nature' | 'Classic';

export interface CatalogEntry {
  def: MissionDef;
  spec: MissionSpec;
  category: MissionCategory;
}

/** Sixteen real streets spread over the map: each is an "Explore" stop (a kerb point mid-street). */
const blockPts: (Pt & { name: string })[] = (() => {
  const cand: { name: string; x: number; z: number; len: number }[] = [];
  const seen = new Set<string>();
  const roads = [...ROADS].filter((r) => r.name && !r.bridge && (r.cls === 'primary' || r.cls === 'secondary' || r.cls === 'trunk' || r.cls === 'tertiary')).sort((a, b) => b.p.length - a.p.length);
  for (const r of roads) {
    if (seen.has(r.name)) continue;
    let len = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) len += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
    if (len < 90) continue;
    const mid = Math.floor(r.p.length / 4) * 2;
    cand.push({ name: r.name, x: r.p[mid], z: r.p[mid + 1], len });
    seen.add(r.name);
  }
  cand.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  const out: typeof cand = [];
  for (const c of cand) {
    if (out.length >= 16) break;
    if (out.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > 140) && Math.hypot(c.x, c.z) > 60) out.push(c);
  }
  return out.map((c, i) => ({ id: `blk_${i}`, name: c.name, ...clearPoint(c.x, c.z, 1.2) }));
})();

const entries: CatalogEntry[] = [];
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const manhattan = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);

function add(
  id: string,
  name: string,
  category: MissionCategory,
  xp: number,
  spec: MissionSpec,
  objective: Objective,
  timeLimitSec?: number,
) {
  const difficulty = xp >= 90 ? 'hard' : xp >= 45 ? 'medium' : 'easy';
  entries.push({
    category,
    spec: timeLimitSec ? { ...spec, timeLimitSec } : spec,
    def: {
      id,
      name,
      description: spec.text,
      difficulty,
      mode: 'solo',
      maxPlayers: 1,
      xp,
      bones: Math.round(xp / 2),
      timeLimitSec,
      implemented: true,
      objectives: [objective],
    },
  });
}

const O = {
  visit: (id: string): Objective => ({ id, type: 'collect', itemPrefix: 'POINT_', count: 1 }),
  race: (id: string): Objective => ({ id, type: 'race', checkpoints: ['a', 'b', 'c'] }),
  talk: (id: string, count: number): Objective => ({ id, type: 'interact_npc', npcId: 'human', count }),
  bark: (id: string, count: number): Objective => ({ id, type: 'bark_at', npcId: 'human', count }),
  tail: (id: string): Objective => ({ id, type: 'tail_target', npcId: 'human', maxDistM: 25, minDistM: 8 }),
  fetch: (id: string): Objective => ({ id, type: 'fetch_item', itemId: 'item', deliverTo: 'target' }),
  defeat: (id: string): Objective => ({ id, type: 'defeat_npc', npcId: 'dog' }),
  pee: (id: string, count: number): Objective => ({ id, type: 'pee_on', count, targetPrefix: 'POLE_' }),
  count: (id: string): Objective => ({ id, type: 'collect', itemPrefix: 'METRIC_', count: 1 }),
};

// ---- 1. Explore: visit every district (16)
for (const p of blockPts) {
  const d = dist(p, { x: 0, z: 0 });
  add(
    `x_explore_${p.id}`,
    `Explore ${p.name}`,
    'Explore',
    15 + Math.round(d / 6),
    { kind: 'visit', points: [{ id: p.id, x: p.x, z: p.z }], ordered: false, radius: 3.5, text: `Sniff out ${p.name}. Follow the gold beacon on the sidewalk corner.` },
    O.visit(p.id),
  );
}

// ---- 1a. Saigon landmarks (6)
for (const l of HUB_LANDMARKS) {
  const p = { id: `lm_${l.id}`, ...clearPoint(frontOf(l).x, frontOf(l).z, 1.2) };
  const d = dist(p, { x: 0, z: 0 });
  add(
    `x_landmark_${l.id}`,
    `Visit ${l.name}`,
    'Explore',
    20 + Math.round(d / 5),
    { kind: 'visit', points: [p], ordered: false, radius: 4, text: `Find ${l.name} in District 1 (gold beacon in front of it).` },
    O.visit(p.id),
  );
}

// ---- 1b. Explore the other districts and the river (landmarks)
for (const l of WORLD_LAYOUT.landmarks) {
  const d = dist(l, { x: 0, z: 0 });
  add(
    `x_visit_${l.id}`,
    `Journey to ${l.name}`,
    'Explore',
    25 + Math.round(d / 4),
    { kind: 'visit', points: [{ id: l.id, ...clearPoint(frontOf(l).x, frontOf(l).z, 1.2) }], ordered: false, radius: 4.5, text: `Travel to ${l.name} (gold beacon). It is ${Math.round(d)} m from the plaza: follow the roads and cross the bridges.` },
    O.visit(l.id),
  );
}

// ---- 1c. District tours: visit every landmark of a district (4)
for (const [dId, label] of [['d3', 'District 3'], ['binh_thanh', 'Bình Thạnh'], ['d2', 'District 2 / Thủ Đức'], ['riverside', 'the Saigon Riverside']] as const) {
  const pts = WORLD_LAYOUT.districtLandmarks
    .filter((l) => l.district === dId)
    .map((l) => ({ id: l.id, name: l.name, ...clearPoint(frontOf(l).x, frontOf(l).z, 1.2) }))
    .slice(0, 5);
  if (pts.length < 2) continue;
  add(
    `x_tour_${dId}`,
    `Grand Tour of ${label}`,
    'Explore',
    60 + pts.length * 15,
    { kind: 'visit', points: pts.map((p) => ({ id: `tour_${p.id}`, x: p.x, z: p.z })), ordered: false, radius: 4.5, text: `Visit all ${pts.length} stops of ${label}: ${pts.map((p) => p.name).join(', ')}.` },
    O.visit(`tour_${dId}`),
  );
}

// ---- 2. Races: three-stop timed runs between districts (10)
for (let k = 0; k < 10; k++) {
  const a = blockPts[k % 16];
  const b = blockPts[(k + 5) % 16];
  const c = blockPts[(k + 10) % 16];
  const len = manhattan({ x: 0, z: 0 }, a) + manhattan(a, b) + manhattan(b, c);
  const limit = Math.round(len / 5.5 + 30);
  add(
    `x_race_${k + 1}`,
    `City Dash ${k + 1}: ${a.name} to ${c.name}`,
    'Races',
    40 + Math.round(len / 25),
    { kind: 'visit', points: [a, b, c].map((p) => ({ id: p.id, x: p.x, z: p.z })), ordered: true, radius: 4, text: `Reach ${a.name}, then ${b.name}, then ${c.name} within ${limit} s. Sprint with Shift!` },
    O.race(`race${k}`),
    limit,
  );
}

// ---- 3. Social (18)
const social: [string, 'interact' | 'bark', any, number, boolean, string][] = [
  ['Say Hi to Two Neighbors', 'interact', 'neighbor', 2, true, 'Walk up to 2 different neighbors and press K.'],
  ['Neighborhood Watch', 'interact', 'neighbor', 4, true, 'Greet 4 different neighbors (K).'],
  ['Block Party', 'interact', 'neighbor', 5, true, 'Greet 5 different neighbors (K).'],
  ['Mayor of the Street', 'interact', 'neighbor', 6, true, 'Greet 6 different neighbors (K).'],
  ['Golden Retriever Energy', 'interact', 'neighbor', 8, true, 'Greet 8 different neighbors (K). Be friendly!'],
  ['Tourist Trap', 'interact', 'tourist', 2, true, 'Pose for 2 different tourists (K).'],
  ['Good Boy Moment', 'interact', 'owner', 1, true, 'Say hello to the stick owner (K).'],
  ['Friendly Face', 'interact', 'any', 4, true, 'Greet any 4 different people (K).'],
  ['Social Butterfly', 'interact', 'any', 7, true, 'Greet any 7 different people (K).'],
  ['Pup About Town', 'interact', 'any', 10, true, 'Greet any 10 different people (K).'],
  ['Alert Bark', 'bark', 'any', 3, true, 'Bark (Q) at 3 different people within 8 m.'],
  ['Town Crier', 'bark', 'any', 7, true, 'Bark (Q) at 7 different people.'],
  ['Loudmouth', 'bark', 'any', 10, true, 'Bark (Q) at 10 different people.'],
  ['Neighborhood Alarm', 'bark', 'neighbor', 4, true, 'Bark (Q) at 4 different neighbors.'],
  ['Tourist Spooker', 'bark', 'tourist', 2, true, 'Bark (Q) at 2 different tourists.'],
  ['Vendor Pester', 'bark', 'vendor', 2, false, 'Bark (Q) at the food vendor twice.'],
  ['Mailman Menace', 'bark', 'mailman', 1, false, 'Bark (Q) at the mailman once.'],
  ['Mailman Marathon', 'bark', 'mailman', 5, false, 'Bark (Q) at the mailman 5 times.'],
  ['Monk Greeting', 'interact', 'monk', 2, true, 'Greet 2 different monks at a pagoda (K). Xá Lợi and Vĩnh Nghiêm are in District 3.'],
  ['Student Chat', 'interact', 'student', 3, true, 'Greet 3 different students near the museums and towers (K).'],
  ['Xe Ôm Friends', 'interact', 'driver', 3, true, 'Greet 3 different xe ôm (motorbike taxi) drivers (K).'],
  ['Pagoda Echo', 'bark', 'monk', 2, true, 'Bark (Q) at 2 different monks. They have heard worse.'],
  ['Student Startle', 'bark', 'student', 3, true, 'Bark (Q) at 3 different students.'],
  ['Honk Back', 'bark', 'driver', 3, true, 'Bark (Q) at 3 different xe ôm drivers.'],
  ['Saigon Mayor', 'interact', 'any', 15, true, 'Greet any 15 different people across the districts.'],
];
social.forEach(([name, kind, who, n, distinct, text], i) => {
  const replies = kind === 'interact' ? ['"Aww, hello there!"', '"Who\'s a good dog?"', '"What a happy pup!"'] : ['"Woah, easy there!"', '"Okay, I see you!"', '"That was loud!"'];
  add(
    `x_social_${i + 1}`,
    name,
    'Social',
    12 + n * (kind === 'interact' ? 4 : 5),
    { kind, who, target: n, distinct, text, replies } as MissionSpec,
    kind === 'interact' ? O.talk(`s${i}`, n) : O.bark(`s${i}`, n),
  );
});

// ---- 3b. Befriend: talk (K) to the same person 3 times to become friends (+XP each, plus the mission reward)
const befriends: [string, any, number, string][] = [
  ['Make a Friend', 'any', 1, 'Talk (K) to the same person 3 times to become friends.'],
  ['Three New Friends', 'any', 3, 'Befriend 3 different people. Talk (K) to each one 3 times.'],
  ['Friend of the Street', 'any', 5, 'Befriend 5 different people. Talk (K) to each one 3 times.'],
  ['Best Friend Forever', 'any', 10, 'Befriend 10 different people. Talk (K) to each one 3 times.'],
  ['Everybody Knows Your Name', 'any', 20, 'Befriend 20 different people across the city.'],
  ['Neighbor Besties', 'neighbor', 3, 'Befriend 3 neighbors (K x3 each).'],
  ['Tourist Pals', 'tourist', 2, 'Befriend 2 tourists (K x3 each).'],
  ['Vendor Buddy', 'vendor', 1, 'Befriend a street vendor (K x3).'],
  ['Pagoda Companion', 'monk', 2, 'Befriend 2 monks (K x3 each).'],
  ['Study Buddies', 'student', 3, 'Befriend 3 students (K x3 each).'],
  ['Xe Om Crew', 'driver', 3, 'Befriend 3 xe ôm drivers (K x3 each).'],
  ['Mailman\'s Pal', 'mailman', 1, 'Befriend the mailman (K x3).'],
];
befriends.forEach(([name, who, n, text], i) => {
  add(
    `x_friend_${i + 1}`,
    name,
    'Social',
    20 + n * 12,
    { kind: 'befriend', who, target: n, text } as MissionSpec,
    O.talk(`f${i}`, n),
  );
});

// ---- 4. Tailing (6)
const tails: [string, any, number, number, number, number][] = [
  ['Quick Shadow', 'thief', 8, 25, 20, 40],
  ['Long Shadow', 'thief', 8, 25, 60, 95],
  ['Mail Route Tag-Along', 'mailman', 6, 22, 30, 60],
  ['Tourist Tail', 'tourist', 5, 20, 30, 55],
  ['Follow the Food', 'vendor', 5, 18, 25, 50],
  ['Stick Stalker', 'owner', 6, 22, 40, 65],
];
for (const [name, who, min, max, sec, xp] of tails) {
  add(
    `x_tail_${name.toLowerCase().replace(/[^a-z]+/g, '_')}`,
    name,
    'Tailing',
    xp,
    { kind: 'tail', who, min, max, target: sec, text: `Keep the ${who === 'thief' ? 'Suspicious Stranger' : who} ${min}-${max} m away for ${sec} s. Closer than ${min} m and you get noticed.` },
    O.tail(`t_${who}`),
  );
}

// ---- 5. Deliveries (20 point-to-point + 8 to people)
const items = ['Parcel', 'Newspaper', 'Squeaky Ball', 'Letter', 'Lost Glove', 'Bone', 'Postcard', 'Wallet', 'Keys', 'Sandwich', 'Teddy Bear', 'Frisbee'];
for (let k = 0; k < 12; k++) {
  const a = blockPts[(k * 3 + 1) % 16];
  let b = blockPts[(k * 5 + 8) % 16];
  if (b.id === a.id) b = blockPts[(k * 5 + 9) % 16];
  const len = manhattan(a, b);
  const limit = Math.round(len / 5 + 45);
  add(
    `x_deliver_${k + 1}`,
    `Special Delivery: ${items[k]} to ${b.name}`,
    'Deliveries',
    35 + Math.round(len / 12),
    { kind: 'fetch', item: { id: `item_${k}`, x: a.x, z: a.z }, deliver: { point: { id: `drop_${k}`, x: b.x, z: b.z } }, radius: 3.5, text: `Pick up the ${items[k].toLowerCase()} at ${a.name}, then carry it to ${b.name} within ${limit} s.` },
    O.fetch(`d${k}`),
    limit,
  );
}
for (let k = 0; k < 8; k++) {
  const a = blockPts[(k * 2 + 3) % 16];
  const role: any = (['vendor', 'mailman', 'tourist', 'neighbor', 'owner', 'vendor', 'tourist', 'mailman'] as const)[k];
  const item = items[(k + 4) % items.length];
  add(
    `x_handoff_${k + 1}`,
    `Hand Over the ${item} (${role})`,
    'Deliveries',
    30 + k * 4,
    { kind: 'fetch', item: { id: `hitem_${k}`, x: a.x, z: a.z }, deliver: { role }, radius: 2, text: `Grab the ${item.toLowerCase()} at ${a.name}, then find the ${role} and deliver it (they're highlighted on the map).` },
    O.fetch(`h${k}`),
  );
}

// ---- 6. Combat (NPC dogs)
const combat: [string, MissionSpec['kind'] extends never ? never : any, number][] = [];
const defeatSpec = (target: number, filter: any, text: string): MissionSpec => ({ kind: 'defeat', target, filter, text });
add('x_fight_small_1', 'Pick on Someone Your Size', 'Combat', 35, defeatSpec(1, { size: 'small' }, 'Defeat 1 small NPC dog.'), O.defeat('c1'));
add('x_fight_small_3', 'Small Fry Sweep', 'Combat', 80, defeatSpec(3, { size: 'small' }, 'Defeat 3 small NPC dogs.'), O.defeat('c2'));
add('x_fight_medium_1', 'Mid-Weight Bout', 'Combat', 55, defeatSpec(1, { size: 'medium' }, 'Defeat 1 medium NPC dog.'), O.defeat('c3'));
add('x_fight_medium_2', 'Mid-Weight Double', 'Combat', 100, defeatSpec(2, { size: 'medium' }, 'Defeat 2 medium NPC dogs.'), O.defeat('c4'));
add('x_fight_large_1', 'Big Dog Challenge', 'Combat', 90, defeatSpec(1, { size: 'large' }, 'Defeat 1 large NPC dog.'), O.defeat('c5'));
add('x_fight_terr_1', 'Turf Defender', 'Combat', 60, defeatSpec(1, { temperament: 'territorial' }, 'Defeat 1 territorial (orange name) NPC dog.'), O.defeat('c6'));
add('x_fight_terr_3', 'Turf Cleaner', 'Combat', 140, defeatSpec(3, { temperament: 'territorial' }, 'Defeat 3 territorial NPC dogs.'), O.defeat('c7'));
add('x_fight_aggr_1', 'Bully Buster', 'Combat', 75, defeatSpec(1, { temperament: 'aggressive' }, 'Defeat 1 aggressive (red name) NPC dog.'), O.defeat('c8'));
add('x_fight_friendly_2', 'Rough Play', 'Combat', 50, defeatSpec(2, { temperament: 'friendly' }, 'Defeat 2 friendly (green name) NPC dogs. They only run away, so catch them!'), O.defeat('c9'));
add('x_fight_any_5', 'Dogcatcher', 'Combat', 120, defeatSpec(5, {}, 'Defeat any 5 NPC dogs.'), O.defeat('c10'));
for (const b of BREEDS.filter((x) => x.tier <= 10 && x.id !== 'mutt').slice(0, 9)) {
  add(
    `x_fight_${b.id}`,
    `Beat a ${b.name}`,
    'Combat',
    40 + b.tier * 8,
    defeatSpec(1, { breedId: b.id }, `Find and defeat a ${b.name} NPC dog.`),
    O.defeat(`b_${b.id}`),
  );
}
void combat;

// ---- 7. Hydrants (8)
const poleIds = HUB_POLES.map((p) => p.id);
for (const n of [2, 3, 4, 6]) {
  add(
    `x_pee_any_${n}`,
    n === 6 ? 'Mark the Whole Hub' : `Mark ${n} Hydrants`,
    'Hydrants',
    10 + n * 6,
    { kind: 'pee', target: n, text: `Mark any ${n} red hydrants (press E beside them).` },
    O.pee(`p${n}`, n),
  );
}
// Hydrants in pairs by compass direction from the plaza (north is up on the map, so z < 0).
const byAngle = [...HUB_POLES].sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
const compass = (x: number, z: number) => {
  const deg = ((Math.atan2(-z, x) * 180) / Math.PI + 360) % 360; // 0 = east, 90 = north
  return ['East', 'Northeast', 'North', 'Northwest', 'West', 'Southwest', 'South', 'Southeast'][Math.round(deg / 45) % 8];
};
for (let k = 0; k + 1 < byAngle.length; k += 2) {
  const pair = [byAngle[k], byAngle[k + 1]];
  const name = `${compass((pair[0].x + pair[1].x) / 2, (pair[0].z + pair[1].z) / 2)} Hydrants`;
  add(
    `x_pee_${name.toLowerCase().replace(/ /g, '_')}`,
    `Mark the ${name}`,
    'Hydrants',
    15 + pair.length * 10,
    { kind: 'pee', target: pair.length, poles: pair.map((p) => p.id), text: `Mark both hydrants on the ${name.replace(' Hydrants', '').toLowerCase()} side of the plaza (marked on the map).` },
    O.pee(`pq_${name}`, pair.length),
  );
}
void poleIds;

// ---- 8. Fitness counters (14)
const counters: [string, 'travel' | 'sprint' | 'jumps' | 'bites', number, number, string][] = [
  ['Morning Stroll', 'travel', 200, 15, 'Travel 200 m on foot.'],
  ['Neighborhood Patrol', 'travel', 500, 30, 'Travel 500 m on foot.'],
  ['Long Walk', 'travel', 1000, 55, 'Travel 1 km on foot.'],
  ['Ultra Dog', 'travel', 2500, 110, 'Travel 2.5 km on foot.'],
  ['Quick Zoomies', 'sprint', 100, 20, 'Sprint 100 m (hold Shift).'],
  ['Zoomie Session', 'sprint', 250, 45, 'Sprint 250 m (hold Shift).'],
  ['Greyhound Mode', 'sprint', 600, 95, 'Sprint 600 m (hold Shift).'],
  ['Bunny Hops', 'jumps', 5, 10, 'Jump 5 times (Space).'],
  ['Pogo Pup', 'jumps', 15, 25, 'Jump 15 times (Space).'],
  ['Trampoline Dog', 'jumps', 40, 55, 'Jump 40 times (Space).'],
  ['Practice Snaps', 'bites', 5, 10, 'Bite 5 times (J). Air bites count.'],
  ['Snappy', 'bites', 15, 25, 'Bite 15 times.'],
  ['Chomp Champion', 'bites', 40, 60, 'Bite 40 times.'],
  ['Marathon Dog', 'travel', 5000, 200, 'Travel 5 km on foot.'],
];
counters.forEach(([name, metric, n, xp, text], i) =>
  add(`x_fit_${i + 1}`, name, 'Fitness', xp, { kind: 'counter', metric, target: n, text }, O.count(`f${i}`)),
);

// ---- 9. Nature: mud rolls and water stops (8)
const mudSpots = [blockPts[10], blockPts[9], blockPts[11], blockPts[5], blockPts[6], blockPts[1]];
mudSpots.forEach((p, i) => {
  add(
    `x_mud_${i + 1}`,
    `Roll Near ${p.name}`,
    'Nature',
    14 + i * 3,
    { kind: 'interactPoint', points: [{ id: `mudx_${i}`, x: p.x, z: p.z }], target: 1, text: `Go to the marker at ${p.name} and press K to roll in the dirt.`, reply: 'Rolled in it. Maximum dirt achieved.' } as MissionSpec,
    O.visit(`m${i}`),
  );
});
for (let i = 0; i < 2; i++) {
  const bowl = WATER_BOWLS[i + 1];
  add(
    `x_water_${i + 1}`,
    `Thirsty Walk ${i + 1}`,
    'Nature',
    18,
    { kind: 'visit', points: [{ id: `wx_${i}`, x: bowl.x, z: bowl.z }], ordered: false, radius: 3, text: `Get to the water bowl on the ${i === 0 ? 'east' : 'west'} side of the plaza (marker) for a drink.` },
    O.visit(`w${i}`),
  );
}

export const GENERATED_MISSIONS: MissionDef[] = entries.map((e) => e.def);
export const GENERATED_SPECS: Record<string, MissionSpec> = Object.fromEntries(entries.map((e) => [e.def.id, e.spec]));
export const GENERATED_CATEGORY: Record<string, MissionCategory> = Object.fromEntries(entries.map((e) => [e.def.id, e.category]));
