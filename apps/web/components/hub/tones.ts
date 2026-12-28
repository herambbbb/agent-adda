/** Sky, land in the light, the light itself, and the ground the words stand on: dark enough for white. */
export const TONES = [
  { sky: '#4a3fc4', ground: '#1b1a4b', mid: '#a59bff', light: '#ffc07a' }, { sky: '#0f7a5c', ground: '#0a3529', mid: '#6fdcab', light: '#fbe98c' },
  { sky: '#c2334f', ground: '#4c1023', mid: '#ff93a0', light: '#ffd08a' }, { sky: '#0a6fa8', ground: '#062f49', mid: '#62c4f2', light: '#ffe39a' },
  { sky: '#8a35ad', ground: '#371247', mid: '#d596f7', light: '#ffd98a' }, { sky: '#c65a1c', ground: '#4a200a', mid: '#ffae70', light: '#ffe6ac' },
  { sky: '#2b7f86', ground: '#0d333b', mid: '#86d8d2', light: '#ffe79c' }, { sky: '#6b7f1e', ground: '#2b330f', mid: '#c3d866', light: '#fbf8bc' },
  { sky: '#3557d6', ground: '#101f58', mid: '#8fb0ff', light: '#ffe08a' }, { sky: '#b0306f', ground: '#43112c', mid: '#ff94c4', light: '#ffd790' },
  { sky: '#4b5a74', ground: '#1b2333', mid: '#a9bddb', light: '#ffb199' },
];
export const toneOf = (seed: number) => TONES[seed % TONES.length];

export const PLACES = ['peaks', 'sea', 'dunes', 'city', 'planet', 'pines'] as const;
export type Place = (typeof PLACES)[number];
