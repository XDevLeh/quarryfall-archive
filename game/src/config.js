// Quarryfall's constants and block catalogue. Every name, colour and block is this game's own.
export const CHUNK = 16;
export const SIZE = { x: 112, y: 80, z: 112 };
export const GRAVITY = 21;
export const JUMP_SPEED = 8.4;
export const WALK_SPEED = 4.55;
export const SPRINT_SPEED = 6.7;
export const REACH = 5.6;
export const DAY_SECONDS = 420;
export const SHARD_TOTAL = 8;
export const SAVE_KEY = 'quarryfall.save.v1';
export const MAX_STABILITY = 100;
export const MINE_COST = 0.34;
export const PLACE_GAIN = 0.2;
export const DRAIN_PER_SEC = 0.045;

export const BLOCK = {
  AIR: 0,
  LOAM: 1,
  SLATE: 2,
  MOSS: 3,
  ROOT: 4,
  GLASS: 5,
  EMBER: 6,
  CLOUD: 7,
  LEAF: 8,
};

// tile is the index into the 4x4 procedural texture atlas.
export const BLOCKS = [
  null,
  { name: 'Duskloam', tile: 0, solid: true, hardness: 0.34, glow: 0, tint: [104, 86, 70], place: true },
  { name: 'Pale Slate', tile: 1, solid: true, hardness: 0.62, glow: 0, tint: [126, 132, 140], place: true },
  { name: 'Lumenmoss', tile: 2, solid: true, hardness: 0.3, glow: 0.55, tint: [86, 190, 132], place: true },
  { name: 'Rootwood', tile: 3, solid: true, hardness: 0.46, glow: 0, tint: [110, 82, 66], place: true },
  { name: 'Skyglass', tile: 4, solid: true, hardness: 0.8, glow: 1.15, tint: [124, 244, 228], place: false },
  { name: 'Emberstone', tile: 5, solid: true, hardness: 0.55, glow: 0.85, tint: [240, 146, 78], place: true },
  { name: 'Cloudstone', tile: 6, solid: true, hardness: 0.36, glow: 0, tint: [205, 212, 220], place: true },
  { name: 'Hangleaf', tile: 7, solid: true, hardness: 0.2, glow: 0.12, tint: [78, 150, 112], place: true },
];

export const HOTBAR = [BLOCK.LOAM, BLOCK.SLATE, BLOCK.ROOT, BLOCK.MOSS, BLOCK.EMBER, BLOCK.CLOUD];

export function blockDef(id) {
  return BLOCKS[id] || null;
}

export function isSolid(id) {
  return id !== BLOCK.AIR;
}

export const COLORS = {
  skyNight: [6, 11, 22],
  skyDawn: [28, 40, 66],
  skyDay: [44, 112, 178],
  horizonDawn: [244, 150, 96],
  horizonDay: [176, 218, 245],
  horizonNight: [14, 24, 42],
  sun: [255, 238, 205],
  crystal: [124, 244, 228],
  amber: [255, 180, 92],
};
