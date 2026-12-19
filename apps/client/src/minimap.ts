import { HUB_LAYOUT, PARKS, ROADS, WATER_RECTS, WORLD_LAYOUT, FOUNTAIN, HUB_SAFE_ZONES } from '@dog/shared';
import { settings } from './settings';

const SIZE = 180; // css px
const VIEW_M = 110; // meters across the minimap window
const BASE_PPM = 1.25; // pixels per meter of the pre-rendered map
const el = document.createElement('canvas');
el.id = 'minimap';
el.width = el.height = Math.round(SIZE * Math.min(devicePixelRatio, 2));
document.body.appendChild(el);
const ctx = el.getContext('2d')!;


// City base layer: drawn lazily in 256 m tiles around the player (the map is 6.7 x 5.2 km).
const TILE_M = 256;
const tiles = new Map<number, HTMLCanvasElement>();
const tileKey = (tx: number, tz: number) => (tx + 512) * 1024 + (tz + 512);
const boxHits = (x0: number, z0: number, minX: number, maxX: number, minZ: number, maxZ: number) => maxX > x0 && minX < x0 + TILE_M && maxZ > z0 && minZ < z0 + TILE_M;
function renderTile(tx: number, tz: number): HTMLCanvasElement {
  const x0 = tx * TILE_M;
  const z0 = tz * TILE_M;
  const c = document.createElement('canvas');
  c.width = c.height = Math.ceil(TILE_M * BASE_PPM);
  const b = c.getContext('2d')!;
  b.scale(BASE_PPM, BASE_PPM);
  b.translate(-x0, -z0);
  b.fillStyle = '#b9b3a4';
  b.fillRect(x0, z0, TILE_M, TILE_M);
  b.fillStyle = '#6bb05a';
  for (const p of PARKS) {
    b.beginPath();
    for (let i = 0; i + 1 < p.p.length; i += 2) (i === 0 ? b.moveTo(p.p[i], p.p[i + 1]) : b.lineTo(p.p[i], p.p[i + 1]));
    b.closePath();
    b.fill();
  }
  b.fillStyle = '#7b6d62';
  for (const h of HUB_LAYOUT.buildings) {
    if (!boxHits(x0, z0, h.minX, h.maxX, h.minZ, h.maxZ)) continue;
    b.save();
    b.translate(h.cx, h.cz);
    b.rotate(-h.rot); // canvas y points the same way as world z, so a yaw of r turns local x toward (cos r, -sin r)
    b.fillRect(-h.hw, -h.hd, h.hw * 2, h.hd * 2);
    b.restore();
  }
  b.lineCap = 'round';
  b.lineJoin = 'round';
  for (const r of ROADS) {
    b.lineWidth = r.cls === 'pedestrian' ? r.w * 0.6 : r.w;
    b.strokeStyle = r.cls === 'pedestrian' ? '#d9d2c0' : '#4a4f55';
    b.beginPath();
    for (let i = 0; i + 1 < r.p.length; i += 2) (i === 0 ? b.moveTo(r.p[i], r.p[i + 1]) : b.lineTo(r.p[i], r.p[i + 1]));
    b.stroke();
  }
  b.fillStyle = '#7fa8c4';
  for (const r of WATER_RECTS) if (boxHits(x0, z0, r.minX, r.maxX, r.minZ, r.maxZ)) b.fillRect(r.minX, r.minZ, r.maxX - r.minX, r.maxZ - r.minZ);
  b.fillStyle = '#e8b04a';
  for (const l of [...HUB_LAYOUT.landmarks, ...WORLD_LAYOUT.districtLandmarks]) {
    if (l.hx <= 0) continue;
    b.save();
    b.translate(l.x, l.z);
    b.rotate(-l.rot);
    b.fillRect(-l.hx, -l.hz, l.hx * 2, l.hz * 2);
    b.restore();
  }
  b.fillStyle = '#2f6b45';
  for (const t of HUB_LAYOUT.trashCans) if (boxHits(x0, z0, t.x - 2, t.x + 2, t.z - 2, t.z + 2)) b.fillRect(t.x - 1.1, t.z - 1.1, 2.2, 2.2);
  if (boxHits(x0, z0, FOUNTAIN.x - 5, FOUNTAIN.x + 5, FOUNTAIN.z - 5, FOUNTAIN.z + 5)) {
    b.fillStyle = '#6ab0e0';
    b.beginPath();
    b.arc(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.r, 0, Math.PI * 2);
    b.fill();
  }
  for (const z of HUB_SAFE_ZONES) {
    b.strokeStyle = '#3fcf6a';
    b.lineWidth = 0.8;
    b.beginPath();
    b.arc(z.x, z.z, z.r, 0, Math.PI * 2);
    b.stroke();
  }
  return c;
}
function tileAt(tx: number, tz: number) {
  const k = tileKey(tx, tz);
  let t = tiles.get(k);
  if (!t) {
    t = renderTile(tx, tz);
    tiles.set(k, t);
    if (tiles.size > 40) tiles.delete(tiles.keys().next().value!);
  }
  return t;
}

