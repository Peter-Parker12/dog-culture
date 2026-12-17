import * as THREE from 'three';
import { HUB_LANDMARKS, WORLD_LAYOUT, type HubLandmark } from '@dog/shared';

interface Fp {
  hx: number;
  hz: number;
  height: number;
  tint?: number;
}

/** Ho Chi Minh City landmarks, built from boxes, cones and a few canvas textures. */
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}
const mat = (color: number, rough = 0.85, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

const flagTex = canvasTex(96, 64, (g) => {
  g.fillStyle = '#da251d';
  g.fillRect(0, 0, 96, 64);
  g.fillStyle = '#ffff00';
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 9 : 22;
    g.lineTo(48 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
});
function flag(parent: THREE.Object3D, x: number, y: number, z: number, big = 1) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * big, 0.05 * big, 5 * big, 6), mat(0xcccccc, 0.5, 0.6));
  pole.position.set(x, y + 2.5 * big, z);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(3 * big, 2 * big), new THREE.MeshBasicMaterial({ map: flagTex, side: THREE.DoubleSide }));
  cloth.position.set(x + 1.5 * big, y + 4 * big, z);
  parent.add(pole, cloth);
}

const windows = (cols: number, rows: number, bg: string, lit: string) =>
  canvasTex(128, 128, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      g.fillStyle = (i * 7 + j * 13) % 5 === 0 ? lit : '#243a52';
      g.fillRect((i * 128) / cols + 3, (j * 128) / rows + 3, 128 / cols - 6, 128 / rows - 6);
    }
  });

function addBox(parent: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material | THREE.Material[], x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function benThanh(g: THREE.Group, l: Fp) {
  const wall = mat(0xe3d3a3);
  const roof = mat(0x8c5a3c);
  addBox(g, l.hx * 2, l.height, l.hz * 2, wall, 0, l.height / 2, 0);
  addBox(g, l.hx * 2 + 1, 0.8, l.hz * 2 + 1, roof, 0, l.height + 0.4, 0);
  // arched gate bays on the south face
  const arch = mat(0x3a2a1e);
  for (const x of [-9, 0, 9]) addBox(g, 4, 5, 0.3, arch, x, 2.5, l.hz + 0.1);
  // clock tower
  addBox(g, 5, 9, 5, wall, 0, l.height + 4.5, 0);
  addBox(g, 6, 1, 6, roof, 0, l.height + 9.5, 0);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(3.2, 4, 4), roof);
  cone.rotation.y = Math.PI / 4;
  cone.position.set(0, l.height + 12, 0);
  g.add(cone);
  const clock = new THREE.Mesh(new THREE.CircleGeometry(1.4, 24), new THREE.MeshBasicMaterial({ color: 0xfff6dc }));
  for (const [x, z, ry] of [[0, 2.55, 0], [0, -2.55, Math.PI], [2.55, 0, Math.PI / 2], [-2.55, 0, -Math.PI / 2]] as const) {
    const c = clock.clone();
    c.position.set(x, l.height + 7, z);
    c.rotation.y = ry;
    g.add(c);
  }
}

