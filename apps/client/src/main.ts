import * as THREE from 'three';
import { Client, type Room } from 'colyseus.js';
import {
  BREEDS,
  C2S,
  zoneAt,
  WORLD_BOUNDS,
  WORLD_GRID,
  WORLD_OBSTACLES,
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
import { TEMPERAMENT_COLOR, animateDog, animateHuman, createDogMesh, createHumanMesh, setHpBar, type DogView } from './dogMesh';
import { buildHub } from './hub';
import { loadCityModel } from './world/cityModel';
import { settings, changed, onSettingsChange } from './settings';
import { initSettingsUi } from './settingsUi';
import { initMissionBoard } from './missionBoard';
import { createBikeMesh, createCarMesh } from './vehicleMesh';
import { drawMinimap, type MapDot, type MapPoint } from './minimap';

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
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.25, 3200);
const hub = buildHub(scene);
// The city model is big (about 20 MB): it loads while the connection is made, and the loading screen waits for it.
let cityReady = false;
loadCityModel(`${import.meta.env.BASE_URL}map/hcm.glb`, (f) => {
  const msg = document.getElementById('loadmsg');
  if (msg) msg.textContent = `Loading the city… ${Math.round(f * 100)}%`;
})
  .then((g) => {
    scene.add(g);
    cityReady = true;
  })
  .catch((e) => {
    console.error('city model failed to load', e);
    const msg = document.getElementById('loadmsg');
    if (msg) msg.textContent = 'Could not load the city model. Reload the page to try again.';
  });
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
function renderMissionPanel() {
  const el = $('mission');
  if (!mission.id) {
    el.innerHTML = mission.auto
      ? '<b>Next mission coming up...</b><small>Missions start on their own. <b style="display:inline">M</b> picks one yourself.</small>'
      : '<b>No mission</b><small>Press <b style="display:inline">M</b> to pick one.</small>';
    return;
  }
  const bar = mission.target > 0 ? `${mission.progress}/${mission.target}` : '';
  const verb = mission.carrying ? ' (carrying!)' : '';
  const tag = mission.breed ? `<span class="breedtag">${mission.breed} special</span> ` : '';
  el.innerHTML = `${tag}<b>${mission.name}</b>${bar}${verb}<span id="mtimer"></span><br /><small>${mission.text}</small><br /><small class="skip">N: skip this mission</small>`;
}
function updateMissionTimer() {
  const t = document.getElementById('mtimer');
  if (t) t.textContent = `  ⏱ ${Math.max(0, Math.ceil((mission.endsAt - Date.now()) / 1000))}s`;
}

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
const settingsUi = initSettingsUi(() => {});
document.getElementById('gear')!.addEventListener('click', () => {
  keys.clear();
  settingsUi.open();
});
const board = initMissionBoard(
  (id) => room?.send(C2S.missionAccept, { missionId: id }),
  () => room?.send(C2S.missionSkip),
  () => {},
);
const overlayOpen = () => settingsUi.isOpen() || board.isOpen();
function toggleBoard() {
  if (board.isOpen()) return board.close();
  if (settingsUi.isOpen()) return;
  keys.clear();
  board.open(mission.id, completedMissions, myBreedId);
}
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
let lastBiteAt = 0;
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return; // typing in settings
  if (e.code === 'Escape') {
    if (board.isOpen()) board.close();
    else if (settingsUi.isOpen()) settingsUi.close();
    else {
      keys.clear();
      settingsUi.open();
    }
    return;
  }
  if (e.code === 'KeyM' && !e.repeat) return toggleBoard();
  if (e.code === 'KeyN' && !e.repeat && !overlayOpen()) return void room?.send(C2S.missionSkip);
  if (overlayOpen()) return;
  keys.add(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (e.code === 'Space') jumpQueued = true;
  if (e.code === 'KeyJ' && performance.now() - lastBiteAt > 250) {
    lastBiteAt = performance.now();
    sendAction('bite');
  }
  if (e.code === 'KeyK' && !e.repeat) sendAction('interact');
  if (e.code === 'KeyQ' && !e.repeat) sendAction('bark');
  if (e.code === 'KeyE' && !e.repeat) sendAction('pee');
  if (e.code === 'KeyC' && !e.repeat) toggleCamera();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// ---------- game state ----------
interface Snap {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}
interface Remote {
  role: string;
  champion: boolean;
  name: string;
  buf: Snap[];
  /** Created lazily: only things near the player get a mesh (hundreds of people and cars would otherwise be drawn). */
  view: DogView | null;
  pos: THREE.Vector3;
  temperament: string;
  hpFrac: number;
  isPlayer: boolean;
  target: THREE.Vector3;
  targetYaw: number;
  breedId: string;
  kind: string;
  anim: string;
  status: string;
}
const remotes = new Map<string, Remote>();
const VIEW_SPAWN_M = 130;
const VIEW_DROP_M = 160;
function makeView(id: string, r: Remote): DogView {
  const dog = { name: r.name, temperament: r.temperament, champion: r.champion, kind: r.kind };
  const view =
    r.kind === 'vehicle'
      ? String(r.name).startsWith('bike') ? createBikeMesh(Number(String(r.name).replace('bike', '')) || 0) : createCarMesh(Number(String(r.name).replace('car', '')) || 0)
      : r.kind === 'human' ? createHumanMesh(id, r.temperament, r.name)
      : createDogMesh(getBreed(r.breedId), lookFor(dog));
  view.group.position.copy(r.pos);
  view.label.visible = settings.nameTags;
  if (r.kind !== 'human' && r.kind !== 'vehicle') setHpBar(view, r.hpFrac, r.isPlayer);
  scene.add(view.group);
  return view;
}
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
    bounds: WORLD_BOUNDS,
    obstacles: WORLD_OBSTACLES,
    grid: WORLD_GRID,
  };
};