export interface MapDot {
  x: number;
  z: number;
  color: string;
  /** Mission target: draw a pulsing ring. */
  target?: boolean;
}

export interface MapPoint {
  x: number;
  z: number;
  done: boolean;
}

/** Draws the minimap. `heading` is the dog's facing yaw (0 faces +z). */
export function drawMinimap(px: number, pz: number, heading: number, dots: MapDot[], points: MapPoint[], time: number) {
  el.style.display = settings.minimap ? 'block' : 'none';
  if (!settings.minimap) return;
  const w = el.width;
  const ppm = w / VIEW_M; // canvas px per meter
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, w);
  ctx.save();
  ctx.translate(w / 2, w / 2);
  const rotate = settings.minimapRotate;
  if (rotate) ctx.rotate(heading - Math.PI);
  ctx.scale(ppm, ppm);
  ctx.translate(-px, -pz);
  ctx.imageSmoothingEnabled = true;
  const R = VIEW_M * 0.75;
  for (let tz = Math.floor((pz - R) / TILE_M); tz <= Math.floor((pz + R) / TILE_M); tz++) {
    for (let tx = Math.floor((px - R) / TILE_M); tx <= Math.floor((px + R) / TILE_M); tx++) ctx.drawImage(tileAt(tx, tz), tx * TILE_M, tz * TILE_M, TILE_M, TILE_M);
  }
  const pulse = 0.5 + 0.5 * Math.sin(time * 5);
  for (const p of points) {
    if (p.done) {
      dot(p.x, p.z, 1.3, '#8a8f95', true);
    } else {
      ctx.strokeStyle = '#ffd24a';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.arc(p.x, p.z, 2.6 + pulse * 1.8, 0, Math.PI * 2);
      ctx.stroke();
      dot(p.x, p.z, 2, '#ff3b30', true);
    }
  }
  for (const d of dots) {
    if (d.target) {
      ctx.strokeStyle = '#ffd24a';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.arc(d.x, d.z, 2.4 + pulse * 1.6, 0, Math.PI * 2);
      ctx.stroke();
    }
    dot(d.x, d.z, d.target ? 2 : 1.7, d.color, !!d.target);
  }
  ctx.restore();

  // Player arrow, always at the center.
  ctx.save();
  ctx.translate(w / 2, w / 2);
  ctx.rotate(rotate ? 0 : Math.PI - heading);
  const s = w / 28;
  ctx.fillStyle = '#ff4d3d';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = Math.max(1.5, s / 5);
  ctx.beginPath();
  ctx.moveTo(0, -s * 1.4);
  ctx.lineTo(s, s);
  ctx.lineTo(0, s * 0.4);
  ctx.lineTo(-s, s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Off-map objective: arrow on the rim pointing at the nearest unmarked mission hydrant.
  let near: { x: number; z: number; d: number } | null = null;
  for (const p of points) {
    if (p.done) continue;
    const d = Math.hypot(p.x - px, p.z - pz);
    if (!near || d < near.d) near = { x: p.x, z: p.z, d };
  }
  if (near && near.d > VIEW_M / 2 - 4) {
    const dx = near.x - px;
    const dz = near.z - pz;
    const c = Math.cos(rotate ? heading - Math.PI : 0);
    const sn = Math.sin(rotate ? heading - Math.PI : 0);
    const sx = dx * c - dz * sn;
    const sy = dx * sn + dz * c;
    const ang = Math.atan2(sy, sx);
    const rr = w / 2 - w / 24;
    ctx.save();
    ctx.translate(w / 2 + Math.cos(ang) * rr, w / 2 + Math.sin(ang) * rr);
    ctx.rotate(ang);
    ctx.fillStyle = '#ffd24a';
    ctx.strokeStyle = '#7a4b00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w / 30, 0);
    ctx.lineTo(-w / 40, -w / 38);
    ctx.lineTo(-w / 40, w / 38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // North marker: north is (0,-1) in map space, rotated like the map.
  const th = rotate ? heading - Math.PI : 0;
  const r = w / 2 - w / 14;
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.round(w / 15)}px system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#000';
  ctx.shadowBlur = 4;
  ctx.fillText('N', w / 2 + Math.sin(th) * r, w / 2 - Math.cos(th) * r);
  ctx.shadowBlur = 0;

  function dot(x: number, z: number, rad: number, color: string, ring: boolean) {
    if (Math.abs(x - px) > VIEW_M || Math.abs(z - pz) > VIEW_M) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, z, rad, 0, Math.PI * 2);
    ctx.fill();
    if (ring) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 0.35;
      ctx.stroke();
    }
  }
}
