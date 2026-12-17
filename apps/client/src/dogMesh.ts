import * as THREE from 'three';
import { SIZE_CLASSES, type Breed } from '@dog/shared';

export interface DogView {
  group: THREE.Group;
  model: THREE.Group;
  legs: THREE.Mesh[];
  tail: THREE.Mesh;
  mats: THREE.MeshStandardMaterial[];
  label: THREE.Sprite;
  hpBg: THREE.Sprite;
  hpFg: THREE.Sprite;
  hpWidth: number;
  walkPhase: number;
  scale: number;
}

export interface DogLook {
  label: string;
  labelColor?: string;
  showHp?: boolean;
}

export const TEMPERAMENT_COLOR: Record<string, string> = {
  friendly: '#7be495',
  neutral: '#ffffff',
  territorial: '#ffb454',
  aggressive: '#ff6b6b',
};

function colorFor(id: string): THREE.Color {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return new THREE.Color().setHSL((h % 360) / 360, 0.45, 0.55);
}

function nameSprite(text: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,.65)';
  g.strokeText(text, 192, 40);
  g.fillStyle = color;
  g.fillText(text, 192, 40);
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(2.4, 0.4, 1);
  s.renderOrder = 10;
  return s;
}

function barSprite(color: number): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ color, depthTest: false, transparent: true }));
  s.renderOrder = 11;
  return s;
}

/**
 * Placeholder dog built from boxes (CHR-3 replaces this with the glTF rig).
 * Model faces +z. Dimensions are for a 1.0-scale (medium) dog, ~0.5 m at the shoulder.
 */
export function createDogMesh(breed: Breed, look: DogLook): DogView {
  const scale = SIZE_CLASSES[breed.sizeClass].modelScale;
  const coat = new THREE.MeshStandardMaterial({ color: colorFor(breed.id), roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.9 });
  const group = new THREE.Group();
  const model = new THREE.Group();
  group.add(model);

  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    model.add(mesh);
    return mesh;
  };

  box(0.3, 0.28, 0.7, coat, 0, 0.42, 0); // body
  box(0.24, 0.24, 0.26, coat, 0, 0.55, 0.45); // head
  box(0.14, 0.12, 0.16, dark, 0, 0.5, 0.64); // snout
  box(0.06, 0.12, 0.08, dark, 0.1, 0.72, 0.42); // ears
  box(0.06, 0.12, 0.08, dark, -0.1, 0.72, 0.42);
  // Face details so the front of the dog reads clearly from the front camera.
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.4 });
  box(0.075, 0.075, 0.03, white, 0.07, 0.6, 0.585);
  box(0.075, 0.075, 0.03, white, -0.07, 0.6, 0.585);
  box(0.04, 0.05, 0.035, black, 0.07, 0.6, 0.6);
  box(0.04, 0.05, 0.035, black, -0.07, 0.6, 0.6);
  box(0.07, 0.05, 0.03, black, 0, 0.53, 0.735); // nose
  box(0.22, 0.12, 0.2, white, 0, 0.36, 0.3); // chest patch
  const tail = box(0.06, 0.06, 0.28, coat, 0, 0.55, -0.45);
  tail.rotation.x = -0.6;
  const legs: THREE.Mesh[] = [];
  for (const [x, z] of [[0.11, 0.25], [-0.11, 0.25], [0.11, -0.25], [-0.11, -0.25]]) {
    const leg = box(0.08, 0.3, 0.08, coat, x, 0.15, z);
    leg.geometry.translate(0, -0.15, 0);
    leg.position.y = 0.3;
    legs.push(leg);
  }
  model.scale.setScalar(scale);

  const top = 1.05 * scale + 0.35;
  const sprite = nameSprite(look.label, look.labelColor ?? '#ffffff');
  sprite.position.y = top;
  group.add(sprite);

  const hpWidth = 1.0;
  const hpBg = barSprite(0x1b1b1b);
  const hpFg = barSprite(0xe5484d);
  hpBg.scale.set(hpWidth + 0.06, 0.12, 1);
  hpBg.position.y = top - 0.32;
  hpFg.scale.set(hpWidth, 0.08, 1);
  hpFg.position.y = top - 0.32;
  hpBg.visible = hpFg.visible = !!look.showHp;
  group.add(hpBg, hpFg);

  return { group, model, legs, tail, mats: [coat, dark], label: sprite, hpBg, hpFg, hpWidth, walkPhase: 0, scale };
}

