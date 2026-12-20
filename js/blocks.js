// Pure helpers about blocks (no 3D library), shared by the studio, the renderer and the brick-layout engine.
// A block: { shape, x, y, z, w, d, h, rot, color }  — x/z in studs, y and h in plates, w along local x, d along local z.
import { SHAPES } from './shapes.js';

export const key = (x, y, z) => `${x},${y},${z}`;

export function footprint(b) {
  return b.rot % 2 ? { W: b.d, D: b.w } : { W: b.w, D: b.d };
}

export function* cellsOf(b) {
  const { W, D } = footprint(b);
  for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) for (let k = 0; k < b.h; k++)
    yield [b.x + i, b.y + k, b.z + j];
}

// World cells (x, z) on top of the block that have studs.
export function studCells(b) {
  const s = SHAPES[b.shape];
  if (!s || !s.studs) return [];
  const { W, D } = footprint(b);
  const out = [];
  if (s.studs === 'back') {
    // Slopes: only the flat back row (local z = 0) has studs, and only when the slope is 2 deep.
    if (b.d < 2) return out;
    for (let i = 0; i < b.w; i++) {
      const [lx, lz] = [i, 0];
      // rotate local cell (lx, lz) inside a w×d box by rot quarter-turns (same as the 3D rotation)
      let x = lx, z = lz, w = b.w, d = b.d;
      for (let r = 0; r < b.rot % 4; r++) { [x, z] = [z, w - 1 - x]; [w, d] = [d, w]; }
      out.push([b.x + x, b.z + z]);
    }
    return out;
  }
  for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) out.push([b.x + i, b.z + j]);
  return out;
}
