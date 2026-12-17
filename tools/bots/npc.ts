import { Client } from 'colyseus.js';
import { INPUT_DT, PROTOCOL_VERSION, getBreed } from '@dog/shared';

/** Run against: DOG_SHIELD_SECONDS=0 pnpm dev:server (default 14 NPC dogs + champion). */
const url = process.env.SERVER_URL ?? 'ws://localhost:2567';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) failed = true;
};

const room = await new Client(url).joinOrCreate('region', { regionId: 'hub', name: 'NpcBot', protocol: PROTOCOL_VERSION });
const events: Record<string, any[]> = {};
for (const ev of ['xp', 'dominance_win', 'level_up', 'hit', 'downed', 'respawn', 'mission_update', 'notice']) room.onMessage(ev, (m) => (events[ev] ??= []).push(m));
await sleep(500);

const dogs = () => [...(room.state as any).dogs.values()] as any[];
const npcs = () => dogs().filter((d) => d.kind === 'npc');
const me = () => (room.state as any).dogs.get(room.sessionId);

check('NPC dogs are present', npcs().length >= 14, `${npcs().length} NPC dogs`);
check('a champion exists', npcs().some((n) => n.champion));
const mix = new Set(npcs().map((n) => n.temperament));
check('temperaments are mixed', mix.size >= 2, [...mix].join(','));
const breeds = new Set(npcs().map((n) => n.breedId));
check('multiple breeds roam', breeds.size >= 3, [...breeds].join(','));

const snap = new Map(npcs().map((n) => [n.id, { x: n.x, z: n.z }]));
let seq = 0;
for (let i = 0; i < 90; i++) {
  room.send('input', { seq: ++seq, dt: INPUT_DT, moveX: 0, moveZ: 0, yaw: 0, sprint: false, jump: false });
  await sleep(33);
}
const moved = npcs().filter((n) => snap.has(n.id) && Math.hypot(n.x - snap.get(n.id)!.x, n.z - snap.get(n.id)!.z) > 0.5).length;
check('NPC dogs wander', moved >= 2, `${moved} moved in 3 s`);

// Fight the weakest same-size NPC (small breeds, not the champion).
const prey = npcs()
  .filter((n) => !n.champion && getBreed(n.breedId).sizeClass === 'small' && n.temperament !== 'aggressive')
  .sort((a, b) => a.maxHp - b.maxHp)[0];
check('found a small NPC to fight', !!prey, prey ? `${prey.name} (${prey.temperament}, ${prey.maxHp} hp)` : '');
if (prey) {
  const id = prey.id;
  const xp0 = me().xp;
  const t0 = Date.now();
  let defeated = false;
  while (Date.now() - t0 < 60_000 && me().status !== 'downed') {
    const t = (room.state as any).dogs.get(id);
    if (!t || t.status === 'downed') {
      defeated = true;
      break;
    }
    const m = me();
    const dx = t.x - m.x;
    const dz = t.z - m.z;
    const near = Math.hypot(dx, dz) < 0.9;
    room.send('input', { seq: ++seq, dt: INPUT_DT, moveX: 0, moveZ: near ? 0.001 : 1, yaw: Math.atan2(dx, dz), sprint: !near, jump: false });
    if (near) room.send('action', { type: 'bite' });
    await sleep(33);
  }
  await sleep(400);
  check('bot defeated the NPC dog', defeated, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check('NPC kill gave combat XP', me().xp > xp0 || me().breedId !== 'mutt', `xp ${xp0} -> ${me().xp}`);
  const dom = events.dominance_win?.[0];
  const rej = (events.notice ?? []).find((n) => /No Dominance/.test(n.text));
  check('Dominance verdict was reported', !!dom || !!rej, dom ? JSON.stringify(dom) : rej?.text);
  await sleep(2500);
  check('defeated NPC removed from state', !(room.state as any).dogs.get(id));
}

await room.leave();
console.log(failed ? '\nNPC CHECK FAILED' : '\nNPC CHECK OK');
process.exit(failed ? 1 : 0);
