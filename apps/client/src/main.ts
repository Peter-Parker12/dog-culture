import * as THREE from 'three';
import { Client, type Room } from 'colyseus.js';
import {
  BREEDS,
  C2S,
  HUB_BOUNDS,
  HUB_OBSTACLES,
  INPUT_DT,
  PROTOCOL_VERSION,
  S2C,
  SIZE_CLASSES,
  deriveStats,
  getBreed,
  initialMoveState,
  nextBreed,
  stepMovement,
  type MoveInput,
  type MoveState,
} from '@dog/shared';
import { TEMPERAMENT_COLOR, animateDog, createDogMesh, setHpBar, type DogView } from './dogMesh';
import { buildHub } from './hub';
import { settings, changed, onSettingsChange } from './settings';
import { initSettingsUi } from './settingsUi';
import { drawMinimap, type MapDot } from './minimap';

// Production: same origin as the page (works behind HTTPS tunnels). Dev: local server.
const SERVER_URL =
  (import.meta.env.VITE_SERVER_URL as string | undefined) ??
  (import.meta.env.DEV ? 'ws://localhost:2567' : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
function applyQuality() {
  const ratio = settings.quality === 'low' ? 0.6 : settings.quality === 'medium' ? Math.min(devicePixelRatio, 1) : Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight);
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.25, 1600);
const hub = buildHub(scene);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// ---------- DOM helpers ----------
const $ = (id: string) => document.getElementById(id)!;
const setBar = (id: string, f: number) =>
  (($(id).firstElementChild as HTMLElement).style.width = `${Math.max(0, Math.min(1, f)) * 100}%`);
const statusEl = $('status');

function toast(text: string, kind: 'good' | 'warn' | '' = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 5000);
  while ($('toasts').children.length > 5) $('toasts').firstElementChild!.remove();
}
let bannerTimer = 0;
function banner(text: string) {
  const b = $('banner');
  b.textContent = text;
  b.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => b.classList.remove('show'), 2800);
}
function flashHit() {
  const f = $('flash');
  f.classList.add('hit');
  requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('hit')));
}

interface Floater {
  el: HTMLElement;
  pos: THREE.Vector3;
  born: number;
}
const floaters: Floater[] = [];
function floatText(text: string, pos: THREE.Vector3, mine: boolean) {
  const el = document.createElement('div');
  el.className = `dmg${mine ? ' me' : ''}`;
  el.textContent = text;
  document.body.appendChild(el);
  floaters.push({ el, pos: pos.clone(), born: performance.now() });
}

// ---------- input ----------
const keys = new Set<string>();
// Camera modes (both steer by heading: A/D turn, W walks, S turns around, C switches view).
//  'follow': first-person-style. The camera sits behind and above the dog and looks where the dog is heading,
//            at a point ahead of it, so the dog sits low in the frame instead of dead center.
//  'front':  camera sits in front of the dog so you always see its face.
let heading = 0; // the dog's steering heading (0 faces +z)
let lastSentHeading = 0;
let camAz = 0; // where the camera currently sits around the dog (azimuth, 0 = +z side)
let camDist = 4;
let camPitch = settings.camHeight;
let jumpQueued = false;
function toggleCamera() {
  settings.cameraMode = settings.cameraMode === 'follow' ? 'front' : 'follow';
  changed();
  toast(settings.cameraMode === 'follow' ? 'Camera: looking where you head' : 'Camera: front view (see its face)');
}
const locked = () => document.pointerLockElement === renderer.domElement;
const settingsUi = initSettingsUi(() => renderer.domElement.requestPointerLock());
document.getElementById('gear')!.addEventListener('click', () => {
  document.exitPointerLock();
  settingsUi.open();
});
// Releasing the mouse (Esc) opens the panel; keep keys from sticking while it is open.
document.addEventListener('pointerlockchange', () => {
  if (!locked()) {
    keys.clear();
    if (!settingsUi.isOpen()) settingsUi.open();
  }
});
const fpsEl = document.getElementById('fps')!;
const helpEl = document.getElementById('help');
function applySettings() {
  applyQuality();
  if (helpEl) helpEl.style.display = settings.showHelp ? '' : 'none';
  fpsEl.style.display = settings.showFps ? 'block' : 'none';
  camPitch = settings.camHeight;
}
onSettingsChange(applySettings);
applySettings();
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Space') {
    jumpQueued = true;
    e.preventDefault();
  }
  if (e.code === 'KeyE' && !e.repeat) sendAction('pee');
  if (e.code === 'KeyC' && !e.repeat) toggleCamera();
  if (e.code === 'KeyS' && !e.repeat) heading += Math.PI; // u-turn
  if (e.code === 'Escape') settingsUi.open();
});
addEventListener('keyup', (e) => keys.delete(e.code));
renderer.domElement.addEventListener('mousedown', (e) => {
  if (!locked()) {
    renderer.domElement.requestPointerLock();
    return;
  }
  if (e.button === 0) sendAction('bite');
});
addEventListener('mousemove', (e) => {
  if (!locked()) return;
  const k = 0.0025 * settings.sensitivity;
  // Follow: mouse right turns the dog right (heading falls). Front: the view is mirrored.
  heading += (settings.cameraMode === 'follow' ? -1 : 1) * e.movementX * k;
  camPitch = Math.min(1.05, Math.max(-0.2, camPitch + (settings.invertY ? -1 : 1) * e.movementY * k));
  settings.camHeight = camPitch;
});

