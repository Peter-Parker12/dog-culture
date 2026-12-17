import * as THREE from 'three';
import type { BuildingStyle } from '@dog/shared';

/** Procedural canvas textures: no external assets, so the map works offline and loads instantly. */

const rnd = Math.random;

function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, light = 0.06, dark = 0.07) {
  for (let i = 0; i < n; i++) {
    const v = rnd() < 0.5;
    g.fillStyle = v ? `rgba(255,255,255,${rnd() * light})` : `rgba(0,0,0,${rnd() * dark})`;
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
  }
}

export const PALETTES: Record<BuildingStyle, string[]> = {
  brick: ['#a8503a', '#9c4a3a', '#b5654a', '#8a4636', '#c27b57', '#7d3f35'],
  stucco: ['#e8dcc4', '#d9c7a8', '#cfd8d6', '#e3c9c0', '#c9d3c0', '#dcd0e0'],
  glass: ['#7aa2c4', '#6f9ab5', '#8ab0b8', '#5f88a8', '#7c9bb0', '#93b0c8'],
  warehouse: ['#8b9298', '#7d868c', '#9a8f7a', '#6f7e86', '#a3a79f', '#8e8a84'],
  shop: ['#d9b48a', '#c97b63', '#e0cfa8', '#b9c7a4', '#cf9d9a', '#a9bfd0'],
  house: ['#e8c9a0', '#cfe0d0', '#d9d0e8', '#f0d6c8', '#c8dbe8', '#e8e0b8'],
  tube: ['#f2d16b', '#e8a0a8', '#8fc4c0', '#f0b072', '#b9a3d6', '#9cc77a'],
};

function drawWindow(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, frame: string, lit: boolean) {
  g.fillStyle = frame;
  g.fillRect(x - 3, y - 3, w + 6, h + 6);
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  if (lit) {
    grad.addColorStop(0, '#ffe8a8');
    grad.addColorStop(1, '#f3b95f');
  } else {
    grad.addColorStop(0, '#9cc3e0');
    grad.addColorStop(0.5, '#3d5870');
    grad.addColorStop(1, '#22344a');
  }
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  g.fillStyle = frame;
  g.fillRect(x + w / 2 - 1, y, 2, h); // mullions
  g.fillRect(x, y + h / 2 - 1, w, 2);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(x - 4, y + h + 3, w + 8, 3); // sill shadow
}