function cathedral(g: THREE.Group, l: Fp) {
  const brick = new THREE.MeshStandardMaterial({
    map: canvasTex(64, 64, (c) => {
      c.fillStyle = '#b3493a';
      c.fillRect(0, 0, 64, 64);
      c.strokeStyle = 'rgba(255,230,210,0.3)';
      for (let y = 0; y < 64; y += 8) { c.beginPath(); c.moveTo(0, y); c.lineTo(64, y); c.stroke(); }
    }, [6, 6]),
    roughness: 0.9,
  });
  const dark = mat(0x6e2a22);
  // nave runs north-south; the twin towers are on the south face (+z)
  addBox(g, l.hx * 2, l.height, l.hz * 2 - 5, brick, 0, l.height / 2, -2.5);
  for (const x of [-4.2, 4.2]) {
    addBox(g, 4.4, 24, 5, brick, x, 12, l.hz - 2.5);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.6, 14, 4), dark);
    spire.rotation.y = Math.PI / 4;
    spire.position.set(x, 31, l.hz - 2.5);
    spire.castShadow = true;
    g.add(spire);
    addBox(g, 0.2, 2.4, 0.2, mat(0xe8e0c8), x, 39.2, l.hz - 2.5);
    addBox(g, 1.2, 0.2, 0.2, mat(0xe8e0c8), x, 39.0, l.hz - 2.5);
  }
  addBox(g, 4, 9, 0.4, mat(0xd8c9a8), 0, 4.5, l.hz + 0.1); // portal
  const rose = new THREE.Mesh(new THREE.CircleGeometry(1.4, 20), new THREE.MeshBasicMaterial({ color: 0x4a8ad8 }));
  rose.position.set(0, 12, l.hz + 0.12);
  g.add(rose);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(l.hx * 1.5, 4, 4), dark);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1, 1, 1.15);
  roof.position.set(0, l.height + 2, -2.5);
  g.add(roof);
  // Virgin Mary statue on a plinth in front
  addBox(g, 1.4, 1.8, 1.4, mat(0xdddddd), 0, 0.9, l.hz + 4);
  addBox(g, 0.5, 2.2, 0.5, mat(0xffffff), 0, 2.9, l.hz + 4);
}

function bitexco(g: THREE.Group, l: Fp) {
  const glass = new THREE.MeshStandardMaterial({ map: windows(6, 14, '#5d86a8', '#ffe8a8'), roughness: 0.2, metalness: 0.5 });
  glass.map!.repeat.set(1, 4);
  glass.map!.wrapS = glass.map!.wrapT = THREE.RepeatWrapping;
  // tapering lotus-bud tower
  const tiers: [number, number][] = [[12, 22], [10.5, 22], [8.6, 14], [6, 8]];
  let y = 0;
  for (const [w, h] of tiers) {
    addBox(g, w, h, w, glass, 0, y + h / 2, 0);
    y += h;
  }
  // helipad that juts out near the top
  addBox(g, 6.5, 0.5, 6.5, mat(0xdddddd, 0.6, 0.4), 4.2, 47, 0);
  const pad = new THREE.Mesh(new THREE.CircleGeometry(2.6, 24), new THREE.MeshBasicMaterial({ color: 0xe8e8e8 }));
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(4.2, 47.3, 0);
  g.add(pad);
  addBox(g, 0.3, 6, 0.3, mat(0xcccccc, 0.4, 0.8), 0, y + 3, 0);
}

function glassTower(g: THREE.Group, l: Fp) {
  const glass = new THREE.MeshStandardMaterial({ map: windows(6, 20, ['#4a6a8a', '#5a7a68', '#7a6a8a'][(l.tint ?? 0) % 3], '#fff0b8'), roughness: 0.15, metalness: 0.6 });
  glass.map!.wrapS = glass.map!.wrapT = THREE.RepeatWrapping;
  glass.map!.repeat.set(1, Math.max(2, l.height / 20));
  const w0 = Math.min(l.hx, l.hz) * 2;
  const tiers: [number, number][] = [[w0, 0.36], [w0 * 0.88, 0.28], [w0 * 0.72, 0.22], [w0 * 0.5, 0.14]];
  let y = 0;
  for (const [w, f] of tiers) {
    addBox(g, w, l.height * f, w, glass, 0, y + (l.height * f) / 2, 0);
    y += l.height * f;
  }
  const spire = new THREE.Mesh(new THREE.ConeGeometry(l.height > 100 ? 1.8 : 1, l.height * 0.2, 8), mat(0xdfe6ee, 0.3, 0.7));
  spire.position.set(0, y + l.height * 0.1, 0);
  spire.castShadow = true;
  g.add(spire);
  if (l.height > 60) {
    // a ring of small towers around the base
    for (const [x, z] of [[-1, -1], [1, 1]] as const) addBox(g, w0 * 0.7, l.height * 0.3, w0 * 0.7, glass, x * (l.hx + w0 * 0.45), l.height * 0.15, z * (l.hz + w0 * 0.45));
  }
}

