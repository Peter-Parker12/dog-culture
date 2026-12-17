import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD_LINES, OUT_ROAD_W, WORLD_HALF, WORLD_LAYOUT, type BuildingDef, type Rect } from '@dog/shared';
import { concreteTexture, cobbleTexture, facadeMaterial, grassTexture, gravelTexture, plainAsphalt, roadTexture, roofMaterial } from './textures';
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

/** Every outskirt building as a few merged meshes. UVs are scaled so a facade tile stays ~6 m x 6.4 m. */
function buildBlocks(parent: THREE.Object3D, list: BuildingDef[]) {
  const sides = new Map<string, THREE.BufferGeometry[]>();
  const tops: THREE.BufferGeometry[] = [];
  const mats = new Map<string, THREE.Material>();
  for (const b of list) {
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    const g = new THREE.BoxGeometry(w, b.height, d);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let f = 0; f < 6; f++) {
      const fw = f < 2 ? d : f >= 4 ? w : 1;
      for (let i = 0; i < 4; i++) {
        const v = f * 4 + i;
        uv.setXY(v, uv.getX(v) * (fw / 6), uv.getY(v) * Math.max(1, b.floors / 2));
      }
    }
    g.translate((b.minX + b.maxX) / 2, b.height / 2, (b.minZ + b.maxZ) / 2);
    const idx = Array.from(g.getIndex()!.array as ArrayLike<number>);
    const faceIdx = (f: number) => idx.slice(f * 6, f * 6 + 6);
    const side = g.clone();
    side.setIndex([...faceIdx(0), ...faceIdx(1), ...faceIdx(4), ...faceIdx(5)]);
    const top = g.clone();
    top.setIndex(faceIdx(2));
    g.dispose();
    const key = `${b.style}|${b.tint}`;
    if (!mats.has(key)) mats.set(key, facadeMaterial(b.style, b.tint, 6, 2));
    (sides.get(key) ?? sides.set(key, []).get(key)!).push(side);
    tops.push(top);
  }
  for (const [key, geos] of sides) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, mats.get(key)!);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
  if (tops.length) {
    const roof = new THREE.Mesh(mergeGeometries(tops, false)!, roofMaterial);
    roof.castShadow = true;
    roof.receiveShadow = true;
    parent.add(roof);
  }
}

export interface OutskirtsHandle {
  update(dt: number, time: number): void;
}

export function buildOutskirts(ctx: OutskirtsCtx): OutskirtsHandle {
  const { world, scene, flat, flatMat, repeated } = ctx;
  const L = WORLD_LAYOUT;
  const mid = (r: Rect) => [(r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2] as const;
  const wh = (r: Rect) => [r.maxX - r.minX, r.maxZ - r.minZ] as const;

  // ---- block floors: pavement in built-up cells, lawn in parks and gardens, tarmac at the port
  const plazaMat = flatMat(cobbleTexture, 1, 0xcfc8b8);
  for (const c of L.cells) {
    const [cx, cz] = mid(c.rect);
    const [w, d] = wh(c.rect);
    if (c.kind === 'park' || c.kind === 'villa') flat(world, w, d, cx, cz, 0.009, flatMat(repeated(grassTexture, w / 7, d / 7), 1, c.kind === 'villa' ? 0xdfeec8 : 0xffffff));
    else if (c.kind === 'port') flat(world, w, d, cx, cz, 0.009, flatMat(repeated(plainAsphalt, w / 8, d / 8), 1, 0xb0b0a8));
    else if (c.kind === 'plaza') flat(world, w, d, cx, cz, 0.009, new THREE.MeshStandardMaterial({ map: repeated(cobbleTexture, w / 8, d / 8), roughness: 0.95 }));
    else flat(world, w, d, cx, cz, 0.009, flatMat(repeated(concreteTexture, w / 4, d / 4), 1));
  }
  void plazaMat;

  // ---- roads
  for (const r of L.roads) {
    const [cx, cz] = mid(r.rect);
    const [w, d] = wh(r.rect);
    const horizontal = w > d;
    flat(world, w, d, cx, cz, 0.012, flatMat(repeated(roadTexture('street', horizontal), horizontal ? w / 16 : 1, horizontal ? 1 : d / 16), 2));
  }
  // junctions of the outer road grid (the city draws its own)
  const crossAsphalt = flatMat(repeated(plainAsphalt, 2, 2), 3);
  const CITY_LINES = [-75, 0, 75];
  for (const x of ROAD_LINES) for (const z of ROAD_LINES) {
    if (CITY_LINES.includes(x) && CITY_LINES.includes(z)) continue;
    flat(world, OUT_ROAD_W, OUT_ROAD_W, x, z, 0.016, crossAsphalt);
  }

  // ---- water
  const waterMats: THREE.MeshStandardMaterial[] = [];
  const mkWater = (rx: number, ry: number, color = 0xaadcf0) => {
    const t = repeated(waterTexture, rx, ry);
    const m = new THREE.MeshStandardMaterial({ map: t, color, transparent: true, opacity: 0.88, roughness: 0.12, metalness: 0.15, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    waterMats.push(m);
    return m;
  };
  const bankMat = flatMat(repeated(gravelTexture, 8, 8), 4, 0x9aa58a);
  for (const w of L.water) {
    for (const r of w.rects) {
      const [cx, cz] = mid(r);
      const [ww, dd] = wh(r);
      flat(world, ww + 3, dd + 3, cx, cz, 0.02, bankMat);
      flat(world, ww, dd, cx, cz, 0.026, mkWater(ww / 8, dd / 8, w.kind === 'river' || w.kind === 'brook' ? 0xc9b184 : 0xaadcf0)); // the Saigon River runs muddy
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

  // ---- bridges (concrete and asphalt, with railings)
  const railMat = new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.9 });
  for (const b of L.bridges) {
    const [cx, cz] = mid(b.rect);
    const [w, d] = wh(b.rect);
    const alongX = b.axis === 'x';
    const asphalt = flatMat(repeated(roadTexture('street', alongX), alongX ? w / 16 : 1, alongX ? 1 : d / 16), 5);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), [railMat, railMat, asphalt, railMat, railMat, railMat]);
    deck.position.set(cx, 0.0, cz);
    deck.receiveShadow = true;
    world.add(deck);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(alongX ? w : 0.25, 0.9, alongX ? 0.25 : d), railMat);
      rail.position.set(alongX ? cx : cx + side * (w / 2 - 0.12), 0.5, alongX ? cz + side * (d / 2 - 0.12) : cz);
      rail.castShadow = true;
      world.add(rail);
    }
  }

  // ---- merged buildings: one mesh per facade material, plus one roof mesh
  buildBlocks(world, L.buildings);

  // ---- trees (chunked so they cull and shadow-cull)
  for (const v of [0, 1, 2]) {
    chunked(world, treeGeometry(v), vertexColorMaterial, L.trees.filter((t) => t.variant === v).map((t) => ({ x: t.x, z: t.z, s: t.s })));
  }
  chunked(world, treeGeometry(0), vertexColorMaterial, L.borderTrees.map((t) => ({ x: t.x, z: t.z, s: t.s * 1.3 })), 150, false);
  void WORLD_HALF;
  void gravelTexture;

  return {
    update(_dt, time) {
      for (const m of waterMats) if (m.map) m.map.offset.set(time * 0.012, time * 0.02);
    },
  };
}
