// Quarryfall's entry point: grows the island, wires the renderer, player, input, HUD, sound
// and save together, and runs the game loop. It is the only file index.html loads directly.
import {
  BLOCK,
  BLOCKS,
  HOTBAR,
  SIZE,
  REACH,
  DAY_SECONDS,
  MAX_STABILITY,
  MINE_COST,
  PLACE_GAIN,
  DRAIN_PER_SEC,
  SHARD_TOTAL,
} from './config.js';
import { World } from './world.js';
import { Renderer } from './renderer.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { Audio } from './audio.js';
import { readSave, writeSave, clearSave } from './save.js';
import { createAtlasCanvas } from './textures.js';

const $ = (id) => document.getElementById(id);
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

const START_INVENTORY = {
  [BLOCK.LOAM]: 16,
  [BLOCK.SLATE]: 10,
  [BLOCK.ROOT]: 6,
  [BLOCK.MOSS]: 6,
  [BLOCK.EMBER]: 3,
  [BLOCK.CLOUD]: 3,
};

function randomSeed() {
  return (Math.random() * 0xffffffff) >>> 0;
}

function readSeedParam() {
  const raw = new URLSearchParams(location.search).get('seed');
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n >>> 0 : null;
}

class Game {
  constructor() {
    const params = new URLSearchParams(location.search);
    this.shot = params.get('shot');
    this.seed = readSeedParam() ?? (this.shot ? 20261130 : randomSeed());

    this.canvas = $('view');
    this.ui = new UI();
    this.audio = new Audio();
    this.input = new Input(this.canvas);
    this.input.enabled = false;
    this.input.onLockLost = () => this.onLockLost();

    this.renderer = null;
    this.world = null;
    this.player = null;
    this.atlas = createAtlasCanvas();

    this.mode = 'loading';
    this.last = performance.now();
    this.target = null;
    this.mineProgress = 0;
    this.mineTimer = 0;
    this.placeCooldown = 0;
    this.stepTimer = 0;
    this.swingPhase = 0;
    this.particles = [];
    this.inventory = {};
    this.selected = 0;
    this.shards = 0;
    this.stability = MAX_STABILITY;
    this.elapsed = 0;
    this.mined = 0;
    this.dive = 0;
    this.dayTime = 0.46;
    this.spawnY = 0;
    this.muted = false;
    this.hintsKey = '';
    this.shotFrames = 0;
    this.hasSave = false;

    this.tick = this.tick.bind(this);
    this.bindButtons();
    this.boot();
  }

  // ---------------------------------------------------------------- boot / loading

  async boot() {
    const save = readSave();
    this.hasSave = !!save;
    $('btnContinue').disabled = !save;

    this.mode = 'loading';
    this.ui.screen('loading');
    this.ui.showHud(false);

    await this.loadWorld(this.seed);
    this.resetRun();
    this.ui.screen('title');
    this.mode = 'title';
    this.applyShotMode();
    requestAnimationFrame(this.tick);
  }

  async loadWorld(seed) {
    this.mode = 'loading';
    this.ui.screen('loading');
    this.ui.showHud(false);
    this.ui.setSeed(seed >>> 0);
    await nextFrame();

    this.seed = seed >>> 0;
    this.world = new World(this.seed);
    if (!this.renderer) {
      this.renderer = new Renderer(this.canvas, this.world, this.atlas);
    } else {
      this.renderer.world = this.world;
    }
    this.ensureShardCount();

    const cols = Math.floor(SIZE.x / 16);
    const rows = Math.floor(SIZE.z / 16);
    let step = 0;
    for (let cz = 0; cz < rows; cz++) {
      for (let cx = 0; cx < cols; cx++) {
        this.renderer.uploadChunk(this.world.ensureChunk(cx, cz));
        if (++step % cols === 0) await nextFrame();
      }
    }
    this.ui.setSeed(this.seed);
  }

