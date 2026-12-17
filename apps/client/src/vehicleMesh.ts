import * as THREE from 'three';
import { carGeometries } from './world/props';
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
