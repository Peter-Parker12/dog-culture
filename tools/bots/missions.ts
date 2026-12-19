import { Client } from 'colyseus.js';
import { HUB_LAYOUT, PROTOCOL_VERSION, districtAt } from '@dog/shared';
import { createHuman } from '../../apps/server/src/humans';
import { newRun, onBefriend, onBark, onCounter, onInteract, onDefeat, tickMission } from '../../apps/server/src/missionEngine';

/** Run against: DOG_SHIELD_SECONDS=0 DOG_NPC_COUNT=0 PORT=2567 (humans are on by default). */
const url = process.env.SERVER_URL ?? 'ws://localhost:2567';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) failed = true;
};

// ---- engine unit checks with fake humans
const H = (role: any, x: number, z: number) => {
  const h = createHuman({ role, name: role, route: 0, start: 0, speed: 1, idle: 0 });
  h.x = x;
  h.z = z;
  return h;
};
{
  const hs = [H('neighbor', 0, 0), H('neighbor', 2, 0), H('neighbor', 1, 1), H('mailman', 50, 50)];
  const run = newRun('greet_neighbors', 0);
  let t = 1000;
  const e1 = onInteract(run, 0, 0, hs, t);
  check('greet: first neighbor counts', e1.changed && run.progress === 1);
  t += 1000;
  const dup = onInteract(run, 0, 0, hs.slice(0, 1), t);
  check('greet: same neighbor twice does not count', !dup.changed && run.progress === 1);
  t += 1000;
  onInteract(run, 2, 0, hs, t);
  t += 1000;
  const e3 = onInteract(run, 1, 1, hs, t);
  check('greet: 3 different neighbors completes', !!e3.complete && e3.complete.xp === 25);
  const far = onInteract(newRun('greet_neighbors', 0), 100, 100, hs, 5000);
  check('greet: nobody in reach does nothing', !far.changed);
}
{
  const run = newRun('x_friend_2', 0);
  const a = H('neighbor', 0, 0), b = H('tourist', 1, 0), c = H('monk', 2, 0);
  check('befriend: counts a new friend', onBefriend(run, a).changed && run.progress === 1);
  onBefriend(run, a);
  check('befriend: same person is not counted twice', run.progress === 1);
  onBefriend(run, b);
  const done = onBefriend(run, c);
  check('befriend: 3 friends completes with XP', !!done.complete && done.complete.xp === 56, JSON.stringify(done.complete));
  const tour = newRun('x_friend_7', 0); // Tourist Pals
  check('befriend: role filter respected', !onBefriend(tour, a).changed && onBefriend(tour, b).changed);
}
{
  const hs = [H('mailman', 3, 3)];
  const run = newRun('mailman_showdown', 0);
  let t = 0;
  let last;
  for (let i = 0; i < 3; i++) last = onBark(run, 0, 0, hs, (t += 2000));
  check('mailman: 3 barks completes (same person allowed)', !!last?.complete);
  const far = onBark(newRun('mailman_showdown', 0), 40, 40, hs, 9000);
  check('bark out of range ignored', !far.changed && !!far.say);
}
{
  const run = newRun('park_race', 0);
  const cps = (run.spec as any).points as { x: number; z: number }[];
  const wrong = tickMission(run, cps[2].x, cps[2].z, [], 1000, 0.05);
  check('race: out-of-order checkpoint ignored', !wrong.changed);
  let ev;
  for (const c of cps) ev = tickMission(run, c.x, c.z, [], 2000, 0.05);
  check('race: ordered checkpoints complete', !!ev?.complete);
  const late = tickMission(newRun('park_race', 0), 0, 0, [], 91_000, 0.05);
  check('race: time limit fails the mission', !!late.failed);
}
{
  const run = newRun('fetch_stick', 0);
  const s = run.spec as any;
  const owner = H('owner', s.item.x + 20, s.item.z);
  const pick = tickMission(run, s.item.x, s.item.z, [owner], 100, 0.05);
  check('fetch: touching the item picks it up', pick.changed && run.carrying);
  const far = tickMission(run, s.item.x, s.item.z, [owner], 200, 0.05);
  check('fetch: not delivered while away from owner', !far.complete);
  owner.x = s.item.x + 1;
  owner.z = s.item.z;
  const done = tickMission(run, s.item.x, s.item.z, [owner], 300, 0.05);
  check('fetch: delivering to the owner completes', !!done.complete);
}
{
  const thief = H('thief', 0, 20);
  const run = newRun('follow_thief', 0);
  for (let i = 0; i < 20 * 41; i++) tickMission(run, 0, 0, [thief], i * 50, 0.05); // 20 m away for 41 s
  check('tail: 41 s at 20 m completes', run.progress >= 40);
  const run2 = newRun('follow_thief', 0);
  for (let i = 0; i < 20 * 10; i++) tickMission(run2, 0, 0, [thief], i * 50, 0.05);
  check('tail: progress accrues', run2.progress > 9);
  thief.z = 3;
  for (let i = 0; i < 20 * 3; i++) tickMission(run2, 0, 0, [thief], 10_000 + i * 50, 0.05);
  check('tail: getting too close resets progress', run2.progress === 0);
}
const dog = (o: any) => ({ champion: false, isNpcDog: true, sizeClass: 'small', breedId: 'beagle', temperament: 'friendly', ...o });
check('champion defeat completes pack leader trial', !!onDefeat(newRun('pack_leader_trial', 0), dog({ champion: true })).complete && !onDefeat(newRun('pack_leader_trial', 0), dog({})).complete);
{
  const run = newRun('x_fight_small_3', 0);
  onDefeat(run, dog({ sizeClass: 'large' }));
  onDefeat(run, dog({ isNpcDog: false }));
  check('defeat: filter by size and NPC-dog only', run.progress === 0);
  onDefeat(run, dog({}));
  onDefeat(run, dog({}));
  check('defeat: 3 small NPC dogs completes', !!onDefeat(run, dog({})).complete);
  const b = newRun('x_fight_beagle', 0);
  check('defeat: specific breed', !onDefeat(b, dog({ breedId: 'pug' })).complete && !!onDefeat(b, dog({ breedId: 'beagle' })).complete);
}
{
  const run = newRun('x_fit_5', 0); // sprint 100 m
  let done = false;
  for (let i = 0; i < 100; i++) done = !!onCounter(run, 'sprint', 1).complete || done;
  check('counter: sprint metres accumulate to completion', done);
  check('counter: wrong metric ignored', !onCounter(newRun('x_fit_5', 0), 'jumps', 50).changed);
}