function sendAction(type: 'bite' | 'pee' | 'interact' | 'bark') {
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
  return { seq: ++seq, dt: INPUT_DT, moveX: 0, moveZ: up ? 1 : down ? -0.7 : turning ? 0.002 : 0, yaw: heading, sprint, jump };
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
  if (err > 1.5) {
    // Big disagreement (teleport, respawn, blocked by something the server saw): snap.
    cur = s;
    prev = s;
  } else if (err > 0.01) {
    // Small drift: ease toward the server so corrections are invisible instead of a per-snapshot snap.
    const k = err > 0.4 ? 0.5 : 0.2;
    cur = { ...cur, x: cur.x + (s.x - cur.x) * k, z: cur.z + (s.z - cur.z) * k, stamina: s.stamina };
    if (Math.abs(s.y - cur.y) > 0.3) cur = { ...cur, y: s.y, vy: s.vy };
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
  let people = 0;
  let cars = 0;
  state.dogs.forEach((dog: any, id: string) => {
    if (dog.kind === 'npc') npcs++;
    else if (dog.kind === 'human') people++;
    else if (dog.kind === 'vehicle') cars++;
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
      if (r?.view) scene.remove(r.view.group);
      r = { role: dog.kind === 'human' ? dog.temperament : '', champion: !!dog.champion, name: dog.name, buf: [], view: null, pos: new THREE.Vector3(dog.x, dog.y, dog.z), temperament: dog.temperament, hpFrac: 1, isPlayer: dog.kind === 'player', target: new THREE.Vector3(), targetYaw: dog.yaw, breedId: dog.breedId, kind: dog.kind, anim: 'idle', status: 'alive' };
      remotes.set(id, r);
    }
    r.target.set(dog.x, dog.y, dog.z);
    r.targetYaw = dog.yaw;
    r.buf.push({ t: performance.now(), x: dog.x, y: dog.y, z: dog.z, yaw: dog.yaw });
    if (r.buf.length > 12) r.buf.shift();
    r.anim = dog.anim;
    r.status = dog.status;
    if (dog.kind !== 'human' && dog.kind !== 'vehicle') {
      r.hpFrac = dog.hp / dog.maxHp;
      if (r.view) setHpBar(r.view, r.hpFrac, r.isPlayer);
    }
  });
  for (const [id, r] of remotes) {
    if (!seen.has(id)) {
      if (r.view) scene.remove(r.view.group);
      remotes.delete(id);
    }
  }
  statusEl.textContent = `${players} player${players === 1 ? '' : 's'} · ${npcs} NPC dogs · ${people} people · ${cars} vehicles in Sài Gòn`;
}

