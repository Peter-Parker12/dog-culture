import * as THREE from 'three';
import { bikeGeometries, carGeometries } from './world/props';
import type { DogView } from './dogMesh';

const PAINT = ['#c0392b', '#2c3e50', '#e8e6df', '#e1b12c', '#2f9e6a', '#7f8c8d', '#2f7fd0', '#8e44ad'];
let geo: ReturnType<typeof carGeometries> | null = null;
const glassMat = new THREE.MeshStandardMaterial({ color: 0x1b2733, roughness: 0.05, metalness: 0.6 });
const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });

/** A moving car. Returned as a DogView so remotes can share the same bookkeeping (label etc. are inert). */
export function createCarMesh(variant: number): DogView {
  geo ??= carGeometries();
  const group = new THREE.Group();
  const model = new THREE.Group();
  group.add(model);
  const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color(PAINT[variant % PAINT.length]), vertexColors: true, roughness: 0.35, metalness: 0.45 });
  for (const [g, m] of [[geo.body, paint], [geo.glass, glassMat], [geo.wheels, plain], [geo.lights, plain]] as const) {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    model.add(mesh);
  }
  const hidden = () => new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, opacity: 0 }));
  const label = hidden();
  const hpBg = hidden();
  const hpFg = hidden();
  label.visible = hpBg.visible = hpFg.visible = false;
  group.add(label, hpBg, hpFg);
  return { group, model, legs: [], tail: new THREE.Mesh(), mats: [], label, hpBg, hpFg, hpWidth: 1, walkPhase: 0, scale: 1 };
}

let bikeGeo: ReturnType<typeof bikeGeometries> | null = null;
const SKINS = [0xf1c8a0, 0xd9a273, 0xa8744a];
const HELMETS = [0xd9302c, 0x2f7fd0, 0xf2f2ee, 0x222226, 0xe1b12c, 0x2f9e6a];

/** A moving Saigon motorbike with a helmeted rider, sometimes carrying a passenger. */
export function createBikeMesh(variant: number): DogView {
  bikeGeo ??= bikeGeometries();
  const view = createCarMesh(0);
  view.model.clear();
  const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color(PAINT[variant % PAINT.length]), roughness: 0.4, metalness: 0.4 });
  for (const [g, m] of [[bikeGeo.body, paint], [bikeGeo.parts, plain]] as const) {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    view.model.add(mesh);
  }
  const rider = (z: number, k: number) => {
    const shirt = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(((variant * 53 + k * 29) % 360) / 360, 0.5, 0.5), roughness: 0.9 });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.6, 0.24), shirt);
    torso.position.set(0, 1.25, z);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), new THREE.MeshStandardMaterial({ color: HELMETS[(variant + k) % HELMETS.length], roughness: 0.4 }));
    head.position.set(0, 1.75, z + 0.03);
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.3, 0.5), new THREE.MeshStandardMaterial({ color: 0x3a4152, roughness: 0.9 }));
    legs.position.set(0, 0.85, z + 0.12);
    for (const m of [torso, head, legs]) { m.castShadow = true; view.model.add(m); }
    void SKINS;
  };
  rider(-0.05, 0);
  if (variant % 3 === 0) rider(-0.5, 1);
  return view;
}