export function setHpBar(v: DogView, frac: number, alwaysShow: boolean) {
  const f = Math.max(0, Math.min(1, frac));
  const visible = alwaysShow || f < 0.999;
  v.hpBg.visible = v.hpFg.visible = visible;
  v.hpFg.scale.x = Math.max(0.001, v.hpWidth * f);
  v.hpFg.position.x = -(v.hpWidth * (1 - f)) / 2;
  (v.hpFg.material as THREE.SpriteMaterial).color.set(f > 0.5 ? 0x4cc16a : f > 0.25 ? 0xf5a524 : 0xe5484d);
}

/** Procedural pose from server state: anim clip name + status (DESIGN.md 5.2). */
export function animateDog(v: DogView, speed: number, dt: number, t: number, anim = 'idle', status = 'alive') {
  const k = Math.min(1, dt * 14);
  v.walkPhase += dt * (4 + speed * 1.4);
  const downed = status === 'downed';
  const amp = downed ? 0 : Math.min(0.9, speed * 0.12);
  v.legs.forEach((leg, i) => {
    const sign = i === 0 || i === 3 ? 1 : -1;
    leg.rotation.x = Math.sin(v.walkPhase) * amp * sign;
    leg.rotation.z = anim === 'pee' && i === 3 ? 1.1 : 0;
  });
  v.tail.rotation.y = Math.sin(t * 8) * (speed < 0.2 ? 0.5 : 0.25);

  // Lunge forward on bite, growl crouch, lie on side when downed.
  const targetZ = anim === 'bite' ? 0.45 * v.scale : 0;
  v.model.position.z += (targetZ - v.model.position.z) * k;
  const targetRotZ = downed ? Math.PI / 2 : 0;
  v.model.rotation.z += (targetRotZ - v.model.rotation.z) * k;
  v.model.position.y += ((downed ? 0.25 * v.scale : anim === 'growl_guard' ? -0.05 : 0) - v.model.position.y) * k;
  v.model.rotation.x += ((anim === 'growl_guard' ? 0.25 : anim === 'bite' ? 0.2 : anim === 'eat' ? 0.5 : 0) - v.model.rotation.x) * k;

  // Spawn shield / respawn invulnerability: pulsing translucency.
  const ghost = status === 'invulnerable';
  for (const m of v.mats) {
    m.transparent = ghost || downed;
    m.opacity = ghost ? 0.5 + 0.2 * Math.sin(t * 10) : downed ? 0.7 : 1;
  }
}

// ---------------------------------------------------------------- humans

const ROLE_STYLE: Record<string, { shirt: number; pants: number; hat?: number; label: string }> = {
  mailman: { shirt: 0x2f5fa8, pants: 0x25364f, hat: 0x2f5fa8, label: '#8ec5ff' },
  thief: { shirt: 0x222226, pants: 0x1a1a1d, hat: 0x222226, label: '#ff8a8a' },
  tourist: { shirt: 0xff7a2f, pants: 0xe8dcb5, hat: 0xf3e3a1, label: '#ffd9a0' },
  vendor: { shirt: 0xf4f1e8, pants: 0x3b3b3b, hat: 0xd9302c, label: '#ffe58a' },
  owner: { shirt: 0x3f9e52, pants: 0x4a4a62, label: '#9be8a6' },
  neighbor: { shirt: 0x8a8a8a, pants: 0x4a5568, label: '#ffffff' },
  camper: { shirt: 0xe8731f, pants: 0x4b5a3a, hat: 0xc2410c, label: '#ffbf7a' },
  trekker: { shirt: 0x1f8a8a, pants: 0x3a3f4a, hat: 0x145c5c, label: '#7fe3e3' },
  farmer: { shirt: 0x3d5f9a, pants: 0x5b4a2f, hat: 0xd9b95c, label: '#e6d28a' },
};
const SKIN = [0xf1c8a0, 0xd9a273, 0xa8744a, 0x7a4e2d];