const facadeCache = new Map<string, THREE.Texture>();
/** One tile = 2 x 2 window cells (about 6 m x 6.4 m). */
export function facadeTexture(style: BuildingStyle, tint: number): THREE.Texture {
  const key = `${style}|${tint}`;
  const hit = facadeCache.get(key);
  if (hit) return hit;
  const base = PALETTES[style][tint % PALETTES[style].length];
  const t = tex(256, 256, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    if (style === 'brick' || style === 'shop') {
      g.strokeStyle = 'rgba(255,240,220,0.28)';
      g.lineWidth = 1;
      for (let y = 0; y < h; y += 8) {
        g.beginPath();
        g.moveTo(0, y + 0.5);
        g.lineTo(w, y + 0.5);
        g.stroke();
        for (let x = (y / 8) % 2 ? 0 : 8; x < w; x += 16) {
          g.beginPath();
          g.moveTo(x + 0.5, y);
          g.lineTo(x + 0.5, y + 8);
          g.stroke();
        }
      }
    }
    if (style === 'warehouse') {
      for (let x = 0; x < w; x += 8) {
        g.fillStyle = x % 16 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.08)';
        g.fillRect(x, 0, 4, h);
      }
    }
    speckle(g, w, h, 1800);
    if (style === 'tube') {
      // Saigon tube houses: narrow, differently coloured strips with balconies, shutters and tangled wires.
      const strips = 2; // 128 px per strip of 3 m
      const hues = ['#f2d16b', '#e8a0a8', '#8fc4c0', '#f0b072', '#b9a3d6', '#9cc77a', '#e86a5a', '#f2efe6'];
      for (let sx = 0; sx < strips; sx++) {
        const x0 = sx * 128;
        g.fillStyle = hues[(tint * 3 + sx * 5) % hues.length];
        g.fillRect(x0, 0, 126, h);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(x0 + 126, 0, 2, h);
        speckle(g, 126, h, 300);
        for (let fy = 0; fy < 2; fy++) {
          const y = fy * 128;
          g.fillStyle = '#6f4d38'; // shutter door / window
          g.fillRect(x0 + 24, y + 20, 80, 62);
          g.fillStyle = (sx + fy) % 3 === 0 ? '#ffe39a' : '#2f4558';
          g.fillRect(x0 + 30, y + 26, 68, 50);
          g.fillStyle = '#4a4f55'; // balcony railing
          g.fillRect(x0 + 10, y + 96, 108, 6);
          for (let r = 0; r < 9; r++) g.fillRect(x0 + 14 + r * 12, y + 82, 3, 16);
          g.fillStyle = 'rgba(40,120,60,0.8)'; // potted plants
          g.fillRect(x0 + 18 + ((sx + fy) % 2) * 40, y + 90, 22, 8);
          g.fillStyle = 'rgba(0,0,0,0.2)';
          g.fillRect(x0, y + 124, 126, 4);
        }
      }
      g.strokeStyle = 'rgba(20,20,20,0.5)'; // overhead cables
      g.lineWidth = 1;
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.moveTo(0, 8 + k * 6);
        g.quadraticCurveTo(w / 2, 20 + k * 6, w, 8 + k * 6);
        g.stroke();
      }
    }
    if (style === 'glass') {
      const grad = g.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, 'rgba(255,255,255,0.35)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0)');
      grad.addColorStop(1, 'rgba(20,40,70,0.3)');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#2f3d4c';
      for (let i = 0; i <= 4; i++) {
        g.fillRect(i * 64 - 2, 0, 4, h);
        g.fillRect(0, i * 64 - 2, w, 4);
      }
      for (let cx = 0; cx < 4; cx++) for (let cy = 0; cy < 4; cy++) {
        if (rnd() < 0.18) {
          g.fillStyle = 'rgba(255,230,150,0.55)';
          g.fillRect(cx * 64 + 3, cy * 64 + 3, 58, 58);
        }
      }
    } else if (style === 'tube') {
      // drawn above
    } else if (style === 'warehouse') {
      for (let cx = 0; cx < 2; cx++) drawWindow(g, cx * 128 + 44, 22, 40, 22, '#4b5258', rnd() < 0.2);
    } else {
      const frame = style === 'house' ? '#ffffff' : style === 'shop' ? '#3b2f2a' : '#f2efe8';
      for (let cx = 0; cx < 2; cx++) for (let cy = 0; cy < 2; cy++) {
        const ww = style === 'shop' ? 54 : 46;
        drawWindow(g, cx * 128 + (128 - ww) / 2, cy * 128 + 26, ww, 64, frame, rnd() < 0.22);
      }
      g.fillStyle = 'rgba(0,0,0,0.18)'; // floor band
      g.fillRect(0, 124, w, 5);
      g.fillRect(0, 252, w, 4);
    }
  });
  facadeCache.set(key, t);
  return t;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function facadeMaterial(style: BuildingStyle, tint: number, faceW: number, floors: number): THREE.MeshStandardMaterial {
  const rx = Math.max(1, Math.round(faceW / 6));
  const ry = Math.max(1, Math.round(floors / 2));
  const key = `${style}|${tint}|${rx}|${ry}`;
  let m = matCache.get(key);
  if (!m) {
    const t = facadeTexture(style, tint).clone();
    t.needsUpdate = true;
    t.repeat.set(rx, ry);
    m = new THREE.MeshStandardMaterial({ map: t, roughness: style === 'glass' ? 0.25 : 0.92, metalness: style === 'glass' ? 0.35 : 0 });
    matCache.set(key, m);
  }
  return m;
}

export const roofMaterial = new THREE.MeshStandardMaterial({
  map: tex(64, 64, (g, w, h) => {
    g.fillStyle = '#5d6064';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 500, 0.12, 0.12);
  }),
  roughness: 1,
});

export function roadTexture(kind: 'avenue' | 'street', horizontal: boolean): THREE.Texture {
  // Drawn across the width: edge lines and a centre line, 16 m per tile along the length.
  const across = 128;
  const along = 256;
  const t = tex(horizontal ? along : across, horizontal ? across : along, (g, w, h) => {
    g.fillStyle = '#3a3d42';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 5000, 0.05, 0.1);
    const line = (a: number, b: number, color: string, dash?: [number, number]) => {
      g.fillStyle = color;
      if (horizontal) {
        if (!dash) g.fillRect(0, a, w, b);
        else for (let x = 0; x < w; x += dash[0] + dash[1]) g.fillRect(x, a, dash[0], b);
      } else if (!dash) g.fillRect(a, 0, b, h);
      else for (let y = 0; y < h; y += dash[0] + dash[1]) g.fillRect(a, y, b, dash[0]);
    };
    line(5, 3, '#d8d8d0');
    line(across - 8, 3, '#d8d8d0');
    if (kind === 'avenue') {
      line(across / 2 - 5, 3, '#e8c53a');
      line(across / 2 + 2, 3, '#e8c53a');
    } else line(across / 2 - 2, 4, '#e8e8e0', [60, 52]);
    // tire wear lanes
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (const p of [0.25, 0.75]) {
      if (horizontal) g.fillRect(0, across * p - 8, w, 16);
      else g.fillRect(across * p - 8, 0, 16, h);
    }
  });
  return t;
}

