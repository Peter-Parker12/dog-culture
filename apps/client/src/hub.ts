import * as THREE from 'three';
import { HUB_BOUNDS, HUB_OBSTACLES, HUB_POLES } from '@dog/shared';

/** Greybox Doghouse Alley built from the same data the server collides against. */
export function buildHub(scene: THREE.Scene) {
  scene.background = new THREE.Color(0x9ad1f5);
  scene.fog = new THREE.Fog(0x9ad1f5, 80, 320);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x7a8a6a, 0.9));
  const sun = new THREE.DirectionalLight(0xfff3d6, 1.6);
  sun.position.set(60, 120, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 10; sc.far = 300;
  scene.add(sun, sun.target);

  const w = HUB_BOUNDS.maxX - HUB_BOUNDS.minX;
  const d = HUB_BOUNDS.maxZ - HUB_BOUNDS.minZ;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ color: 0x8fbf74, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const grid = new THREE.GridHelper(w, w / 10, 0x6a9a55, 0x7fad66);
  grid.position.y = 0.02;
  scene.add(grid);

  const paletteMats = [0xd9c2a3, 0xc9a6a6, 0xa6b9c9, 0xc9c3a6].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }),
  );
  HUB_OBSTACLES.forEach((o, i) => {
    const sx = o.maxX - o.minX;
    const sz = o.maxZ - o.minZ;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, o.height, sz), paletteMats[i % paletteMats.length]);
    mesh.position.set((o.minX + o.maxX) / 2, o.height / 2, (o.minZ + o.maxZ) / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  });

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4a6fa5, roughness: 0.6 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xf5c542, roughness: 0.5 });
  for (const p of HUB_POLES) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 1.2, 12), poleMat);
    pole.position.set(p.x, 0.6, p.z);
    pole.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), capMat);
    cap.position.set(p.x, 1.25, p.z);
    scene.add(pole, cap);
  }

  // Boundary walls so the edge reads as a place, not a void.
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x7d7f8a, roughness: 1 });
  const wall = (x: number, z: number, sx: number, sz: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, 8, sz), wallMat);
    m.position.set(x, 4, z);
    scene.add(m);
  };
  wall(0, HUB_BOUNDS.minZ - 1, w + 4, 2);
  wall(0, HUB_BOUNDS.maxZ + 1, w + 4, 2);
  wall(HUB_BOUNDS.minX - 1, 0, 2, d);
  wall(HUB_BOUNDS.maxX + 1, 0, 2, d);
}