function opera(g: THREE.Group, l: Fp) {
  const cream = mat(0xeee6cc);
  addBox(g, l.hx * 2, l.height * 0.55, l.hz * 2, cream, 0, l.height * 0.275, 0);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x6d8f7c, 0.5, 0.2));
  dome.position.set(0, l.height * 0.55, 0);
  dome.castShadow = true;
  g.add(dome);
  addBox(g, 5, 4, 5, cream, 0, l.height * 0.55 + 2, 0);
  for (let x = -l.hx + 1.5; x <= l.hx - 1.4; x += 3) addBox(g, 0.7, 6, 0.7, mat(0xf6f1e0), x, 3, l.hz + 0.6);
  addBox(g, l.hx * 2, 0.6, 1.8, mat(0xf6f1e0), 0, 6.3, l.hz + 0.6);
  addBox(g, 7, 0.3, 3, mat(0xcfc8b4), 0, 0.15, l.hz + 2.5);
}

function cityHall(g: THREE.Group, l: Fp) {
  const wall = mat(0xf0e4b8);
  addBox(g, l.hx * 2, l.height * 0.6, l.hz * 2, wall, 0, l.height * 0.3, 0);
  addBox(g, l.hx * 2 + 0.6, 0.6, l.hz * 2 + 0.6, mat(0xb8412e), 0, l.height * 0.6 + 0.3, 0);
  addBox(g, 6, l.height * 0.5, 6, wall, 0, l.height * 0.6 + l.height * 0.25, 0);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(3.6, 5, 4), mat(0xb8412e));
  spire.rotation.y = Math.PI / 4;
  spire.position.set(0, l.height * 1.1 + 2.5, 0);
  g.add(spire);
  const clock = new THREE.Mesh(new THREE.CircleGeometry(1.2, 20), new THREE.MeshBasicMaterial({ color: 0xfff6dc }));
  clock.position.set(0, l.height * 0.9, 3.05);
  g.add(clock);
  for (let x = -l.hx + 2; x <= l.hx - 1.9; x += 3.3) addBox(g, 1.5, 3.2, 0.3, mat(0x6a4a30), x, 1.9, l.hz + 0.1);
}

function palace(g: THREE.Group, l: Fp) {
  const wall = mat(0xefe9d8);
  addBox(g, l.hx * 2, 6, l.hz * 2, wall, 0, 3, 0);
  addBox(g, l.hx * 1.4, 5.5, l.hz * 1.6, wall, 0, 8.75, 0);
  // the palace's trademark lattice screen over the middle block
  const slats = mat(0xcbbf9c);
  for (let x = -l.hx * 0.7 + 0.5; x < l.hx * 0.7; x += 1.4) addBox(g, 0.5, 5.5, 0.4, slats, x, 8.75, l.hz * 0.8 + 0.3);
  addBox(g, l.hx * 2 + 1, 0.6, l.hz * 2 + 1, mat(0xb8b2a0), 0, 6.3, 0);
  addBox(g, l.hx * 1.4 + 1, 0.6, l.hz * 1.6 + 1, mat(0xb8b2a0), 0, 11.8, 0);
  addBox(g, 7, 0.5, 5, mat(0xcfc8b4), 0, 0.25, l.hz + 2.5); // steps
  flag(g, 0, 11.8, 0, 1.2);
}