// ---------- game state ----------
interface Remote {
  view: DogView;
  target: THREE.Vector3;
  targetYaw: number;
  breedId: string;
  kind: string;
  anim: string;
  status: string;
}
const remotes = new Map<string, Remote>();
let room: Room | null = null;
let myId = '';
let myBreedId = 'mutt';
let myAnim = 'idle';
let myStatus = 'alive';
let myAnimOverrideUntil = 0;
let cur: MoveState = initialMoveState(0, 0, getBreed('mutt').stats);
let prev: MoveState = cur;
let seq = 0;
const pending: MoveInput[] = [];
let myView: DogView | null = null;
let myViewBreed = '';
let fixedAcc = 0;
let lastTime = performance.now();

const paramsFor = (breedId: string) => {
  const b = getBreed(breedId);
  return {
    stats: b.stats,
    modelScale: SIZE_CLASSES[b.sizeClass].modelScale,
    bounds: HUB_BOUNDS,
    obstacles: HUB_OBSTACLES,
  };
};

function sendAction(type: 'bite' | 'pee') {
  if (!room || myStatus === 'downed') return;
  room.send(C2S.action, { type });
  if (type === 'bite') {
    myAnim = 'bite';
    myAnimOverrideUntil = performance.now() + 450;
  }
}

function ensureMyView() {
  if (myViewBreed === myBreedId && myView) return;
  if (myView) scene.remove(myView.group);
  myView = createDogMesh(getBreed(myBreedId), { label: 'You', labelColor: '#ffe58a' });
  scene.add(myView.group);
  myViewBreed = myBreedId;
}

function gatherInput(): MoveInput {
  const up = keys.has('KeyW') || keys.has('ArrowUp');
  const down = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const jump = jumpQueued || keys.has('Space');
  jumpQueued = false;
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  // Follow: camera faces the way the dog heads, so D (screen right) lowers the heading. Front view is mirrored.
  const steer = (right ? 1 : 0) - (left ? 1 : 0);
  heading += (settings.cameraMode === 'follow' ? -steer : steer) * settings.turnRate * INPUT_DT;
  // A tiny forward nudge lets the server apply the new facing while standing still.
  const turning = heading !== lastSentHeading;
  lastSentHeading = heading;
  return { seq: ++seq, dt: INPUT_DT, moveX: 0, moveZ: up ? 1 : turning ? 0.002 : 0, yaw: heading, sprint, jump };
}

function reconcile(server: any) {
  myBreedId = server.breedId;
  let s: MoveState = {
    x: server.x, y: server.y, z: server.z, vy: server.vy, yaw: server.yaw, stamina: server.stamina,
  };
  while (pending.length && pending[0].seq <= server.lastSeq) pending.shift();
  const params = paramsFor(myBreedId);
  if (server.status !== 'downed') for (const input of pending) s = stepMovement(s, input, params);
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
  $('meta').textContent = nb
    ? `XP ${server.xp}/${nb.xpRequired}  ·  Dominance ${server.dominanceWins}/${nb.dominanceWinsRequired}  →  ${nb.name}`
    : 'Final breed reached';
}

const lookFor = (dog: any) =>
  dog.kind === 'npc'
    ? {
        label: `${dog.champion ? '★ ' : ''}${dog.name}`,
        labelColor: dog.champion ? '#ffd24a' : TEMPERAMENT_COLOR[dog.temperament] ?? '#fff',
        showHp: false,
      }
    : { label: dog.name, labelColor: '#ffffff', showHp: true };

