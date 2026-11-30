// Turns a chunk of blocks into one interleaved vertex buffer: exposed faces with baked
// ambient occlusion, a soft face shade, and the glow of emissive blocks.
import { BLOCKS, isSolid } from './config.js';

const AXES = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const AO_LEVEL = [0.44, 0.63, 0.82, 1.0];
const TILE = 0.25;
const INSET = 0.0016;

function faceShade(axis, sign) {
  if (axis === 1) return sign > 0 ? 1.0 : 0.56;
  if (axis === 0) return sign > 0 ? 0.82 : 0.7;
  return sign > 0 ? 0.76 : 0.66;
}

export function buildChunkGeometry(world, chunk) {
  const verts = [];
  const baseX = chunk.cx * 16;
  const baseZ = chunk.cz * 16;
  const blocks = chunk.blocks;
  const blend = (x, y, z) => {
    if (x < 0 || z < 0 || y < 0 || x >= 112 || y >= 80 || z >= 112) return 0;
    return blocks[(x & 15) + (z & 15) * 16 + y * 256];
  };

  for (let y = 0; y < 80; y++) {
    for (let z = 0; z < 16; z++) {
      for (let x = 0; x < 16; x++) {
        const id = blocks[x + z * 16 + y * 256];
        if (id === 0) continue;
        const def = BLOCKS[id];
        if (!def) continue;
        const wx = baseX + x;
        const wz = baseZ + z;
        for (let axis = 0; axis < 3; axis++) {
          for (let sign = -1; sign <= 1; sign += 2) {
            const n = [0, 0, 0];
            n[axis] = sign;
            const nx = wx + n[0];
            const ny = y + n[1];
            const nz = wz + n[2];
            if (isSolid(world.get(nx, ny, nz))) continue;
            const open = world.openAt(nx, ny, nz);
            const shade = faceShade(axis, sign);
            const lightBase = shade * (open ? 1 : 0.4);
            const t1 = AXES[(axis + 1) % 3];
            const t2 = AXES[(axis + 2) % 3];
            const tileU = (def.tile % 4) * TILE;
            const tileV = Math.floor(def.tile / 4) * TILE;
            const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
            const ao = [];
            const px = [];
            const py = [];
            const pz = [];
            const uu = [];
            const vv = [];
            for (let c = 0; c < 4; c++) {
              const [a, b] = corners[c];
              const sx = a * 2 - 1;
              const sz = b * 2 - 1;
              const s1 = isSolid(world.get(nx + t1[0] * sx, ny + t1[1] * sx, nz + t1[2] * sx)) ? 1 : 0;
              const s2 = isSolid(world.get(nx + t2[0] * sz, ny + t2[1] * sz, nz + t2[2] * sz)) ? 1 : 0;
              const sc = isSolid(
                world.get(
                  nx + t1[0] * sx + t2[0] * sz,
                  ny + t1[1] * sx + t2[1] * sz,
                  nz + t1[2] * sx + t2[2] * sz,
                ),
              ) ? 1 : 0;
              const level = s1 && s2 ? 0 : 3 - (s1 + s2 + sc);
              ao.push(AO_LEVEL[level]);
              px.push(wx + (n[0] > 0 ? 1 : 0) + t1[0] * a + t2[0] * b);
              py.push(y + (n[1] > 0 ? 1 : 0) + t1[1] * a + t2[1] * b);
              pz.push(wz + (n[2] > 0 ? 1 : 0) + t1[2] * a + t2[2] * b);
              uu.push(tileU + INSET + a * (TILE - INSET * 2));
              vv.push(tileV + INSET + b * (TILE - INSET * 2));
            }
            const order = [0, 1, 2, 0, 2, 3];
            for (const k of order) {
              verts.push(px[k], py[k], pz[k], uu[k], vv[k], lightBase * ao[k], def.glow);
            }
          }
        }
      }
    }
  }
  return new Float32Array(verts);
}

// A single block cube, used for the held block and break particles.
export function buildCubeGeometry(tile, glow = 0, size = 1) {
  const verts = [];
  const half = size / 2;
  const tileU = (tile % 4) * TILE;
  const tileV = Math.floor(tile / 4) * TILE;
  for (let axis = 0; axis < 3; axis++) {
    for (let sign = -1; sign <= 1; sign += 2) {
      const n = [0, 0, 0];
      n[axis] = sign;
      const t1 = AXES[(axis + 1) % 3];
      const t2 = AXES[(axis + 2) % 3];
      const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
      const shade = faceShade(axis, sign);
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const [a, b] = corners[k];
        const px = n[0] * half + t1[0] * (a - 0.5) * size + t2[0] * (b - 0.5) * size;
        const py = n[1] * half + t1[1] * (a - 0.5) * size + t2[1] * (b - 0.5) * size;
        const pz = n[2] * half + t1[2] * (a - 0.5) * size + t2[2] * (b - 0.5) * size;
        verts.push(px, py, pz, tileU + INSET + a * (TILE - INSET * 2), tileV + INSET + b * (TILE - INSET * 2), shade, glow);
      }
    }
  }
  return new Float32Array(verts);
}
