// The player's body in the inverted world: a small AABB, gravity that can be pointed either
// way, and collisions against the voxel field.
import { GRAVITY, JUMP_SPEED, WALK_SPEED, SPRINT_SPEED, isSolid } from './config.js';

const HALF = 0.3;
const HEIGHT = 1.78;
const EYE = 1.68;

function approach(value, target, rate) {
  if (value < target) return Math.min(value + rate, target);
  return Math.max(value - rate, target);
}

export class Player {
  constructor(world, spawn) {
    this.world = world;
    this.placeAt(spawn);
    this.yaw = 0;
    this.pitch = 0;
    this.vel = { x: 0, y: 0, z: 0 };
    this.gravity = 1; // +1 pulls toward the island's underside, -1 lets go into the sky
    this.onGround = false;
    this.bobTime = 0;
    this.sprint = 0;
  }

  placeAt(p) {
    this.pos = { x: p.x, y: p.y, z: p.z };
    this.vel = { x: 0, y: 0, z: 0 };
    this.onGround = false;
  }

  eye() {
    const bob = this.onGround ? Math.sin(this.bobTime) * 0.035 : 0;
    return [this.pos.x, this.pos.y + EYE + bob, this.pos.z];
  }

  look(dx, dy, sensitivity = 0.0022) {
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const max = Math.PI / 2 - 0.02;
    if (this.pitch > max) this.pitch = max;
    if (this.pitch < -max) this.pitch = -max;
  }

  forwardVector() {
    const cp = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }

  flip() {
    this.gravity *= -1;
    this.vel.y = this.vel.y * -0.28 + this.gravity * 1.6;
    this.onGround = false;
    return this.gravity;
  }

  collidesAt(x, y, z) {
    return this.world.collides(x - HALF, y, z - HALF, x + HALF, y + HEIGHT, z + HALF);
  }

  update(dt, input) {
    dt = Math.min(dt, 0.05);
    const sprinting = input.down('ShiftLeft') || input.down('ShiftRight');
    const speed = sprinting ? SPRINT_SPEED : WALK_SPEED;
    let mx = 0;
    let mz = 0;
    if (input.down('KeyW')) mz -= 1;
    if (input.down('KeyS')) mz += 1;
    if (input.down('KeyA')) mx -= 1;
    if (input.down('KeyD')) mx += 1;
    const len = Math.hypot(mx, mz) || 1;
    mx /= len;
    mz /= len;
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const wishX = (mx * cy - mz * sy) * speed;
    const wishZ = (mx * sy + mz * cy) * speed;
    const accel = this.onGround ? 26 : 8;
    this.vel.x = approach(this.vel.x, wishX, accel * dt);
    this.vel.z = approach(this.vel.z, wishZ, accel * dt);

    if (this.onGround && input.hit('Space')) {
      this.vel.y = -this.gravity * JUMP_SPEED;
      this.onGround = false;
    }

    this.vel.y += this.gravity * GRAVITY * dt;
    const terminal = 42;
    if (this.vel.y > terminal) this.vel.y = terminal;
    if (this.vel.y < -terminal) this.vel.y = -terminal;

    const step = Math.max(0.010, Math.min(0.2, Math.max(Math.abs(this.vel.x), Math.abs(this.vel.y), Math.abs(this.vel.z)) * dt));
    const nx = this.vel.x * dt;
    const ny = this.vel.y * dt;
    const nz = this.vel.z * dt;
    const steps = Math.max(1, Math.min(12, Math.ceil(Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz)) / step)));
    for (let i = 0; i < steps; i++) {
      this.moveAxis('x', nx / steps);
      this.moveAxis('z', nz / steps);
      this.moveAxis('y', ny / steps);
    }

    // Grounded when a small probe in the gravity direction touches rock.
    const probe = 0.055 * this.gravity;
    this.onGround = this.collidesAt(this.pos.x, this.pos.y + probe, this.pos.z) && this.vel.y * this.gravity <= 0.5;

    const horizontalSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.sprint = sprinting && horizontalSpeed > 0.5 ? 1 : 0;
    if (this.onGround && horizontalSpeed > 0.4) this.bobTime += dt * (6.4 + this.sprint * 2.6);

    // Safety: a body that somehow ends up inside rock is nudged to the nearest open cell.
    if (this.collidesAt(this.pos.x, this.pos.y, this.pos.z)) {
      for (let d = 0.2; d <= 3; d += 0.2) {
        if (!this.collidesAt(this.pos.x, this.pos.y + d * this.gravity, this.pos.z)) {
          this.pos.y += d * this.gravity;
          this.vel.y = 0;
          break;
        }
      }
    }
  }

  moveAxis(axis, amount) {
    if (amount === 0) return;
    this.pos[axis] += amount;
    if (this.collidesAt(this.pos.x, this.pos.y, this.pos.z)) {
      this.pos[axis] -= amount;
      if (axis === 'y') this.vel.y = 0;
      else this.vel[axis] = 0;
    }
  }

  // Is the player's box overlapping this block cell?
  intersectsBlock(x, y, z) {
    const minX = this.pos.x - HALF;
    const maxX = this.pos.x + HALF;
    const minY = this.pos.y;
    const maxY = this.pos.y + HEIGHT;
    const minZ = this.pos.z - HALF;
    const maxZ = this.pos.z + HALF;
    return maxX > x && minX < x + 1 && maxY > y && minY < y + 1 && maxZ > z && minZ < z + 1;
  }

  headingTo(x, z) {
    return Math.atan2(x - this.pos.x, -(z - this.pos.z));
  }

  distanceTo(x, y, z) {
    return Math.hypot(x - this.pos.x, y - (this.pos.y + 1), z - this.pos.z);
  }
}

// Kept here so the spawn logic can verify a column without importing internals.
export function columnIsSolid(world, x, z) {
  return isSolid(world.get(Math.floor(x), Math.floor(world.bottomAt(x, z)) - 1, Math.floor(z)));
}