function postOffice(g: THREE.Group, l: Fp) {
  const yellow = mat(0xe8c85a);
  const trim = mat(0xf4efe0);
  addBox(g, l.hx * 2, l.height, l.hz * 2, yellow, 0, l.height / 2, 0);
  addBox(g, l.hx * 2 + 0.6, 0.7, l.hz * 2 + 0.6, trim, 0, l.height + 0.35, 0);
  const arch = mat(0x7a4a2a);
  for (let x = -7.5; x <= 7.5; x += 3) addBox(g, 1.6, 4.6, 0.3, arch, x, 2.5, l.hz + 0.1);
  for (let x = -7.5; x <= 7.5; x += 3) addBox(g, 1.6, 2.6, 0.3, arch, x, 8, l.hz + 0.1);
  addBox(g, 4, 3, 4, yellow, 0, l.height + 1.5, 0);
  const clock = new THREE.Mesh(new THREE.CircleGeometry(1.1, 20), new THREE.MeshBasicMaterial({ color: 0xfff6dc }));
  clock.position.set(0, l.height + 1.6, 2.05);
  g.add(clock);
}

export function buildLandmarks(parent: THREE.Object3D) {
  for (const l of HUB_LANDMARKS) {
    const g = new THREE.Group();
    g.position.set(l.x, 0, l.z);
    if (l.id === 'ben_thanh') benThanh(g, l);
    else if (l.id === 'cathedral') cathedral(g, l);
    else if (l.id === 'bitexco') bitexco(g, l);
    else if (l.id === 'opera') opera(g, l);
    else if (l.id === 'city_hall') cityHall(g, l);
    else if (l.id === 'palace') palace(g, l);
    else postOffice(g, l);
    parent.add(g);
  }
  buildDistrictLandmarks(parent);
  // Vietnamese flags along the plaza avenue
  for (const [x, z] of [[17, 17], [-17, 17], [17, -17], [-17, -17]] as const) flag(parent, x, 0, z, 1);
}

// ------------------------------------------------------------------ other districts
const roofTile = (c = 0x8c3a2a) => mat(c, 0.7);
function tieredRoof(g: THREE.Group, w: number, y: number, color: number) {
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), roofTile(color));
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(w / Math.SQRT2 + 0.8, 2.2, w / Math.SQRT2 + 0.8);
  roof.position.set(0, y + 1.1, 0);
  roof.castShadow = true;
  g.add(roof);
}

function pagoda(g: THREE.Group, l: Fp) {
  const wall = l.tint ? mat(0xe9d9a8) : mat(0xc9503a);
  const gold = mat(0xd9a52a, 0.4, 0.5);
  addBox(g, l.hx * 2, 1.2, l.hz * 2, mat(0xbdb7a8), 0, 0.6, 0); // platform
  addBox(g, l.hx * 1.5, 5, l.hz * 1.5, wall, 0, 3.7, 0.5); // main hall
  tieredRoof(g, l.hx * 1.8, 6.2, 0x8c3a2a);
  // tower of tiers behind the hall
  const tiers = l.tint ? 7 : 5;
  for (let i = 0; i < tiers; i++) {
    const w = 5.4 - i * (4.2 / tiers);
    const y = 1.2 + i * ((l.height - 4) / tiers);
    addBox(g, w, (l.height - 4) / tiers - 0.6, w, wall, 0, y + 1.8, -l.hz * 0.35);
    const r = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), roofTile(i % 2 ? 0x8c3a2a : 0x2f6a4a));
    r.rotation.y = Math.PI / 4;
    r.scale.set(w / 1.2 + 1, 0.9, w / 1.2 + 1);
    r.position.set(0, y + (l.height - 4) / tiers + 0.7, -l.hz * 0.35);
    r.castShadow = true;
    g.add(r);
  }
  addBox(g, 0.3, 2.5, 0.3, gold, 0, l.height - 0.5, -l.hz * 0.35);
  addBox(g, 3.5, 3, 0.4, gold, 0, 2.7, l.hz + 0.1); // gate
}