  // The generator aims for eight geodes; if a cramped island falls short, hollow out a few more
  // so the run can still be won.
  ensureShardCount() {
    let guard = 0;
    while (this.world.crystals.length < SHARD_TOTAL && guard++ < 4000) {
      const x = 6 + Math.floor(Math.random() * (SIZE.x - 12));
      const z = 6 + Math.floor(Math.random() * (SIZE.z - 12));
      const bottom = Math.floor(this.world.bottomAt(x, z));
      const top = Math.floor(this.world.topAt(x, z));
      if (bottom > 80 || top - bottom < 4) continue;
      const y = bottom + 1 + Math.floor(Math.random() * Math.max(1, top - bottom - 2));
      if (this.world.get(x, y, z) === BLOCK.AIR) continue;
      this.world.setRaw(x, y, z, BLOCK.GLASS);
      this.world.crystals.push({ x, y, z, found: false, islet: false });
    }
  }

  makePlayer(spawn) {
    const p = new Player(this.world, spawn);
    // The underside is the floor when gravity points up; settle a spawn that clipped rock.
    for (let i = 0; i < 30 && p.collidesAt(p.pos.x, p.pos.y, p.pos.z); i++) p.pos.y -= 0.12;
    return p;
  }

  resetRun() {
    this.player = this.makePlayer(this.world.spawn);
    this.player.gravity = 1;
    this.spawnY = this.player.pos.y;
    this.inventory = { ...START_INVENTORY };
    this.selected = 0;
    this.shards = 0;
    this.stability = MAX_STABILITY;
    this.elapsed = 0;
    this.mined = 0;
    this.dive = 0;
    this.dayTime = 0.46;
    this.mineProgress = 0;
    this.mineTimer = 0;
    this.particles = [];
    this.target = null;
    this.hintsKey = '';
    this.ui.setShards(0);
    this.ui.setStability(MAX_STABILITY);
    this.ui.setGravity(1);
    this.ui.setClock(this.dayTime);
    this.ui.setHotbar(0, this.inventory);
    this.ui.setDrift(false);
    this.ui.setBreak(0, false);
    this.renderer.setTime(this.dayTime);
  }

  // ---------------------------------------------------------------- modes

  startPlaying() {
    this.mode = 'playing';
    this.ui.screen(null);
    this.ui.showHud(true);
    this.input.enabled = true;
    this.hintsKey = '';
    this.last = performance.now();
    if (!this.shot) {
      if (!this.muted) {
        try {
          this.audio.ensure();
        } catch {
          /* audio is optional */
        }
      }
      this.requestLock();
    }
  }

  requestLock() {
    try {
      const result = this.canvas.requestPointerLock();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      /* a browser may refuse until the next click; the canvas retries */
    }
  }

  async launch(seed) {
    await this.loadWorld(seed);
    this.resetRun();
    this.startPlaying();
  }

  async continueRun() {
    const save = readSave();
    if (!save) return;
    await this.loadWorld(save.seed);
    this.world.applyEdits(Array.isArray(save.edits) ? save.edits : []);
    const p = save.player;
    this.player = this.makePlayer({ x: p.x, y: p.y, z: p.z });
    this.player.yaw = Number(p.yaw) || 0;
    this.player.pitch = Number(p.pitch) || 0;
    this.player.gravity = p.gravity === -1 ? -1 : 1;
    this.spawnY = this.player.pos.y;
    this.inventory = { ...START_INVENTORY, ...(save.inventory || {}) };
    this.selected = Math.max(0, Math.min(HOTBAR.length - 1, save.selected | 0));
    this.shards = save.shards | 0;
    this.stability = Number.isFinite(save.stability) ? save.stability : MAX_STABILITY;
    this.elapsed = Number(save.elapsed) || 0;
    this.mined = save.mined | 0;
    this.dive = Number(save.dive) || 0;
    this.dayTime = Number(save.time) || 0.46;
    const found = Array.isArray(save.crystals) ? save.crystals : [];
    this.world.crystals.forEach((crystal, i) => {
      crystal.found = !!found[i];
    });
    this.ui.setShards(this.shards);
    this.ui.setStability(this.stability);
    this.ui.setGravity(this.player.gravity);
    this.ui.setClock(this.dayTime);
    this.ui.setHotbar(this.selected, this.inventory);
    this.renderer.setTime(this.dayTime);
    this.startPlaying();
    this.ui.toast('RUN RESTORED');
  }

