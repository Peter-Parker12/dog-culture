import * as THREE from 'three';
import { Client, type Room } from 'colyseus.js';
import {
  BREEDS,
  HUB_BOUNDS,
  HUB_OBSTACLES,
  INPUT_DT,
  PROTOCOL_VERSION,
  SIZE_CLASSES,
  deriveStats,
  getBreed,
  initialMoveState,
  nextBreed,
  stepMovement,
  type MoveInput,
  type MoveState,
} from '@dog/shared';
import { animateDog, createDogMesh, type DogView } from './dogMesh';
import { buildHub } from './hub';

// Production: same origin as the page (works behind HTTPS tunnels). Dev: local server.
const SERVER_URL =
  (import.meta.env.VITE_SERVER_URL as string | undefined) ??
  (import.meta.env.DEV ? 'ws://localhost:2567' : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 600);
buildHub(scene);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// ---------- input ----------
const keys = new Set<string>();
let camYaw = 0;
let camPitch = 0.35;
let jumpQueued = false;
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Space') {
    jumpQueued = true;
    e.preventDefault();
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
renderer.domElement.addEventListener('click', () => renderer.domElement.requestPointerLock());
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  camYaw -= e.movementX * 0.0025;
  camPitch = Math.min(1.05, Math.max(-0.35, camPitch + e.movementY * 0.0025));
});

// ---------- HUD ----------
const $ = (id: string) => document.getElementById(id)!;
const setBar = (id: string, f: number) => (($(id).firstElementChild as HTMLElement).style.width = `${Math.max(0, Math.min(1, f)) * 100}%`);
const statusEl = $('status');

// ---------- game state ----------
interface Remote {
  view: DogView;
  target: THREE.Vector3;
  targetYaw: number;
  breedId: string;
}
const remotes = new Map<string, Remote>();
let room: Room | null = null;
let myId = '';
let myBreedId = 'mutt';
let cur: MoveState = initialMoveState(0, 0, getBreed('mutt').stats);
let prev: MoveState = cur;
let seq = 0;
const pending: MoveInput[] = [];
let myView: DogView | null = null;
let myViewBreed = '';
let fixedAcc = 0;
let lastTime = performance.now();
let sendBudgetNote = '';

const paramsFor = (breedId: string) => {
  const b = getBreed(breedId);
  return {
    stats: b.stats,
    modelScale: SIZE_CLASSES[b.sizeClass].modelScale,
    bounds: HUB_BOUNDS,
    obstacles: HUB_OBSTACLES,
  };
};

function ensureMyView() {
  if (myViewBreed === myBreedId && myView) return;
  if (myView) scene.remove(myView.group);
  myView = createDogMesh(getBreed(myBreedId), 'You');
  scene.add(myView.group);
  myViewBreed = myBreedId;
}

function gatherInput(): MoveInput {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const jump = jumpQueued || keys.has('Space');
  jumpQueued = false;
  return {
    seq: ++seq,
    dt: INPUT_DT,
    moveX: r,
    moveZ: f,
    yaw: camYaw,
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    jump,
  };
}

function reconcile(server: any) {
  myBreedId = server.breedId;
  let s: MoveState = {
    x: server.x, y: server.y, z: server.z, vy: server.vy, yaw: server.yaw, stamina: server.stamina,
  };
  while (pending.length && pending[0].seq <= server.lastSeq) pending.shift();
  const params = paramsFor(myBreedId);
  for (const input of pending) s = stepMovement(s, input, params);
  const err = Math.hypot(s.x - cur.x, s.z - cur.z);
  if (err > 0.02) {
    cur = s;
    prev = err > 3 ? s : prev;
  } else {
    cur = { ...cur, stamina: s.stamina };
  }
}

function updateHud(server: any) {
  const b = getBreed(server.breedId);
  const nb = nextBreed(b.id);
  $('who').textContent = `${server.name} · ${b.name} (tier ${b.tier}/${BREEDS.length})`;
  setBar('hp', server.hp / server.maxHp);
  setBar('st', server.stamina / deriveStats(b.stats).staminaPool);
  setBar('xp', nb ? (server.xp - b.xpRequired) / (nb.xpRequired - b.xpRequired) : 1);
  setBar('dom', nb ? server.dominanceWins / nb.dominanceWinsRequired : 1);
}