function temple(g: THREE.Group, l: Fp) {
  const red = mat(0xb23a2a);
  addBox(g, l.hx * 2, 1, l.hz * 2, mat(0xb5afa0), 0, 0.5, 0);
  addBox(g, l.hx * 1.6, 4.2, l.hz * 1.5, red, 0, 3.1, 0);
  tieredRoof(g, l.hx * 2, 5.2, 0x6a7a4a);
  addBox(g, l.hx * 1.0, 3, l.hz * 0.9, red, 0, 7.6, 0);
  tieredRoof(g, l.hx * 1.3, 9.1, 0x6a7a4a);
  addBox(g, l.hx * 2, 3.2, 0.5, red, 0, 1.6, l.hz + 0.4); // front gate wall
  addBox(g, 2.8, 2.6, 0.6, mat(0x3a2418), 0, 1.3, l.hz + 0.5);
  for (const x of [-1, 1]) addBox(g, 0.5, 4.2, 0.5, mat(0xd9a52a, 0.4, 0.4), x * 1.9, 2.1, l.hz + 0.9);
}

function museum(g: THREE.Group, l: Fp) {
  const concrete = mat(0xb9b8b0);
  addBox(g, l.hx * 2, 5, l.hz * 2, concrete, 0, 2.5, 0);
  addBox(g, l.hx * 1.6, l.height - 5, l.hz * 1.6, mat(0xa4a49c), 0, 5 + (l.height - 5) / 2, 0);
  addBox(g, l.hx * 1.6, 1, l.hz * 1.6 + 2, mat(0xe0dccd), 0, l.height - 0.5, 0.5);
  // exhibits in the yard: a tank and a helicopter
  const green = mat(0x55633f);
  addBox(g, 4.6, 1.1, 2.4, green, -l.hx * 0.5, 0.8, l.hz + 3);
  addBox(g, 2.1, 0.8, 1.7, green, -l.hx * 0.5 - 0.2, 1.7, l.hz + 3);
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3, 8), green);
  gun.rotation.z = Math.PI / 2;
  gun.position.set(-l.hx * 0.5 + 1.8, 1.8, l.hz + 3);
  g.add(gun);
  addBox(g, 4.5, 1.4, 1.5, mat(0x6a6f55), l.hx * 0.45, 1.5, l.hz + 3.5);
  addBox(g, 6.5, 0.1, 0.35, mat(0x333333), l.hx * 0.45, 2.4, l.hz + 3.5);
  addBox(g, 3, 0.4, 0.4, mat(0x6a6f55), l.hx * 0.45 - 3.4, 1.6, l.hz + 3.5);
}

function church(g: THREE.Group, l: Fp) {
  const pink = mat(0xe4a1a0);
  addBox(g, l.hx * 2, l.height * 0.5, l.hz * 2, pink, 0, l.height * 0.25, 0);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(l.hx * 1.5, 4, 4), mat(0x8a3a30));
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1, 1, 1.5);
  roof.position.set(0, l.height * 0.5 + 2, 0);
  g.add(roof);
  addBox(g, 4.2, 22, 4.2, pink, 0, 11, l.hz - 2.2);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(2.8, 14, 4), mat(0x8a3a30));
  spire.rotation.y = Math.PI / 4;
  spire.position.set(0, 29, l.hz - 2.2);
  spire.castShadow = true;
  g.add(spire);
  addBox(g, 0.25, 2.2, 0.25, mat(0xf0e8d0), 0, 37.2, l.hz - 2.2);
  addBox(g, 1.2, 0.25, 0.25, mat(0xf0e8d0), 0, 37, l.hz - 2.2);
  for (const x of [-3, 3]) addBox(g, 0.9, 4, 0.3, mat(0xb8d0e8), x, 5, l.hz + 0.1);
}

