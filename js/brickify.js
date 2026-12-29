// Brick layout engine: turns a design into real parts and a step-by-step build order.
// Pure JavaScript (no 3D), so it can run in a background worker.
import { cellsOf, studCells, footprint, key } from './blocks.js';
import { BRICK_SIZES, PLATE_SIZES, TILE_SIZES, partType } from './parts.js';
import { isDarkGlass } from './shapes.js';
import { baseParts } from './bases.js';

// Shapes that are already a real part: they're kept exactly as designed.
const KEEP = new Set(['slope', 'arch', 'round', 'wheel', 'window', 'door', 'floor', 'windscreen']);
const MAX_STEP = 4;   // parts per step

function rngFrom(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Every size in both orientations, biggest first.
function orient(sizes, h) {
  const out = [];
  for (const [a, b] of sizes) {
    out.push({ w: a, d: b, h });
    if (a !== b) out.push({ w: b, d: a, h });
  }
  return out.sort((p, q) => q.w * q.d - p.w * p.d);
}
const BRICKS = orient(BRICK_SIZES, 3);
const PLATES = orient(PLATE_SIZES, 1);
const TILES = orient(TILE_SIZES, 1);

// `base` is { plates, unit } when there's more than the plain single baseplate; those plates become parts to lay down first.
export function makePlan(blocks, base = null) {
  // 1. Split the design into kept parts and "voxels" (single stud × single plate cells) to re-lay.
  const vox = new Map();
  const kept = [];
  for (const b of blocks) {
    if (KEEP.has(b.shape)) {
      const k = { ...b };
      if (k.shape === 'windscreen') k.color = isDarkGlass(k.color) ? 'tblack' : 'tclear';
      kept.push(k);
      continue;
    }
    for (const [x, y, z] of cellsOf(b)) vox.set(key(x, y, z), { x, y, z, color: b.color, tile: b.shape === 'tile' });
  }
  const keptOcc = new Set();
  for (const k of kept) for (const c of cellsOf(k)) keptOcc.add(key(...c));
  // A tile with something sitting on it has to be a plate instead (tiles have no studs).
  for (const v of vox.values()) {
    const above = key(v.x, v.y + 1, v.z);
    if (v.tile && (vox.has(above) || keptOcc.has(above))) v.tile = false;
  }

  // 2. Try several layouts and keep the strongest (fewest loose parts), then the one with fewest parts.
  const attempts = vox.size > 4000 ? 3 : vox.size > 1500 ? 6 : 12;
  let best = null;
  for (let a = 0; a < attempts; a++) {
    const parts = layout(vox, kept, rngFrom(1013 + a * 7919), a);
    const ev = evaluate(parts, base);
    const score = ev.looseIds.length * 1000 + parts.length;
    if (!best || score < best.score) best = { score, parts, ev };
  }

  // 3. Work out the build order.
  const steps = makeSteps(best.parts, best.ev);
  if (base) {
    const plates = baseParts(base.plates, base.unit).map((p, i) => ({ ...p, id: best.parts.length + i }));
    steps.unshift(...plates.map(p => [p.id]));
    best.parts.push(...plates);
  }
  return {
    parts: best.parts,
    steps,
    loose: best.ev.looseIds,
    useBase: best.ev.useBase,
  };
}

function layout(vox, kept, rng, attempt) {
  const parts = kept.map((k, i) => ({ ...k, id: i, type: partType(k.shape, k.w, k.d) }));
  const owner = new Map();
  for (const p of parts) for (const c of cellsOf(p)) owner.set(key(...c), p.id);

  const layers = new Map();
  for (const v of vox.values()) {
    if (!layers.has(v.y)) layers.set(v.y, []);
    layers.get(v.y).push(v);
  }
  const ys = [...layers.keys()].sort((a, b) => a - b);

  // Later tries mix sizes up much more, which finds joints the tidy layouts miss.
  const wild = attempt >= 4 ? 20 : attempt === 2 ? 14 : 1.5;
  const free = (x, y, z, color, tile) => {
    const v = vox.get(key(x, y, z));
    return v && v.color === color && v.tile === tile && !owner.has(key(x, y, z));
  };
  const fits = (x0, y, z0, s, color, tile) => {
    for (let k = 0; k < s.h; k++) for (let i = 0; i < s.w; i++) for (let j = 0; j < s.d; j++)
      if (!free(x0 + i, y + k, z0 + j, color, tile)) return false;
    return true;
  };

  for (const y of ys) {
    // Change the scan direction from course to course so joints don't line up (the "brick wall" overlap).
    const course = Math.floor(y / 3);
    const flipX = (course + attempt) % 2 === 1;
    const flipZ = ((course >> 1) + attempt) % 2 === 1;
    const xMajor = (course + (attempt >> 1)) % 2 === 0;
    const cells = layers.get(y).slice().sort((p, q) => {
      const ax = flipX ? -p.x : p.x, bx = flipX ? -q.x : q.x;
      const az = flipZ ? -p.z : p.z, bz = flipZ ? -q.z : q.z;
      return xMajor ? (ax - bx || az - bz) : (az - bz || ax - bx);
    });

    for (const v of cells) {
      if (owner.has(key(v.x, y, v.z))) continue;
      // Where a brick fits, use a brick (that's what a kid expects); plates only for thin bits.
      const groups = v.tile ? [TILES] : [BRICKS, PLATES];
      let bestPick = null;
      for (const options of groups) {
        for (const s of options) {
          for (let ox = 0; ox < s.w; ox++) for (let oz = 0; oz < s.d; oz++) {
            const x0 = v.x - ox, z0 = v.z - oz;
            if (!fits(x0, y, z0, s, v.color, v.tile)) continue;
            const sc = score(x0, y, z0, s, owner, parts, rng, wild);
            if (!bestPick || sc > bestPick.sc) bestPick = { sc, x0, z0, s };
          }
        }
        if (bestPick) break;
      }
      const { x0, z0, s } = bestPick; // a 1×1 plate always fits, so there's always a pick
      const shape = s.h === 3 ? 'brick' : v.tile ? 'tile' : 'plate';
      const p = { id: parts.length, shape, x: x0, y, z: z0, w: s.w, d: s.d, h: s.h, rot: 0, color: v.color, type: partType(shape, s.w, s.d) };
      parts.push(p);
      for (const c of cellsOf(p)) owner.set(key(...c), p.id);
    }
  }
  return parts;
}

function score(x0, y, z0, s, owner, parts, rng, wild) {
  const area = s.w * s.d;
  let sc = area * (s.h === 3 ? 3 : 1.2); // bigger parts, and bricks over stacks of plates
  const below = new Set(), above = new Set();
  for (let i = 0; i < s.w; i++) for (let j = 0; j < s.d; j++) {
    const b = owner.get(key(x0 + i, y - 1, z0 + j));
    if (b !== undefined) below.add(b);
    const a = owner.get(key(x0 + i, y + s.h, z0 + j));
    if (a !== undefined) above.add(a);
  }
  // Reward bridging across two or more parts (that's what makes it strong).
  if (below.size >= 2) sc += 5 * (below.size - 1);
  if (above.size >= 2) sc += 5 * (above.size - 1);
  // Discourage sitting exactly on top of an identical footprint (makes weak towers).
  if (below.size === 1) {
    const b = parts[[...below][0]];
    const f = footprint(b);
    if (b.x === x0 && b.z === z0 && f.W === s.w && f.D === s.d) sc -= 3;
  }
  return sc + rng() * wild;
}

// Which parts are held together by studs, and which aren't.
function evaluate(parts, base) {
  const owner = new Map();
  for (const p of parts) for (const c of cellsOf(p)) owner.set(key(...c), p.id);
  const useBase = !!base || parts.some(p => p.y === 0 && p.shape !== 'wheel');
  const adj = new Map(parts.map(p => [p.id, new Set()]));
  const link = (a, b) => { adj.get(a).add(b); adj.get(b).add(a); };
  for (const p of parts) {
    if (p.shape === 'wheel') continue;
    for (const [x, z] of studCells(p)) {
      const o = owner.get(key(x, p.y + p.h, z));
      if (o === undefined) continue;
      const q = parts[o];
      if (q.y === p.y + p.h && q.shape !== 'wheel') link(p.id, o);
    }
  }
  // Find the main group: everything on the baseplate, or else the biggest group.
  const seen = new Set();
  const groups = [];
  for (const p of parts) {
    if (p.shape === 'wheel' || seen.has(p.id)) continue;
    const g = [];
    const stack = [p.id];
    seen.add(p.id);
    while (stack.length) {
      const id = stack.pop();
      g.push(id);
      for (const n of adj.get(id)) if (!seen.has(n)) { seen.add(n); stack.push(n); }
    }
    groups.push(g);
  }
  let main = [];
  if (useBase) {
    // with a baseplate, every group that stands on it counts as held on (on a smooth road it can't fall off either)
    main = groups.filter(g => g.some(id => parts[id].y === 0)).flat();
  } else {
    main = groups.sort((a, b) => b.length - a.length)[0] || [];
  }
  const inMain = new Set(main);
  // A group that doesn't touch anything else (like a car parked next to a house) is its own model, not loose.
  // Loose means: pressed up against another part of the build without studs holding it on.
  const groupOf = new Map();
  groups.forEach((g, i) => g.forEach(id => groupOf.set(id, i)));
  const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  // Gather groups that press against each other. If none of them is held by the baseplate, the biggest is the model itself.
  const met = new Set();
  groups.forEach((_, start) => {
    if (met.has(start)) return;
    met.add(start);
    const bunch = [start];
    for (let i = 0; i < bunch.length; i++)
      for (const id of groups[bunch[i]]) for (const [x, y, z] of cellsOf(parts[id])) for (const [dx, dy, dz] of N6) {
        const o = owner.get(key(x + dx, y + dy, z + dz));
        const g = o === undefined ? undefined : groupOf.get(o); // wheels have no group
        if (g !== undefined && !met.has(g)) { met.add(g); bunch.push(g); }
      }
    if (bunch.some(g => inMain.has(groups[g][0]))) return;
    const biggest = bunch.reduce((m, g) => (groups[g].length > groups[m].length ? g : m));
    groups[biggest].forEach(id => inMain.add(id));
  });
  const looseIds = parts.filter(p => p.shape !== 'wheel' && !inMain.has(p.id)).map(p => p.id);
  return { useBase, adj, looseIds };
}

// Finish one model before starting the next: parts belong together if they're joined or close to each other.
function clusters(parts, ev) {
  const seen = new Set(), groups = [];
  for (const p of parts) {
    if (seen.has(p.id)) continue;
    const g = { ids: [p.id], x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    seen.add(p.id);
    for (let i = 0; i < g.ids.length; i++) {
      const q = parts[g.ids[i]], f = footprint(q);
      g.x0 = Math.min(g.x0, q.x); g.x1 = Math.max(g.x1, q.x + f.W);
      g.z0 = Math.min(g.z0, q.z); g.z1 = Math.max(g.z1, q.z + f.D);
      for (const n of ev.adj.get(q.id)) if (!seen.has(n)) { seen.add(n); g.ids.push(n); }
    }
    groups.push(g);
  }
  const root = groups.map((_, i) => i);
  const find = i => { while (root[i] !== i) i = root[i]; return i; };
  const NEAR = 6;
  groups.forEach((a, i) => {
    for (let j = 0; j < i; j++) {
      const b = groups[j];
      if (a.x0 - b.x1 <= NEAR && b.x0 - a.x1 <= NEAR && a.z0 - b.z1 <= NEAR && b.z0 - a.z1 <= NEAR) root[find(i)] = find(j);
    }
  });
  const out = new Map();
  groups.forEach((g, i) => { const r = find(i); if (!out.has(r)) out.set(r, []); out.get(r).push(...g.ids.map(id => parts[id])); });
  return [...out.values()].map(c => c.sort((a, b) => a.id - b.id));
}

const makeSteps = (parts, ev) => clusters(parts, ev).flatMap(c => stepsFor(c, parts, ev));

function stepsFor(chunk, parts, ev) {
  const body = chunk.filter(p => p.shape !== 'wheel');
  const wheels = chunk.filter(p => p.shape === 'wheel');
  const placed = new Set();
  const steps = [];
  const centre = p => { const f = footprint(p); return [p.x + f.W / 2, p.z + f.D / 2]; };
  const big = p => { const f = footprint(p); return f.W * f.D >= 16; };

  // The lowest layer of each separate chunk of model (e.g. a car's chassis) can be laid down straight away,
  // even before the bricks that join its pieces together. Bits that hang underneath wait for what holds them.
  const groupMinY = new Map();
  for (const p of body) {
    if (groupMinY.has(p.id)) continue;
    const g = [p.id], seen = new Set(g);
    for (let i = 0; i < g.length; i++) for (const n of ev.adj.get(g[i])) if (!seen.has(n)) { seen.add(n); g.push(n); }
    const minY = Math.min(...g.map(id => parts[id].y));
    g.forEach(id => groupMinY.set(id, minY));
  }
  const holdsBelow = p => [...ev.adj.get(p.id)].some(o => parts[o].y < p.y);

  while (placed.size < body.length) {
    const todo = body.filter(p => !placed.has(p.id));
    let ready = todo.filter(p =>
      (ev.useBase && p.y === 0) ||
      [...ev.adj.get(p.id)].some(o => placed.has(o)) ||
      (!holdsBelow(p) && p.y === groupMinY.get(p.id)));
    if (!ready.length) {
      // Start a new piece of the model from its lowest part.
      const minY = Math.min(...todo.map(p => p.y));
      ready = todo.filter(p => p.y === minY).slice(0, 1);
    }
    const minY = Math.min(...ready.map(p => p.y));
    const layer = ready.filter(p => p.y === minY).sort((a, b) => a.z - b.z || a.x - b.x);

    // Big plates go two to a step; otherwise up to 4 parts that are close together.
    const first = layer.find(big) || layer[0];
    const step = [first];
    if (big(first)) {
      const other = layer.find(p => p !== first && big(p));
      if (other) step.push(other);
    } else {
      const [cx, cz] = centre(first);
      const near = layer.filter(p => p !== first && !big(p))
        .sort((a, b) => {
          const [ax, az] = centre(a), [bx, bz] = centre(b);
          return Math.hypot(ax - cx, az - cz) - Math.hypot(bx - cx, bz - cz);
        });
      step.push(...near.slice(0, MAX_STEP - 1));
    }
    step.forEach(p => placed.add(p.id));
    steps.push(step.map(p => p.id));
  }

  // Wheels go on last.
  const ws = wheels.slice().sort((a, b) => a.z - b.z || a.x - b.x);
  for (let i = 0; i < ws.length; i += MAX_STEP) steps.push(ws.slice(i, i + MAX_STEP).map(p => p.id));
  return steps;
}
