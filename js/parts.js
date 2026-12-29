// The real parts the app builds with. Part numbers are the common design IDs (as used on BrickLink / Rebrickable).
// Sizes are [w, d] in studs with w <= d; h is in plates.

export const BRICK_SIZES = [[1, 1], [1, 2], [1, 4], [1, 6], [2, 2], [2, 4]];
export const PLATE_SIZES = [[1, 1], [1, 2], [1, 4], [1, 6], [2, 2], [2, 4], [2, 6], [4, 4], [4, 6]];
export const TILE_SIZES = [[1, 1], [1, 2], [1, 4], [2, 2]];

const dims = (w, d) => `${Math.min(w, d)}×${Math.max(w, d)}`;
const dkey = (w, d) => `${Math.min(w, d)}x${Math.max(w, d)}`;

const NUMBERS = {
  'brick-1x1': '3005', 'brick-1x2': '3004', 'brick-1x4': '3010', 'brick-1x6': '3009', 'brick-2x2': '3003', 'brick-2x4': '3001',
  'plate-1x1': '3024', 'plate-1x2': '3023', 'plate-1x4': '3710', 'plate-1x6': '3666', 'plate-2x2': '3022', 'plate-2x4': '3020',
  'plate-2x6': '3795', 'plate-4x4': '3031', 'plate-4x6': '3032', 'plate-6x8': '3036', 'plate-8x8': '41539', 'plate-8x16': '92438',
  'plate-16x16': '91405',
  'tile-1x1': '3070', 'tile-1x2': '3069', 'tile-1x4': '2431', 'tile-2x2': '3068',
  'slope-1x2': '3040', 'slope-2x2': '3039',
  'round-1x1': '3062',
  'arch-1x4': '3659', 'arch-1x6': '15254',
  'window-1x2': '60592 + 60601',
  'door-1x4': '60596 + 60623',
  'base-16x16-green': '3867', 'base-32x32-green': '3811',
  'base-32x32-straight': '44336', 'base-32x32-curve': '44342', 'base-32x32-tee': '44341', 'base-32x32-cross': '44343',
  'wheel-1x2': '',
  'windscreen-3x4': '2437', 'windscreen-2x4': '3823', 'windscreen-2x6': '4176',
};

const ROAD_NAMES = { straight: 'straight', curve: 'curve', tee: 'T-junction', cross: 'crossroads' };

// type id for a part, from its shape and size
export function partType(shape, w, d) {
  const s = shape === 'floor' ? 'plate' : shape;
  return `${s}-${dkey(w, d)}`;
}

export function partName(type) {
  const [s, sz, kind] = type.split('-');
  const [a, b] = sz.split('x').map(Number);
  const d = dims(a, b);
  switch (s) {
    case 'base': return kind === 'green' ? `Baseplate ${d}` : `Road baseplate ${d}, ${ROAD_NAMES[kind]}`;
    case 'brick': return `Brick ${d}`;
    case 'plate': return `Plate ${d}`;
    case 'tile': return `Tile ${d}`;
    case 'slope': return `Slope 45° ${b}×${a}`;
    case 'round': return 'Round brick 1×1';
    case 'arch': return b === 6 ? 'Arch 1×6×2' : 'Arch 1×4';
    case 'window': return 'Window 1×2×2 + glass';
    case 'door': return 'Door frame 1×4×6 + door';
    case 'wheel': return 'Small wheel + tyre';
    case 'windscreen': return a === 3 ? 'Windscreen 3×4×1⅓ (low)' : b === 6 ? 'Windscreen 2×6×2 (wide)' : 'Windscreen 2×4×2 (tall)';
  }
  return type;
}

export const partNumber = type => NUMBERS[type] ?? '';

// Colour names as they appear in part shops.
export const COLOR_NAMES = {
  red: 'Red', orange: 'Orange', yellow: 'Yellow', lime: 'Lime', green: 'Green', azure: 'Medium Azure',
  blue: 'Blue', darkblue: 'Dark Blue', purple: 'Magenta', pink: 'Bright Pink', tan: 'Tan', brown: 'Reddish Brown',
  white: 'White', lgray: 'Light Bluish Gray', dgray: 'Dark Bluish Gray', black: 'Black',
  tclear: 'Trans-Clear', tblack: 'Trans-Black',
  bgreen: 'Green',
};