function syncRemotes(state: any) {
  const seen = new Set<string>();
  let players = 0;
  let npcs = 0;
  state.dogs.forEach((dog: any, id: string) => {
    if (dog.kind === 'npc') npcs++;
    else players++;
    if (id === myId) {
      reconcile(dog);
      updateHud(dog);
      if (performance.now() > myAnimOverrideUntil) myAnim = dog.anim;
      myStatus = dog.status;
      $('down').style.display = dog.status === 'downed' ? 'flex' : 'none';
      if (myView) setHpBar(myView, dog.hp / dog.maxHp, false);
      return;
    }
    seen.add(id);
    let r = remotes.get(id);
    if (!r || r.breedId !== dog.breedId) {
      if (r) scene.remove(r.view.group);
      const view = createDogMesh(getBreed(dog.breedId), lookFor(dog));
      view.group.position.set(dog.x, dog.y, dog.z);
      scene.add(view.group);
      r = { view, target: new THREE.Vector3(), targetYaw: dog.yaw, breedId: dog.breedId, kind: dog.kind, anim: 'idle', status: 'alive' };
      remotes.set(id, r);
    }
    r.target.set(dog.x, dog.y, dog.z);
    r.targetYaw = dog.yaw;
    r.anim = dog.anim;
    r.status = dog.status;
    setHpBar(r.view, dog.hp / dog.maxHp, dog.kind === 'player');
  });
  for (const [id, r] of remotes) {
    if (!seen.has(id)) {
      scene.remove(r.view.group);
      remotes.delete(id);
    }
  }
  statusEl.textContent = `${players} player${players === 1 ? '' : 's'} · ${npcs} NPC dogs in Doghouse Alley`;
}

function dogPosition(id: string): THREE.Vector3 | null {
  if (id === myId) return myView ? myView.group.position.clone().setY(myView.group.position.y + 1.2) : null;
  const r = remotes.get(id);
  return r ? r.view.group.position.clone().setY(r.view.group.position.y + 1.2) : null;
}

function wireEvents(r: Room) {
  r.onMessage(S2C.hit, (m: { targetId: string; attackerId: string; damage: number }) => {
    const p = dogPosition(m.targetId);
    if (p) floatText(`-${m.damage}`, p, m.targetId === myId);
    if (m.targetId === myId) flashHit();
  });
  r.onMessage(S2C.xp, (m: { amount: number; reason: string }) => toast(`+${m.amount} XP (${m.reason})`, 'good'));
  r.onMessage(S2C.dominanceWin, (m: { weight: number; count: number; required: number }) =>
    toast(`Dominance win${m.weight > 1 ? ' x2 (Champion)' : ''}: ${m.count}/${m.required}`, 'good'));
  r.onMessage(S2C.levelUp, (m: { breedId: string; via: string }) => {
    banner(`You evolved into a ${getBreed(m.breedId).name}!`);
    toast(`Evolved via ${m.via === 'dominance' ? 'Dominance' : 'XP'}`, 'good');
  });
  r.onMessage(S2C.notice, (m: { text: string }) => toast(m.text));
  r.onMessage(S2C.downed, () => {});
  r.onMessage(S2C.respawn, () => {});
  r.onMessage(S2C.missionUpdate, (m: { missionId: string; progress: number; target: number; marked?: string[] }) => {
    markedPoles = new Set(m.marked ?? []);
    $('mission').innerHTML = `<b>Mark Your Territory</b>Poles marked: ${m.progress}/${m.target}<br /><small>Stand by a red hydrant (yellow ring) and press E</small>`;
  });
  r.onMessage(S2C.missionComplete, (m: { xp: number }) => {
    banner('Mission complete!');
    toast(`Mark Your Territory complete: +${m.xp} XP`, 'good');
  });
}

