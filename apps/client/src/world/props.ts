import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { awningTextures, gravelTexture } from './textures';

/** Small procedural models. Everything is merged with vertex colors so props can be instanced. */

type Euler3 = [number, number, number];
function part(geo: THREE.BufferGeometry, color: string | number, pos: [number, number, number] = [0, 0, 0], rot: Euler3 = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.scale(...scale);
  g.rotateX(rot[0]);
  g.rotateY(rot[1]);
  g.rotateZ(rot[2]);
  g.translate(...pos);
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.deleteAttribute('tangent' as never);
  return g;
}
const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('mergeGeometries failed');
  g.computeBoundingSphere();
  return g;
};
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg);
const ico = (r: number, detail = 1) => new THREE.IcosahedronGeometry(r, detail);

export const vertexColorMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });

export function treeGeometry(variant: number): THREE.BufferGeometry {
  const bark = '#6b4a2e';
  if (variant === 1) {
    return merge([
      part(cyl(0.12, 0.2, 1.4), bark, [0, 0.7, 0]),
      part(new THREE.ConeGeometry(1.5, 2.2, 8), '#2f6b3c', [0, 2.3, 0]),
      part(new THREE.ConeGeometry(1.2, 1.9, 8), '#357a44', [0, 3.5, 0]),
      part(new THREE.ConeGeometry(0.8, 1.6, 8), '#3d8a4c', [0, 4.6, 0]),
    ]);
  }
  if (variant === 2) {
    return merge([
      part(cyl(0.1, 0.16, 1.8), bark, [0, 0.9, 0]),
      part(ico(1.3), '#6aa84f', [0, 2.6, 0], [0, 0, 0], [1, 0.9, 1]),
      part(ico(0.9), '#7ab85a', [0.6, 3.2, 0.2]),
      part(ico(0.8), '#5e9a45', [-0.6, 2.9, -0.4]),
    ]);
  }
  return merge([
    part(cyl(0.14, 0.24, 2.5), bark, [0, 1.25, 0]),
    part(ico(1.7), '#4f8a3c', [0, 3.6, 0], [0, 0, 0], [1, 0.85, 1]),
    part(ico(1.1), '#5d9a45', [0.9, 3.1, 0.3]),
    part(ico(1.0), '#468036', [-0.8, 3.3, -0.5]),
    part(ico(0.9), '#5a9442', [0.1, 4.5, 0.1]),
  ]);
}

export function carGeometries() {
  const body = merge([
    part(box(1.8, 0.62, 4.3), '#ffffff', [0, 0.6, 0]),
    part(box(1.6, 0.5, 2.2), '#ffffff', [0, 1.16, -0.1]),
  ]);
  const glass = merge([part(box(1.64, 0.34, 2.26), '#1b2733', [0, 1.18, -0.1])]);
  const wheels = merge(
    [[-0.92, 1.4], [0.92, 1.4], [-0.92, -1.4], [0.92, -1.4]].map(([x, z]) =>
      part(cyl(0.34, 0.34, 0.26, 12), '#15171a', [x, 0.34, z], [0, 0, Math.PI / 2])),
  );
  const lights = merge([
    part(box(0.38, 0.14, 0.06), '#fff2c0', [-0.6, 0.72, 2.16]),
    part(box(0.38, 0.14, 0.06), '#fff2c0', [0.6, 0.72, 2.16]),
    part(box(0.38, 0.14, 0.06), '#b3262e', [-0.6, 0.72, -2.16]),
    part(box(0.38, 0.14, 0.06), '#b3262e', [0.6, 0.72, -2.16]),
  ]);
  return { body, glass, wheels, lights };
}

/** A scooter/motorbike (~1.8 m long) facing +z. body is tinted per instance, the rest is vertex-coloured. */
export function bikeGeometries() {
  const body = merge([
    part(box(0.34, 0.3, 0.9), '#ffffff', [0, 0.58, -0.1]),
    part(box(0.3, 0.5, 0.2), '#ffffff', [0, 0.82, 0.62], [0.3, 0, 0]),
  ]);
  const parts = merge([
    part(cyl(0.3, 0.3, 0.12, 12), '#15171a', [0, 0.3, 0.7], [0, 0, Math.PI / 2]),
    part(cyl(0.3, 0.3, 0.12, 12), '#15171a', [0, 0.3, -0.75], [0, 0, Math.PI / 2]),
    part(box(0.3, 0.1, 0.7), '#22252a', [0, 0.78, -0.3]),
    part(box(0.7, 0.05, 0.05), '#2d3238', [0, 1.1, 0.7]),
    part(box(0.2, 0.14, 0.06), '#fff2c0', [0, 0.95, 0.8]),
    part(box(0.18, 0.1, 0.06), '#b3262e', [0, 0.72, -0.62]),
  ]);
  return { body, parts };
}

