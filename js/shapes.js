// The "drawing blocks" he designs with. Sizes are [w, d] in studs, h in plates (a brick is 3 plates).
export const SIZES = [[1, 1], [2, 1], [4, 1], [2, 2], [4, 2]];
export const sizeLabel = ([w, d]) => `${Math.min(w, d)}×${Math.max(w, d)}`;

export const SHAPES = {
  brick:  { label: 'Brick',  h: 3, sizes: [0, 1, 2, 3, 4], studs: true },
  plate:  { label: 'Plate',  h: 1, sizes: [0, 1, 2, 3, 4], studs: true },
  tile:   { label: 'Tile',   h: 1, sizes: [0, 1, 2, 3, 4], studs: false },
  slope:  { label: 'Slope',  h: 3, sizes: [0, 1], studs: false, rotates: true },
  round:  { label: 'Round',  h: 3, fixed: [1, 1], studs: true },
  wheel:  { label: 'Wheel',  h: 5, fixed: [1, 2], studs: false, rotates: true },
  window: { label: 'Window', h: 6, fixed: [2, 1], studs: true, rotates: true },
};

// ---------- icons (small isometric drawings, tinted with the chosen colour) ----------
const S = 15;
const P = (x, y, z) => [30 + (x - z) * 0.866 * S, 34 + (x + z) * 0.5 * S - y * S];
const pts = arr => arr.map(p => P(...p).map(n => n.toFixed(1)).join(',')).join(' ');
const poly = (arr, fill, shade = 0) =>
  `<polygon points="${pts(arr)}" fill="${fill}" stroke="#0005" stroke-width="0.8" stroke-linejoin="round"/>` +
  (shade ? `<polygon points="${pts(arr)}" fill="#000" fill-opacity="${shade}"/>` : '');

function stud(x, y, z, c) {
  const [cx, cy] = P(x, y, z);
  const rx = 0.3 * S * 1.25, ry = rx * 0.55, lift = 0.22 * S;
  return `<rect x="${cx - rx}" y="${cy - lift}" width="${2 * rx}" height="${lift}" fill="${c}"/>` +
    `<rect x="${cx - rx}" y="${cy - lift}" width="${2 * rx}" height="${lift}" fill="#000" fill-opacity=".2"/>` +
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${c}"/>` +
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#000" fill-opacity=".2"/>` +
    `<ellipse cx="${cx}" cy="${cy - lift}" rx="${rx}" ry="${ry}" fill="${c}" stroke="#0004" stroke-width=".6"/>`;
}

function isoBox(w, h, d, c, studs) {
  const ox = -w / 2, oz = -d / 2, oy = -h / 2;
  const q = (x, y, z) => [x + ox, y + oy, z + oz];
  let s = poly([q(0, h, 0), q(w, h, 0), q(w, h, d), q(0, h, d)], c) +
    poly([q(w, 0, 0), q(w, h, 0), q(w, h, d), q(w, 0, d)], c, 0.28) +
    poly([q(0, 0, d), q(w, 0, d), q(w, h, d), q(0, h, d)], c, 0.12);
  if (studs) for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) s += stud(...q(i + 0.5, h, j + 0.5), c);
  return s;
}

const svg = inner => `<svg viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;

export function shapeIcon(shape, c) {
  switch (shape) {
    case 'brick': return svg(isoBox(2, 1.2, 1, c, true));
    case 'plate': return svg(isoBox(2, 0.4, 1, c, true));
    case 'tile': return svg(isoBox(2, 0.4, 1, c, false));
    case 'slope': {
      const w = 2, h = 1.4, d = 1.6, ox = -1, oy = -0.7, oz = -0.8;
      const q = (x, y, z) => [x + ox, y + oy, z + oz];
      return svg(poly([q(0, h, 0), q(w, h, 0), q(w, 0, d), q(0, 0, d)], c, 0.05) +
        poly([q(w, 0, 0), q(w, h, 0), q(w, 0, d)], c, 0.28));
    }
    case 'round':
      return svg(`<rect x="19" y="20" width="22" height="20" fill="${c}"/><rect x="19" y="20" width="22" height="20" fill="#000" fill-opacity=".15"/>
        <ellipse cx="30" cy="40" rx="11" ry="5" fill="${c}"/><ellipse cx="30" cy="40" rx="11" ry="5" fill="#000" fill-opacity=".15"/>
        <ellipse cx="30" cy="20" rx="11" ry="5" fill="${c}" stroke="#0005" stroke-width=".8"/>
        <rect x="25" y="15" width="10" height="5" fill="${c}"/><ellipse cx="30" cy="15" rx="5" ry="2.4" fill="${c}" stroke="#0005" stroke-width=".6"/>`);
    case 'wheel':
      return svg(`<circle cx="30" cy="30" r="21" fill="#1B2A34"/><circle cx="30" cy="30" r="16" fill="#2c3d48"/>
        <circle cx="30" cy="30" r="10" fill="${c}" stroke="#0005"/><circle cx="30" cy="30" r="3" fill="#0006"/>`);
    case 'window':
      return svg(`<rect x="12" y="8" width="36" height="44" rx="2" fill="${c}" stroke="#0005"/>
        <rect x="17" y="13" width="26" height="34" fill="#bfe6f7" stroke="#0003"/>
        <path d="M21 17 l6 0 l-8 12 z" fill="#fff" fill-opacity=".7"/>`);
  }
  return '';
}

export function sizeIcon([w, d], c) {
  const a = Math.max(w, d), b = Math.min(w, d);
  const cell = 11, pw = a * cell, ph = b * cell;
  const x0 = 30 - pw / 2, y0 = 30 - ph / 2;
  let s = `<rect x="${x0}" y="${y0}" width="${pw}" height="${ph}" rx="2" fill="${c}" stroke="#0005"/>`;
  for (let i = 0; i < a; i++) for (let j = 0; j < b; j++)
    s += `<circle cx="${x0 + cell * (i + 0.5)}" cy="${y0 + cell * (j + 0.5)}" r="3.4" fill="${c}" stroke="#0004"/>`;
  return svg(s);
}
