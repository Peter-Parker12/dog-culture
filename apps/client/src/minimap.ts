import { HUB_LAYOUT, HUB_HALF, WORLD_HALF, WORLD_LAYOUT, ROADS_X, ROADS_Z, PARK_CENTER, FOUNTAIN, HUB_SAFE_ZONES } from '@dog/shared';
import { settings } from './settings';

const SIZE = 180; // css px
const VIEW_M = 110; // meters across the minimap window
const BASE_PPM = 2; // pixels per meter of the pre-rendered city
const el = document.createElement('canvas');
el.id = 'minimap';
el.width = el.height = Math.round(SIZE * Math.min(devicePixelRatio, 2));
document.body.appendChild(el);
const ctx = el.getContext('2d')!;

// City base layer, drawn once.
const base = document.createElement('canvas');
base.width = base.height = WORLD_HALF * 2 * BASE_PPM;
{
  const b = base.getContext('2d')!;
  b.scale(BASE_PPM, BASE_PPM);
  b.translate(WORLD_HALF, WORLD_HALF);
  b.fillStyle = '#6f9a58';
  b.fillRect(-WORLD_HALF, -WORLD_HALF, WORLD_HALF * 2, WORLD_HALF * 2);
  const rect = (r: { minX: number; maxX: number; minZ: number; maxZ: number }) => b.fillRect(r.minX, r.minZ, r.maxX - r.minX, r.maxZ - r.minZ);
  for (const c of WORLD_LAYOUT.cells) {
    b.fillStyle = c.kind === 'park' || c.kind === 'villa' ? '#6bb05a' : c.kind === 'port' ? '#8c8f92' : '#b9b3a4';
    rect(c.rect);
  }
  for (const r of WORLD_LAYOUT.roads) {
    b.fillStyle = '#4a4f55';
    rect(r.rect);
  }
  b.fillStyle = '#7b6d62';
  for (const h of WORLD_LAYOUT.buildings) rect(h);
  b.fillStyle = '#2d5a34';
  for (const t of WORLD_LAYOUT.trees) {
    b.beginPath();
    b.arc(t.x, t.z, 2.2 * t.s, 0, Math.PI * 2);
    b.fill();
  }
  for (const w of WORLD_LAYOUT.water) {
    b.fillStyle = w.kind === 'pond' ? '#3d8fc4' : '#9c8a62';
    for (const r of w.rects) rect(r);
    if (w.circle) {
      b.beginPath();
      b.arc(w.circle.x, w.circle.z, w.circle.r, 0, Math.PI * 2);
      b.fill();
    }
  }
  b.fillStyle = '#b9b6ae';
  for (const br of WORLD_LAYOUT.bridges) rect(br.rect);
  b.fillStyle = '#e8b04a';
  for (const l of WORLD_LAYOUT.districtLandmarks) if (l.hx > 0) b.fillRect(l.x - l.hx, l.z - l.hz, l.hx * 2, l.hz * 2);
  for (const bl of HUB_LAYOUT.blocks) {
    b.fillStyle = bl.kind === 'park' || bl.kind === 'dogpark' ? '#5f9c4f' : '#b9b3a4';
    b.fillRect(bl.rect.minX, bl.rect.minZ, bl.rect.maxX - bl.rect.minX, bl.rect.maxZ - bl.rect.minZ);
    b.fillStyle = bl.kind === 'park' || bl.kind === 'dogpark' ? '#6bb05a' : '#8a9a72';
    b.fillRect(bl.lot.minX, bl.lot.minZ, bl.lot.maxX - bl.lot.minX, bl.lot.maxZ - bl.lot.minZ);
  }
  b.fillStyle = '#4a4f55';
  for (const r of ROADS_X) b.fillRect(r.c - r.w / 2, -HUB_HALF, r.w, HUB_HALF * 2);
  for (const r of ROADS_Z) b.fillRect(-HUB_HALF, r.c - r.w / 2, HUB_HALF * 2, r.w);
  b.fillStyle = '#d9c24a';
  for (const r of ROADS_X) b.fillRect(r.c - 0.3, -HUB_HALF, 0.6, HUB_HALF * 2);
  for (const r of ROADS_Z) b.fillRect(-HUB_HALF, r.c - 0.3, HUB_HALF * 2, 0.6);
  b.fillStyle = '#7b6d62';
  for (const bd of HUB_LAYOUT.buildings) b.fillRect(bd.minX, bd.minZ, bd.maxX - bd.minX, bd.maxZ - bd.minZ);
  b.fillStyle = '#e8b04a';
  for (const l of HUB_LAYOUT.landmarks) b.fillRect(l.x - l.hx, l.z - l.hz, l.hx * 2, l.hz * 2);
  b.fillStyle = '#4f8f4a';
  for (const t of HUB_LAYOUT.trees) {
    b.beginPath();
    b.arc(t.x, t.z, 1.6, 0, Math.PI * 2);
    b.fill();
  }
  b.fillStyle = '#2f6b45';
  for (const c of HUB_LAYOUT.trashCans) b.fillRect(c.x - 1.1, c.z - 1.1, 2.2, 2.2);
  b.fillStyle = '#6ab0e0';
  b.beginPath();
  b.arc(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.r, 0, Math.PI * 2);
  b.fill();
  for (const z of HUB_SAFE_ZONES) {
    b.strokeStyle = '#3fcf6a';
    b.lineWidth = 0.8;
    b.beginPath();
    b.arc(z.x, z.z, z.r, 0, Math.PI * 2);
    b.stroke();
  }
  void PARK_CENTER;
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
  ctx.drawImage(base, -WORLD_HALF, -WORLD_HALF, WORLD_HALF * 2, WORLD_HALF * 2);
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