export function benchGeometry(): THREE.BufferGeometry {
  const wood = '#8b5a2b';
  const metal = '#2d3238';
  return merge([
    ...[-0.18, 0, 0.18].map((z) => part(box(1.8, 0.05, 0.14), wood, [0, 0.45, z])),
    ...[0, 0.14, 0.28].map((y) => part(box(1.8, 0.1, 0.04), wood, [0, 0.62 + y, -0.26], [-0.18, 0, 0])),
    part(box(0.06, 0.45, 0.5), metal, [-0.8, 0.22, 0]),
    part(box(0.06, 0.45, 0.5), metal, [0.8, 0.22, 0]),
  ]);
}

export function lampGeometry() {
  const metal = '#2d3238';
  const post = merge([
    part(cyl(0.06, 0.1, 5), metal, [0, 2.5, 0]),
    part(box(0.08, 0.08, 1.5), metal, [0, 5.0, 0.7]),
    part(box(0.34, 0.1, 0.55), '#3a4048', [0, 4.92, 1.4]),
  ]);
  const bulb = merge([part(box(0.26, 0.05, 0.42), '#fff2c0', [0, 4.84, 1.4])]);
  return { post, bulb };
}

export function hydrantGeometry(): THREE.BufferGeometry {
  return merge([
    part(cyl(0.23, 0.26, 0.1, 12), '#6e1a1a', [0, 0.05, 0]),
    part(cyl(0.15, 0.18, 0.55, 12), '#c92a2a', [0, 0.38, 0]),
    part(cyl(0.2, 0.2, 0.06, 12), '#a82222', [0, 0.62, 0]),
    part(new THREE.SphereGeometry(0.16, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#d93636', [0, 0.65, 0]),
    part(cyl(0.07, 0.07, 0.5, 8), '#b52424', [0, 0.42, 0], [0, 0, Math.PI / 2]),
    part(cyl(0.085, 0.085, 0.06, 8), '#8d1c1c', [0.26, 0.42, 0], [0, 0, Math.PI / 2]),
    part(cyl(0.085, 0.085, 0.06, 8), '#8d1c1c', [-0.26, 0.42, 0], [0, 0, Math.PI / 2]),
    part(cyl(0.06, 0.06, 0.1, 8), '#8d1c1c', [0, 0.42, 0.2], [Math.PI / 2, 0, 0]),
  ]);
}

export function dumpsterGeometry(): THREE.BufferGeometry {
  return merge([
    part(box(2.2, 1.0, 1.2), '#2f6b46', [0, 0.62, 0]),
    part(box(2.26, 0.1, 1.26), '#1f4a31', [0, 1.17, 0]),
    part(box(2.0, 0.08, 0.1), '#9aa3a8', [0, 0.55, 0.62]),
  ]);
}
export function crateGeometry(): THREE.BufferGeometry {
  const wood = '#a77b4a';
  const frame = '#7a5532';
  return merge([
    part(box(1.4, 1.3, 1.4), wood, [0, 0.65, 0]),
    ...[-0.68, 0.68].flatMap((x) => [-0.68, 0.68].map((z) => part(box(0.08, 1.34, 0.08), frame, [x, 0.67, z]))),
    part(box(1.44, 0.08, 1.44), frame, [0, 1.3, 0]),
  ]);
}

export function buildFountain(): THREE.Group {
  const g = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.9 });
  const water = new THREE.MeshStandardMaterial({ color: 0x4aa3d6, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88, emissive: 0x0b3a5c, emissiveIntensity: 0.5 });
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 0.8, 28), stone);
  basin.position.y = 0.4;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(2.62, 0.16, 8, 28), stone);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.82;
  const pool = new THREE.Mesh(new THREE.CircleGeometry(2.45, 28), water);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.7;
  pool.name = 'fountain-water';
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 1.8, 12), stone);
  col.position.y = 1.5;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.5, 0.35, 16), stone);
  bowl.position.y = 2.3;
  const bowlWater = new THREE.Mesh(new THREE.CircleGeometry(1.0, 16), water);
  bowlWater.rotation.x = -Math.PI / 2;
  bowlWater.position.y = 2.48;
  const jet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.12, 1.4, 8),
    new THREE.MeshStandardMaterial({ color: 0xcfeeff, transparent: true, opacity: 0.55, emissive: 0x6fc0ee, emissiveIntensity: 0.4 }),
  );
  jet.position.y = 3.2;
  jet.name = 'fountain-jet';
  for (const m of [basin, rim, col, bowl, jet]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  g.add(basin, rim, pool, col, bowl, bowlWater, jet);
  return g;
}

