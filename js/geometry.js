import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PH = 0.4; // one plate is 0.4 studs tall (3.2mm vs 8mm)

export function makeGeometries() {
  const box = new THREE.BoxGeometry(1, 1, 1);

  // Slope: high at the back (-z), low at the front (+z), with a small ledge on top and a lip at the front.
  const profile = [[-0.5, -0.5], [0.5, -0.5], [0.5, -0.32], [-0.22, 0.5], [-0.5, 0.5]]; // [z, y]
  const shape = new THREE.Shape();
  profile.forEach(([z, y], i) => (i ? shape.lineTo(-z, y) : shape.moveTo(-z, y)));
  const wedge = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  wedge.rotateY(Math.PI / 2);
  wedge.translate(-0.5, 0, 0);

  const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
  const stud = new THREE.CylinderGeometry(0.3, 0.3, 0.18, 16);

  // Wheel: 1 stud thick (x), 2 studs across, axle along x.
  const tyre = new THREE.CylinderGeometry(0.98, 0.98, 0.86, 28).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.55, 0.55, 0.92, 20).rotateZ(Math.PI / 2);

  // Window: 2 wide (x), 1 deep (z), 6 plates tall.
  const H = 6 * PH, T = 0.22;
  const post = x => new THREE.BoxGeometry(T, H - 0.02, 0.96).translate(x, 0, 0);
  const bar = y => new THREE.BoxGeometry(1.96, T, 0.96).translate(0, y, 0);
  const frame = mergeGeometries([post(-(1 - T / 2 - 0.02)), post(1 - T / 2 - 0.02), bar(-(H / 2 - T / 2 - 0.01)), bar(H / 2 - T / 2 - 0.01)]);
  const glass = new THREE.BoxGeometry(1.56, H - 2 * T, 0.08);

  return { box, wedge, cyl, stud, tyre, hub, frame, glass };
}
