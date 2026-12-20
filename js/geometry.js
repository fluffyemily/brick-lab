import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PH = 0.4; // one plate is 0.4 studs tall (3.2mm vs 8mm)

export function makeGeometries() {
  const box = new THREE.BoxGeometry(1, 1, 1);

  // Slope: high at the back (-z), low at the front (+z), with a small ledge on top and a lip at the front.
  const profile = [[-0.5, -0.5], [0.5, -0.5], [0.5, -0.36], [0, 0.5], [-0.5, 0.5]]; // [z, y]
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

  // Door: 4 wide (x), 1 deep (z), 18 plates (6 bricks) tall. Frame + door panel + knob + little window.
  const DH = 18 * PH, P = 0.5, TOP = 0.5, SILL = 0.12;
  const dPost = x => new THREE.BoxGeometry(P, DH - 0.02, 0.96).translate(x, 0, 0);
  const doorFrame = mergeGeometries([
    dPost(-(2 - P / 2 - 0.02)), dPost(2 - P / 2 - 0.02),
    new THREE.BoxGeometry(3.96, TOP, 0.96).translate(0, DH / 2 - TOP / 2 - 0.01, 0),
    new THREE.BoxGeometry(3.96, SILL, 0.96).translate(0, -DH / 2 + SILL / 2 + 0.01, 0),
  ]);
  const panelH = DH - TOP - SILL - 0.04, panelY = (-DH / 2 + SILL + DH / 2 - TOP) / 2;
  const doorPanel = new THREE.BoxGeometry(3 - 0.06, panelH, 0.2).translate(0, panelY, 0.15);
  const doorKnob = new THREE.SphereGeometry(0.16, 12, 8).translate(0.95, panelY - 0.3, 0.33);
  const doorGlass = new THREE.BoxGeometry(1.7, 1.3, 0.24).translate(0, panelY + panelH / 2 - 1.2, 0.15);

  const T2 = 0.1;
  // Low sloped windscreen: 4 wide, 3 deep, 4 plates tall, sloping up towards the back.
  const lowH = 4 * PH;
  const lowPanel = (() => {
    const sh = new THREE.Shape();
    const pts = [[1.5, -lowH / 2], [1.5, -lowH / 2 + 0.16], [-1.5 + 0.16, lowH / 2], [-1.5, lowH / 2], [-1.5, lowH / 2 - 0.2], [1.5 - 0.25, -lowH / 2]]; // [z, y]
    pts.forEach(([z, y], i) => (i ? sh.lineTo(-z, y) : sh.moveTo(-z, y)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: 3.96, bevelEnabled: false });
    g.rotateY(Math.PI / 2); g.translate(-1.98, 0, 0);
    return g;
  })();
  const lowSide = x => {
    const sh = new THREE.Shape();
    [[1.5, -lowH / 2], [-1.5, lowH / 2], [-1.5, -lowH / 2]].forEach(([z, y], i) => (i ? sh.lineTo(-z, y) : sh.moveTo(-z, y)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: T2, bevelEnabled: false });
    g.rotateY(Math.PI / 2); g.translate(x, 0, 0);
    return g;
  };
  const wsLow = mergeGeometries([lowPanel, lowSide(-1.98), lowSide(1.98 - T2),
    new THREE.BoxGeometry(3.96, 0.16, 1).translate(0, -lowH / 2 + 0.08, -1)].map(g => g.toNonIndexed()));
  // Upright windscreens: glass at the front, short sides going back, a flange along the bottom.
  const upright = w => {
    const H = 6 * PH;
    return mergeGeometries([
      new THREE.BoxGeometry(w - 0.04, H - 0.02, T2).translate(0, 0, 1 - T2 / 2 - 0.02),
      new THREE.BoxGeometry(T2, H - 0.02, 1.96).translate(-(w / 2 - T2 / 2 - 0.02), 0, 0),
      new THREE.BoxGeometry(T2, H - 0.02, 1.96).translate(w / 2 - T2 / 2 - 0.02, 0, 0),
      new THREE.BoxGeometry(w - 0.04, 0.16, 1.96).translate(0, -H / 2 + 0.08, 0),
    ]);
  };
  const wsTall = upright(4), wsWide = upright(6);

  return { box, wedge, cyl, stud, tyre, hub, frame, glass, doorFrame, doorPanel, doorKnob, doorGlass, wsLow, wsTall, wsWide };
}

// Arch: w studs wide (x), 1 deep (z), hU tall, with 1-stud legs and a curved opening.
export function makeArch(w, hU) {
  const half = w / 2, a = half - 1, top = hU / 2, bot = -hU / 2;
  const beam = Math.min(0.4, hU * 0.3);
  const rise = Math.min(a, hU - beam);
  const spring = top - beam - rise;
  const s = new THREE.Shape();
  s.moveTo(-half, bot);
  s.lineTo(-half, top);
  s.lineTo(half, top);
  s.lineTo(half, bot);
  s.lineTo(a, bot);
  s.lineTo(a, spring);
  s.absellipse(0, spring, a, rise, 0, Math.PI, false);
  s.lineTo(-a, bot);
  s.lineTo(-half, bot);
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 20 });
  g.translate(0, 0, -0.5);
  return g;
}