function dogPosition(id: string): THREE.Vector3 | null {
  if (id === myId) return myView ? myView.group.position.clone().setY(myView.group.position.y + 1.2) : null;
  const r = remotes.get(id);
  return r ? r.pos.clone().setY(r.pos.y + 1.2) : null;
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
  r.onMessage(S2C.missionUpdate, (m: any) => {
    const marked: string[] = m.marked ?? [];
    const grew = marked.length > markedPoles.size && m.missionId === mission.id;
    markedPoles = new Set(marked);
    const pee = m.missionId === 'mark_territory';
    hub.setPoleRings(pee);
    hub.setMarked(pee ? markedPoles : new Set());
    const pts: MapPoint[] = (m.points ?? []).map((p: any) => ({ x: p.x, z: p.z, done: p.done }));
    hub.setBeacons(
      pee
        ? []
        : (m.points ?? []).filter((p: any) => !p.done).map((p: any) => ({ x: p.x, z: p.z, color: m.missionId === 'fountain_tour' ? 0x38b6ff : m.missionId === 'park_race' ? 0xff9f1c : 0xffd23f })),
    );
    if (grew && pee) toast(`✓ Hydrant marked! ${m.progress}/${m.target}`, 'good');
    else if (m.missionId && m.missionId === mission.id && m.progress > mission.progress && !pee) toast(`✓ ${m.progress}/${m.target}`, 'good');
    if (m.carrying && m.missionId === mission.id && !mission.carrying) banner('Got it!');
    mission = {
      id: m.missionId ?? null,
      name: m.name ?? '',
      text: m.text ?? '',
      progress: m.progress ?? 0,
      target: m.target ?? 0,
      points: pts,
      role: m.role ?? null,
      carrying: !!m.carrying,
      endsAt: m.endsAt ?? 0,
      breed: m.breed ?? null,
      auto: !!m.auto,
    };
    renderMissionPanel();
  });
  r.onMessage(S2C.missionComplete, (m: { missionId: string; xp: number }) => {
    banner('Mission complete!');
    toast(`Mission complete: +${m.xp} XP. The next mission starts shortly (N skips).`, 'good');
  });
  r.onMessage(S2C.missionLog, (m: { completed: string[] }) => {
    completedMissions = new Set(m.completed);
  });
  r.onMessage(S2C.food, (m: { eaten: string[] }) => {
    hub.setFoodEaten(new Set(m.eaten));
  });
  r.onMessage(S2C.say, (m: { humanId: string | null; text: string }) => {
    const h = m.humanId ? remotes.get(m.humanId) : undefined;
    toast(h ? `${h.name}: ${m.text}` : m.text);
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
    const g = WORLD_GRID;
    const cx = Math.floor((x - g.minX) / g.cell);
    const cz = Math.floor((z - g.minZ) / g.cell);
    if (cx >= 0 && cz >= 0 && cx < g.cols && cz < g.rows) {
      for (const i of g.cells[cz * g.cols + cx]) {
        const o = WORLD_OBSTACLES[i];
        if (o.height > 40) continue; // water: the camera may hang over it
        if (x > o.minX - 0.35 && x < o.maxX + 0.35 && z > o.minZ - 0.35 && z < o.maxZ + 0.35 && y < o.height + 0.3) {
          return Math.max(MIN, d - 0.3);
        }
      }
    }
  }
  return wanted;
}

// ---------- main loop ----------
const tmp = new THREE.Vector3();
const INTERP_DELAY_MS = 100;
interface MissionView {
  id: string | null;
  name: string;
  text: string;
  progress: number;
  target: number;
  points: MapPoint[];
  role: string | null;
  carrying: boolean;
  endsAt: number;
  breed: string | null;
  auto: boolean;
}
let mission: MissionView = { id: null, name: '', text: '', progress: 0, target: 0, points: [], role: null, carrying: false, endsAt: 0, breed: null, auto: false };
let completedMissions = new Set<string>();
let markedPoles = new Set<string>();
let currentZone = '';
let slowTime = 0;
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

  // Remote dogs: render ~100 ms in the past and interpolate between the two surrounding snapshots,
  // so 20 Hz server updates look like smooth motion instead of stepping.
  const renderT = performance.now() - INTERP_DELAY_MS;
  for (const [rid, r] of remotes) {
    const buf = r.buf;
    if (buf.length === 0) continue;
    let i = buf.length - 1;
    while (i > 0 && buf[i - 1].t > renderT) i--;
    const b = buf[i];
    const a = i > 0 ? buf[i - 1] : b;
    const span = b.t - a.t;
    const f = span > 1 && renderT > a.t ? Math.min(1, (renderT - a.t) / span) : renderT >= b.t ? 1 : 0;
    // A big jump between snapshots is a teleport (car wrapping at the map edge): don't slide across the map.
    const jump = Math.hypot(b.x - a.x, b.z - a.z) > 20;
    const ff = jump ? (f < 0.5 ? 0 : 1) : f;
    const ox = r.pos.x;
    const oz = r.pos.z;
    r.pos.set(a.x + (b.x - a.x) * ff, a.y + (b.y - a.y) * ff, a.z + (b.z - a.z) * ff);
    // Only things near the player exist as meshes.
    const near = Math.hypot(r.pos.x - px, r.pos.z - pz);
    if (!r.view) {
      if (near > VIEW_SPAWN_M) continue;
      r.view = makeView(rid, r);
    } else if (near > VIEW_DROP_M) {
      scene.remove(r.view.group);
      r.view = null;
      continue;
    }
    const g = r.view.group;
    g.position.copy(r.pos);
    let dy = a.yaw + Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)) * f - g.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    g.rotation.y += dy * (1 - Math.exp(-dt * 20));
    const spd = Math.hypot(r.pos.x - ox, r.pos.z - oz) / Math.max(dt, 1e-4);
    if (r.kind === 'vehicle') {
      // cars: plain rigid motion
    } else if (r.kind === 'human') animateHuman(r.view, spd, dt, r.anim);
    else animateDog(r.view, spd, dt, now / 1000, r.anim, r.status);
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
    const g = r.pos;
    if (Math.abs(g.x - px) > 120 || Math.abs(g.z - pz) > 120) continue; // off the minimap
    const isTarget = !!mission.role && (mission.role === 'champion' ? r.champion : r.kind === 'human' && (mission.role === 'any' || mission.role === r.role));
    if (r.kind === 'vehicle') {
      dots.push({ x: g.x, z: g.z, color: '#f0a030' });
      continue;
    }
    dots.push({ x: g.x, z: g.z, color: r.kind === 'npc' ? '#e8574a' : r.kind === 'human' ? '#f2f2f2' : '#4aa3ff', target: isTarget });
  }
  drawMinimap(px, pz, heading, dots, mission.points, now / 1000);
  if (mission.endsAt) updateMissionTimer();
  hub.setShadows(settings.shadows);
  renderer.shadowMap.enabled = settings.shadows;
  if (myView) myView.label.visible = settings.nameTags;
  for (const r of remotes.values()) if (r.view) r.view.label.visible = settings.nameTags;
  const zone = zoneAt(px, pz);
  if (zone !== currentZone) {
    if (currentZone) banner(zone);
    currentZone = zone;
  }
  fpsAcc += dt;
  fpsN++;
  if (fpsAcc > 0.5) {
    const fps = fpsN / fpsAcc;
    if (settings.showFps) fpsEl.textContent = `${Math.round(fps)} FPS`;
    // Auto quality: after ~3 s below 35 FPS step graphics down one notch (never back up on its own).
    slowTime = fps < 35 ? slowTime + fpsAcc : 0;
    if (settings.autoQuality && slowTime > 3 && settings.quality !== 'low') {
      settings.quality = settings.quality === 'high' ? 'medium' : 'low';
      if (settings.quality === 'low') settings.shadows = false;
      changed();
      toast(`Low frame rate: graphics set to ${settings.quality}`, 'warn');
      slowTime = -4;
    }
    fpsAcc = 0;
    fpsN = 0;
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
// Compile every shader up front (no hitch on the first frames), then lift the loading screen.
renderer.compile(scene, camera);
{
  const loading = document.getElementById('loading');
  const finish = () => {
    loading?.classList.add('done');
    setTimeout(() => loading?.remove(), 600);
  };
  let frames = 0;
  const wait = () => ((room && cityReady) || ++frames > 3600 ? (frames = 0, requestAnimationFrame(() => requestAnimationFrame(finish))) : requestAnimationFrame(wait));
  requestAnimationFrame(wait);
}
requestAnimationFrame(frame);
