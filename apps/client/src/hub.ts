import * as THREE from 'three';
import {
  FOUNTAIN,
  WORLD_LAYOUT,
  HUB_BOUNDS,
  HUB_LAYOUT,
  HUB_POLES,
  HUB_SAFE_ZONES,
  PARK_CENTER,
  PLAZA_RADIUS,
  ROADS_X,
  ROADS_Z,
  type BuildingDef,
  type PropPoint,
  type Rect,
  type Side,
} from '@dog/shared';
import {
  benchGeometry,
  buildFountain,
  buildHurdle,
  buildStall,
  buildStatue,
  buildTunnel,
  bikeGeometries,
  carGeometries,
  crateGeometry,
  dumpsterGeometry,
  hydrantGeometry,
  lampGeometry,
  treeGeometry,
  vertexColorMaterial,
} from './world/props';
import {
  awningTextures,
  cloudTexture,
  cobbleTexture,
  concreteTexture,
  facadeMaterial,
  grassTexture,
  gravelTexture,
  picketTexture,
  plainAsphalt,
  roadTexture,
  roofMaterial,
  signTexture,
  sunTexture,
} from './world/textures';

export interface HubHandle {
  /** Call every frame. `focus` is where the shadow camera and sun should follow. */
  update(dt: number, time: number, focus: THREE.Vector3): void;
  setShadows(on: boolean): void;
  /** Mission hydrants already marked: newly marked ones play a burst and lose their ring. */
  setMarked(ids: Set<string>): void;
  /** Show the yellow rings on mission hydrants (only while the hydrant mission is active). */
  setPoleRings(on: boolean): void;
  /** Tall coloured beacons at mission points (water bowls, checkpoints, items). */
  setBeacons(points: { x: number; z: number; color: number }[]): void;
  /** Food pieces that are currently eaten (hidden until they respawn). */
  setFoodEaten(ids: Set<string>): void;
}

const SUN_OFFSET = new THREE.Vector3(60, 110, 45);
const OUT: Record<Side, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
const FOG_COLOR = 0xcfe3f1;

let seed = 7;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

function repeated(base: THREE.Texture, rx: number, ry: number): THREE.Texture {
  const t = base.clone();
  t.needsUpdate = true;
  t.repeat.set(rx, ry);
  return t;
}

function flatMat(map: THREE.Texture, order: number, color = 0xffffff) {
  return new THREE.MeshStandardMaterial({ map, color, roughness: 1, polygonOffset: true, polygonOffsetFactor: -order, polygonOffsetUnits: -order });
}

function flat(parent: THREE.Object3D, w: number, d: number, x: number, z: number, y: number, mat: THREE.Material, rotY = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = rotY;
  m.position.set(x, y, z);
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

interface Inst {
  x: number;
  y?: number;
  z: number;
  rot?: number;
  s?: number | [number, number, number];
  color?: THREE.Color;
}
function instanced(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, items: Inst[], cast = true) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const o = new THREE.Object3D();
  items.forEach((it, i) => {
    o.position.set(it.x, it.y ?? 0, it.z);
    o.rotation.set(0, it.rot ?? 0, 0);
    const s = it.s ?? 1;
    if (typeof s === 'number') o.scale.setScalar(s);
    else o.scale.set(...s);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    if (it.color) mesh.setColorAt(i, it.color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

const pts = (a: PropPoint[], extra: (p: PropPoint) => Partial<Inst> = () => ({})): Inst[] =>
  a.map((p) => ({ x: p.x, z: p.z, rot: p.rot, ...extra(p) }));

// ------------------------------------------------------------------ buildings
const awningMats = awningTextures.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, side: THREE.DoubleSide }));
const darkGlass = new THREE.MeshStandardMaterial({ color: 0x1d2b3a, roughness: 0.1, metalness: 0.4 });
const doorMat = new THREE.MeshStandardMaterial({ color: 0x4a3123, roughness: 0.8 });
const stepMat = new THREE.MeshStandardMaterial({ color: 0xa9a59c, roughness: 1 });
const rollDoorMat = new THREE.MeshStandardMaterial({ color: 0x7d8a92, roughness: 0.6, metalness: 0.3 });
const tileRoofMats = [0x9a4a36, 0x7a5236, 0x5d6b78].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true }));

