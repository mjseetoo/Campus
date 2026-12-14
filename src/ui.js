// HUD: place banners, toasts, prompt, buzz meter, shotgun meter, clock, minimap and full map.
import { PALETTE, ringCentroid } from './world.js';
import { H, terrainInfo } from './terrain.js';

const $ = (s) => document.querySelector(s);

export class UI {
  constructor(touch) {
    this.touch = touch;
    this.el = {
      hud: $('#hud'), banner: $('#banner'), toast: $('#toast'), prompt: $('#prompt'), buzz: $('#buzz i'), buzzWrap: $('#buzz'),
      stats: $('#stats'), sg: $('#shotgun'), sgNeedle: $('#shotgun .needle'), sgZone: $('#shotgun .zone'), clock: $('#clock'),
      mini: $('#minimap'), map: $('#map'), mapCanvas: $('#map canvas'), flags: $('#flagc'),
      speedBoost: $('#speedBoost'),
    };
    this.toastT = 0; this.bannerT = 0; this.lastPlace = null;
  }
  show(on) { this.el.hud.classList.toggle('on', on); document.body.classList.toggle('touch', this.touch); }
  banner(title, sub = '') {
    this.el.banner.innerHTML = `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}`;
    this.el.banner.classList.remove('on'); void this.el.banner.offsetWidth; this.el.banner.classList.add('on');
    clearTimeout(this.bannerT); this.bannerT = setTimeout(() => this.el.banner.classList.remove('on'), 3600);
  }
  toast(msg, big = false) {
    const t = this.el.toast; t.textContent = msg; t.classList.toggle('big', big);
    t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
    clearTimeout(this.toastT); this.toastT = setTimeout(() => t.classList.remove('on'), big ? 3200 : 2200);
  }
  prompt(html) {
    if (html === this._p) return; this._p = html;
    this.el.prompt.innerHTML = html || ''; this.el.prompt.classList.toggle('on', !!html);
    document.body.classList.toggle('can-act', !!html);
  }
  buzz(v) {
    this.el.buzz.style.transform = `scaleX(${v / 100})`;
    this.el.buzzWrap.classList.toggle('hot', v > 70);
    document.documentElement.style.setProperty('--buzz', (v / 100).toFixed(3));
    const b = Math.max(0, v - 25) / 75;
    const c = document.querySelector('#c');
    if (c) c.style.filter = b > 0.01 ? `blur(${(b * b * 2.2).toFixed(2)}px) saturate(${(1 + b * 0.35).toFixed(2)}) sepia(${(b * 0.18).toFixed(2)})` : '';
  }
  stats(tg) {
    this.el.stats.textContent = `🍺 ${tg.count}  ·  shotguns ${tg.shotguns}${tg.best ? `  ·  best ${tg.best}s` : ''}`;
  }
  shotgun(sg, needle) {
    this.el.sg.classList.toggle('on', !!sg);
    if (!sg) return;
    this.el.sgZone.style.left = `${(sg.zone - sg.width / 2) * 100}%`; this.el.sgZone.style.width = `${sg.width * 100}%`;
    this.el.sgNeedle.style.left = `${needle * 100}%`;
  }
  flags(n, total) { if (this.el.flags) this.el.flags.textContent = `🏴‍☠️ ${n}/${total} flags`; }
  speedBoost(seconds) {
    const active = seconds > 0;
    this.el.speedBoost.classList.toggle('on', active);
    this.el.speedBoost.textContent = active ? `⚡ Speed boost · ${Math.ceil(seconds)}s` : '';
  }
  clock(hour, day = '', gameDay = false) {
    const h = Math.floor(hour) % 24, m = Math.floor((hour % 1) * 60);
    const txt = `${gameDay ? '🏈 ' : ''}${day} ${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    if (txt !== this._c) { this._c = txt; this.el.clock.textContent = txt; }
  }
}

// Paints the map once from the same data and palette; each frame only blits a rotated crop.
export class MiniMap {
  constructor(world, groundCanvas, ui) {
    this.w = world; this.ui = ui;
    const { x0, z0, x1, z1 } = world.bounds;
    const S = 2048 / Math.max(x1 - x0, z1 - z0);
    this.s = S;
    const cv = this.base = document.createElement('canvas');
    cv.width = Math.round((x1 - x0) * S); cv.height = Math.round((z1 - z0) * S);
    const g = cv.getContext('2d');
    g.drawImage(groundCanvas, 0, 0, cv.width, cv.height);
    g.fillStyle = 'rgba(40,20,60,0.10)'; g.fillRect(0, 0, cv.width, cv.height);
    const X = (x) => (x - x0) * S, Z = (z) => (z - z0) * S;
    // Relief: hillshade (light from the north-west, exaggerated x6) and a contour line every 2 m, so College Hill,
    // the stadium rise and the Tar River valley read on the map.
    if (terrainInfo()) {
      const W = cv.width, Hh = cv.height, img = g.getImageData(0, 0, W, Hh), px = img.data, step = 1 / S;
      for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
        const x = x0 + (i + 0.5) * step, z = z0 + (j + 0.5) * step, h = H(x, z);
        const dx = (H(x + step, z) - H(x - step, z)) * 3, dz = (H(x, z + step) - H(x, z - step)) * 3;
        const shade = Math.max(0.55, Math.min(1.35, 1 + (dx + dz) * 0.5 / step * -0.18));
        const k = (j * W + i) * 4;
        const contour = Math.abs((h / 2) - Math.round(h / 2)) < 0.05 * Math.max(1, Math.hypot(dx, dz) / step) ? 0.82 : 1;
        for (let c = 0; c < 3; c++) px[k + c] = Math.min(255, px[k + c] * shade * contour);
      }
      g.putImageData(img, 0, 0);
    }
    for (const b of world.buildings) {
      g.beginPath(); g.moveTo(X(b.ring[0]), Z(b.ring[1]));
      for (let i = 2; i < b.ring.length; i += 2) g.lineTo(X(b.ring[i]), Z(b.ring[i + 1]));
      g.closePath();
      g.fillStyle = b.cls === 0 || b.cls === 3 ? '#b35a40' : b.cls === 1 ? '#e8d6b8' : '#c9b8a0';
      g.fill();
    }
    // Roads and paths drawn crisply at map scale.
    g.lineCap = 'round'; g.lineJoin = 'round';
    const line = (r) => { g.beginPath(); g.moveTo(X(r.pts[0]), Z(r.pts[1])); for (let i = 2; i < r.pts.length; i += 2) g.lineTo(X(r.pts[i]), Z(r.pts[i + 1])); };
    for (const r of world.roads) if (r.k !== 'road') { g.strokeStyle = '#e8dcc2'; g.lineWidth = Math.max(1, r.w * S); line(r); g.stroke(); }
    for (const r of world.roads) if (r.k === 'road') { g.strokeStyle = '#5f5853'; g.lineWidth = Math.max(1.5, r.w * S); line(r); g.stroke(); }
    this.X = X; this.Z = Z;
    this.mctx = ui.el.mini.getContext('2d');
    this.labels = [];
  }
  addLabel(name, x, z, hood = false) {
    this.labels.push({ name, x, z, hood });
    if (hood) {   // also into the minimap base, so the small map names the neighbourhood you're in
      const g = this.base.getContext('2d');
      g.save(); g.font = '800 30px ui-rounded, system-ui, sans-serif'; g.textAlign = 'center'; g.letterSpacing = '4px';
      g.lineWidth = 6; g.strokeStyle = 'rgba(32,18,58,0.7)'; g.strokeText(name.toUpperCase(), this.X(x), this.Z(z));
      g.fillStyle = 'rgba(253,200,47,0.95)'; g.fillText(name.toUpperCase(), this.X(x), this.Z(z)); g.restore();
    }
  }
  draw(px, pz, yaw, face, hints = []) {
    const c = this.ui.el.mini, g = this.mctx, R = c.width / 2;
    g.save(); g.clearRect(0, 0, c.width, c.height);
    g.beginPath(); g.arc(R, R, R, 0, Math.PI * 2); g.clip();
    g.fillStyle = PALETTE.yard; g.fillRect(0, 0, c.width, c.height);
    g.translate(R, R); g.rotate(yaw);
    const zoom = 1.6;
    g.scale(zoom, zoom);
    g.drawImage(this.base, -this.X(px), -this.Z(pz));
    // Nearby unfound pirate flags.
    g.fillStyle = '#141018'; g.strokeStyle = '#fff4e2'; g.lineWidth = 1;
    for (const [x, z] of hints) { g.beginPath(); g.arc(this.X(x) - this.X(px), this.Z(z) - this.Z(pz), 3, 0, 6.3); g.fill(); g.stroke(); }
    g.restore();
    // Player arrow (map rotates so the camera's forward is up).
    g.save(); g.translate(R, R); g.rotate(yaw - face);
    g.fillStyle = PALETTE.gold; g.strokeStyle = '#2a1442'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6.5, 7); g.lineTo(0, 3); g.lineTo(-6.5, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
  drawFull(px, pz, face) {
    const c = this.ui.el.mapCanvas, g = c.getContext('2d');
    const W = c.width = Math.min(innerWidth - 32, 900) * devicePixelRatio, H = c.height = Math.min(innerHeight - 140, 900) * devicePixelRatio;
    c.style.width = `${W / devicePixelRatio}px`; c.style.height = `${H / devicePixelRatio}px`;
    const k = Math.min(W / this.base.width, H / this.base.height);
    const ox = (W - this.base.width * k) / 2, oy = (H - this.base.height * k) / 2;
    g.fillStyle = '#20123a'; g.fillRect(0, 0, W, H);
    g.drawImage(this.base, ox, oy, this.base.width * k, this.base.height * k);
    g.font = `${13 * devicePixelRatio}px ui-rounded, system-ui, sans-serif`; g.textAlign = 'center';
    // Neighbourhoods: large spaced capitals, no pin.
    for (const l of this.labels.filter((q) => q.hood)) {
      const x = ox + this.X(l.x) * k, y = oy + this.Z(l.z) * k;
      g.save(); g.font = `800 ${20 * devicePixelRatio}px ui-rounded, system-ui, sans-serif`; g.letterSpacing = `${3 * devicePixelRatio}px`;
      g.lineWidth = 4 * devicePixelRatio; g.strokeStyle = 'rgba(32,18,58,0.85)'; g.strokeText(l.name.toUpperCase(), x, y);
      g.fillStyle = PALETTE.gold; g.fillText(l.name.toUpperCase(), x, y); g.restore();
    }
    for (const l of this.labels.filter((q) => !q.hood)) {
      const x = ox + this.X(l.x) * k, y = oy + this.Z(l.z) * k;
      g.fillStyle = 'rgba(32,18,58,0.78)'; const w = g.measureText(l.name).width + 12 * devicePixelRatio;
      g.fillRect(x - w / 2, y - 22 * devicePixelRatio, w, 18 * devicePixelRatio);
      g.fillStyle = '#fff4e2'; g.fillText(l.name, x, y - 8 * devicePixelRatio);
      g.fillStyle = PALETTE.gold; g.beginPath(); g.arc(x, y, 3 * devicePixelRatio, 0, 6.3); g.fill();
    }
    const x = ox + this.X(px) * k, y = oy + this.Z(pz) * k;
    g.save(); g.translate(x, y); g.rotate(-face); g.scale(devicePixelRatio * 1.3, devicePixelRatio * 1.3);
    g.fillStyle = PALETTE.gold; g.strokeStyle = '#2a1442'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6.5, 7); g.lineTo(0, 3); g.lineTo(-6.5, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
}

export function placeLabels(world) {
  return world.places.filter((p) => p.imp <= 1 && !/ECU|East Carolina|Run|Branch|Creek|Greenway/.test(p.name)).map((p) => { const [x, z] = ringCentroid(p.ring); return { name: p.name, x, z, hood: /^(The Grid|College Hill|West End)$/.test(p.name) }; });
}

export class InventoryPanel {
  constructor(player, onConsume) {
    this.player = player;
    this.onConsume = onConsume;
    this.el = $('#inventory');
    this.cash = $('#inventory-cash');
    this.grid = $('#inventory-grid');
    this.el.classList.remove('on');
    this.el.setAttribute('aria-hidden', 'true');
    $('#inventory-close').addEventListener('click', () => this.setOpen(false));
    this.el.addEventListener('click', (event) => {
      if (event.target === this.el) this.setOpen(false);
    });
    this.grid.addEventListener('click', (event) => {
      const slot = event.target.closest('[data-item]');
      if (slot) this.consume(slot.dataset.item);
    });
    this.grid.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-item]')) {
        event.preventDefault();
        this.consume(event.target.dataset.item);
      }
    });
  }

  isOpen() {
    return this.el.classList.contains('on');
  }

  toggle() {
    this.setOpen(!this.isOpen());
    return this.isOpen();
  }

  setOpen(on) {
    this.el.classList.toggle('on', on);
    this.el.setAttribute('aria-hidden', String(!on));
    if (on) {
      this.draw();
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }

  draw() {
    const bucks = Number(this.player.pirateBucks) || 0;
    this.cash.textContent = `${new Intl.NumberFormat().format(bucks)} PB`;
    this.cash.setAttribute('aria-label', `${new Intl.NumberFormat().format(bucks)} Pirate Bucks`);

    const itemNames = {
      zyns: { name: 'Zyns', icon: '🟦' },
      celsius: { name: 'Celsius', icon: '⚡' },
    };
    const items = Object.entries(this.player.consumables || {});
    this.grid.replaceChildren();

    for (let i = 0; i < 20; i++) {
      const item = items[i];
      const slot = document.createElement('div');
      slot.className = `inventory-slot${item ? '' : ' empty'}`;
      slot.setAttribute('role', 'listitem');
      slot.setAttribute('aria-label', item ? `${itemNames[item[0]]?.name || item[0]}: ${item[1]}` : 'Empty slot');

      if (item) {
        const [key, quantity] = item;
        const info = itemNames[key] || { name: key, icon: '📦' };
        const available = Number.isFinite(Number(quantity)) && Number(quantity) > 0;
        if (available) {
          slot.dataset.item = key;
          slot.tabIndex = 0;
          slot.setAttribute('role', 'button');
          slot.setAttribute('aria-label', `Use ${info.name}, ${quantity} remaining`);
          slot.title = `Use ${info.name}`;
        } else {
          slot.setAttribute('aria-disabled', 'true');
        }
        const icon = document.createElement('span');
        icon.className = 'inventory-icon';
        icon.textContent = info.icon;
        const name = document.createElement('span');
        name.className = 'inventory-name';
        name.textContent = info.name;
        const count = document.createElement('span');
        count.className = 'inventory-qty';
        count.textContent = `×${quantity}`;
        slot.append(icon, name, count);
      }

      this.grid.append(slot);
    }
  }

  consume(item) {
    const quantity = Number(this.player.consumables?.[item]);
    if (!Number.isFinite(quantity) || quantity <= 0 || !this.onConsume(item)) return false;
    this.player.consumables[item] = quantity - 1;
    this.draw();
    return true;
  }
}