function monument(g: THREE.Group, l: Fp) {
  // Turtle Lake: a four-legged concrete tower on an island
  const c = mat(0xc9c4b4);
  addBox(g, 7, 0.5, 7, mat(0x8e9a78), 0, 0.2, 0);
  for (const [x, z] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]] as const) addBox(g, 0.5, 11, 0.5, c, x, 5.9, z);
  addBox(g, 3.6, 0.4, 3.6, c, 0, 8, 0);
  addBox(g, 3.2, 3, 3.2, mat(0xaaa597), 0, 10, 0);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(1.8, 2.4, 4), mat(0xd9a52a, 0.4, 0.4));
  crown.rotation.y = Math.PI / 4;
  crown.position.set(0, 12.7, 0);
  g.add(crown);
}

function portal(g: THREE.Group, l: Fp) {
  const concrete = mat(0xbdbab0);
  addBox(g, l.hx * 2, l.height, l.hz * 2, concrete, 0, l.height / 2, 0);
  addBox(g, 7, 5, 0.4, mat(0x1e2226), 0, 2.5, l.hz + 0.1);
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(8, 0.2, 10), mat(0x3a3d42));
  ramp.position.set(0, 0.15, l.hz + 5);
  ramp.rotation.x = 0.1;
  g.add(ramp);
  addBox(g, 6, 0.8, 0.3, mat(0x2f6b45), 0, l.height + 0.5, l.hz - 0.2);
}

function wharf(g: THREE.Group, l: Fp) {
  const wall = mat(0xece1c6);
  addBox(g, l.hx * 2, 6.5, l.hz * 2, wall, 0, 3.25, 0);
  addBox(g, l.hx * 2 + 1.2, 0.5, l.hz * 2 + 1.2, mat(0xb8412e), 0, 6.7, 0);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), roofTile(0x9a4a36));
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(l.hx * 1.5, 4.5, l.hz * 1.5);
  roof.position.set(0, 9.2, 0);
  roof.castShadow = true;
  g.add(roof);
  // the two dragons on the ridge
  for (const x of [-4, 4]) {
    addBox(g, 2.2, 1.6, 0.5, mat(0xd9a52a, 0.4, 0.4), x, 11.9, 0);
    addBox(g, 0.7, 1.0, 0.5, mat(0xd9a52a, 0.4, 0.4), x + (x > 0 ? 1.1 : -1.1), 12.4, 0);
  }
  for (let x = -l.hx + 2; x <= l.hx - 1.9; x += 3.2) addBox(g, 1.4, 3.4, 0.3, mat(0x6a4a30), x, 1.8, l.hz + 0.1);
}

function gate(g: THREE.Group, l: Fp) {
  const stone = mat(0xd2c9b0);
  for (const x of [-l.hx + 1.2, l.hx - 1.2]) addBox(g, 2.2, l.height, 2.2, stone, x, l.height / 2, 0);
  addBox(g, l.hx * 2, 2.4, 2.2, stone, 0, l.height - 1.2, 0);
  addBox(g, l.hx * 1.4, 1.4, 0.4, mat(0x2f6b45), 0, l.height - 1.2, 1.2);
  // elephants' ears: two round bumps
  for (const x of [-l.hx + 1.2, l.hx - 1.2]) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1.4, 10, 8), mat(0x8a8a86));
    ball.position.set(x, l.height + 1, 0);
    g.add(ball);
  }
}

const KIND_BUILDERS: Record<string, (g: THREE.Group, l: Fp) => void> = {
  market: benThanh,
  temple,
  pagoda,
  museum,
  church,
  monument,
  tower: glassTower,
  portal,
  wharf,
  gate,
};

/** Landmarks of Districts 2, 3, Bình Thạnh and the riverside. */
export function buildDistrictLandmarks(parent: THREE.Object3D) {
  for (const l of WORLD_LAYOUT.districtLandmarks) {
    const fn = KIND_BUILDERS[l.kind];
    if (!fn) continue;
    const g = new THREE.Group();
    g.position.set(l.x, 0, l.z);
    fn(g, l);
    parent.add(g);
  }
  for (const [x, z] of [[150, 3], [150, -3], [198, 3], [198, -3]] as const) flag(parent, x, 0, z, 1);
}