// ---- live server
const room = await new Client(url).joinOrCreate('region', { regionId: 'hub', name: 'MissionBot', protocol: PROTOCOL_VERSION });
const updates: any[] = [];
room.onMessage('mission_update', (m) => updates.push(m));
await sleep(600);
const dogs = () => [...(room.state as any).dogs.values()] as any[];
const humans = () => dogs().filter((d) => d.kind === 'human');
await sleep(2500); // the crowd fills in at 2 bursts a second
const me = (room.state as any).dogs.get(room.sessionId);
const nearMe = humans().filter((h) => Math.hypot(h.x - me.x, h.z - me.z) < 150);
check('about 200 people walk around the player', nearMe.length >= 200, `${nearMe.length} within 150 m (${humans().length} total)`);
const cars = () => dogs().filter((d) => d.kind === 'vehicle');
const vArea = new Map<string, number>();
for (const c of cars()) vArea.set(districtAt(c.x, c.z), (vArea.get(districtAt(c.x, c.z)) ?? 0) + 1);
check('traffic everywhere, within the 30 cap per area', cars().length >= 90 && [...vArea.values()].every((n) => n <= 30 + 4), `${cars().length} vehicles ${JSON.stringify([...vArea])}`);
const carSnap = new Map(cars().map((c) => [c.id, { x: c.x, z: c.z }]));
const roles = new Set(humans().map((h) => h.temperament));
check('all human roles present', ['mailman', 'thief', 'tourist', 'vendor', 'owner', 'neighbor', 'student', 'driver'].every((r) => roles.has(r)), [...roles].join(','));
const snap = new Map(humans().map((h) => [h.id, { x: h.x, z: h.z }]));
await sleep(4000);
const moved = humans().filter((h) => snap.has(h.id) && Math.hypot(h.x - snap.get(h.id)!.x, h.z - snap.get(h.id)!.z) > 0.5).length;
const carsMoved = cars().filter((c) => Math.hypot(c.x - carSnap.get(c.id)!.x, c.z - carSnap.get(c.id)!.z) > 10).length;
check('cars are driving', carsMoved >= 60, `${carsMoved} moved >10 m in 4 s`);
check('humans walk around', moved >= 60, `${moved} moved in 4 s`);
check('join starts the hydrant mission', updates.at(-1)?.missionId === 'mark_territory');
// ---- eating: sprint to the nearest food piece near the plaza, then press F
{
  const notices: string[] = [];
  let eatenMsg: string[] | null = null;
  room.onMessage('notice', (m: any) => notices.push(m.text));
  room.onMessage('food', (m: any) => (eatenMsg = m.eaten));
  const food = HUB_LAYOUT.food.filter((f) => Math.hypot(f.x, f.z) < 20).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
  check('food exists near the plaza', !!food);
  if (food) {
    let seq = 0;
    const me = () => (room.state as any).dogs.get(room.sessionId);
    for (let i = 0; i < 400 && Math.hypot(food.x - me().x, food.z - me().z) > 1.2; i++) {
      const dx = food.x - me().x;
      const dz = food.z - me().z;
      room.send('input', { seq: ++seq, dt: 1 / 30, moveX: 0, moveZ: 1, yaw: Math.atan2(dx, dz), sprint: true, jump: i % 40 < 2 });
      await sleep(33);
    }
    await sleep(600); // walking up is enough: no button
    const ate = notices.some((t) => /Yum/.test(t));
    const full = notices.some((t) => /full/.test(t));
    check('walking up to food eats it (or says you are full)', ate || full, `${notices.at(-1) ?? 'no notice'} me=${me().x.toFixed(1)},${me().z.toFixed(1)} food=${food.x.toFixed(1)},${food.z.toFixed(1)} hp=${me().hp}`);
    if (ate) {
      check('eating restores stamina', notices.some((t) => /\+\d+ stamina/.test(t)), notices.at(-1) ?? '');
      check('eaten food is broadcast', !!eatenMsg && (eatenMsg as string[]).includes(food.id));
    }
  }
}
room.send('mission_accept', { missionId: 'fountain_tour' });
await sleep(400);
const u = updates.at(-1);
check('accepting a mission switches it', u?.missionId === 'fountain_tour' && u.target === 3 && u.points.length === 3, JSON.stringify({ id: u?.missionId, t: u?.target }));
room.send('mission_accept', { missionId: 'x_fit_1' });
await sleep(300);
check('catalog missions can be started', updates.at(-1)?.missionId === 'x_fit_1' && updates.at(-1).target === 200);
room.send('mission_accept', { missionId: 'jailbreak' });
await sleep(300);
check('unimplemented mission is refused', updates.at(-1)?.missionId === 'x_fit_1');
room.send('mission_abandon');
await sleep(300);
check('abandon clears the mission', updates.at(-1)?.missionId === null);
// ---- missions run automatically; skipping starts the next one at once
const before = updates.length;
await sleep(4500);
const auto = updates.at(-1);
check('a new mission starts by itself', !!auto?.missionId && updates.length > before, auto?.missionId);
room.send('mission_skip');
await sleep(400);
const skipped = updates.at(-1);
check('skip swaps in a different mission', !!skipped?.missionId && skipped.missionId !== auto.missionId, skipped?.missionId);
room.send('mission_accept', { missionId: 'b_pug_1' });
await sleep(300);
check('another breed\'s special is refused', updates.at(-1)?.missionId === skipped.missionId);
room.send('mission_accept', { missionId: 'b_mutt_1' });
await sleep(300);
check('own breed special can be started', updates.at(-1)?.missionId === 'b_mutt_1' && updates.at(-1).breed === 'Mutt');
await room.leave();
console.log(failed ? 'MISSIONS CHECK FAILED' : 'MISSIONS OK');
process.exit(failed ? 1 : 0);
