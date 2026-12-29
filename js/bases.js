// Baseplates: a design sits on one or more square plates laid out on a grid. No 3D in here, so the layout engine can use it too.
// A plate: { i, j, kind, rot } where i/j are grid places (may be negative) and every plate is `unit` studs wide.
// Road plates copy the real 32×32 ones: 6 studs of grass at each edge and a smooth road with no studs.
export const ROAD_UNIT = 32;
export const MAX_BASES = 16;
const VERGE = 6;

export const BASE_KINDS = {
  green:    { label: 'Green',    ends: [] },
  straight: { label: 'Straight', ends: [0, 2] },
  curve:    { label: 'Curve',    ends: [0, 1] },
  tee:      { label: 'T-road',   ends: [0, 1, 2] },
  cross:    { label: 'Crossing', ends: [0, 1, 2, 3] },
};
// Sides in the order a quarter-turn moves them: back (-z), left (-x), front (+z), right (+x).
const SIDES = [[0, -1], [-1, 0], [0, 1], [1, 0]];

export const platesOf = design =>
  design.plates?.length ? design.plates.map(p => ({ ...p })) : [{ i: 0, j: 0, kind: 'green', rot: 0 }];
// More than the plain single baseplate the app started with?
export const isExtended = plates => plates.length > 1 || plates.some(p => p.kind !== 'green');
export const isRoad = kind => kind !== 'green';

const at = (plates, i, j) => plates.find(p => p.i === i && p.j === j);
const roadAt = (kind, rot, side) => BASE_KINDS[kind].ends.some(e => (e + rot) % 4 === side);

export function boundsOf(plates, unit) {
  const is = plates.map(p => p.i), js = plates.map(p => p.j);
  return { x0: Math.min(...is) * unit, z0: Math.min(...js) * unit, x1: (Math.max(...is) + 1) * unit, z1: (Math.max(...js) + 1) * unit };
}

// Empty places next to a plate, where another could go.
export function emptySpots(plates) {
  if (plates.length >= MAX_BASES) return [];
  const out = new Map();
  for (const p of plates) for (const [di, dj] of SIDES) {
    const i = p.i + di, j = p.j + dj;
    if (!at(plates, i, j)) out.set(`${i},${j}`, { i, j });
  }
  return [...out.values()];
}

// The way round that joins up best with the roads next door.
export function bestTurn(plates, kind, i, j) {
  if (!plates.length) return 0;
  let best = 0, bestScore = -Infinity;
  const mi = plates.reduce((t, p) => t + p.i, 0) / plates.length, mj = plates.reduce((t, p) => t + p.j, 0) / plates.length;
  for (let rot = 0; rot < 4; rot++) {
    let sc = 0;
    SIDES.forEach(([di, dj], side) => {
      const n = at(plates, i + di, j + dj);
      const mine = roadAt(kind, rot, side);
      // An open end is better pointing back towards the rest, so tracks curl round into a loop.
      if (!n) { if (mine) sc += 0.1 * (di * (mi - i) + dj * (mj - j)); return; }
      const theirs = roadAt(n.kind, n.rot, (side + 2) % 4);
      if (mine && theirs) sc += 3;
      else if (mine !== theirs) sc -= isRoad(n.kind) ? 2 : 1;
    });
    if (sc > bestScore) { bestScore = sc; best = rot; }
  }
  return best;
}

// Does the cell at (x, z) inside a plate have a stud?
export function hasStud(kind, rot, x, z, unit) {
  if (kind === 'green') return true;
  for (let r = 0; r < rot % 4; r++) [x, z] = [unit - 1 - z, x]; // undo the turn
  const mid = v => v >= VERGE && v < unit - VERGE;
  switch (kind) {
    case 'straight': return !mid(x);
    case 'curve': { const r = Math.hypot(x + 0.5, z + 0.5); return r < VERGE - 0.5 || r > unit - VERGE + 0.5; }
    case 'tee': return !(mid(x) || (x < VERGE && mid(z)));
    case 'cross': return !(mid(x) || mid(z));
  }
  return true;
}

export function studAt(plates, unit, x, z) {
  const p = at(plates, Math.floor(x / unit), Math.floor(z / unit));
  return !!p && hasStud(p.kind, p.rot, x - p.i * unit, z - p.j * unit, unit);
}

// Baseplates as parts for the instructions, in an order where each one joins the last ones.
export function baseParts(plates, unit) {
  const todo = plates.slice().sort((a, b) => a.j - b.j || a.i - b.i);
  const out = [];
  while (todo.length) {
    let k = todo.findIndex(p => out.some(q => Math.abs(p.i - q.i) + Math.abs(p.j - q.j) === 1));
    if (k < 0) k = 0;
    out.push(todo.splice(k, 1)[0]);
  }
  return out.map(p => ({
    shape: 'base', kind: p.kind, type: `base-${unit}x${unit}-${p.kind}`, color: 'bgreen',
    x: p.i * unit, y: 0, z: p.j * unit, w: unit, d: unit, h: 0, rot: p.rot,
  }));
}

// Swap small baseplates for big ones that cover the same ground. Returns the new plates and how far to slide the bricks.
export function growPlates(plates, unit) {
  if (plates.length === 1) {
    const off = (ROAD_UNIT - unit) / 2;
    return { plates: [{ i: 0, j: 0, kind: 'green', rot: 0 }], dx: off - plates[0].i * unit, dz: off - plates[0].j * unit };
  }
  const spots = new Map();
  for (const p of plates)
    for (let i = Math.floor(p.i * unit / ROAD_UNIT); i * ROAD_UNIT < (p.i + 1) * unit; i++)
      for (let j = Math.floor(p.j * unit / ROAD_UNIT); j * ROAD_UNIT < (p.j + 1) * unit; j++)
        spots.set(`${i},${j}`, { i, j, kind: 'green', rot: 0 });
  return { plates: [...spots.values()], dx: 0, dz: 0 };
}

// Small picture of a plate from above, for buttons.
export function baseIcon(kind) {
  const t = '#6C6E68', d = 'stroke="#fff" stroke-width="2" stroke-dasharray="5 4" fill="none"';
  const road = {
    green: Array.from({ length: 16 }, (_, k) => `<circle cx="${12 + (k % 4) * 12}" cy="${12 + (k >> 2) * 12}" r="3" fill="#63b862"/>`).join(''),
    straight: `<rect x="15" y="4" width="30" height="52" fill="${t}"/><path d="M30 5 V55" ${d}/>`,
    curve: `<path d="M45 4 A41 41 0 0 1 4 45 V15 A11 11 0 0 0 15 4 Z" fill="${t}"/><path d="M30 5 A26 26 0 0 1 5 30" ${d}/>`,
    tee: `<path d="M15 4 H45 V56 H15 V45 H4 V15 H15 Z" fill="${t}"/><path d="M30 5 V55 M5 30 H28" ${d}/>`,
    cross: `<path d="M15 4 H45 V15 H56 V45 H45 V56 H15 V45 H4 V15 H15 Z" fill="${t}"/><path d="M30 5 V55 M5 30 H55" ${d}/>`,
  }[kind];
  return `<svg viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="52" height="52" rx="3" fill="#4B9F4A" stroke="#0005"/>${road}</svg>`;
}
