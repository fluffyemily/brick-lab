// Common brick colours (approximate real-world shades).
export const COLORS = [
  { id: 'red', hex: '#C91A09' },
  { id: 'orange', hex: '#FE8A18' },
  { id: 'yellow', hex: '#F2CD37' },
  { id: 'lime', hex: '#BBE90B' },
  { id: 'green', hex: '#237841' },
  { id: 'azure', hex: '#36AEBF' },
  { id: 'blue', hex: '#0055BF' },
  { id: 'darkblue', hex: '#0A3463' },
  { id: 'purple', hex: '#81007B' },
  { id: 'pink', hex: '#E4ADC8' },
  { id: 'tan', hex: '#E4CD9E' },
  { id: 'brown', hex: '#582A12' },
  { id: 'white', hex: '#F4F4F4' },
  { id: 'lgray', hex: '#A0A5A9' },
  { id: 'dgray', hex: '#6C6E68' },
  { id: 'black', hex: '#1B2A34' },
];

// see-through colours used for windscreens, and baseplate green (not offered as paint)
const byId = { ...Object.fromEntries(COLORS.map(c => [c.id, c.hex])), tclear: '#d8f0ff', tblack: '#3a4148', bgreen: '#4B9F4A' };
export const colorHex = id => byId[id] || '#C91A09';
