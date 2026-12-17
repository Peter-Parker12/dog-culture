import { Client, type Room } from 'colyseus.js';
import { HUB_POLES, INPUT_DT, PROTOCOL_VERSION, getBreed, runSpeed } from '@dog/shared';

/**
 * Run against a server started with: DOG_SHIELD_SECONDS=0 DOG_NPC_COUNT=0
 * (no spawn shield, no NPC dogs) so scenarios are deterministic.
 */
const url = process.env.SERVER_URL ?? 'ws://localhost:2567';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) failed = true;
};

type Dog = { x: number; z: number; yaw: number; hp: number; maxHp: number; status: string; breedId: string; xp: number; dominanceWins: number; lastSeq: number };
const dogOf = (room: Room, id: string) => (room.state as any).dogs.get(id) as Dog | undefined;

interface Bot {
  room: Room;
  id: string;
  seq: number;
  events: Record<string, any[]>;
}

async function join(name: string): Promise<Bot> {
  const room = await new Client(url).joinOrCreate('region', { regionId: 'hub', name, protocol: PROTOCOL_VERSION });
  const bot: Bot = { room, id: room.sessionId, seq: 0, events: {} };
  for (const ev of ['xp', 'dominance_win', 'level_up', 'mission_update', 'mission_complete', 'hit', 'downed', 'respawn', 'notice']) {
    room.onMessage(ev, (m) => (bot.events[ev] ??= []).push(m));
  }
  return bot;
}
const me = (b: Bot) => dogOf(b.room, b.id)!;

function send(b: Bot, moveX: number, moveZ: number, yaw: number, sprint = false, jump = false) {
  b.room.send('input', { seq: ++b.seq, dt: INPUT_DT, moveX, moveZ, yaw, sprint, jump });
}
async function walk(b: Bot, seconds: number, hz: number, dt: number, moveZ = 1, yaw = 0) {
  for (let i = 0; i < Math.round(seconds * hz); i++) {
    b.room.send('input', { seq: ++b.seq, dt, moveX: 0, moveZ, yaw, sprint: false, jump: false });
    await sleep(1000 / hz);
  }
}
async function goTo(b: Bot, x: number, z: number, stopAt = 1.0, sprint = true) {
  // Steers straight at the target. When progress stalls (building corner, fence, tree) it hops and strafes.
  let best = Infinity;
  let stalled = 0;
  let escape = 0;
  let dir = 1;
  for (let i = 0; i < 2400; i++) {
    const d = me(b);
    const dx = x - d.x;
    const dz = z - d.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= stopAt) return true;
    if (dist < best - 0.3) {
      best = dist;
      stalled = 0;
    } else stalled++;
    const yaw = Math.atan2(dx, dz);
    if (stalled > 25) {
      escape = 24;
      stalled = 0;
      dir = -dir;
    }
    if (escape > 0) {
      escape--;
      send(b, dir, 0.4, yaw, sprint, true);
    } else send(b, 0, 1, yaw, sprint, stalled > 8);
    await sleep(1000 / 30);
  }
  return false;
}
async function biteUntilDown(attacker: Bot, victim: Bot, maxSeconds = 25) {
  const start = Date.now();
  while (Date.now() - start < maxSeconds * 1000) {
    const v = me(victim);
    if (v.status === 'downed' || v.hp <= 0) return true;
    const a = me(attacker);
    send(attacker, 0, 0.001, Math.atan2(v.x - a.x, v.z - a.z)); // face the victim without moving
    attacker.room.send('action', { type: 'bite' });
    await sleep(100);
  }
  return false;
}

// ---------------------------------------------------------------- movement
const a = await join('BotA');
const b = await join('BotB');
const c = await join('BotC');
await sleep(300);

