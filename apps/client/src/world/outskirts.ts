import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FOREST_RECT, SUBURB_RECT, WORLD_HALF, WORLD_LAYOUT, type Rect, type TreePoint } from '@dog/shared';
import { grassTexture, gravelTexture, plainAsphalt, roadTexture } from './textures';
import { treeGeometry, vertexColorMaterial } from './props';

/** Helpers owned by hub.ts, passed in to avoid an import cycle. */
export interface OutskirtsCtx {
  world: THREE.Group;
  scene: THREE.Scene;
  flat: (parent: THREE.Object3D, w: number, d: number, x: number, z: number, y: number, mat: THREE.Material, rotY?: number) => THREE.Mesh;
  flatMat: (map: THREE.Texture, order: number, color?: number) => THREE.MeshStandardMaterial;
  repeated: (base: THREE.Texture, rx: number, ry: number) => THREE.Texture;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const waterTexture = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#2f7fa8';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) {
    g.strokeStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.14})`;
    g.lineWidth = 1 + Math.random() * 1.5;
    const x = Math.random() * w;
    const y = Math.random() * h;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 14, y - 5, x + 30, y);
    g.stroke();
  }
});
const dirtTexture = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#9a7b55';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = Math.random() < 0.5 ? `rgba(255,255,255,${Math.random() * 0.12})` : `rgba(0,0,0,${Math.random() * 0.16})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
});
const plankTexture = canvasTex(64, 64, (g, w, h) => {
  g.fillStyle = '#8b6a43';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(0,0,0,.45)';
  for (let x = 0; x <= w; x += 16) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h);
    g.stroke();
  }
});
const forestFloor = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#4c6b3a';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = Math.random() < 0.5 ? `rgba(120,90,40,${Math.random() * 0.25})` : `rgba(20,50,20,${Math.random() * 0.3})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
});
const CROPS = [
  { base: '#d6b84f', row: '#b8962c' }, // wheat
  { base: '#6fa83a', row: '#4c8a22' }, // corn
  { base: '#7a5c3c', row: '#5d4329' }, // plowed
  { base: '#8bbf5b', row: '#78ad49' }, // pasture
].map((c, i) =>
  canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = c.base;
    g.fillRect(0, 0, w, h);
    g.fillStyle = c.row;
    const step = i === 3 ? 0 : 12;
    if (step) for (let x = 0; x < w; x += step) g.fillRect(x, 0, 5, h);
    for (let k = 0; k < 800; k++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.08)';
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  }),
);

