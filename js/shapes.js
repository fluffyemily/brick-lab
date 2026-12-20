// The "drawing blocks" he designs with. Each size is [w, d] in studs (optionally [w, d, h]),
// h is in plates (a brick is 3 plates).
const SMALL = [[1, 1], [2, 1], [4, 1], [2, 2], [4, 2]];
export const sizeLabel = ([w, d]) => `${Math.min(w, d)}×${Math.max(w, d)}`;

export const SHAPES = {
  brick:  { label: 'Brick',  h: 3, sizes: SMALL, def: 4, studs: true },
  plate:  { label: 'Plate',  h: 1, sizes: SMALL, def: 4, studs: true },
  tile:   { label: 'Tile',   h: 1, sizes: SMALL, def: 1, studs: false },
  floor:  { label: 'Floor',  h: 1, sizes: [[4, 4], [6, 4], [8, 6], [8, 8], [16, 8], [16, 16]], def: 3, studs: true },
  slope:  { label: 'Slope',  h: 3, sizes: [[1, 2], [2, 2]], def: 0, studs: 'back', rotates: true },
  arch:   { label: 'Arch',   h: 3, sizes: [[4, 1, 3], [6, 1, 6]], def: 0, studs: true },
  round:  { label: 'Round',  h: 3, sizes: [[1, 1]], def: 0, studs: true },
  wheel:  { label: 'Wheel',  h: 5, sizes: [[1, 2]], def: 0, studs: false, rotates: true },
  window: { label: 'Window', h: 6, sizes: [[2, 1]], def: 0, studs: true, rotates: true },
  door:   { label: 'Door',   h: 18, sizes: [[4, 1]], def: 0, studs: true, rotates: true },
  windscreen: { label: 'Screen', h: 4, sizes: [[4, 3, 4], [4, 2, 6], [6, 2, 6]], labels: ['Low', 'Tall', 'Wide'], def: 0, studs: false, rotates: true,
    hint: 'Black = dark glass. Other colours = clear glass.' },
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
    case 'floor': {
      // a big flat plate seen from above at an angle
      let inner = '';
      const q = (x, y, z) => [30 + (x - z) * 0.866 * 7, 30 + (x + z) * 0.5 * 7 - y * 7];
      const pp = a => a.map(p => q(...p).map(n => n.toFixed(1)).join(',')).join(' ');
      const w = 4, d = 4, h = 0.4, o = -2;
      inner += `<polygon points="${pp([[o, h, o], [o + w, h, o], [o + w, h, o + d], [o, h, o + d]])}" fill="${c}" stroke="#0005" stroke-width=".8"/>`;
      inner += `<polygon points="${pp([[o + w, 0, o], [o + w, h, o], [o + w, h, o + d], [o + w, 0, o + d]])}" fill="${c}"/><polygon points="${pp([[o + w, 0, o], [o + w, h, o], [o + w, h, o + d], [o + w, 0, o + d]])}" fill="#000" fill-opacity=".28"/>`;
      inner += `<polygon points="${pp([[o, 0, o + d], [o + w, 0, o + d], [o + w, h, o + d], [o, h, o + d]])}" fill="${c}"/><polygon points="${pp([[o, 0, o + d], [o + w, 0, o + d], [o + w, h, o + d], [o, h, o + d]])}" fill="#000" fill-opacity=".12"/>`;
      for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) {
        const [cx, cy] = q(o + i + 0.5, h, o + j + 0.5);
        inner += `<ellipse cx="${cx}" cy="${cy - 1}" rx="2.4" ry="1.4" fill="${c}" stroke="#0004" stroke-width=".5"/>`;
      }
      return svg(inner);
    }
    case 'arch':
      return svg(`<path d="M6 16 h48 v30 h-10 v-10 a14 12 0 0 0 -28 0 v10 h-10 z" fill="${c}" stroke="#0005" stroke-width=".8"/>
        <path d="M6 16 h48 v5 h-48 z" fill="#fff" fill-opacity=".18"/>
        ${[13, 25, 35, 47].map(x => `<rect x="${x - 4}" y="11" width="8" height="5" rx="1" fill="${c}" stroke="#0004" stroke-width=".6"/>`).join('')}`);
    case 'door':
      return svg(`<rect x="14" y="5" width="32" height="51" rx="2" fill="${c}" stroke="#0005"/>
        <rect x="19" y="10" width="22" height="46" fill="${c}"/><rect x="19" y="10" width="22" height="46" fill="#000" fill-opacity=".22"/>
        <rect x="22" y="14" width="16" height="12" rx="1" fill="#bfe6f7"/>
        <circle cx="36" cy="36" r="2.3" fill="#F2CD37" stroke="#0004"/>`);
    case 'windscreen': return windscreenIcon(0, c);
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
  const cell = Math.min(11, 50 / a), pw = a * cell, ph = b * cell;
  const x0 = 30 - pw / 2, y0 = 30 - ph / 2;
  let s = `<rect x="${x0}" y="${y0}" width="${pw}" height="${ph}" rx="2" fill="${c}" stroke="#0005"/>`;
  for (let i = 0; i < a; i++) for (let j = 0; j < b; j++)
    s += `<circle cx="${x0 + cell * (i + 0.5)}" cy="${y0 + cell * (j + 0.5)}" r="${(cell * 0.31).toFixed(2)}" fill="${c}" stroke="#0004" stroke-width="${cell < 8 ? 0.4 : 1}"/>`;
  return svg(s);
}

// Windscreens are see-through: black paints them dark, anything else clear.
export const isDarkGlass = c => ['black', 'dgray', 'darkblue', 'brown', 'tblack'].includes(c);

export function windscreenIcon(variant, c) {
  const glass = isDarkGlass(c) ? '#3a4148' : '#bfe6f7';
  const edge = isDarkGlass(c) ? '#1b2a34' : '#5aa9cf';
  if (variant === 0) // low and sloped
    return svg(`<path d="M8 44 L22 18 H52 L52 26 L38 44 Z" fill="${glass}" fill-opacity=".85" stroke="${edge}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M26 22 H46 L34 38" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="2.5" stroke-linecap="round"/>`);
  const wide = variant === 2;
  const x0 = wide ? 4 : 12, x1 = wide ? 56 : 48;
  return svg(`<rect x="${x0}" y="12" width="${x1 - x0}" height="34" rx="3" fill="${glass}" fill-opacity=".85" stroke="${edge}" stroke-width="2"/>
    <rect x="${x0}" y="44" width="${x1 - x0}" height="5" fill="${edge}" fill-opacity=".5"/>
    <path d="M${x0 + 6} 18 l8 0 l-10 14" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="2.5" stroke-linecap="round"/>`);
}
