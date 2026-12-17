import { Client, type Room } from 'colyseus.js';
import { INPUT_DT, PROTOCOL_VERSION, getBreed, runSpeed } from '@dog/shared';

const url = process.env.SERVER_URL ?? 'ws://localhost:2567';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) failed = true;
};

type Dog = { x: number; z: number; lastSeq: number; name: string };
const dogOf = (room: Room, id: string) => (room.state as any).dogs.get(id) as Dog | undefined;

async function join(name: string) {
  return new Client(url).joinOrCreate('region', { regionId: 'hub', name, protocol: PROTOCOL_VERSION });
}

async function run(room: Room, seconds: number, dtPerInput: number, hz: number) {
  let seq = 0;
  const steps = Math.round(seconds * hz);
  for (let i = 0; i < steps; i++) {
    room.send('input', { seq: ++seq, dt: dtPerInput, moveX: 0, moveZ: 1, yaw: 0, sprint: false, jump: false });
    await sleep(1000 / hz);
  }
}

const a = await join('BotA');
const b = await join('BotB');
await sleep(300);

const aOnB = dogOf(b, a.sessionId);
check('B sees A in shared state', !!aOnB);
const start = { x: dogOf(a, a.sessionId)!.x, z: dogOf(a, a.sessionId)!.z };

// Honest client: 30 Hz, dt = 1/30, 2 seconds forward.
await run(a, 2, INPUT_DT, 30);
await sleep(300);
const honest = dogOf(a, a.sessionId)!;
const moved = Math.hypot(honest.x - start.x, honest.z - start.z);
const expected = runSpeed(getBreed('mutt').stats.spd) * 2;
check('honest client moves about run speed', moved > expected * 0.7 && moved <= expected * 1.1, `moved ${moved.toFixed(1)} m (expected ~${expected.toFixed(1)})`);
check('server acknowledges input sequence', honest.lastSeq > 30, `lastSeq=${honest.lastSeq}`);
const seenByB = dogOf(b, a.sessionId)!;
check('B sees A move', Math.abs(seenByB.z - honest.z) < 1.5, `A.z=${honest.z.toFixed(1)} B sees ${seenByB.z.toFixed(1)}`);

// Speed-hack: send inflated dt and a message flood for 2 seconds. Position must not outrun the server clock.
const before = { x: dogOf(b, b.sessionId)!.x, z: dogOf(b, b.sessionId)!.z };
await run(b, 2, 5, 120);
await sleep(400);
const hacked = dogOf(b, b.sessionId)!;
const hackMoved = Math.hypot(hacked.x - before.x, hacked.z - before.z);
check('speed-hack is capped near real speed', hackMoved <= expected * 1.3, `moved ${hackMoved.toFixed(1)} m in ~2 s (limit ${(expected * 1.3).toFixed(1)})`);

await a.leave();
await sleep(300);
check('A removed from B state on leave', !dogOf(b, a.sessionId));
await b.leave();

console.log(failed ? '\nSMOKE FAILED' : '\nSMOKE OK');
process.exit(failed ? 1 : 0);