  pauseGame() {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.input.enabled = false;
    this.ui.showHud(false);
    this.ui.screen('pause');
    this.ui.setDrift(false);
    if (this.captureSave()) this.hasSave = true;
    $('btnContinue').disabled = !this.hasSave;
  }

  resumeGame() {
    if (this.mode !== 'paused') return;
    this.mode = 'playing';
    this.ui.screen(null);
    this.ui.showHud(true);
    this.input.enabled = true;
    this.last = performance.now();
    this.requestLock();
  }

  toTitle() {
    if (document.pointerLockElement) document.exitPointerLock();
    this.mode = 'title';
    this.input.enabled = false;
    this.ui.screen('title');
    this.ui.showHud(false);
    this.ui.setDrift(false);
    this.hasSave = !!readSave();
    $('btnContinue').disabled = !this.hasSave;
  }

  onLockLost() {
    if (this.shot) return;
    this.pauseGame();
  }

  endRun(won, reason = 'STRUCTURAL COLLAPSE') {
    if (this.mode !== 'playing') return;
    this.mode = won ? 'win' : 'lose';
    this.input.enabled = false;
    this.ui.showHud(false);
    this.ui.setDrift(false);
    if (document.pointerLockElement) document.exitPointerLock();
    const score = Math.max(
      0,
      Math.round(this.stability * 4 + this.shards * 140 + Math.max(0, 900 - this.elapsed) * 2),
    );
    if (won) {
      this.audio.win();
      this.ui.winStats({
        time: this.elapsed,
        shards: this.shards,
        stability: this.stability,
        score,
      });
      this.ui.screen('win');
    } else {
      this.audio.collapse();
      this.ui.loseStats({
        reason,
        time: this.elapsed,
        shards: this.shards,
        mined: this.mined,
        dive: this.dive,
      });
      this.ui.screen('lose');
    }
    clearSave();
    this.hasSave = false;
    $('btnContinue').disabled = true;
  }

  // ---------------------------------------------------------------- save

  captureSave() {
    if (!this.world || !this.player) return null;
    const p = this.player;
    return {
      seed: this.seed,
      edits: this.world.editList(),
      crystals: this.world.crystals.map((c) => !!c.found),
      player: {
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        yaw: p.yaw,
        pitch: p.pitch,
        gravity: p.gravity,
      },
      inventory: this.inventory,
      selected: this.selected,
      shards: this.shards,
      stability: this.stability,
      time: this.dayTime,
      elapsed: this.elapsed,
      mined: this.mined,
      dive: this.dive,
    };
  }

  autosave() {
    if (this.mode !== 'playing' && this.mode !== 'paused') return;
    const data = this.captureSave();
    if (!data) return;
    if (writeSave(data)) {
      this.hasSave = true;
      $('btnContinue').disabled = false;
    }
  }

  // ---------------------------------------------------------------- loop

