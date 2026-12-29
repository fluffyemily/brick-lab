// Draws baseplates (plain green and roads) in 3D.
import * as THREE from 'three';
import { hasStud } from './bases.js';

const GREEN = '#4B9F4A', TARMAC = '#6C6E68';
const PX = 16; // picture pixels per stud
let shared = null;
const textures = {};

function common() {
  if (shared) return shared;
  // Light studs (few sides) because a big city can have thousands of them.
  const stud = new THREE.CylinderGeometry(0.3, 0.3, 0.18, 10);
  shared = {
    stud,
    green: new THREE.MeshStandardMaterial({ color: GREEN, roughness: 0.85 }),
  };
  return shared;
}

function roadTexture(kind) {
  if (textures[kind]) return textures[kind];
  const N = 32 * PX, a = 6 * PX, b = 26 * PX, mid = 16 * PX;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = GREEN; g.fillRect(0, 0, N, N);
  g.fillStyle = TARMAC;
  g.strokeStyle = '#f4f4f4'; g.lineWidth = 0.7 * PX; g.setLineDash([2.5 * PX, 1.5 * PX]); g.lineDashOffset = -0.75 * PX;
  const line = (...p) => { g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[2], p[3]); g.stroke(); };
  if (kind === 'curve') {
    g.beginPath(); g.arc(0, 0, b, 0, Math.PI / 2); g.arc(0, 0, a, Math.PI / 2, 0, true); g.closePath(); g.fill();
    g.beginPath(); g.arc(0, 0, mid, 0, Math.PI / 2); g.stroke();
  } else {
    g.fillRect(a, 0, b - a, N);
    if (kind === 'tee') g.fillRect(0, a, mid, b - a);
    if (kind === 'cross') g.fillRect(0, a, N, b - a);
    if (kind === 'straight') line(mid, 0, mid, N);
    else { // leave the middle of a junction clear
      line(mid, 0, mid, a); line(mid, N, mid, b); line(0, mid, a, mid);
      if (kind === 'cross') line(N, mid, b, mid);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return (textures[kind] = t);
}

// `part` is one entry from baseParts(). Returns a group; group.userData.top is the mesh to tap on.
export function makeBase(part) {
  const { stud, green } = common();
  const U = part.w;
  const group = new THREE.Group();
  const top = part.kind === 'green' ? green : new THREE.MeshStandardMaterial({ map: roadTexture(part.kind), roughness: 0.95 });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(U - 0.05, 0.2, U - 0.05), [green, green, top, green, green, green]);
  slab.position.set(part.x + U / 2, -0.1, part.z + U / 2);
  slab.rotation.y = (part.rot * Math.PI) / 2;
  slab.receiveShadow = true;
  const cells = [];
  for (let i = 0; i < U; i++) for (let j = 0; j < U; j++) if (hasStud(part.kind, part.rot, i, j, U)) cells.push([i, j]);
  const studs = new THREE.InstancedMesh(stud, green, cells.length);
  const m = new THREE.Matrix4();
  cells.forEach(([i, j], n) => studs.setMatrixAt(n, m.makeTranslation(part.x + i + 0.5, 0.09, part.z + j + 0.5)));
  studs.receiveShadow = true;
  group.add(slab, studs);
  group.userData.top = slab;
  group.userData.free = () => { slab.geometry.dispose(); studs.dispose(); if (top !== green) top.dispose(); };
  return group;
}

// The see-through "+" squares that show where another baseplate can go.
let padMat = null;
export function makePad(spot, unit) {
  if (!padMat) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff99'; g.beginPath(); g.roundRect(8, 8, 240, 240, 28); g.fill();
    g.strokeStyle = '#0a6cff'; g.lineWidth = 7; g.setLineDash([20, 13]); g.stroke();
    g.fillStyle = '#0a6cff'; g.fillRect(114, 70, 28, 116); g.fillRect(70, 114, 116, 28);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    padMat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
  }
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(unit * 0.94, unit * 0.94), padMat);
  pad.rotation.x = -Math.PI / 2;
  pad.position.set((spot.i + 0.5) * unit, -0.05, (spot.j + 0.5) * unit);
  pad.userData.spot = spot;
  return pad;
}