function buildBuilding(parent: THREE.Object3D, b: BuildingDef, rim: Inst[], units: Inst[], tanks: Inst[]) {
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  const h = b.height;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const sideMat = facadeMaterial(b.style, b.tint, d, b.floors);
  const faceMat = facadeMaterial(b.style, b.tint, w, b.floors);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [sideMat, sideMat, roofMaterial, roofMaterial, faceMat, faceMat]);
  mesh.position.set(cx, h / 2, cz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);

  // Entrance group in the building's local frame: +z points out into the street.
  const [ox, oz] = OUT[b.front];
  const front = new THREE.Group();
  const fx = b.front === 'e' ? b.maxX : b.front === 'w' ? b.minX : cx;
  const fz = b.front === 'n' ? b.minZ : b.front === 's' ? b.maxZ : cz;
  front.position.set(fx, 0, fz);
  front.rotation.y = Math.atan2(ox, oz);
  const fw = b.front === 'n' || b.front === 's' ? w : d;
  const add = (m: THREE.Mesh, x: number, y: number, z: number) => {
    m.position.set(x, y, z);
    m.castShadow = true;
    front.add(m);
    return m;
  };
  if (b.style === 'warehouse') {
    add(new THREE.Mesh(new THREE.BoxGeometry(Math.min(5, fw * 0.4), 3.4, 0.2), rollDoorMat), 0, 1.7, 0.1);
  } else if (b.style === 'shop' || b.style === 'tube') {
    add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.3, 0.2), doorMat), -fw * 0.28, 1.15, 0.1);
    add(new THREE.Mesh(new THREE.BoxGeometry(Math.min(fw * 0.4, 5), 1.5, 0.12), darkGlass), fw * 0.14, 1.3, 0.06);
    const aw = Math.min(fw * 0.82, 9);
    const awning = add(new THREE.Mesh(new THREE.BoxGeometry(aw, 0.08, 1.5), awningMats[(b.awning ?? 0) % awningMats.length]), 0, 2.85, 0.75);
    awning.rotation.x = 0.32;
    if (b.sign) {
      const sw = Math.min(fw * 0.7, 6.5);
      add(new THREE.Mesh(new THREE.BoxGeometry(sw, 0.7, 0.14), new THREE.MeshStandardMaterial({ map: signTexture(b.sign, b.tint), roughness: 0.7 })), 0, Math.min(3.65, h - 0.4), 0.08);
    }
  } else {
    add(new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, 0.2), doorMat), 0, 1.2, 0.1);
  }
  add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.9), stepMat), 0, 0.07, 0.45);
  parent.add(front);

  // Rooftops
  if (b.style === 'house') {
    const roofH = 2.4;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4), tileRoofMats[b.tint % tileRoofMats.length]);
    roof.scale.set((w / Math.SQRT2) * 1.1, roofH, (d / Math.SQRT2) * 1.1);
    roof.position.set(cx, h + roofH / 2, cz);
    roof.castShadow = true;
    parent.add(roof);
    const chim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.2, 0.7), stepMat);
    chim.position.set(cx + w * 0.22, h + 1.4, cz + d * 0.1);
    chim.castShadow = true;
    parent.add(chim);
  } else {
    const t = 0.35;
    rim.push(
      { x: cx, y: h + 0.3, z: b.minZ + t / 2, s: [w, 0.6, t] },
      { x: cx, y: h + 0.3, z: b.maxZ - t / 2, s: [w, 0.6, t] },
      { x: b.minX + t / 2, y: h + 0.3, z: cz, s: [t, 0.6, d - 2 * t] },
      { x: b.maxX - t / 2, y: h + 0.3, z: cz, s: [t, 0.6, d - 2 * t] },
    );
    const nUnits = Math.floor(rnd() * 3);
    for (let i = 0; i < nUnits; i++) {
      units.push({
        x: b.minX + 2.5 + rnd() * Math.max(0.1, w - 5),
        y: h + 0.7,
        z: b.minZ + 2.5 + rnd() * Math.max(0.1, d - 5),
        rot: rnd() * 3,
        s: [1.2 + rnd() * 1.4, 1.2 + rnd() * 0.6, 1.2 + rnd() * 1.4],
      });
    }
    if (b.floors >= 5 && rnd() < 0.5) tanks.push({ x: cx + (rnd() - 0.5) * w * 0.4, y: h + 0.6, z: cz + (rnd() - 0.5) * d * 0.4 });
  }
}