/** Group instances into ~chunk-sized meshes so the renderer can cull and shadow-cull them. */
function chunked(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, items: { x: number; z: number; s: number; rot?: number; y?: number; sy?: number }[], cell = 110, cast = true) {
  const groups = new Map<string, typeof items>();
  for (const it of items) {
    const k = `${Math.floor(it.x / cell)},${Math.floor(it.z / cell)}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(it);
  }
  const o = new THREE.Object3D();
  for (const list of groups.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      o.position.set(it.x, it.y ?? 0, it.z);
      o.rotation.set(0, it.rot ?? (it.x * 12.9898 + it.z * 78.233) % 6.28, 0);
      o.scale.set(it.s, it.sy ?? it.s, it.s);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
}

function pineGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const colored = (g: THREE.BufferGeometry, hex: string) => {
    const c = new THREE.Color(hex);
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat()), 3));
    return g.index ? g.toNonIndexed() : g;
  };
  const trunk = new THREE.CylinderGeometry(0.22, 0.32, 2.2, 7);
  trunk.translate(0, 1.1, 0);
  parts.push(colored(trunk, '#5a3d24'));
  [[3.2, 2.6, 2.2], [2.5, 2.4, 4.0], [1.8, 2.2, 5.6], [1.1, 1.8, 7.0]].forEach(([r, h, y], i) => {
    const cone = new THREE.ConeGeometry(r, h, 8);
    cone.translate(0, y, 0);
    parts.push(colored(cone, ['#2d5a34', '#336a3b', '#2a5330', '#3a7442'][i]));
  });
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

export interface OutskirtsHandle {
  update(dt: number, time: number): void;
}

export function buildOutskirts(ctx: OutskirtsCtx): OutskirtsHandle {
  const { world, scene, flat, flatMat, repeated } = ctx;
  const L = WORLD_LAYOUT;
  const mid = (r: Rect) => [(r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2] as const;
  const wh = (r: Rect) => [r.maxX - r.minX, r.maxZ - r.minZ] as const;

  // ---- ground zones
  {
    const [fx, fz] = mid(FOREST_RECT);
    const [fw, fd] = wh(FOREST_RECT);
    flat(world, fw, fd, fx, fz, 0.008, flatMat(repeated(forestFloor, fw / 14, fd / 14), 1));
    const [sx, sz] = mid(SUBURB_RECT);
    const [sw, sd] = wh(SUBURB_RECT);
    flat(world, sw, sd, sx, sz, 0.009, flatMat(repeated(grassTexture, sw / 7, sd / 7), 1, 0xe2f2c8));
  }

  // ---- fields
  for (const f of L.fields) {
    const [cx, cz] = mid(f.rect);
    const [w, d] = wh(f.rect);
    flat(world, w, d, cx, cz, 0.018, flatMat(repeated(CROPS[f.crop], w / 10, d / 10), 2));
  }

  // ---- roads
  const crossAsphalt = flatMat(repeated(plainAsphalt, 2, 2), 3);
  for (const r of L.roads) {
    const [cx, cz] = mid(r.rect);
    const [w, d] = wh(r.rect);
    if (r.kind === 'dirt') {
      flat(world, w, d, cx, cz, 0.014, flatMat(repeated(dirtTexture, w / 4, d / 4), 3));
    } else {
      const horizontal = w > d;
      flat(world, w, d, cx, cz, 0.012, flatMat(repeated(roadTexture('street', horizontal), horizontal ? w / 16 : 1, horizontal ? 1 : d / 16), 2));
    }
  }
  // asphalt crossings where suburb cross streets meet avenues
  for (const a of L.roads.filter((r) => r.kind === 'asphalt' && r.rect.maxZ - r.rect.minZ > 100)) {
    for (const c of L.roads.filter((r) => r.kind === 'asphalt' && r.rect.maxX - r.rect.minX > 100)) {
      const x0 = a.rect.minX;
      const x1 = a.rect.maxX;
      flat(world, x1 - x0, c.rect.maxZ - c.rect.minZ, (x0 + x1) / 2, (c.rect.minZ + c.rect.maxZ) / 2, 0.016, crossAsphalt);
    }
  }

  // ---- water
  const waterMats: THREE.MeshStandardMaterial[] = [];
  const mkWater = (rx: number, ry: number) => {
    const t = repeated(waterTexture, rx, ry);
    const m = new THREE.MeshStandardMaterial({ map: t, color: 0xaadcf0, transparent: true, opacity: 0.88, roughness: 0.12, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    waterMats.push(m);
    return m;
  };
  const bankMat = flatMat(repeated(gravelTexture, 8, 8), 4, 0x9aa58a);
  for (const w of L.water) {
    for (const r of w.rects) {
      const [cx, cz] = mid(r);
      const [ww, dd] = wh(r);
      flat(world, ww + 3, dd + 3, cx, cz, 0.02, bankMat);
      flat(world, ww, dd, cx, cz, 0.026, mkWater(ww / 8, dd / 8));
    }
    if (w.circle) {
      const bank = new THREE.Mesh(new THREE.CircleGeometry(w.circle.r + 2.2, 48), bankMat);
      bank.rotation.x = -Math.PI / 2;
      bank.position.set(w.circle.x, 0.02, w.circle.z);
      world.add(bank);
      const pool = new THREE.Mesh(new THREE.CircleGeometry(w.circle.r, 48), mkWater(w.circle.r / 5, w.circle.r / 5));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(w.circle.x, 0.026, w.circle.z);
      world.add(pool);
    }
  }

  // ---- bridges
  const deckMat = new THREE.MeshStandardMaterial({ map: plankTexture, roughness: 0.9 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 });
  for (const b of L.bridges) {
    const [cx, cz] = mid(b.rect);
    const [w, d] = wh(b.rect);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), [deckMat, deckMat, new THREE.MeshStandardMaterial({ map: repeated(plankTexture, b.axis === 'x' ? d / 2 : w / 2, 3), roughness: 0.9 }), deckMat, deckMat, deckMat]);
    deck.position.set(cx, 0.0, cz);
    deck.receiveShadow = true;
    world.add(deck);
    // low rails along both long sides (visual only; water on either side already keeps dogs on the deck)
    const alongX = b.axis === 'x';
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(alongX ? w : 0.14, 0.12, alongX ? 0.14 : d), railMat);
      rail.position.set(alongX ? cx : cx + side * (w / 2 - 0.1), 0.85, alongX ? cz + side * (d / 2 - 0.1) : cz);
      rail.castShadow = true;
      world.add(rail);
      const n = Math.floor((alongX ? w : d) / 3) + 1;
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0 : i / (n - 1) - 0.5;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.95, 0.16), railMat);
        post.position.set(alongX ? cx + t * (w - 0.3) : cx + side * (w / 2 - 0.1), 0.45, alongX ? cz + side * (d / 2 - 0.1) : cz + t * (d - 0.3));
        post.castShadow = true;
        world.add(post);
      }
    }
  }

  // ---- trees (chunked so they cull and shadow-cull)
  const pine = pineGeometry();
  const forest: TreePoint[] = L.trees.filter((t) => t.x > FOREST_RECT.minX && t.variant < 2);
  const leafy: TreePoint[] = L.trees.filter((t) => !(t.x > FOREST_RECT.minX && t.variant < 2));
  chunked(world, pine, vertexColorMaterial, forest.map((t) => ({ x: t.x, z: t.z, s: t.s * 1.05 })));
  for (const v of [0, 1, 2]) {
    chunked(world, treeGeometry(v), vertexColorMaterial, leafy.filter((t) => t.variant === v).map((t) => ({ x: t.x, z: t.z, s: t.s })));
  }
  chunked(world, treeGeometry(0), vertexColorMaterial, L.borderTrees.map((t) => ({ x: t.x, z: t.z, s: t.s * 1.3 })), 150, false);

  // ---- rocks
  const rockGeo = new THREE.IcosahedronGeometry(0.9, 0);
  chunked(world, rockGeo, new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 1, flatShading: true }), L.rocks.map((r) => ({ x: r.x, z: r.z, s: r.s, y: 0.35 * r.s, sy: r.s * 0.7 })));

  // ---- farm props
  const silo = L.silos.map((s) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(s.r, s.r, s.h, 16), new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.5, metalness: 0.3 }));
    body.position.y = s.h / 2;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(s.r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9a9fa5, roughness: 0.5, metalness: 0.4 }));
    dome.position.y = s.h;
    body.castShadow = dome.castShadow = true;
    g.add(body, dome);
    g.position.set(s.x, 0, s.z);
    world.add(g);
    return g;
  });
  void silo;
  const baleGeo = new THREE.CylinderGeometry(0.9, 0.9, 1.6, 14);
  baleGeo.rotateZ(Math.PI / 2);
  chunked(world, baleGeo, new THREE.MeshStandardMaterial({ color: 0xd6b95a, roughness: 1 }), L.haybales.map((h) => ({ x: h.x, z: h.z, s: 1, y: 0.9, rot: h.rot })), 200);

  // windmill
  const mill = new THREE.Group();
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 3.2, 16, 12), new THREE.MeshStandardMaterial({ color: 0xe6dcc2, roughness: 0.9 }));
  tower.position.y = 8;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.4, 3, 12), new THREE.MeshStandardMaterial({ color: 0x8a3b2e, roughness: 0.9 }));
  cap.position.y = 17.5;
  tower.castShadow = cap.castShadow = true;
  const blades = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.1, 8.5, 0.12), new THREE.MeshStandardMaterial({ color: 0xf2eee2, roughness: 0.8 }));
    blade.position.y = 4.4;
    const arm = new THREE.Group();
    arm.rotation.z = (i / 4) * Math.PI * 2;
    arm.add(blade);
    blades.add(arm);
  }
  blades.position.set(0, 15.2, 3.0);
  mill.add(tower, cap, blades);
  mill.position.set(L.windmill.x, 0, L.windmill.z);
  world.add(mill);

  // ---- campsite
  const camp = L.campsite;
  const logGeo = new THREE.CylinderGeometry(0.32, 0.32, 2.0, 8);
  logGeo.rotateZ(Math.PI / 2);
  chunked(world, logGeo, new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 1 }), L.logs.map((l) => ({ x: l.x, z: l.z, s: 1, y: 0.35, rot: l.rot })), 400);
  const tentGeo = new THREE.ConeGeometry(2.6, 2.3, 4);
  tentGeo.rotateY(Math.PI / 4);
  tentGeo.translate(0, 1.15, 0);
  L.tents.forEach((t, i) => {
    const m = new THREE.Mesh(tentGeo, new THREE.MeshStandardMaterial({ color: i % 2 ? 0xd6572f : 0x2f7fd6, roughness: 0.9 }));
    m.position.set(t.x, 0, t.z);
    m.rotation.y = t.rot;
    m.castShadow = true;
    world.add(m);
  });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.1, 8), new THREE.MeshBasicMaterial({ color: 0xffa23a }));
  flame.position.set(camp.x, 0.6, camp.z);
  const stones = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.22, 6, 12), new THREE.MeshStandardMaterial({ color: 0x777b7e, roughness: 1 }));
  stones.rotation.x = Math.PI / 2;
  stones.position.set(camp.x, 0.2, camp.z);
  const fireLight = new THREE.PointLight(0xff9a3c, 8, 16, 1.6);
  fireLight.position.set(camp.x, 1.2, camp.z);
  world.add(flame, stones, fireLight);

  // ---- distant mountains (beyond the world edge)
  const mtn: { x: number; z: number; s: number; sy: number }[] = [];
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + (i % 3) * 0.05;
    const r = 760 + (i % 4) * 60;
    mtn.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: 130 + ((i * 53) % 90), sy: 1.4 + ((i * 29) % 10) / 6 });
  }
  const mtnGeo = new THREE.ConeGeometry(1, 1, 7);
  mtnGeo.translate(0, 0.5, 0);
  chunked(scene, mtnGeo, new THREE.MeshBasicMaterial({ color: 0x8fa5b8, fog: false }), mtn.map((m) => ({ x: m.x, z: m.z, s: m.s, sy: m.s * m.sy })), 2000, false);
  void WORLD_HALF;

  return {
    update(_dt, time) {
      for (const m of waterMats) if (m.map) m.map.offset.set(time * 0.012, time * 0.02);
      blades.rotation.z = time * 0.6;
      fireLight.intensity = 7 + Math.sin(time * 13) * 1.4 + Math.sin(time * 7.3) * 0.8;
      flame.scale.y = 1 + Math.sin(time * 11) * 0.2;
    },
  };
}
