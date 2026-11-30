// Every texture in Quarryfall is drawn here, pixel by pixel, into a 64x64 atlas of 16x16 tiles.
function hash(x, y, s) {
  let h = Math.imul(x + 31, 374761393) ^ Math.imul(y + 71, 668265263) ^ Math.imul(s + 13, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function shade(c, amount) {
  return [
    Math.max(0, Math.min(255, Math.round(c[0] * amount))),
    Math.max(0, Math.min(255, Math.round(c[1] * amount))),
    Math.max(0, Math.min(255, Math.round(c[2] * amount))),
  ];
}

const TILE_PAINTERS = [
  // 0 Duskloam: dark crumbly soil with a cold teal cast and pale grit
  (x, y, r) => {
    let c = [84, 70, 58];
    const n = hash(x, y, 3);
    c = shade(c, 0.78 + n * 0.45);
    if (r < 0.07) c = [56, 52, 45];
    if (r > 0.94) c = [124, 104, 82];
    if (y % 7 === 0 && r > 0.5) c = shade(c, 0.82);
    if (r > 0.5 && r < 0.53) c = [72, 96, 88];
    return c;
  },
  // 1 Pale Slate: cool stone with horizontal seams and a few bright flecks
  (x, y, r) => {
    let c = [118, 126, 136];
    const band = Math.sin((y + hash(x, 0, 11) * 3) * 0.9) * 0.09;
    c = shade(c, 0.84 + hash(x, y, 5) * 0.28 + band);
    if (y === 4 || y === 11) c = shade(c, 0.74);
    if (r > 0.96) c = [176, 188, 198];
    if (r < 0.03) c = [86, 94, 104];
    return c;
  },
  // 2 Lumenmoss: dark green felt with glowing spores
  (x, y, r) => {
    let c = [56, 116, 88];
    c = shade(c, 0.72 + hash(x, y, 7) * 0.4);
    const d = Math.hypot(x - 4 - hash(y, 0, 2) * 8, y - 4 - hash(x, 0, 9) * 8);
    if (r > 0.9) c = [126, 232, 174];
    if (d < 2.2 && r > 0.35) c = [156, 250, 196];
    if (r < 0.06) c = [36, 76, 60];
    return c;
  },
  // 3 Rootwood: purple-brown bark, long vertical fibres
  (x, y, r) => {
    const grain = hash(x, Math.floor(y / 5), 17);
    let c = [96, 68, 58];
    c = shade(c, 0.74 + grain * 0.34 + hash(x, y, 13) * 0.14);
    if (x % 5 === 0) c = shade(c, 0.74);
    if (r > 0.95) c = [142, 108, 88];
    return c;
  },
  // 4 Skyglass: faceted cyan crystal, white-hot fracture lines
  (x, y, r) => {
    const facet = (x + y) % 6;
    let c = [92, 214, 210];
    c = shade(c, 0.8 + facet * 0.05);
    if (facet === 0) c = [188, 255, 246];
    if ((x * 3 + y * 2) % 11 === 0) c = [226, 255, 252];
    if (y < 3) c = shade(c, 1.14);
    if (x === 0 || y === 15) c = shade(c, 0.7);
    if (r > 0.97) c = [246, 255, 255];
    return c;
  },
  // 5 Emberstone: orange rock lit from inside
  (x, y, r) => {
    let c = [206, 106, 54];
    c = shade(c, 0.78 + hash(x, y, 23) * 0.3);
    if ((x + 2 * y) % 9 === 0) c = [255, 196, 118];
    if (r > 0.93) c = [255, 232, 172];
    if (r < 0.05) c = [128, 62, 38];
    return c;
  },
  // 6 Cloudstone: pale, soft, with rounded clumps
  (x, y, r) => {
    let c = [198, 206, 216];
    c = shade(c, 0.9 + hash(x, y, 29) * 0.14);
    if (Math.hypot(x - 8, y - 8) < 5.5) c = shade(c, 1.05);
    if (r > 0.95) c = [236, 242, 248];
    if (r < 0.05) c = [162, 172, 184];
    return c;
  },
  // 7 Hangleaf: deep canopy green with pale veins
  (x, y, r) => {
    let c = [56, 118, 92];
    c = shade(c, 0.72 + hash(x, y, 31) * 0.36);
    if ((x + y) % 7 === 0) c = [80, 154, 116];
    if (r > 0.9) c = [132, 210, 162];
    if (r < 0.04) c = [34, 74, 60];
    return c;
  },
];

export function createAtlasCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(64, 64);
  for (let tile = 0; tile < 8; tile++) {
    const tx = (tile % 4) * 16;
    const ty = Math.floor(tile / 4) * 16;
    const painter = TILE_PAINTERS[tile];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const r = hash(x + tile * 37, y + tile * 61, 97);
        const c = painter(x, y, r);
        const o = ((ty + y) * 64 + tx + x) * 4;
        img.data[o] = c[0];
        img.data[o + 1] = c[1];
        img.data[o + 2] = c[2];
        img.data[o + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// A hotbar icon: the block's tile, scaled nearest-neighbour over a dark bevelled plate.
export function makeBlockIcon(tile, size = 56) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const src = createAtlasCanvas();
  const tx = (tile % 4) * 16;
  const ty = Math.floor(tile / 4) * 16;
  ctx.fillStyle = '#0a1118';
  ctx.fillRect(0, 0, size, size);
  const pad = Math.round(size * 0.13);
  ctx.drawImage(src, tx, ty, 16, 16, pad, pad, size - pad * 2, size - pad * 2);
  // light top edge / dark bottom edge, in the game's flat style
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fillRect(pad, pad, size - pad * 2, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(pad, size - pad - 3, size - pad * 2, 3);
  return canvas;
}
