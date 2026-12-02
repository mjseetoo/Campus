// HUD: place banners, toasts, prompt, buzz meter, shotgun meter, clock, minimap and full map.
import { PALETTE, ringCentroid } from './world.js';

const $ = (s) => document.querySelector(s);

export class UI {
  constructor(touch) {
    this.touch = touch;
    this.el = {
      hud: $('#hud'), banner: $('#banner'), toast: $('#toast'), prompt: $('#prompt'), buzz: $('#buzz i'), buzzWrap: $('#buzz'),
      stats: $('#stats'), sg: $('#shotgun'), sgNeedle: $('#shotgun .needle'), sgZone: $('#shotgun .zone'), clock: $('#clock'),
      mini: $('#minimap'), map: $('#map'), mapCanvas: $('#map canvas'), flags: $('#flagc'),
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
  addLabel(name, x, z) { this.labels.push({ name, x, z }); }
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
    for (const l of this.labels) {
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
  return world.places.filter((p) => p.imp <= 1 && !/ECU|East Carolina|Run|Branch|Creek|Greenway/.test(p.name)).map((p) => { const [x, z] = ringCentroid(p.ring); return { name: p.name, x, z }; });
}
