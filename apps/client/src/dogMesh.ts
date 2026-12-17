import * as THREE from 'three';
import { SIZE_CLASSES, type Breed } from '@dog/shared';

export interface DogView {
  group: THREE.Group;
  legs: THREE.Mesh[];
  tail: THREE.Mesh;
  walkPhase: number;
}

function colorFor(id: string): THREE.Color {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return new THREE.Color().setHSL((h % 360) / 360, 0.45, 0.55);
}

function nameSprite(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,.6)';
  g.strokeText(text, 128, 40);
  g.fillStyle = '#fff';
  g.fillText(text, 128, 40);
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(1.6, 0.4, 1);
  s.renderOrder = 10;
  return s;
}

/**
 * Placeholder dog built from boxes (CHR-3 replaces this with the glTF rig).
 * Model faces +z. Dimensions are for a 1.0-scale (medium) dog, ~0.5 m at the shoulder.
 */
export function createDogMesh(breed: Breed, label: string): DogView {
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
  const sprite = nameSprite(label);
  sprite.position.y = 1.05 * scale + 0.35;
  group.add(sprite);
  return { group, legs, tail, walkPhase: 0 };
}

export function animateDog(v: DogView, speed: number, dt: number, t: number) {
  v.walkPhase += dt * (4 + speed * 1.4);
  const amp = Math.min(0.9, speed * 0.12);
  v.legs.forEach((leg, i) => {
    const sign = i === 0 || i === 3 ? 1 : -1;
    leg.rotation.x = Math.sin(v.walkPhase) * amp * sign;
  });
  v.tail.rotation.y = Math.sin(t * 8) * (speed < 0.2 ? 0.5 : 0.25);
}