async function connect() {
  try {
    const client = new Client(SERVER_URL);
    const name = settings.dogName || `Mutt-${Math.floor(1000 + Math.random() * 9000)}`;
    settings.dogName = name;
    localStorage.setItem('dogName', name);
    room = await client.joinOrCreate('region', { regionId: 'hub', name, protocol: PROTOCOL_VERSION });
    myId = room.sessionId;
    wireEvents(room);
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

// Pull the camera in when a building, car or tree is between it and the dog.
function clampCameraDistance(t: THREE.Vector3, dx: number, dy: number, dz: number, wanted: number): number {
  const MIN = 1.3;
  for (let d = 1.0; d <= wanted; d += 0.3) {
    const x = t.x + dx * d;
    const y = t.y + dy * d;
    const z = t.z + dz * d;
    if (y < 0.4) return Math.max(MIN, d - 0.3);
    for (const o of HUB_OBSTACLES) {
      if (x > o.minX - 0.35 && x < o.maxX + 0.35 && z > o.minZ - 0.35 && z < o.maxZ + 0.35 && y < o.height + 0.3) {
        return Math.max(MIN, d - 0.3);
      }
    }
  }
  return wanted;
}

// ---------- main loop ----------
const tmp = new THREE.Vector3();
let markedPoles = new Set<string>();
let fpsAcc = 0;
let fpsN = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  fixedAcc += dt;
  const params = paramsFor(myBreedId);
  while (fixedAcc >= INPUT_DT) {
    fixedAcc -= INPUT_DT;
    const input = gatherInput();
    prev = cur;
    if (myStatus !== 'downed') cur = stepMovement(cur, input, params);
    if (room) {
      pending.push(input);
      if (pending.length > 120) pending.shift();
      room.send(C2S.input, input);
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
  let dyaw = cur.yaw - my.group.rotation.y;
  dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
  my.group.rotation.y += dyaw * (1 - Math.exp(-dt * 16));
  const mySpeed = Math.hypot(cur.x - prev.x, cur.z - prev.z) / INPUT_DT;
  animateDog(my, mySpeed, dt, now / 1000, now < myAnimOverrideUntil ? 'bite' : myAnim, myStatus);

  for (const r of remotes.values()) {
    const g = r.view.group;
    const k = 1 - Math.exp(-dt * 14);
    const before = g.position.clone();
    g.position.lerp(r.target, k);
    let dy = r.targetYaw - g.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    g.rotation.y += dy * k;
    animateDog(r.view, g.position.distanceTo(before) / Math.max(dt, 1e-4), dt, now / 1000, r.anim, r.status);
  }

  // Camera: orbit the dog. Follow keeps it behind and looks at a point ahead of the dog (dog sits low in frame);
  // front keeps it ahead of the dog. Azimuth follows smoothly, distance shrinks to avoid walls.
  const follow = settings.cameraMode === 'follow';
  const desiredAz = follow ? heading + Math.PI : heading;
  let dAz = desiredAz - camAz;
  dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
  camAz += dAz * (1 - Math.exp(-dt * (follow ? 12 : 6)));
  const wanted = (settings.camDistance + (scale - 1) * 1.2) * (follow ? 1 + camPitch * 0.15 : 0.85);
  const target = new THREE.Vector3(px, py + 0.55 * scale + 0.3, pz);
  const cp = Math.cos(camPitch);
  const dirX = Math.sin(camAz) * cp;
  const dirY = Math.sin(camPitch);
  const dirZ = Math.cos(camAz) * cp;
  const allowed = clampCameraDistance(target, dirX, dirY, dirZ, wanted);
  camDist += (allowed - camDist) * (1 - Math.exp(-dt * (allowed < camDist ? 25 : 3)));
  camera.position.set(target.x + dirX * camDist, Math.max(0.45, target.y + dirY * camDist), target.z + dirZ * camDist);
  if (follow) {
    // Look along the camera's own heading, well ahead of the dog.
    const ahead = 7 + camDist;
    camera.lookAt(camera.position.x - Math.sin(camAz) * ahead, target.y + 0.6 - camPitch * 2, camera.position.z - Math.cos(camAz) * ahead);
  } else {
    camera.lookAt(target.x, target.y + 0.1, target.z);
  }
  const sprinting = keys.has('ShiftLeft') && mySpeed > 1;
  camera.fov += ((settings.fov + (sprinting ? 8 : 0)) - camera.fov) * Math.min(1, dt * 6);
  camera.updateProjectionMatrix();
  const dots: MapDot[] = [];
  for (const r of remotes.values()) {
    const g = r.view.group.position;
    dots.push({ x: g.x, z: g.z, color: r.kind === 'npc' ? '#e8574a' : '#4aa3ff' });
  }
  drawMinimap(px, pz, heading, dots, markedPoles, now / 1000);
  hub.setShadows(settings.shadows);
  renderer.shadowMap.enabled = settings.shadows;
  if (myView) myView.label.visible = settings.nameTags;
  for (const r of remotes.values()) r.view.label.visible = settings.nameTags;
  if (settings.showFps) {
    fpsAcc += dt;
    fpsN++;
    if (fpsAcc > 0.5) {
      fpsEl.textContent = `${Math.round(fpsN / fpsAcc)} FPS`;
      fpsAcc = 0;
      fpsN = 0;
    }
  }
  hub.update(dt, now / 1000, target);

  // Floating damage numbers
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    const age = (now - f.born) / 900;
    if (age >= 1) {
      f.el.remove();
      floaters.splice(i, 1);
      continue;
    }
    tmp.copy(f.pos).y += age * 1.2;
    tmp.project(camera);
    f.el.style.left = `${(tmp.x * 0.5 + 0.5) * innerWidth}px`;
    f.el.style.top = `${(-tmp.y * 0.5 + 0.5) * innerHeight}px`;
    f.el.style.opacity = tmp.z < 1 ? String(1 - age * age) : '0';
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

connect();
requestAnimationFrame(frame);