  tick(now) {
    requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000)) || 0;
    this.last = now;

    if (this.mode === 'playing') this.update(dt);
    if (this.renderer && this.mode !== 'loading') this.draw(dt);
    if (this.shot && this.mode !== 'loading') {
      this.shotFrames++;
      if (this.shotFrames > 5 && !window.__shotReady) window.__shotReady = true;
    }
    this.input.endFrame();
  }

  update(dt) {
    const input = this.input;
    const p = this.player;

    if (input.locked) p.look(input.mouseDX, input.mouseDY);
    p.update(dt, input);

    for (let i = 0; i < HOTBAR.length; i++) {
      if (input.hit('Digit' + (i + 1))) this.selectSlot(i);
    }
    if (input.wheel !== 0) this.selectSlot(this.selected + input.wheel);

    if (input.hit('KeyG')) {
      p.flip();
      this.audio.flip();
      this.ui.toast(p.gravity > 0 ? 'GRAVITY INVERTED — TOWARD THE ROCK' : 'GRAVITY NORMAL — INTO THE SKY', 'amber');
      this.hintsKey = '';
    }
    if (input.hit('KeyM')) {
      this.muted = !this.muted;
      this.audio.setMuted(this.muted);
      this.ui.toast(this.muted ? 'SOUND OFF' : 'SOUND ON');
    }

    const speed = Math.hypot(p.vel.x, p.vel.z);
    if (p.onGround && speed > 0.6) {
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.audio.step(p.sprint > 0);
        this.stepTimer = p.sprint > 0 ? 0.3 : 0.44;
      }
    }

    const eye = p.eye();
    this.target = this.world.raycast(eye, p.forwardVector(), REACH);
    const targetId = this.target
      ? this.world.get(this.target.x, this.target.y, this.target.z)
      : BLOCK.AIR;
    const targetDef = BLOCKS[targetId] || null;

    if (input.left && this.target) {
      this.mineProgress += dt / (0.42 + (targetDef ? targetDef.hardness : 0.5) * 1.2);
      this.mineTimer -= dt;
      if (this.mineTimer <= 0) {
        this.audio.mineTick();
        this.mineTimer = 0.19;
      }
      if (this.mineProgress >= 1) {
        this.breakBlock(this.target, targetId, targetDef);
        this.mineProgress = 0;
        this.mineTimer = 0.12;
      }
    } else {
      this.mineProgress = Math.max(0, this.mineProgress - dt * 2.6);
    }

    this.placeCooldown = Math.max(0, this.placeCooldown - dt);
    if ((input.rightPressed || (input.right && this.placeCooldown <= 0)) && this.target) {
      this.placeBlock(this.target);
    }

    if (input.hit('KeyE')) this.trySeal();

    this.updateParticles(dt);

    this.dayTime = (this.dayTime + dt / DAY_SECONDS) % 1;
    this.elapsed += dt;
    this.dive = Math.max(this.dive, p.pos.y - this.spawnY);
    this.stability -= DRAIN_PER_SEC * dt;

    const pos = p.pos;
    if (pos.y < -34 || pos.y > SIZE.y + 34 || pos.x < -10 || pos.z < -10 || pos.x > SIZE.x + 10 || pos.z > SIZE.z + 10) {
      this.endRun(false, 'SWEPT INTO THE SKY');
      return;
    }
    if (this.stability <= 0) {
      this.stability = 0;
      this.endRun(false, 'STRUCTURAL COLLAPSE');
      return;
    }

    this.updateHud();
  }

  selectSlot(index) {
    const n = HOTBAR.length;
    const next = ((index % n) + n) % n;
    if (next === this.selected) return;
    this.selected = next;
    this.audio.tone(540, 0.05, 'sine', 0.04);
    this.ui.setHotbar(this.selected, this.inventory);
  }

  breakBlock(target, id, def) {
    const defKnown = def || BLOCKS[id] || null;
    const crystal = this.world.crystalAt(target.x, target.y, target.z);
    this.world.set(target.x, target.y, target.z, BLOCK.AIR);
    this.mined++;
    const tint = defKnown ? defKnown.tint : [150, 150, 150];
    this.spawnParticles(target.x + 0.5, target.y + 0.5, target.z + 0.5, tint, 20);
    if (crystal) {
      crystal.found = true;
      this.shards++;
      this.stability = Math.min(MAX_STABILITY, this.stability + 7);
      this.audio.shard();
      this.ui.flash('#7ff0e0');
      this.ui.setShards(this.shards);
      this.ui.toast(`SKYGLASS SHARD ${this.shards} / ${SHARD_TOTAL}`);
      if (this.shards >= SHARD_TOTAL) this.ui.toast('THE RIFT OPENS — SEAL IT AT THE WELLSPRING', 'amber');
    } else {
      if (defKnown && defKnown.place) {
        this.inventory[id] = (this.inventory[id] || 0) + 1;
      }
      this.stability -= MINE_COST;
      this.audio.breakBlock(tint);
      this.ui.setHotbar(this.selected, this.inventory);
    }
  }

  placeBlock(target) {
    const id = HOTBAR[this.selected];
    if (!id) return;
    if ((this.inventory[id] || 0) <= 0) {
      this.ui.toast('NO ' + BLOCKS[id].name.toUpperCase() + ' LEFT', 'rose');
      this.placeCooldown = 0.4;
      return;
    }
    const x = target.x + target.nx;
    const y = target.y + target.ny;
    const z = target.z + target.nz;
    if (!target.nx && !target.ny && !target.nz) return;
    if (x < 0 || z < 0 || y < 0 || x >= SIZE.x || z >= SIZE.z || y >= SIZE.y) return;
    if (this.world.get(x, y, z) !== BLOCK.AIR) return;
    if (this.player.intersectsBlock(x, y, z)) {
      this.ui.toast('TOO CLOSE TO BUILD THERE', 'rose');
      this.placeCooldown = 0.4;
      return;
    }
    this.world.set(x, y, z, id);
    this.inventory[id] = Math.max(0, (this.inventory[id] || 0) - 1);
    this.stability = Math.min(MAX_STABILITY, this.stability + PLACE_GAIN);
    this.placeCooldown = 0.16;
    this.audio.place();
    this.spawnParticles(x + 0.5, y + 0.5, z + 0.5, BLOCKS[id].tint, 5);
    this.ui.setHotbar(this.selected, this.inventory);
  }

  trySeal() {
    if (this.shards < SHARD_TOTAL) {
      this.ui.toast(`${SHARD_TOTAL - this.shards} SHARD${SHARD_TOTAL - this.shards === 1 ? '' : 'S'} STILL BURIED`, 'amber');
      return;
    }
    const w = this.world.wellspring;
    const p = this.player;
    const d = Math.hypot(p.pos.x - w.x, p.pos.y - w.y, p.pos.z - w.z);
    if (d > 8.5) {
      this.ui.toast('THE WELLSPRING IS ELSEWHERE', 'amber');
      return;
    }
    this.audio.seal();
    this.endRun(true);
  }

  spawnParticles(x, y, z, tint, count) {
    for (let i = 0; i < count; i++) {
      const max = 0.45 + Math.random() * 0.55;
      this.particles.push({
        x,
        y,
        z,
        vx: (Math.random() - 0.5) * 4.2,
        vy: (Math.random() - 0.5) * 4.2,
        vz: (Math.random() - 0.5) * 4.2,
        life: max,
        max,
        r: Math.min(1, (tint[0] / 255) * (0.72 + Math.random() * 0.36)),
        g: Math.min(1, (tint[1] / 255) * (0.72 + Math.random() * 0.36)),
        b: Math.min(1, (tint[2] / 255) * (0.72 + Math.random() * 0.36)),
        size: 0.055 + Math.random() * 0.07,
      });
    }
    if (this.particles.length > 240) this.particles.splice(0, this.particles.length - 240);
  }

  updateParticles(dt) {
    const g = this.player ? this.player.gravity : 1;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= g * 7.5 * dt;
      p.vx *= 1 - 1.6 * dt;
      p.vz *= 1 - 1.6 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size = Math.max(0.02, p.size - dt * 0.1);
    }
  }

  updateHud() {
    const p = this.player;
    this.ui.setStability(this.stability);
    this.ui.setClock(this.dayTime);
    this.ui.setGravity(p.gravity);
    this.ui.setHotbar(this.selected, this.inventory);
    this.ui.setBreak(this.mineProgress, this.input.left && !!this.target);

    const key = p.gravity + ':' + this.shards;
    if (key !== this.hintsKey) {
      this.hintsKey = key;
      this.ui.setHints(p.gravity, this.shards);
    }

    let best = null;
    let bestD = Infinity;
    for (const c of this.world.crystals) {
      if (c.found) continue;
      const d = p.distanceTo(c.x + 0.5, c.y + 0.5, c.z + 0.5);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) {
      const rel = p.headingTo(best.x + 0.5, best.z + 0.5) - p.yaw;
      this.ui.setCompass('NEAREST SHARD', rel, bestD, bestD < 18);
    } else if (this.shards >= SHARD_TOTAL) {
      const w = this.world.wellspring;
      const d = Math.hypot(p.pos.x - w.x, p.pos.y - w.y, p.pos.z - w.z);
      this.ui.setCompass('WELLSPRING — PRESS E', p.headingTo(w.x, w.z) - p.yaw, d, true);
    } else {
      this.ui.setCompass('NEAREST SHARD', 0, 0, false);
    }

    const offIsland = this.world.bottomAt(p.pos.x, p.pos.z) === 999;
    this.ui.setDrift(offIsland && this.shards < SHARD_TOTAL);
  }

  draw(dt) {
    const p = this.player;
    const mining = this.mineProgress > 0;
    if (mining) this.swingPhase += dt * 16;
    else this.swingPhase = 0;
    const swing = mining ? Math.abs(Math.sin(this.swingPhase)) * 0.32 : 0;
    const bob = p && p.onGround
      ? [Math.sin(p.bobTime) * 0.012, Math.cos(p.bobTime * 2) * 0.009]
      : [0, 0];

    this.renderer.setTime(this.dayTime);
    this.renderer.render({
      eye: p ? p.eye() : [0, 0, 0],
      yaw: p ? p.yaw : 0,
      pitch: p ? p.pitch : 0,
      fov: 74,
      target: this.mode === 'playing' ? this.target : null,
      progress: this.mineProgress,
      particles: this.particles,
      selected: HOTBAR[this.selected],
      hand: this.mode !== 'title',
      handBob: bob,
      swing,
    });
  }

  // ---------------------------------------------------------------- screenshots

  applyShotMode() {
    if (!this.shot) return;
    if (this.shot === 'play') {
      this.startPlaying();
      this.player.yaw = 0.62;
      this.player.pitch = 0.32;
      this.shards = 3;
      this.ui.setShards(3);
      this.inventory[BLOCK.MOSS] = 9;
      this.ui.setHotbar(this.selected, this.inventory);
      this.ui.toast('THREE SHARDS RECOVERED');
    } else if (this.shot === 'end') {
      this.mode = 'playing';
      this.shards = SHARD_TOTAL;
      this.stability = 68;
      this.elapsed = 486;
      this.mined = 214;
      this.dive = 17;
      this.endRun(true);
    }
  }

  // ---------------------------------------------------------------- buttons

  bindButtons() {
    const on = (id, fn) => {
      const el = $(id);
      if (el) el.addEventListener('click', fn);
    };

    on('btnStart', () => {
      if (this.mode !== 'title') return;
      this.audio.ensure();
      this.launch(this.seed);
    });

    on('btnContinue', () => {
      if (this.mode !== 'title') return;
      this.audio.ensure();
      this.continueRun();
    });

    on('btnNew', () => {
      if (this.mode !== 'title') return;
      this.audio.ensure();
      clearSave();
      this.hasSave = false;
      $('btnContinue').disabled = true;
      this.launch(randomSeed());
    });

    on('btnResume', () => this.resumeGame());

    on('btnSaveQuit', () => {
      this.autosave();
      this.toTitle();
    });

    on('btnWinRestart', () => {
      this.launch(randomSeed());
    });

    on('btnWinTitle', () => this.toTitle());

    on('btnLoseRestart', () => {
      clearSave();
      this.launch(this.seed);
    });

    on('btnLoseTitle', () => this.toTitle());

    window.addEventListener('beforeunload', () => this.autosave());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.autosave();
    });
  }
}

// One live game, exposed for debugging in the console.
const game = new Game();
window.__quarryfall = game;
