// The island itself: a chunked voxel field grown from a seed, plus the crystals buried in it.
import { BLOCK, CHUNK, SIZE, isSolid } from './config.js';
import { mulberry32, fbm2, fbm3, noise2, clamp } from './noise.js';

const CHUNK_AREA = CHUNK * CHUNK;
const CHUNK_VOLUME = CHUNK_AREA * SIZE.y;

function localIndex(lx, y, lz) {
  return lx + lz * CHUNK + y * CHUNK_AREA;
}

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.chunks = new Map();
    this.edits = new Map();
    this.crystals = [];
    this.islets = [];
    this.bottom = new Float32Array(SIZE.x * SIZE.z);
    this.top = new Float32Array(SIZE.x * SIZE.z);
    this.spawn = { x: SIZE.x / 2, y: 40, z: SIZE.z / 2 };
    this.wellspring = { x: SIZE.x / 2, y: 40, z: SIZE.z / 2 };
    this.generate();
  }

  columnIndex(x, z) {
    return z * SIZE.x + x;
  }

  bottomAt(x, z) {
    const xi = clamp(Math.floor(x), 0, SIZE.x - 1);
    const zi = clamp(Math.floor(z), 0, SIZE.z - 1);
    return this.bottom[this.columnIndex(xi, zi)];
  }

  topAt(x, z) {
    const xi = clamp(Math.floor(x), 0, SIZE.x - 1);
    const zi = clamp(Math.floor(z), 0, SIZE.z - 1);
    return this.top[this.columnIndex(xi, zi)];
  }

  rimAt(angle) {
    return 43 + fbm2(Math.cos(angle) * 1.55 + 40, Math.sin(angle) * 1.55 + 40, this.seed + 5, 3) * 16;
  }

  ensureChunk(cx, cz) {
    const key = cx + ',' + cz;
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = { cx, cz, blocks: new Uint8Array(CHUNK_VOLUME), dirty: true, mesh: null, solidCount: 0 };
      this.chunks.set(key, chunk);
    }
    return chunk;
  }

  get(x, y, z) {
    if (x < 0 || z < 0 || y < 0 || x >= SIZE.x || z >= SIZE.z || y >= SIZE.y) return BLOCK.AIR;
    const chunk = this.chunks.get((x >> 4) + ',' + (z >> 4));
    if (!chunk) return BLOCK.AIR;
    return chunk.blocks[localIndex(x & 15, y, z & 15)];
  }

  setRaw(x, y, z, id) {
    if (x < 0 || z < 0 || y < 0 || x >= SIZE.x || z >= SIZE.z || y >= SIZE.y) return;
    const chunk = this.ensureChunk(x >> 4, z >> 4);
    const idx = localIndex(x & 15, y, z & 15);
    const prev = chunk.blocks[idx];
    if (prev === id) return;
    if (prev === BLOCK.AIR && id !== BLOCK.AIR) chunk.solidCount++;
    if (prev !== BLOCK.AIR && id === BLOCK.AIR) chunk.solidCount--;
    chunk.blocks[idx] = id;
    chunk.dirty = true;
    // A face on a chunk edge is meshed by the neighbouring chunk too.
    const lx = x & 15;
    const lz = z & 15;
    if (lx === 0) this.markDirty((x >> 4) - 1, z >> 4);
    if (lx === 15) this.markDirty((x >> 4) + 1, z >> 4);
    if (lz === 0) this.markDirty(x >> 4, (z >> 4) - 1);
    if (lz === 15) this.markDirty(x >> 4, (z >> 4) + 1);
  }

  markDirty(cx, cz) {
    const chunk = this.chunks.get(cx + ',' + cz);
    if (chunk) chunk.dirty = true;
  }

  // Player edits are recorded so a save can replay them into a fresh, identical island.
  set(x, y, z, id) {
    if (x < 0 || z < 0 || y < 0 || x >= SIZE.x || z >= SIZE.z || y >= SIZE.y) return;
    this.setRaw(x, y, z, id);
    this.edits.set(x + ',' + y + ',' + z, id);
  }

  applyEdits(list) {
    for (const e of list) {
      if (!Array.isArray(e) || e.length !== 4) continue;
      const [x, y, z, id] = e;
      this.setRaw(x, y, z, id);
      this.edits.set(x + ',' + y + ',' + z, id);
    }
  }

  editList() {
    const out = [];
    for (const [key, id] of this.edits) {
      const [x, y, z] = key.split(',').map(Number);
      out.push([x, y, z, id]);
    }
    return out;
  }

  generate() {
    const rng = mulberry32(this.seed ^ 0x9e3779b9);
    const cx = SIZE.x / 2;
    const cz = SIZE.z / 2;
    const wellspring = { x: Math.floor(cx), z: Math.floor(cz) };
    const holes = [
      { x: 34 + Math.floor(rng() * 6), z: 70, r: 6.5 + rng() * 2 },
      { x: 80, z: 38 + Math.floor(rng() * 7), r: 6 + rng() * 2.4 },
    ];
    const rim = [];
    for (let a = 0; a < 128; a++) rim.push(this.rimAt((a / 128) * Math.PI * 2));

    // ---- the shell of the island ----
    for (let z = 0; z < SIZE.z; z++) {
      for (let x = 0; x < SIZE.x; x++) {
        const ci = this.columnIndex(x, z);
        const dx = x + 0.5 - cx;
        const dz = z + 0.5 - cz;
        const dist = Math.hypot(dx, dz);
        const angle = Math.atan2(dz, dx);
        const rimIndex = (((angle / (Math.PI * 2)) * 128) | 0) & 127;
        const edge = rim[rimIndex] + noise2(x * 0.09, z * 0.09, this.seed + 44) * 4 - 2;
        this.bottom[ci] = 45.2 + fbm2(x * 0.036, z * 0.036, this.seed + 3, 3) * 10 - 5;
        this.top[ci] = this.bottom[ci] + 9 + fbm2(x * 0.052 + 40, z * 0.052, this.seed + 11, 2) * 7;
        if (dist > edge) {
          this.bottom[ci] = 999;
          this.top[ci] = 999;
          continue;
        }
        // Two skywells: holes punched clean through the crust, so the sky above is visible from below.
        for (const hole of holes) {
          if (Math.hypot(x + 0.5 - hole.x, z + 0.5 - hole.z) < hole.r) {
            this.bottom[ci] = 999;
            this.top[ci] = 999;
          }
        }
      }
    }

    for (let z = 0; z < SIZE.z; z++) {
      for (let x = 0; x < SIZE.x; x++) {
        const ci = this.columnIndex(x, z);
        const bottom = this.bottom[ci];
        const top = this.top[ci];
        if (bottom === 999) continue;
        const bx = Math.floor(bottom);
        const tx = Math.floor(top);
        for (let y = bx; y < tx; y++) {
          let id = BLOCK.SLATE;
          if (y === bx) {
            id = BLOCK.LOAM;
            if (noise2(x * 0.16, z * 0.16, this.seed + 19) > 0.57) id = BLOCK.MOSS;
            if (noise2(x * 0.34 + 9, z * 0.34, this.seed + 23) > 0.9) id = BLOCK.EMBER;
          } else if (y === bx + 1 && noise2(x * 0.2, z * 0.2, this.seed + 29) > 0.7) {
            id = BLOCK.LOAM;
          }
          // Hollow pockets inside the crust.
          if (y > bx + 2 && y < tx - 3) {
            const c = fbm3(x * 0.075, y * 0.11, z * 0.075, this.seed + 9, 2);
            if (c > 0.635) continue;
            if (c > 0.6 && y > tx - 6) id = BLOCK.EMBER;
          }
          this.setRaw(x, y, z, id);
        }
      }
    }

    this.decorateSpires(rng);
    this.decorateRoots(rng);
    this.buildSkyIslets(rng);
    this.placeShardGeodes(rng, holes);

    // ---- the wellspring, a ring of ember and moss on the underside at the island's heart ----
    const wb = Math.floor(this.bottomAt(wellspring.x, wellspring.z));
    this.wellspring = { x: wellspring.x + 0.5, y: wb, z: wellspring.z + 0.5 };
    for (let dz = -4; dz <= 4; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > 4.1) continue;
        const x = wellspring.x + dx;
        const z = wellspring.z + dz;
        if (!isSolid(this.get(x, wb, z))) continue;
        if (d > 2.4 && d < 3.5) this.setRaw(x, wb, z, BLOCK.EMBER);
        else if (d <= 2.4) this.setRaw(x, wb, z, BLOCK.MOSS);
      }
    }
    // A small crown of ember hanging below the ring.
    for (const [dx, dz] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) {
      const x = wellspring.x + dx;
      const z = wellspring.z + dz;
      setIfAir(this, x, wb - 1, z, BLOCK.EMBER);
    }

    this.spawn = { x: wellspring.x + 0.5, y: wb - 1.76, z: wellspring.z + 0.5 };

    // ---- which air can see the sky: light for the mesher ----
    this.open = new Uint8Array(SIZE.x * SIZE.y * SIZE.z);
    const skyIndex = (x, y, z) => x + z * SIZE.x + y * SIZE.x * SIZE.z;
    for (let z = 0; z < SIZE.z; z++) {
      for (let x = 0; x < SIZE.x; x++) {
        for (let y = SIZE.y - 1; y >= 0; y--) {
          if (isSolid(this.get(x, y, z))) break;
          this.open[skyIndex(x, y, z)] = 1;
        }
        for (let y = 0; y < SIZE.y; y++) {
          if (isSolid(this.get(x, y, z))) break;
          this.open[skyIndex(x, y, z)] = 1;
        }
      }
    }
  }

  decorateSpires(rng) {
    for (let i = 0; i < 26; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = 6 + rng() * 34;
      const x = Math.floor(SIZE.x / 2 + Math.cos(angle) * radius);
      const z = Math.floor(SIZE.z / 2 + Math.sin(angle) * radius);
      const b = Math.floor(this.bottomAt(x, z));
      if (b > 80) continue;
      const length = 2 + Math.floor(rng() * 8);
      for (let k = 1; k <= length; k++) {
        const wide = k < length * 0.4 && rng() > 0.55;
        setIfAir(this, x, b - k, z, k === length && rng() > 0.62 ? BLOCK.EMBER : BLOCK.SLATE);
        if (wide) {
          setIfAir(this, x + 1, b - k, z, BLOCK.SLATE);
          setIfAir(this, x, b - k, z + 1, BLOCK.SLATE);
        }
      }
    }
  }

  decorateRoots(rng) {
    for (let i = 0; i < 30; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = 5 + rng() * 36;
      const x = Math.floor(SIZE.x / 2 + Math.cos(angle) * radius);
      const z = Math.floor(SIZE.z / 2 + Math.sin(angle) * radius);
      const b = Math.floor(this.bottomAt(x, z));
      if (b > 80) continue;
      const length = 2 + Math.floor(rng() * 6);
      for (let k = 1; k <= length; k++) {
        setIfAir(this, x, b - k, z, BLOCK.ROOT);
      }
      const ty = b - length - 1;
      const spread = rng() > 0.45 ? 2 : 1;
      for (let dz = -spread; dz <= spread; dz++) {
        for (let dx = -spread; dx <= spread; dx++) {
          if (dx * dx + dz * dz > spread * spread + 0.6) continue;
          if (rng() > 0.22) setIfAir(this, x + dx, ty, z + dz, BLOCK.LEAF);
        }
      }
      if (rng() > 0.4) setIfAir(this, x, ty - 1, z, BLOCK.MOSS);
    }
  }

  buildSkyIslets(rng) {
    const spots = [
      { x: 30, z: 30, y: 23, r: 4.2 },
      { x: 82, z: 76, y: 28, r: 3.6 },
      { x: 60, z: 22, y: 16, r: 4.6 },
    ];
    for (const spot of spots) {
      const y0 = spot.y;
      for (let dz = -5; dz <= 5; dz++) {
        for (let dx = -5; dx <= 5; dx++) {
          const d = Math.hypot(dx, dz);
          if (d > spot.r + noise2((spot.x + dx) * 0.6, (spot.z + dz) * 0.6, this.seed + 77) * 1.4) continue;
          const x = spot.x + dx;
          const z = spot.z + dz;
          this.setRaw(x, y0, z, BLOCK.CLOUD);
          this.setRaw(x, y0 + 1, z, BLOCK.CLOUD);
          if (d > 1.6) this.setRaw(x, y0 - 1, z, BLOCK.SLATE);
          if (d < spot.r * 0.55) this.setRaw(x, y0 - 1, z, BLOCK.MOSS);
        }
      }
      const crystal = { x: spot.x, y: y0 - 1, z: spot.z };
      this.setRaw(crystal.x, crystal.y, crystal.z, BLOCK.GLASS);
      for (let k = 1; k <= 3; k++) {
        const a = (k / 3) * Math.PI * 2 + rng();
        const ex = spot.x + Math.round(Math.cos(a) * 2);
        const ez = spot.z + Math.round(Math.sin(a) * 2);
        setIfAir(this, ex, y0 - 1, ez, rng() > 0.5 ? BLOCK.EMBER : BLOCK.MOSS);
      }
      this.crystals.push({ ...crystal, found: false, islet: true });
      this.islets.push({ ...spot, y: y0 });
    }
  }

  placeShardGeodes(rng, holes) {
    let placed = 0;
    let guard = 0;
    const taken = [];
    while (placed < 5 && guard++ < 500) {
      const angle = (placed / 5) * Math.PI * 2 + (rng() - 0.5) * 1.1;
      const radius = 12 + rng() * 28;
      const x = Math.floor(SIZE.x / 2 + Math.cos(angle) * radius);
      const z = Math.floor(SIZE.z / 2 + Math.sin(angle) * radius);
      if (x < 4 || z < 4 || x > SIZE.x - 5 || z > SIZE.z - 5) continue;
      const b = Math.floor(this.bottomAt(x, z));
      const t = Math.floor(this.topAt(x, z));
      if (b > 80 || t - b < 6) continue;
      let near = false;
      for (const h of holes) if (Math.hypot(x - h.x, z - h.z) < h.r + 3) near = true;
      for (const p of taken) if (Math.hypot(x - p[0], z - p[1]) < 12) near = true;
      if (near) continue;
      const y = b + 3 + Math.floor(rng() * Math.max(1, t - b - 5));
      if (!isSolid(this.get(x, y, z))) continue;
      this.setRaw(x, y, z, BLOCK.GLASS);
      // A pocket of glowing moss around each shard, so the crust hints at what is inside.
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        if (isSolid(this.get(x + dx, y + dy, z + dz))) this.setRaw(x + dx, y + dy, z + dz, BLOCK.MOSS);
      }
      this.crystals.push({ x, y, z, found: false, islet: false });
      taken.push([x, z]);
      placed++;
    }
  }

  openAt(x, y, z) {
    if (x < 0 || z < 0 || y < 0 || x >= SIZE.x || z >= SIZE.z || y >= SIZE.y) return 1;
    return this.open[x + z * SIZE.x + y * SIZE.x * SIZE.z];
  }

  // Which skyglass shard, if any, sits in this cell.
  crystalAt(x, y, z) {
    for (let i = 0; i < this.crystals.length; i++) {
      const c = this.crystals[i];
      if (!c.found && c.x === x && c.y === y && c.z === z) return c;
    }
    return null;
  }

  collides(minX, minY, minZ, maxX, maxY, maxZ) {
    const x0 = Math.floor(minX);
    const x1 = Math.floor(maxX);
    const y0 = Math.floor(minY);
    const y1 = Math.floor(maxY);
    const z0 = Math.floor(minZ);
    const z1 = Math.floor(maxZ);
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (isSolid(this.get(x, y, z))) return true;
        }
      }
    }
    return false;
  }

  // Voxel DDA: the block the crosshair is on.
  raycast(origin, direction, maxDist) {
    let [dx, dy, dz] = direction;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    let x = Math.floor(origin[0]);
    let y = Math.floor(origin[1]);
    let z = Math.floor(origin[2]);
    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
    const tDeltaX = stepX === 0 ? Infinity : Math.abs(1 / dx);
    const tDeltaY = stepY === 0 ? Infinity : Math.abs(1 / dy);
    const tDeltaZ = stepZ === 0 ? Infinity : Math.abs(1 / dz);
    let tMaxX = stepX === 0 ? Infinity : (stepX > 0 ? x + 1 - origin[0] : origin[0] - x) / Math.abs(dx);
    let tMaxY = stepY === 0 ? Infinity : (stepY > 0 ? y + 1 - origin[1] : origin[1] - y) / Math.abs(dy);
    let tMaxZ = stepZ === 0 ? Infinity : (stepZ > 0 ? z + 1 - origin[2] : origin[2] - z) / Math.abs(dz);
    let nx = 0, ny = 0, nz = 0;
    let t = 0;
    for (let guard = 0; guard < 128 && t <= maxDist; guard++) {
      if (isSolid(this.get(x, y, z))) return { x, y, z, nx, ny, nz, dist: t };
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX; t = tMaxX; tMaxX += tDeltaX; nx = -stepX; ny = 0; nz = 0;
      } else if (tMaxY < tMaxZ) {
        y += stepY; t = tMaxY; tMaxY += tDeltaY; nx = 0; ny = -stepY; nz = 0;
      } else {
        z += stepZ; t = tMaxZ; tMaxZ += tDeltaZ; nx = 0; ny = 0; nz = -stepZ;
      }
    }
    return null;
  }
}

function setIfAir(world, x, y, z, id) {
  if (world.get(x, y, z) === BLOCK.AIR) world.setRaw(x, y, z, id);
}