export const plainAsphalt = (() =>
  tex(128, 128, (g, w, h) => {
    g.fillStyle = '#3a3d42';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 2500, 0.05, 0.1);
  }))();

export const concreteTexture = tex(128, 128, (g, w, h) => {
  g.fillStyle = '#b9b6ae';
  g.fillRect(0, 0, w, h);
  speckle(g, w, h, 1800, 0.08, 0.08);
  g.strokeStyle = 'rgba(70,68,62,0.35)';
  g.lineWidth = 2;
  g.strokeRect(1, 1, w - 2, h - 2);
  g.beginPath();
  g.moveTo(w / 2, 0);
  g.lineTo(w / 2, h);
  g.moveTo(0, h / 2);
  g.lineTo(w, h / 2);
  g.stroke();
});

export const grassTexture = tex(256, 256, (g, w, h) => {
  g.fillStyle = '#6fa04f';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `hsla(${85 + rnd() * 30},${45 + rnd() * 20}%,${28 + rnd() * 24}%,${0.25 + rnd() * 0.4})`;
    g.fillRect(rnd() * w, rnd() * h, 1.5, 3 + rnd() * 3);
  }
});

export const gravelTexture = tex(128, 128, (g, w, h) => {
  g.fillStyle = '#c9b48a';
  g.fillRect(0, 0, w, h);
  speckle(g, w, h, 3000, 0.18, 0.18);
});

export const cobbleTexture = tex(256, 256, (g, w, h) => {
  g.fillStyle = '#8f8a80';
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 16) {
    for (let x = (y / 16) % 2 ? 0 : 8; x < w; x += 16) {
      const v = 120 + rnd() * 60;
      g.fillStyle = `rgb(${v},${v - 6},${v - 14})`;
      g.fillRect(x + 1, y + 1, 14, 14);
    }
  }
});

export const picketTexture = tex(64, 64, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  for (let x = 2; x < w; x += 16) {
    g.fillRect(x, 6, 10, h - 6);
    g.beginPath();
    g.moveTo(x, 6);
    g.lineTo(x + 5, 0);
    g.lineTo(x + 10, 6);
    g.fill();
  }
  g.fillRect(0, 18, w, 5);
  g.fillRect(0, 44, w, 5);
});

export const awningTextures = ['#d64545', '#2f7fd6', '#2fa36b', '#e0a82e', '#8e4ec6'].map((c) =>
  tex(64, 64, (g, w, h) => {
    for (let x = 0; x < w; x += 16) {
      g.fillStyle = (x / 16) % 2 ? '#f6f3ea' : c;
      g.fillRect(x, 0, 16, h);
    }
    speckle(g, w, h, 200);
  }),
);

const signCache = new Map<string, THREE.Texture>();
export function signTexture(text: string, seed: number): THREE.Texture {
  const key = `${text}|${seed}`;
  let t = signCache.get(key);
  if (!t) {
    const bgs = ['#1f3b57', '#7a2e2e', '#2e5a3d', '#5a3d2e', '#3d2e5a'];
    t = tex(256, 64, (g, w, h) => {
      g.fillStyle = bgs[seed % bgs.length];
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#e8d9a8';
      g.lineWidth = 3;
      g.strokeRect(3, 3, w - 6, h - 6);
      g.fillStyle = '#f5e7b2';
      g.font = 'bold 28px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, w / 2, h / 2 + 2);
    });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    signCache.set(key, t);
  }
  return t;
}

export const cloudTexture = tex(128, 64, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < 14; i++) {
    const x = 24 + rnd() * 80;
    const y = 22 + rnd() * 20;
    const r = 12 + rnd() * 16;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  }
});

export const sunTexture = tex(128, 128, (g, w, h) => {
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,250,225,1)');
  grad.addColorStop(0.15, 'rgba(255,244,200,0.95)');
  grad.addColorStop(0.5, 'rgba(255,230,160,0.25)');
  grad.addColorStop(1, 'rgba(255,230,160,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
});