function syncRemotes(state: any) {
  const seen = new Set<string>();
  state.dogs.forEach((dog: any, id: string) => {
    if (id === myId) {
      reconcile(dog);
      updateHud(dog);
      return;
    }
    seen.add(id);
    let r = remotes.get(id);
    if (!r || r.breedId !== dog.breedId) {
      if (r) scene.remove(r.view.group);
      const view = createDogMesh(getBreed(dog.breedId), dog.name);
      view.group.position.set(dog.x, dog.y, dog.z);
      scene.add(view.group);
      r = { view, target: new THREE.Vector3(), targetYaw: dog.yaw, breedId: dog.breedId };
      remotes.set(id, r);
    }
    r.target.set(dog.x, dog.y, dog.z);
    r.targetYaw = dog.yaw;
  });
  for (const [id, r] of remotes) {
    if (!seen.has(id)) {
      scene.remove(r.view.group);
      remotes.delete(id);
    }
  }
  statusEl.textContent = `${state.dogs.size} dog${state.dogs.size === 1 ? '' : 's'} in Doghouse Alley${sendBudgetNote}`;
}

async function connect() {
  try {
    const client = new Client(SERVER_URL);
    const name = localStorage.getItem('dogName') ?? `Mutt-${Math.floor(1000 + Math.random() * 9000)}`;
    localStorage.setItem('dogName', name);
    room = await client.joinOrCreate('region', { regionId: 'hub', name, protocol: PROTOCOL_VERSION });
    myId = room.sessionId;
    room.onStateChange((s) => syncRemotes(s));
    room.onLeave(() => {
      room = null;
      statusEl.textContent = 'Disconnected. Reload to rejoin.';
    });
    room.onError((code, msg) => (statusEl.textContent = `Error ${code}: ${msg}`));
  } catch (err) {
    $('who').textContent = 'Offline (single-player sandbox)';
    statusEl.textContent = `Could not reach ${SERVER_URL}. Start the server with: pnpm dev:server`;
    console.warn(err);
  }
}

// ---------- main loop ----------
function frame(now: number) {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  fixedAcc += dt;
  const params = paramsFor(myBreedId);
  while (fixedAcc >= INPUT_DT) {
    fixedAcc -= INPUT_DT;
    const input = gatherInput();
    prev = cur;
    cur = stepMovement(cur, input, params);
    if (room) {
      pending.push(input);
      if (pending.length > 120) pending.shift();
      room.send('input', input);
    }
  }
  const alpha = fixedAcc / INPUT_DT;
  const px = prev.x + (cur.x - prev.x) * alpha;
  const py = prev.y + (cur.y - prev.y) * alpha;
  const pz = prev.z + (cur.z - prev.z) * alpha;

  ensureMyView();
  const my = myView!;
  const scale = SIZE_CLASSES[getBreed(myBreedId).sizeClass].modelScale;
  my.group.position.set(px, py, pz);
  my.group.rotation.y = cur.yaw;
  const mySpeed = Math.hypot(cur.x - prev.x, cur.z - prev.z) / INPUT_DT;
  animateDog(my, mySpeed, dt, now / 1000);

  for (const r of remotes.values()) {
    const g = r.view.group;
    const k = 1 - Math.exp(-dt * 14);
    const before = g.position.clone();
    g.position.lerp(r.target, k);
    let dy = r.targetYaw - g.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    g.rotation.y += dy * k;
    animateDog(r.view, g.position.distanceTo(before) / Math.max(dt, 1e-4), dt, now / 1000);
  }

  // Third-person chase camera. Behind = -forward where forward = (sin yaw, cos yaw).
  const dist = (2.8 + scale) * (1 + camPitch * 0.15);
  const target = new THREE.Vector3(px, py + 0.55 * scale + 0.3, pz);
  const cp = Math.cos(camPitch);
  const desired = new THREE.Vector3(
    target.x - Math.sin(camYaw) * cp * dist,
    target.y + Math.sin(camPitch) * dist,
    target.z - Math.cos(camYaw) * cp * dist,
  );
  desired.y = Math.max(0.4, desired.y);
  camera.position.lerp(desired, 1 - Math.exp(-dt * 18));
  camera.lookAt(target);
  const sprinting = keys.has('ShiftLeft') && mySpeed > 1;
  camera.fov += ((sprinting ? 75 : 65) - camera.fov) * Math.min(1, dt * 6);
  camera.updateProjectionMatrix();

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

connect();
requestAnimationFrame(frame);