// ------------------------------------------------------------------ main
import { buildOutskirts } from './world/outskirts';
import { buildLandmarks } from './world/landmarks';

export function buildHub(scene: THREE.Scene): HubHandle {
  scene.fog = new THREE.Fog(FOG_COLOR, 140, 560);

  // ---- sky
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: { top: { value: new THREE.Color(0x4a8fd8) }, mid: { value: new THREE.Color(0x9ccaf0) }, bottom: { value: new THREE.Color(0xe3eef5) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y,0.0,1.0); vec3 c = mix(bottom, mid, smoothstep(0.0,0.22,h)); c = mix(c, top, smoothstep(0.18,0.85,h)); gl_FragColor = vec4(c,1.0); }',
    }),
  );
  sky.renderOrder = -10;
  scene.add(sky);
  const sunDir = SUN_OFFSET.clone().normalize();
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTexture, fog: false, depthWrite: false, toneMapped: false, transparent: true }));
  sunSprite.scale.set(220, 220, 1);
  sunSprite.position.copy(sunDir).multiplyScalar(800);
  scene.add(sunSprite);

  const clouds: THREE.Sprite[] = [];
  for (let i = 0; i < 18; i++) {
    const c = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTexture, transparent: true, opacity: 0.55 + rnd() * 0.35, depthWrite: false, fog: false, toneMapped: false }));
    const ang = rnd() * Math.PI * 2;
    const r = 260 + rnd() * 420;
    c.position.set(Math.cos(ang) * r, 130 + rnd() * 110, Math.sin(ang) * r);
    const sc = 160 + rnd() * 160;
    c.scale.set(sc, sc * 0.5, 1);
    clouds.push(c);
    scene.add(c);
  }

  // ---- lights
  scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x6b7a55, 0.85));
  const sun = new THREE.DirectionalLight(0xfff0d2, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  const sc = sun.shadow.camera;
  sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 10; sc.far = 320;
  scene.add(sun, sun.target);

  // ---- ground
  const far = new THREE.Mesh(new THREE.PlaneGeometry(3200, 3200), new THREE.MeshStandardMaterial({ map: repeated(grassTexture, 500, 500), roughness: 1, color: 0xb8d09a }));
  far.rotation.x = -Math.PI / 2;
  far.position.y = -0.06;
  far.receiveShadow = true;
  scene.add(far);

  const world = new THREE.Group();
  scene.add(world);
  const span = HUB_BOUNDS.maxX - HUB_BOUNDS.minX;

  // roads
  for (const r of ROADS_X) {
    const kind = r.c === 0 ? 'avenue' : 'street';
    flat(world, r.w, span, r.c, 0, 0.012, flatMat(repeated(roadTexture(kind, false), 1, span / 16), 1));
  }
  for (const r of ROADS_Z) {
    const kind = r.c === 0 ? 'avenue' : 'street';
    flat(world, span, r.w, 0, r.c, 0.012, flatMat(repeated(roadTexture(kind, true), span / 16, 1), 1));
  }
  const crossMat = flatMat(repeated(plainAsphalt, 2, 2), 2);
  for (const rx of ROADS_X) for (const rz of ROADS_Z) flat(world, rx.w, rz.w, rx.c, rz.c, 0.016, crossMat);

  // sidewalks / block floors, lawns
  for (const b of HUB_LAYOUT.blocks) {
    const bw = b.rect.maxX - b.rect.minX;
    const bd = b.rect.maxZ - b.rect.minZ;
    flat(world, bw, bd, (b.rect.minX + b.rect.maxX) / 2, (b.rect.minZ + b.rect.maxZ) / 2, 0.035, flatMat(repeated(concreteTexture, bw / 4, bd / 4), 3));
    if (b.kind === 'park' || b.kind === 'dogpark') {
      const lw = b.lot.maxX - b.lot.minX;
      const ld = b.lot.maxZ - b.lot.minZ;
      flat(world, lw, ld, (b.lot.minX + b.lot.maxX) / 2, (b.lot.minZ + b.lot.maxZ) / 2, 0.042, flatMat(repeated(grassTexture, lw / 7, ld / 7), 4));
    }
  }

  // crosswalks
  const zebra: Inst[] = [];
  for (const rx of ROADS_X) for (const rz of ROADS_Z) {
    if (rx.c === 0 && rz.c === 0) continue;
    for (const dir of [-1, 1]) {
      if (Math.abs(rz.c + dir * (rz.w / 2 + 2)) < 144) {
        for (let k = 0; k < Math.floor(rx.w / 1.2) - 1; k++) zebra.push({ x: rx.c - rx.w / 2 + 1.2 + k * 1.2, y: 0.03, z: rz.c + dir * (rz.w / 2 + 2), s: [0.55, 0.02, 3] });
      }
      if (Math.abs(rx.c + dir * (rx.w / 2 + 2)) < 144) {
        for (let k = 0; k < Math.floor(rz.w / 1.2) - 1; k++) zebra.push({ x: rx.c + dir * (rx.w / 2 + 2), y: 0.03, z: rz.c - rz.w / 2 + 1.2 + k * 1.2, s: [3, 0.02, 0.55] });
      }
    }
  }
  instanced(world, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.8 }), zebra, false);

  // plaza
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(PLAZA_RADIUS, 64), flatMat(repeated(cobbleTexture, 7, 7), 5));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.05;
  plaza.receiveShadow = true;
  world.add(plaza);
  const curb = new THREE.Mesh(new THREE.RingGeometry(PLAZA_RADIUS - 0.35, PLAZA_RADIUS + 0.15, 64), flatMat(concreteTexture, 6, 0x8a867d));
  curb.rotation.x = -Math.PI / 2;
  curb.position.y = 0.055;
  world.add(curb);

  // safe zone marking (inside the plaza)
  for (const z of HUB_SAFE_ZONES) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(z.r - 0.22, z.r, 64), new THREE.MeshBasicMaterial({ color: 0x3ddc84, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(z.x, 0.06, z.z);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(z.r, 64), new THREE.MeshBasicMaterial({ color: 0x3ddc84, transparent: true, opacity: 0.1, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(z.x, 0.058, z.z);
    world.add(disc, ring);
  }

  const fountain = buildFountain();
  fountain.position.set(FOUNTAIN.x, 0, FOUNTAIN.z);
  world.add(fountain);

  // park
  const park = HUB_LAYOUT.blocks.find((b) => b.kind === 'park')!;
  const gravel = flatMat(repeated(gravelTexture, 3, 20), 6);
  flat(world, 3.2, park.lot.maxZ - park.lot.minZ, PARK_CENTER.x, PARK_CENTER.z, 0.048, gravel);
  flat(world, park.lot.maxX - park.lot.minX, 3.2, PARK_CENTER.x, PARK_CENTER.z, 0.049, flatMat(repeated(gravelTexture, 20, 3), 6));
  const statuePad = new THREE.Mesh(new THREE.CircleGeometry(6.5, 40), flatMat(repeated(gravelTexture, 4, 4), 7));
  statuePad.rotation.x = -Math.PI / 2;
  statuePad.position.set(PARK_CENTER.x, 0.05, PARK_CENTER.z);
  world.add(statuePad);
  const statue = buildStatue();
  statue.position.set(PARK_CENTER.x, 0, PARK_CENTER.z);
  world.add(statue);

  // dog park agility
  const dog = HUB_LAYOUT.blocks.find((b) => b.kind === 'dogpark')!;
  for (const h of HUB_LAYOUT.hurdles) {
    const g = buildHurdle();
    g.position.set(h.x, 0, h.z);
    world.add(g);
  }
  const tunnel = buildTunnel();
  tunnel.position.set((dog.lot.minX + dog.lot.maxX) / 2, 0.02, (dog.lot.minZ + dog.lot.maxZ) / 2 + 8);
  world.add(tunnel);

  // market stalls
  HUB_LAYOUT.stalls.forEach((s) => {
    const g = buildStall(s.variant);
    g.position.set(s.x, 0, s.z);
    g.rotation.y = s.rot;
    world.add(g);
  });

  // ---- buildings
  const rim: Inst[] = [];
  const units: Inst[] = [];
  const tanks: Inst[] = [];
  for (const b of HUB_LAYOUT.buildings) buildBuilding(world, b, rim, units, tanks);
  const unit = new THREE.BoxGeometry(1, 1, 1);
  instanced(world, unit, new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.9 }), rim);
  instanced(world, unit, new THREE.MeshStandardMaterial({ color: 0x9aa0a5, roughness: 0.7, metalness: 0.3 }), units);
  instanced(world, new THREE.CylinderGeometry(1.1, 1.1, 2.2, 12), new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.9 }), tanks);

  // ---- props (instanced)
  const L = HUB_LAYOUT;
  const tint = () => new THREE.Color(0.9 + rnd() * 0.2, 0.92 + rnd() * 0.16, 0.88 + rnd() * 0.18);
  for (const v of [0, 1, 2]) {
    instanced(world, treeGeometry(v), vertexColorMaterial, L.trees.filter((t) => t.variant === v).map((t) => ({ x: t.x, z: t.z, rot: t.rot, s: 0.85 + rnd() * 0.45, color: tint() })));
  }
  const car = carGeometries();
  const paint = ['#c0392b', '#2c3e50', '#e8e6df', '#e1b12c', '#2f9e6a', '#7f8c8d', '#2f7fd0', '#8e44ad'].map((c) => new THREE.Color(c));
  instanced(world, car.body, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.45 }), pts(L.cars, (p) => ({ color: paint[p.variant % paint.length] })));
  instanced(world, car.glass, new THREE.MeshStandardMaterial({ color: 0x1b2733, roughness: 0.05, metalness: 0.6 }), pts(L.cars), false);
  instanced(world, car.wheels, vertexColorMaterial, pts(L.cars), false);
  instanced(world, car.lights, vertexColorMaterial, pts(L.cars), false);

  const bk = bikeGeometries();
  instanced(world, bk.body, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.4 }), pts(L.bikes, (p) => ({ color: paint[p.variant % paint.length] })));
  instanced(world, bk.parts, vertexColorMaterial, pts(L.bikes), false);

  const lamp = lampGeometry();
  instanced(world, lamp.post, vertexColorMaterial, pts(L.lamps));
  instanced(world, lamp.bulb, new THREE.MeshBasicMaterial({ color: 0xfff2c0 }), pts(L.lamps), false);
  instanced(world, benchGeometry(), vertexColorMaterial, pts(L.benches));
  instanced(world, dumpsterGeometry(), vertexColorMaterial, pts(L.bins.filter((b) => b.variant === 0)));
  instanced(world, crateGeometry(), vertexColorMaterial, pts(L.bins.filter((b) => b.variant === 1), (p) => ({ rot: p.rot + rnd() * 0.4 })));

  // hydrants: decorative ones plus the peeable mission hydrants (with a glowing ring)
  const hydrantItems: Inst[] = [...L.hydrants.map((h) => ({ x: h.x, z: h.z })), ...HUB_POLES.map((p) => ({ x: p.x, z: p.z, s: 1.25 }))];
  instanced(world, hydrantGeometry(), vertexColorMaterial, hydrantItems);
  const rings: THREE.Mesh[] = HUB_POLES.map((p) => {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1.05, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(p.x, 0.07, p.z);
    world.add(ring);
    return ring;
  });

  // Trash cans with food scraps around them.
  {
    const bodyGeo = new THREE.CylinderGeometry(0.3, 0.26, 0.85, 14);
    bodyGeo.translate(0, 0.425, 0);
    const lidGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.07, 14);
    lidGeo.translate(0, 0.89, 0);
    const canColors = [0x2f6b45, 0x4a5560, 0x3b5f86].map((c) => new THREE.Color(c));
    instanced(world, bodyGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.2 }), L.trashCans.map((c) => ({ x: c.x, z: c.z, rot: c.rot, color: canColors[c.variant % 3] })));
    instanced(world, lidGeo, new THREE.MeshStandardMaterial({ color: 0x8b949c, roughness: 0.4, metalness: 0.5 }), L.trashCans.map((c) => ({ x: c.x, z: c.z, rot: c.rot })), false);
  }
  const foodKinds: { geo: THREE.BufferGeometry; color: number }[] = [
    { geo: new THREE.CylinderGeometry(0.15, 0.15, 0.11, 12), color: 0xd18a35 }, // burger
    { geo: new THREE.BoxGeometry(0.34, 0.08, 0.09), color: 0xf6efdc }, // bone
    { geo: new THREE.CylinderGeometry(0.19, 0.19, 0.035, 3), color: 0xf0b73a }, // pizza slice
    { geo: new THREE.BoxGeometry(0.32, 0.06, 0.13), color: 0x6fb0d4 }, // fish
  ];
  const foodSlots = new Map<string, { mesh: THREE.InstancedMesh; index: number; x: number; z: number; rot: number }>();
  const foodMeshes: THREE.InstancedMesh[] = [];
  foodKinds.forEach((fk, kind) => {
    const items = L.food.filter((f) => f.kind === kind);
    if (!items.length) return;
    const mat = new THREE.MeshStandardMaterial({ color: fk.color, emissive: fk.color, emissiveIntensity: 0.35, roughness: 0.7 });
    const mesh = new THREE.InstancedMesh(fk.geo, mat, items.length);
    mesh.castShadow = false;
    items.forEach((f, i) => {
      foodSlots.set(f.id, { mesh, index: i, x: f.x, z: f.z, rot: (f.x * 7.3 + f.z * 3.1) % 6.28 });
    });
    foodMeshes.push(mesh);
    world.add(mesh);
  });
  const foodObj = new THREE.Object3D();
  const placeFood = (eaten: Set<string>) => {
    for (const [id, s] of foodSlots) {
      foodObj.position.set(s.x, 0.08, s.z);
      foodObj.rotation.set(0, s.rot, 0);
      foodObj.scale.setScalar(eaten.has(id) ? 0.0001 : 1);
      foodObj.updateMatrix();
      s.mesh.setMatrixAt(s.index, foodObj.matrix);
    }
    for (const m of foodMeshes) m.instanceMatrix.needsUpdate = true;
  };
  placeFood(new Set());

  // Mark effects: green shockwave ring, rising sparkle droplets, a puddle that dries. The yellow ring fades away.
  interface Fx {
    born: number;
    ring: THREE.Mesh;
    puddle: THREE.Mesh;
    drops: { m: THREE.Mesh; vx: number; vy: number; vz: number }[];
  }
  const fxList: Fx[] = [];
  const dropGeo = new THREE.SphereGeometry(0.07, 6, 5);
  const poleRingFade = new Map<number, number>(); // pole index -> fade progress 0..1 (absent = full)
  let markedPrev = new Set<string>();
  let poleRingsOn = true;
  const beaconGroup = new THREE.Group();
  world.add(beaconGroup);
  const beaconPulse: THREE.Mesh[] = [];
  let hubTime = 0;
  function spawnFx(x: number, z: number) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.1, 40),
      new THREE.MeshBasicMaterial({ color: 0x4cff8a, transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.08, z);
    const puddle = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 20),
      new THREE.MeshBasicMaterial({ color: 0xe8c63a, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9 }),
    );
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(x + 0.35, 0.075, z + 0.2);
    puddle.scale.setScalar(0.1);
    world.add(ring, puddle);
    const drops = [];
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(dropGeo, new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0xffffff : 0x7dff9e, transparent: true }));
      m.position.set(x, 0.9, z);
      world.add(m);
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 1.6;
      drops.push({ m, vx: Math.cos(a) * sp, vy: 2.5 + Math.random() * 2.5, vz: Math.sin(a) * sp });
    }
    fxList.push({ born: hubTime, ring, puddle, drops });
  }
  function updateFx(dt: number) {
    for (let i = fxList.length - 1; i >= 0; i--) {
      const f = fxList[i];
      const t = hubTime - f.born;
      const dispose = t > 2.6;
      // shockwave 0..0.8s
      const rk = Math.min(1, t / 0.8);
      f.ring.scale.setScalar(1 + rk * 3.2);
      (f.ring.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - rk);
      // puddle grows then dries (1.0..2.6s)
      f.puddle.scale.setScalar(Math.min(1, t / 0.5) * (t > 1 ? Math.max(0, 1 - (t - 1) / 1.6) * 0.6 + 0.4 * Math.max(0, 1 - (t - 1) / 1.6) : 1));
      (f.puddle.material as THREE.MeshBasicMaterial).opacity = 0.7 * (t < 1 ? 1 : Math.max(0, 1 - (t - 1) / 1.6));
      for (const d of f.drops) {
        d.vy -= 9 * dt;
        d.m.position.x += d.vx * dt;
        d.m.position.y = Math.max(0.05, d.m.position.y + d.vy * dt);
        d.m.position.z += d.vz * dt;
        (d.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t / 1.2);
        d.m.visible = t < 1.2;
      }
      if (dispose) {
        world.remove(f.ring, f.puddle);
        f.ring.geometry.dispose();
        f.puddle.geometry.dispose();
        (f.ring.material as THREE.Material).dispose();
        (f.puddle.material as THREE.Material).dispose();
        for (const d of f.drops) {
          world.remove(d.m);
          (d.m.material as THREE.Material).dispose();
        }
        fxList.splice(i, 1);
      }
    }
    // yellow rings of marked hydrants shrink away; reset when the mission restarts
    HUB_POLES.forEach((p, i) => {
      const ring = rings[i];
      const mat = ring.material as THREE.MeshBasicMaterial;
      if (markedPrev.has(p.id)) {
        const k = Math.min(1, (poleRingFade.get(i) ?? 0) + dt / 0.5);
        poleRingFade.set(i, k);
        ring.visible = poleRingsOn && k < 1;
        mat.opacity = 0.85 * (1 - k);
        ring.scale.setScalar((1 + Math.sin(hubTime * 3) * 0.1) * (1 + k * 0.8));
      } else {
        poleRingFade.delete(i);
        ring.visible = poleRingsOn;
        mat.opacity = 0.85;
      }
    });
  }

  // fences
  const fenceMats = new Map<number, THREE.MeshStandardMaterial>();
  for (const f of [...L.fences, ...WORLD_LAYOUT.fences]) {
    const len = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
    if (len < 0.3) continue;
    const tall = f.h > 1;
    const map = repeated(picketTexture, len / (tall ? 0.5 : 1.0), 1);
    const key = len;
    let m = fenceMats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ map, color: tall ? 0x37603f : 0xffffff, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
      fenceMats.set(key, m);
    }
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, f.h), m);
    mesh.position.set((f.x0 + f.x1) / 2, f.h / 2, (f.z0 + f.z1) / 2);
    mesh.rotation.y = f.z0 === f.z1 ? 0 : Math.PI / 2;
    mesh.receiveShadow = true;
    world.add(mesh);
  }

  // ---- everything outside the city: suburbs, forest, farmland, rivers, mountains
  buildLandmarks(world);
  const outskirts = buildOutskirts({ world, scene, flat, flatMat, repeated });

  // ---- per-frame
  const jet = fountain.getObjectByName('fountain-jet') as THREE.Mesh;
  const pool = fountain.getObjectByName('fountain-water') as THREE.Mesh;
  return {
    setShadows(on) {
      sun.castShadow = on;
    },
    setFoodEaten(ids) {
      placeFood(ids);
    },
    setPoleRings(on) {
      poleRingsOn = on;
    },
    setBeacons(points) {
      for (const c of [...beaconGroup.children]) {
        beaconGroup.remove(c);
        (c as THREE.Mesh).geometry.dispose();
        ((c as THREE.Mesh).material as THREE.Material).dispose();
      }
      beaconPulse.length = 0;
      for (const p of points) {
        const col = new THREE.Color(p.color);
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.5, 0.5, 16, 14, 1, true),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
        );
        pillar.position.set(p.x, 8, p.z);
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(1.1, 1.5, 32),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9 }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(p.x, 0.09, p.z);
        beaconGroup.add(pillar, ring);
        beaconPulse.push(ring);
      }
    },
    setMarked(ids) {
      for (const p of HUB_POLES) if (ids.has(p.id) && !markedPrev.has(p.id)) spawnFx(p.x, p.z);
      markedPrev = new Set(ids);
    },
    update(dt, time, focus) {
      sun.position.set(focus.x + SUN_OFFSET.x, SUN_OFFSET.y, focus.z + SUN_OFFSET.z);
      sun.target.position.set(focus.x, 0, focus.z);
      sun.target.updateMatrixWorld();
      for (const c of clouds) {
        c.position.x += dt * 2.5;
        if (c.position.x > 700) c.position.x = -700;
      }
      const pulse = 1 + Math.sin(time * 3) * 0.1;
      hubTime = time;
      outskirts.update(dt, time);
      updateFx(dt);
      for (const m of foodMeshes) (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.3 + 0.25 * Math.sin(time * 3);
      for (const b of beaconPulse) b.scale.setScalar(1 + Math.sin(time * 4) * 0.12);
      for (const r of rings) {
        if (markedPrev.has(HUB_POLES[rings.indexOf(r)].id)) continue;
        r.scale.setScalar(pulse);
        (r.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(time * 3) * 0.25;
      }
      jet.scale.y = 1 + Math.sin(time * 5) * 0.12;
      pool.position.y = 0.7 + Math.sin(time * 2) * 0.01;
    },
  };
}