export function buildStatue(): THREE.Group {
  const g = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: 0x9a968c, roughness: 0.95 });
  const bone = new THREE.MeshStandardMaterial({ color: 0xf1e7cf, roughness: 0.7 });
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.0, 3.6), stone);
  plinth.position.y = 0.5;
  const step = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.3, 4.2), stone);
  step.position.y = 0.15;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 3.0, 12), bone);
  shaft.rotation.z = Math.PI / 2;
  shaft.rotation.y = Math.PI / 4;
  shaft.position.y = 2.3;
  const knobs: THREE.Mesh[] = [];
  for (const s of [-1, 1]) for (const o of [-0.38, 0.38]) {
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 10), bone);
    k.position.set(s * 1.5 * Math.cos(Math.PI / 4) - o * Math.sin(Math.PI / 4), 2.3, -s * 1.5 * Math.sin(Math.PI / 4) * -1 + o * Math.cos(Math.PI / 4));
    knobs.push(k);
  }
  for (const m of [plinth, step, shaft, ...knobs]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  g.add(step, plinth, shaft, ...knobs);
  return g;
}

export function buildStall(variant: number): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6240, roughness: 0.9 });
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.0, 1.8), wood);
  counter.position.y = 0.5;
  const canopyMat = new THREE.MeshStandardMaterial({ map: awningTextures[variant % awningTextures.length], roughness: 0.95, side: THREE.DoubleSide });
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.08, 2.8), canopyMat);
  canopy.position.set(0, 2.6, -0.2);
  canopy.rotation.x = 0.12;
  for (const [x, z] of [[-1.85, -1.2], [1.85, -1.2], [-1.85, 1.0], [1.85, 1.0]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), wood);
    p.position.set(x, 1.3, z);
    p.castShadow = true;
    g.add(p);
  }
  const goodsColors = [0xe0553a, 0xf0c53a, 0x5aa14a, 0xd98a3a, 0x9a5fc4];
  for (let i = 0; i < 6; i++) {
    const item = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.22 + (i % 3) * 0.08, 0.4),
      new THREE.MeshStandardMaterial({ color: goodsColors[(i + variant) % goodsColors.length], roughness: 0.8 }),
    );
    item.position.set(-1.4 + i * 0.56, 1.14, 0.1);
    g.add(item);
  }
  for (const m of [counter, canopy]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  g.add(counter, canopy);
  return g;
}

export function buildHurdle(): THREE.Group {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 });
  const red = new THREE.MeshStandardMaterial({ color: 0xd64545, roughness: 0.6 });
  for (const x of [-0.85, 0.85]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8), white);
    post.position.set(x, 0.3, 0);
    g.add(post);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 8), red);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 0.48;
  g.add(bar);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

export function buildTunnel(): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(1.0, 1.0, 5, 16, 1, true, 0, Math.PI);
  geo.rotateZ(Math.PI / 2);
  geo.rotateY(Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x2f7fd6, roughness: 0.6, side: THREE.DoubleSide }));
  m.castShadow = true;
  return m;
}

export { gravelTexture };

