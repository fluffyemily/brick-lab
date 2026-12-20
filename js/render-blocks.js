// Turns a list of blocks into 3D meshes. Used by the studio, the instructions and the part pictures.
import * as THREE from 'three';
import { colorHex } from './palette.js';
import { makeGeometries, makeArch, PH } from './geometry.js';
import { footprint, studCells, key } from './blocks.js';
import { isDarkGlass } from './shapes.js';

const GAP = 0.07;   // small seam so blocks look like separate bricks
const VGAP = 0.06;

export class BlockKit {
  constructor() {
    this.geo = makeGeometries();
    this.mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0 });
    this.glassMat = new THREE.MeshStandardMaterial({ color: 0xbfe6f7, roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false });
    this.clearScreenMat = new THREE.MeshStandardMaterial({ color: 0xcdeeff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
    this.darkScreenMat = new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide });
  }

  geom(kind) {
    if (!this.geo[kind] && kind.startsWith('arch:')) {
      const [, w, h] = kind.split(':');
      this.geo[kind] = makeArch(+w, +h * PH);
    }
    return this.geo[kind];
  }

  // Returns { meshes, pickables }. `covered(x, y, z)` says whether a cell is filled (so studs under it are skipped).
  build(blocks, covered = () => false) {
    const kinds = {};
    const add = (kind, item) => (kinds[kind] ||= []).push(item);
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const mat = (pos, sx, sy, sz) => new THREE.Matrix4().compose(pos, q, new THREE.Vector3(sx, sy, sz));
    for (const b of blocks) {
      const { W, D } = footprint(b);
      const hU = b.h * PH;
      const pos = new THREE.Vector3(b.x + W / 2, b.y * PH + hU / 2, b.z + D / 2);
      q.setFromAxisAngle(up, (b.rot * Math.PI) / 2);
      const col = colorHex(b.color);
      switch (b.shape) {
        case 'brick': case 'plate': case 'tile': case 'floor':
          add('box', { m: mat(pos, b.w - GAP, hU - VGAP, b.d - GAP), c: col, id: b.id }); break;
        case 'slope':
          add('wedge', { m: mat(pos, b.w - GAP, hU - VGAP, b.d - GAP), c: col, id: b.id }); break;
        case 'arch':
          add(`arch:${b.w}:${b.h}`, { m: mat(pos, (b.w - GAP) / b.w, (hU - VGAP) / hU, 1 - GAP), c: col, id: b.id }); break;
        case 'round':
          add('cyl', { m: mat(pos, 0.92, hU - VGAP, 0.92), c: col, id: b.id }); break;
        case 'wheel':
          add('tyre', { m: mat(pos, 1, 1, 1), c: '#1B2A34', id: b.id });
          add('hub', { m: mat(pos, 1, 1, 1), c: col, id: b.id }); break;
        case 'window':
          add('frame', { m: mat(pos, 1, 1, 1), c: col, id: b.id });
          add('glass', { m: mat(pos, 1, 1, 1), c: null, id: b.id }); break;
        case 'windscreen': {
          const v = b.d === 3 ? 'wsLow' : b.w === 6 || b.d === 6 ? 'wsWide' : 'wsTall';
          add(`${v}:${isDarkGlass(b.color) ? 'dark' : 'clear'}`, { m: mat(pos, 1, 1, 1), c: null, id: b.id }); break;
        }
        case 'door':
          add('doorFrame', { m: mat(pos, 1, 1, 1), c: col, id: b.id });
          add('doorPanel', { m: mat(pos, 1, 1, 1), c: col, id: b.id });
          add('doorKnob', { m: mat(pos, 1, 1, 1), c: '#F2CD37', id: b.id });
          add('doorGlass', { m: mat(pos, 1, 1, 1), c: null, id: b.id }); break;
      }
      const top = (b.y + b.h) * PH + 0.09;
      for (const [x, z] of studCells(b)) {
        if (covered(x, b.y + b.h, z)) continue;
        add('stud', { m: new THREE.Matrix4().makeTranslation(x + 0.5, top, z + 0.5), c: col, id: b.id });
      }
    }

    const meshes = [], pickables = [];
    const color = new THREE.Color();
    for (const [kind, items] of Object.entries(kinds)) {
      const [gname, tint] = kind.split(':');
      const isScreen = gname.startsWith('ws');
      const isGlass = kind === 'glass' || kind === 'doorGlass' || isScreen;
      const material = isScreen ? (tint === 'dark' ? this.darkScreenMat : this.clearScreenMat) : isGlass ? this.glassMat : this.mat;
      const mesh = new THREE.InstancedMesh(this.geom(isScreen ? gname : kind), material, items.length);
      items.forEach((it, i) => {
        mesh.setMatrixAt(i, it.m);
        if (!isGlass) mesh.setColorAt(i, color.set(it.c));
      });
      mesh.castShadow = !isGlass;
      mesh.receiveShadow = true;
      mesh.userData.ids = items.map(it => it.id);
      meshes.push(mesh);
      if (kind !== 'stud') pickables.push(mesh);
    }
    return { meshes, pickables };
  }
}

// A quick "is this cell filled" test for a set of blocks.
export function coverTest(blocks) {
  const occ = new Set();
  for (const b of blocks) {
    const { W, D } = footprint(b);
    for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) for (let k = 0; k < b.h; k++) occ.add(key(b.x + i, b.y + k, b.z + j));
  }
  return (x, y, z) => occ.has(key(x, y, z));
}