/** A simple box-built person (~1.75 m). Reuses DogView: legs = [legL, legR, armL, armR]. */
export function createHumanMesh(id: string, role: string, name: string): DogView {
  const st = ROLE_STYLE[role] ?? ROLE_STYLE.neighbor;
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const shirtColor = role === 'neighbor' ? new THREE.Color().setHSL((h % 360) / 360, 0.5, 0.5) : new THREE.Color(st.shirt);
  const skin = new THREE.MeshStandardMaterial({ color: SKIN[h % SKIN.length], roughness: 0.8 });
  const shirt = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.9 });
  const pants = new THREE.MeshStandardMaterial({ color: st.pants, roughness: 0.9 });
  const hair = new THREE.MeshStandardMaterial({ color: [0x2a1d14, 0x5a3a1e, 0xc9a45a, 0x1a1a1a][(h >> 3) % 4] });

  const group = new THREE.Group();
  const model = new THREE.Group();
  group.add(model);
  const box = (w: number, hh: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    model.add(mesh);
    return mesh;
  };
  const limb = (w: number, len: number, m: THREE.Material, x: number, y: number) => {
    const mesh = box(w, len, w, m, x, y, 0);
    mesh.geometry.translate(0, -len / 2, 0);
    mesh.position.y = y;
    return mesh;
  };
  box(0.42, 0.62, 0.24, shirt, 0, 1.16, 0); // torso
  box(0.2, 0.22, 0.2, skin, 0, 1.6, 0); // head
  box(0.22, 0.08, 0.22, hair, 0, 1.73, -0.01);
  box(0.04, 0.04, 0.03, new THREE.MeshBasicMaterial({ color: 0x111111 }), -0.05, 1.62, 0.105);
  box(0.04, 0.04, 0.03, new THREE.MeshBasicMaterial({ color: 0x111111 }), 0.05, 1.62, 0.105);
  if (st.hat) {
    const hatMat = new THREE.MeshStandardMaterial({ color: st.hat });
    box(0.26, 0.07, 0.26, hatMat, 0, 1.76, 0);
    box(0.34, 0.02, 0.34, hatMat, 0, 1.73, 0.02);
  }
  const legL = limb(0.16, 0.85, pants, -0.11, 0.85);
  const legR = limb(0.16, 0.85, pants, 0.11, 0.85);
  const armL = limb(0.12, 0.6, shirt, -0.28, 1.46);
  const armR = limb(0.12, 0.6, shirt, 0.28, 1.46);
  const tail = new THREE.Mesh(new THREE.BufferGeometry());

  const sprite = nameSprite(name, st.label);
  sprite.position.y = 2.2;
  group.add(sprite);
  const hpBg = barSprite(0x000000);
  const hpFg = barSprite(0x000000);
  hpBg.visible = hpFg.visible = false;
  group.add(hpBg, hpFg);
  return { group, model, legs: [legL, legR, armL, armR], tail, mats: [skin, shirt, pants], label: sprite, hpBg, hpFg, hpWidth: 1, walkPhase: Math.random() * 6, scale: 1.75 };
}

export function animateHuman(v: DogView, speed: number, dt: number, anim: string) {
  v.walkPhase += dt * (2 + speed * 3.2);
  const amp = Math.min(0.7, speed * 0.4);
  const [legL, legR, armL, armR] = v.legs;
  const s = Math.sin(v.walkPhase) * amp;
  legL.rotation.x = s;
  legR.rotation.x = -s;
  armL.rotation.x = -s * 0.8;
  armR.rotation.x = s * 0.8;
  if (anim === 'talk') {
    // wave the right arm
    armR.rotation.x = -2.6;
    armR.rotation.z = Math.sin(v.walkPhase * 3) * 0.4;
  } else {
    armR.rotation.z = 0;
  }
}