/** Sai Gon pavement food, built facing +z (toward the street): 0 cafe, 1 banh mi cart, 2 hu tieu cart. */
export function streetStallGeometry(variant: number): THREE.BufferGeometry {
  const stool = (x: number, z: number, c: string) => [part(cyl(0.17, 0.2, 0.05, 8), c, [x, 0.3, z]), part(cyl(0.14, 0.17, 0.28, 8), c, [x, 0.14, z])];
  const parasol = (c: string, c2: string, x = 0, z = 0.3) => [
    part(cyl(0.03, 0.03, 2.2, 5), '#3a3a3a', [x, 1.1, z]),
    part(cyl(0.05, 1.45, 0.4, 10), c, [x, 2.25, z]),
    part(cyl(0.02, 0.06, 0.16, 5), c2, [x, 2.55, z]),
  ];
  const wheels = [-0.55, 0.55].map((x) => part(cyl(0.2, 0.2, 0.06, 10), '#222222', [x, 0.2, -0.05], [0, 0, Math.PI / 2]));
  const parts: THREE.BufferGeometry[] = [];
  if (variant === 0) {
    // street cafe: low table, little plastic stools, a coffee-drip counter and a parasol
    parts.push(
      part(box(1.3, 0.9, 0.7), '#6b4a2f', [0, 0.45, -0.5]),
      part(box(1.4, 0.06, 0.8), '#c9b48a', [0, 0.93, -0.5]),
      part(cyl(0.12, 0.1, 0.22, 8), '#c8c8c8', [-0.3, 1.07, -0.5]),
      part(cyl(0.12, 0.1, 0.22, 8), '#c8c8c8', [0.1, 1.07, -0.5]),
      part(box(0.5, 0.05, 0.5), '#e9e4d6', [0.9, 0.42, 0.55]),
      part(cyl(0.04, 0.05, 0.4, 6), '#555555', [0.9, 0.2, 0.55]),
      part(box(0.5, 0.05, 0.5), '#e9e4d6', [-0.9, 0.42, 0.55]),
      part(cyl(0.04, 0.05, 0.4, 6), '#555555', [-0.9, 0.2, 0.55]),
      ...stool(0.9, 1.0, '#2f6fd0'), ...stool(0.6, 0.55, '#d6402f'), ...stool(-0.9, 1.0, '#d6402f'), ...stool(-0.6, 0.55, '#2f6fd0'),
      ...parasol('#c9402f', '#f0d24a', 0, 0.2),
    );
  } else if (variant === 1) {
    // banh mi cart: glass case of baguettes, red sign, yellow parasol
    parts.push(
      part(box(1.5, 0.8, 0.8), '#d7d2c4', [0, 0.6, 0]),
      part(box(1.5, 0.6, 0.8), '#bfe3ee', [0, 1.3, 0]),
      part(box(1.55, 0.05, 0.85), '#8a6a45', [0, 1.62, 0]),
      ...[-0.5, -0.17, 0.17, 0.5].map((x) => part(box(0.22, 0.12, 0.5), '#d9a441', [x, 1.1, 0])),
      part(box(1.3, 0.3, 0.05), '#c8321f', [0, 1.85, 0.4]),
      ...wheels,
      ...stool(-0.5, 0.9, '#2f6fd0'), ...stool(0.5, 0.9, '#d6402f'),
      ...parasol('#f0c53a', '#c8321f', 0, 0.1),
    );
  } else {
    // hu tieu cart: blue cart, big steaming pot, green parasol, stools
    parts.push(
      part(box(1.6, 0.8, 0.8), '#3f78c4', [0, 0.6, 0]),
      part(box(1.65, 0.05, 0.85), '#9aa3ab', [0, 1.02, 0]),
      part(cyl(0.3, 0.3, 0.4, 12), '#b8bec4', [-0.4, 1.25, 0]),
      part(cyl(0.22, 0.22, 0.12, 10), '#e8dfc8', [-0.4, 1.5, 0]),
      part(box(0.5, 0.18, 0.45), '#e6e0d4', [0.4, 1.12, 0]),
      part(box(0.4, 0.4, 0.4), '#d8d8d8', [0.55, 0.2, -0.1]),
      ...wheels,
      ...stool(-0.8, 0.8, '#d6402f'), ...stool(0, 0.95, '#2f6fd0'), ...stool(0.8, 0.8, '#d6402f'), ...stool(-0.4, 1.4, '#2f6fd0'),
      ...parasol('#3a9a58', '#e8e8e8', 0, 0.2),
    );
  }
  return merge(parts);
}