check('B sees A in shared state', !!dogOf(b.room, a.id));
const start = { x: me(a).x, z: me(a).z };
await walk(a, 2, 30, INPUT_DT);
await sleep(300);
const moved = Math.hypot(me(a).x - start.x, me(a).z - start.z);
const expected = runSpeed(getBreed('mutt').stats.spd) * 2;
check('honest client moves about run speed', moved > expected * 0.7 && moved <= expected * 1.1, `moved ${moved.toFixed(1)} m (expected ~${expected.toFixed(1)})`);
check('server acknowledges input sequence', me(a).lastSeq > 30, `lastSeq=${me(a).lastSeq}`);
check('B sees A move', Math.abs(dogOf(b.room, a.id)!.z - me(a).z) < 1.5);

const before = { x: me(b).x, z: me(b).z };
await walk(b, 2, 120, 5);
await sleep(400);
const hackMoved = Math.hypot(me(b).x - before.x, me(b).z - before.z);
check('speed-hack is capped near real speed', hackMoved <= expected * 1.3, `moved ${hackMoved.toFixed(1)} m (limit ${(expected * 1.3).toFixed(1)})`);

// ---------------------------------------------------------------- safe zone
await goTo(a, 0, 0, 2);
await goTo(b, 3, 0, 2, false);
const hpBefore = me(b).hp;
a.room.send('action', { type: 'bite' });
await sleep(500);
check('no combat inside the safe zone', me(b).hp === hpBefore && (a.events.notice ?? []).some((n) => /safe zone/i.test(n.text)));

// ---------------------------------------------------------------- combat + dominance
await goTo(b, 50, 0, 1.5);
await goTo(c, -50, 0, 1.5);
await goTo(a, me(b).x, me(b).z, 0.7);
const xpBefore = me(a).xp;
const bDowned = await biteUntilDown(a, b);
check('A defeats B by biting', bDowned && me(b).status === 'downed', `B hp ${me(b).hp.toFixed(0)}`);
await sleep(300);
check('A gets combat XP (5)', me(a).xp === xpBefore + 5, `xp ${me(a).xp}`);
check('first Dominance win counted (1/2)', me(a).dominanceWins === 1 && (a.events.dominance_win?.length ?? 0) === 1, JSON.stringify(a.events.dominance_win?.[0] ?? {}));
check('victim got downed event and respawns', (b.events.notice ?? []).some((n) => /defeated you/i.test(n.text)));

await goTo(a, me(c).x, me(c).z, 0.7);
const cDowned = await biteUntilDown(a, c);
check('A defeats C', cDowned);
await sleep(400);
check('second win promotes A to Pug via Dominance', me(a).breedId === 'pug' && (a.events.level_up?.[0]?.via === 'dominance'), `breed ${me(a).breedId}, xp ${me(a).xp}`);
check('promotion lifts xp to Pug threshold (300)', me(a).xp >= 300 && me(a).dominanceWins === 0, `xp ${me(a).xp}`);

await sleep(5500);
check('B respawned alive at the hub', me(b).status !== 'downed' && me(b).hp > 0);

// ---------------------------------------------------------------- mission
const d = await join('BotD');
await sleep(200);
const poles = [...HUB_POLES].sort((p, q) => Math.hypot(p.x, p.z) - Math.hypot(q.x, q.z));
for (const p of poles.slice(0, 5)) {
  await goTo(d, p.x, p.z, 1.5);
  d.room.send('action', { type: 'pee' });
  await sleep(1700);
}
await sleep(300);
check('mission: 5 poles marked completes Mark Your Territory', (d.events.mission_complete?.length ?? 0) === 1, JSON.stringify(d.events.mission_complete?.[0] ?? d.events.mission_update?.slice(-1)));
check('mission pays 20 XP', me(d).xp === 20, `xp ${me(d).xp}`);

for (const bot of [a, b, c, d]) await bot.room.leave();
console.log(failed ? '\nSMOKE FAILED' : '\nSMOKE OK');
process.exit(failed ? 1 : 0);
