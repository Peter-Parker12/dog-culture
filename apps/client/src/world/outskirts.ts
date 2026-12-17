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

/** Ground, streets, parks and water of real Ho Chi Minh City (OpenStreetMap). */
export function buildCityGround(ctx: OutskirtsCtx): OutskirtsHandle {
  const { world, flatMat } = ctx;

  // paved ground under everything
  const w = MAP_BOUNDS.maxX - MAP_BOUNDS.minX + 80;
  const d = MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ + 80;
  {
    const t = ctx.repeated(concreteTexture, w / 4, d / 4);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, roughness: 1, color: 0xc4bcaa }));
    m.rotation.x = -Math.PI / 2;
    m.position.set((MAP_BOUNDS.minX + MAP_BOUNDS.maxX) / 2, -0.03, (MAP_BOUNDS.minZ + MAP_BOUNDS.maxZ) / 2);
    m.receiveShadow = true;
    world.add(m);
  }

  // pavements: a light paved strip along both sides of every street (the asphalt is drawn on top of it)
  {
    const side = flatMat(concreteTexture, 1, 0xe6e1d6);
    const g = ribbons(ROADS.filter((r) => !r.bridge && r.cls !== 'pedestrian'), () => 0.006, 2.4, 3);
    if (g) {
      const mesh = new THREE.Mesh(g, side);
      mesh.receiveShadow = true;
      world.add(mesh);
    }
  }

  // streets: merged ribbons per class; bigger roads sit a hair higher so crossings do not z-fight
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
    const g = ribbons(list, (i) => c.y + (i % 5) * 0.0006, 0, c.tile ?? 0);
    if (!g) continue;
    const mesh = new THREE.Mesh(g, c.mat);
    mesh.receiveShadow = true;
    world.add(mesh);
  }

  // parks
  {
    const grass = flatMat(grassTexture, 1, 0xdfeec8);
    grass.side = THREE.DoubleSide;
    const geos: THREE.BufferGeometry[] = [];
    for (const p of PARKS) {
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i + 1 < p.p.length; i += 2) pts.push(new THREE.Vector2(p.p[i], -p.p[i + 1]));
      if (pts.length < 3) continue;
      try {
        const g = new THREE.ShapeGeometry(new THREE.Shape(pts));
        const uv = g.getAttribute('uv') as THREE.BufferAttribute;
        const pos = g.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 7, pos.getY(i) / 7);
        g.rotateX(-Math.PI / 2);
        g.translate(0, 0.008, 0);
        geos.push(g);
      } catch {
        /* degenerate polygon: skip */
      }
    }
    if (geos.length) {
      const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, grass);
      mesh.receiveShadow = true;
      world.add(mesh);
    }
  }

  // water (the Saigon River and the canals); bridges are gaps in it, so the roads show through
  const waterMats: THREE.MeshStandardMaterial[] = [];
  {
    const t = ctx.repeated(waterTexture, 1, 1);
    const m = new THREE.MeshStandardMaterial({ map: t, color: 0xc9b184, transparent: true, opacity: 0.9, roughness: 0.12, metalness: 0.15 });
    waterMats.push(m);
    const geos = WATER_RECTS.map((r) => {
      const g = new THREE.PlaneGeometry(r.maxX - r.minX, r.maxZ - r.minZ);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const cx = (r.minX + r.maxX) / 2;
      const cz = (r.minZ + r.maxZ) / 2;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + cx) / 8, (-pos.getY(i) + cz) / 8);
      g.rotateX(-Math.PI / 2);
      g.translate(cx, 0.01, cz);
      return g;
    });
    if (geos.length) {
      const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, m);
      mesh.receiveShadow = true;
      world.add(mesh);
    }
  }

  // buildings: merged facade meshes
  buildBlocks(world, HUB_LAYOUT.buildings);

  // trees (chunked so they cull and shadow-cull)
  for (const v of [0, 1, 2]) {
    chunked(world, treeGeometry(v), vertexColorMaterial, HUB_LAYOUT.trees.filter((t) => t.variant === v).map((t) => ({ x: t.x, z: t.z, s: 0.85 + ((t.x * 7.3 + t.z * 3.1) % 1 + 1) % 1 * 0.45, rot: t.rot })));
  }
  void gravelTexture;

  return {
    update(_dt, time) {
      for (const m of waterMats) if (m.map) m.map.offset.set(time * 0.012, time * 0.02);
    },
  };
}
