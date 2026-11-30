// DOM shell: HUD readouts, hotbar, toasts and the title/pause/end screens.
import { BLOCKS, HOTBAR, SHARD_TOTAL } from './config.js';
import { makeBlockIcon } from './textures.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.hud = $('hud');
    this.title = $('title');
    this.pause = $('pause');
    this.win = $('win');
    this.lose = $('lose');
    this.loading = $('loading');
    this.shardCount = $('shardCount');
    this.shardTotal = $('shardTotal');
    this.stabilityFill = $('stabilityFill');
    this.stabilityNum = $('stabilityNum');
    this.gravityWord = $('gravityWord');
    this.clockName = $('clockName');
    this.clockTime = $('clockTime');
    this.clockDot = $('clockDot');
    this.seedTag = $('seedTag');
    this.toasts = $('toasts');
    this.compassArrow = $('compassArrow');
    this.compassText = $('compassText');
    this.crosshair = $('crosshair');
    this.breakRing = $('breakRing');
    this.slotName = $('slotName');
    this.drift = $('drift');
    this.flashEl = $('flash');
    this.hints = $('hints');
    this.hotbarSlots = [];
    this.buildHotbar();
    this.lastShardFlash = 0;
  }

  buildHotbar() {
    const bar = $('hotbar');
    bar.innerHTML = '';
    for (let i = 0; i < HOTBAR.length; i++) {
      const id = HOTBAR[i];
      const slot = document.createElement('div');
      slot.className = 'slot';
      const icon = makeBlockIcon(BLOCKS[id].tile, 56);
      slot.appendChild(icon);
      const key = document.createElement('span');
      key.className = 'key';
      key.textContent = String(i + 1);
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = '0';
      slot.appendChild(key);
      slot.appendChild(count);
      bar.appendChild(slot);
      this.hotbarSlots.push({ el: slot, count, id });
    }
  }

  screen(name) {
    for (const [key, el] of [['title', this.title], ['pause', this.pause], ['win', this.win], ['lose', this.lose], ['loading', this.loading]]) {
      el.classList.toggle('hidden', key !== name);
    }
  }

  showHud(show) {
    this.hud.classList.toggle('hidden', !show);
  }

  setShards(n) {
    this.shardCount.textContent = String(n);
    this.shardTotal.textContent = `/ ${SHARD_TOTAL}`;
  }

  setStability(value) {
    const v = Math.max(0, Math.min(100, value));
    this.stabilityFill.style.width = `${v}%`;
    this.stabilityNum.textContent = `${Math.round(v)}%`;
    this.stabilityFill.classList.toggle('low', v < 32);
  }

  setGravity(g) {
    const inverted = g > 0;
    this.gravityWord.textContent = inverted ? 'INVERTED ↑' : 'NORMAL ↓';
    this.gravityWord.classList.toggle('normal', !inverted);
  }

  setSeed(seed) {
    this.seedTag.textContent = `SEED ${seed}`;
  }

  setClock(time) {
    const hour = (time * 24 + 6) % 24;
    const h = Math.floor(hour);
    const m = Math.floor((hour % 1) * 60);
    this.clockTime.textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    let name = 'NIGHT';
    let color = '#6c86ff';
    if (hour >= 5 && hour < 8) {
      name = 'DAWN';
      color = '#ff9a6c';
    } else if (hour >= 8 && hour < 17) {
      name = 'DAY';
      color = '#ffe0a0';
    } else if (hour >= 17 && hour < 20.5) {
      name = 'DUSK';
      color = '#ffb45c';
    }
    this.clockName.textContent = name;
    this.clockTime.style.color = 'var(--ink)';
    this.clockDot.style.background = color;
    this.clockDot.style.boxShadow = `0 0 10px 1px ${color}`;
  }

  toast(text, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = text;
    this.toasts.appendChild(el);
    setTimeout(() => el.remove(), 2700);
    while (this.toasts.children.length > 4) this.toasts.firstChild.remove();
  }

  setCompass(label, angle, distance, strong = false) {
    this.compassArrow.style.transform = `rotate(${angle}rad)`;
    this.compassArrow.style.borderBottomColor = strong ? 'var(--amber)' : 'var(--cyan)';
    this.compassText.innerHTML = `${label} <strong>${Math.round(distance)}m</strong>`;
  }

  setDrift(show) {
    this.drift.classList.toggle('show', show);
  }

  setBreak(progress, active) {
    this.breakRing.style.opacity = active || progress > 0.01 ? '1' : '0';
    const deg = Math.round(progress * 360);
    this.breakRing.style.background = `conic-gradient(var(--cyan) ${deg}deg, transparent ${deg}deg)`;
    this.crosshair.classList.toggle('active', active);
  }

  setHotbar(selected, inventory) {
    for (let i = 0; i < this.hotbarSlots.length; i++) {
      const slot = this.hotbarSlots[i];
      slot.el.classList.toggle('selected', i === selected);
      const count = inventory[slot.id] || 0;
      slot.count.textContent = String(count);
      slot.el.classList.toggle('empty', count <= 0);
    }
    const def = BLOCKS[this.hotbarSlots[selected].id];
    if (this.slotName.dataset.id !== String(selected)) {
      this.slotName.dataset.id = String(selected);
      this.slotName.textContent = def.name.toUpperCase();
      this.slotName.classList.add('show');
      clearTimeout(this.slotTimer);
      this.slotTimer = setTimeout(() => this.slotName.classList.remove('show'), 1100);
    }
  }

  flash(color = '#ff6a4d') {
    this.flashEl.style.background = color;
    this.flashEl.style.opacity = '0.55';
    setTimeout(() => (this.flashEl.style.opacity = '0'), 40);
  }

  setHints(gravity, shards) {
    const g = gravity > 0 ? 'INVERTED (toward the island)' : 'NORMAL (into the sky)';
    const next = shards >= SHARD_TOTAL
      ? '<b>E</b> seal the rift at the wellspring'
      : '<b>LMB</b> mine &nbsp; <b>RMB</b> place &nbsp; <b>G</b> flip gravity';
    this.hints.innerHTML = `GRAVITY <b>${g}</b><br>${next}<br><b>1–6</b> blocks &nbsp; <b>M</b> mute`;
  }

  winStats({ time, shards, stability, score }) {
    $('winTime').textContent = formatClock(time);
    $('winShards').textContent = `${shards} / ${SHARD_TOTAL}`;
    $('winStability').textContent = `${Math.round(stability)}%`;
    $('winScore').textContent = String(score);
  }

  loseStats({ reason, time, shards, mined, dive }) {
    $('loseReason').textContent = reason;
    $('loseTime').textContent = formatClock(time);
    $('loseShards').textContent = `${shards} / ${SHARD_TOTAL}`;
    $('loseMined').textContent = String(mined);
    $('loseDive').textContent = `${Math.round(dive)} m`;
  }
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}
