import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HUB_LAYOUT, MAP_BOUNDS, PARKS, ROADS, WATER_RECTS, type BuildingDef, type Road } from '@dog/shared';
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
export function buildBlocks(parent: THREE.Object3D, list: BuildingDef[]) {
  const sides = new Map<string, THREE.BufferGeometry[]>();
  const tops = new Map<string, THREE.BufferGeometry[]>();
  const mats = new Map<string, THREE.Material>();
  const CELL = 320; // chunks, so that the renderer can cull and shadow-cull them
  for (const b of list) {
    const w = b.hw * 2;
    const d = b.hd * 2;
    const g = new THREE.BoxGeometry(w, b.height, d);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let f = 0; f < 6; f++) {
      const fw = f < 2 ? d : f >= 4 ? w : 1;
      for (let i = 0; i < 4; i++) {
        const v = f * 4 + i;
        uv.setXY(v, uv.getX(v) * (fw / 6), uv.getY(v) * Math.max(1, b.floors / 2));
      }
    }
    g.rotateY(b.rot);
    g.translate(b.cx, b.height / 2, b.cz);
    const idx = Array.from(g.getIndex()!.array as ArrayLike<number>);
    const faceIdx = (f: number) => idx.slice(f * 6, f * 6 + 6);
    const side = g.clone();
    side.setIndex([...faceIdx(0), ...faceIdx(1), ...faceIdx(4), ...faceIdx(5)]);
    const top = g.clone();
    top.setIndex(faceIdx(2));
    g.dispose();
    const cell = `${Math.floor(b.cx / CELL)},${Math.floor(b.cz / CELL)}`;
    const mk = `${b.style}|${b.tint}`;
    const key = `${mk}|${cell}`;
    if (!mats.has(mk)) mats.set(mk, facadeMaterial(b.style, b.tint, 6, 2));
    (sides.get(key) ?? sides.set(key, []).get(key)!).push(side);
    (tops.get(cell) ?? tops.set(cell, []).get(cell)!).push(top);
  }
  for (const [key, geos] of sides) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, mats.get(key.slice(0, key.lastIndexOf('|')))!);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
  for (const list of tops.values()) {
    const roof = new THREE.Mesh(mergeGeometries(list, false)!, roofMaterial);
    roof.castShadow = true;
    roof.receiveShadow = true;
    parent.add(roof);
  }
}

export interface OutskirtsHandle {
  update(dt: number, time: number): void;
}

/** Roads of one class as one merged ribbon mesh: u across the carriageway, v along it (one texture tile per 16 m). */
function ribbons(roads: Road[], yOf: (i: number) => number, grow = 0, tile = 0): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  roads.forEach((r, ri) => {
    const pts: { x: number; z: number; d: number }[] = [];
    let d = 0;
    for (let i = 0; i + 1 < r.p.length; i += 2) {
      if (i > 0) d += Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]);
      pts.push({ x: r.p[i], z: r.p[i + 1], d });
    }
    if (pts.length < 2) return;
    const y = yOf(ri);
    const hw = r.w / 2 + grow;
    const base = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      // Mitre-free normal: average of the neighbouring segment directions.
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const nx = -dz * hw;
      const nz = dx * hw;
      pos.push(pts[i].x + nx, y, pts[i].z + nz, pts[i].x - nx, y, pts[i].z - nz);
      if (tile) uv.push(0, pts[i].d / tile, (hw * 2) / tile, pts[i].d / tile);
      else uv.push(0, pts[i].d / 16, 1, pts[i].d / 16);
    }
    for (let i = 0; i + 1 < pts.length; i++) {
      const k = base + i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); // counter-clockwise seen from above
    }
  });
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Streets, pavements, buildings and trees; the ground, river, parks and landmarks come from the model. */
export function buildCityGround(ctx: OutskirtsCtx): OutskirtsHandle {
  const { world } = ctx;
  const flatMat = ctx.flatMat;

  // pavements: a light paved strip along both sides of every street (the asphalt is drawn on top of it)
  {
    const g = ribbons(ROADS.filter((r) => !r.bridge && r.cls !== 'pedestrian'), () => 0.006, 2.4, 3);
    if (g) {
      const mesh = new THREE.Mesh(g, flatMat(concreteTexture, 1, 0xe6e1d6));
      mesh.receiveShadow = true;
      world.add(mesh);
    }
  }

  // streets (OpenStreetMap, fitted onto the model): merged ribbons per class; bigger roads sit a hair higher so
  // crossings do not z-fight, and bridges ride above the model's flattened bridge decks
  const classes: { match: (r: Road) => boolean; mat: THREE.Material; y: number; tile?: number }[] = [
    { match: (r) => r.cls === 'pedestrian' || r.cls === 'living_street', mat: flatMat(cobbleTexture, 5, 0xe8dcc0), y: 0.04, tile: 4 },
    { match: (r) => r.cls === 'residential' || r.cls === 'tertiary_link', mat: flatMat(plainAsphalt, 2), y: 0.016 },
    { match: (r) => r.cls === 'tertiary', mat: flatMat(roadTexture('street', false), 2), y: 0.02 },
    { match: (r) => r.cls === 'secondary' || r.cls === 'secondary_link', mat: flatMat(roadTexture('street', false), 3), y: 0.024 },
    { match: (r) => r.cls === 'primary' || r.cls === 'primary_link', mat: flatMat(roadTexture('avenue', false), 4), y: 0.028 },
    { match: (r) => r.cls === 'trunk' || r.cls === 'trunk_link', mat: flatMat(roadTexture('avenue', false), 5), y: 0.032 },
  ];
  for (const c of classes) {
    const list = ROADS.filter(c.match);
    const g = ribbons(list, (i) => c.y + (list[i].bridge ? 0.09 : 0) + (i % 5) * 0.0006, 0, c.tile ?? 0);
    if (!g) continue;
    const mesh = new THREE.Mesh(g, c.mat);
    mesh.receiveShadow = true;
    world.add(mesh);
  }

  // buildings: the model's buildings, turned to run along the streets (merged facade meshes)
  buildBlocks(world, HUB_LAYOUT.buildings);

  // trees (chunked so they cull and shadow-cull)
  for (const v of [0, 1, 2]) {
    chunked(world, treeGeometry(v), vertexColorMaterial, HUB_LAYOUT.trees.filter((t) => t.variant === v).map((t) => ({ x: t.x, z: t.z, s: 0.85 + ((t.x * 7.3 + t.z * 3.1) % 1 + 1) % 1 * 0.45, rot: t.rot })));
  }
  void gravelTexture;

  return { update() {} };
}
