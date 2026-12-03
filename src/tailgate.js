// Props (lamps, banners, tents, coolers, porch string lights, pong tables) and the tailgate mechanic:
// crack a cold one (E), shotgun one (hold Q, release in the gold zone), hydrate at fountains and water coolers.
import * as THREE from 'three';
import { H } from './terrain.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { litMaterial } from './env.js';
import { colored, PALETTE, ringCentroid } from './world.js';

export const BEER = 0, WATER = 1, FOUNTAIN = 2, PORCH = 3;

export function inst(geo, mat, mats, shadow = true) {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length));
  im.count = mats.length; mats.forEach((m, i) => im.setMatrixAt(i, m));
  im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere();
  return im;
}
// y is height above the terrain at (x, z).
export const M4 = (x, y, z, ry = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y + H(x, z), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(s, s, s));
export const clean = (g) => { g = g.index ? g.toNonIndexed() : g; if (g.attributes.uv) g.deleteAttribute('uv'); return g; };
export const posOf = (m) => new THREE.Vector3().setFromMatrixPosition(m);

let GEOS = null;
export function propGeos() {
  if (GEOS) return GEOS;
  const cup = (x, z) => clean(colored(new THREE.CylinderGeometry(0.05, 0.04, 0.12, 7).translate(x, 0.82, z), '#d63b3b'));
  const cups = [];
  for (const end of [-1, 1]) for (const [a, b] of [[0, 0], [-0.06, 0.1], [0.06, 0.1], [-0.12, 0.2], [0, 0.2], [0.12, 0.2]]) cups.push(cup(a, end * (0.95 + b)));
  GEOS = {
    cooler: mergeGeometries([
      clean(colored(new THREE.BoxGeometry(0.72, 0.4, 0.44).translate(0, 0.2, 0), PALETTE.purple)),
      clean(colored(new THREE.BoxGeometry(0.76, 0.08, 0.48).translate(0, 0.44, 0), PALETTE.gold)),
      clean(colored(new THREE.BoxGeometry(0.4, 0.04, 0.06).translate(0, 0.5, 0), '#f6efe2')),
    ]),
    jug: mergeGeometries([
      clean(colored(new THREE.BoxGeometry(0.9, 0.7, 0.6).translate(0, 0.35, 0), '#e9e2d6')),
      clean(colored(new THREE.CylinderGeometry(0.22, 0.22, 0.48, 12).translate(0, 0.94, 0), '#3f8fd0')),
      clean(colored(new THREE.CylinderGeometry(0.23, 0.23, 0.06, 12).translate(0, 1.2, 0), '#f6efe2')),
    ]),
    tent: (hex) => mergeGeometries([
      clean(colored(new THREE.ConeGeometry(2.3, 0.9, 4, 1, true).rotateY(Math.PI / 4).translate(0, 2.65, 0), hex)),
      ...[[-1.55, -1.55], [1.55, -1.55], [1.55, 1.55], [-1.55, 1.55]].map(([a, b]) => clean(colored(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 4).translate(a, 1.1, b), '#d9d6d0'))),
    ]),
    couch: mergeGeometries([
      clean(colored(new THREE.BoxGeometry(1.9, 0.42, 0.85).translate(0, 0.21, 0), '#7a4b6e')),
      clean(colored(new THREE.BoxGeometry(1.9, 0.5, 0.2).translate(0, 0.65, -0.33), '#6a3f5f')),
      clean(colored(new THREE.BoxGeometry(0.2, 0.3, 0.85).translate(-0.85, 0.57, 0), '#6a3f5f')),
      clean(colored(new THREE.BoxGeometry(0.2, 0.3, 0.85).translate(0.85, 0.57, 0), '#6a3f5f')),
    ]),
    bulb: clean(colored(new THREE.IcosahedronGeometry(0.07, 0), '#ffd27a')),
    // Beer pong table: 2.4 m long, cups racked at both ends.
    pong: mergeGeometries([
      clean(colored(new THREE.BoxGeometry(0.62, 0.05, 2.44).translate(0, 0.74, 0), '#f3efe6')),
      clean(colored(new THREE.BoxGeometry(0.64, 0.02, 0.06).translate(0, 0.765, 0), PALETTE.purple)),
      ...[[-0.27, -1.1], [0.27, -1.1], [0.27, 1.1], [-0.27, 1.1]].map(([a, b]) => clean(colored(new THREE.BoxGeometry(0.04, 0.72, 0.04).translate(a, 0.36, b), '#9a9a9a'))),
      ...cups,
    ]),
  };
  return GEOS;
}

export function nearestRoad(world, x, z, test = (r) => r.k === 'road') {
  let best = null;
  for (const r of world.roads) {
    if (!test(r)) continue;
    for (let i = 0; i < r.pts.length - 2; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], dx = r.pts[i + 2] - ax, dz = r.pts[i + 3] - az, L2 = dx * dx + dz * dz || 1;
      let t = ((x - ax) * dx + (z - az) * dz) / L2; t = Math.max(0, Math.min(1, t));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) best = { d, px, pz, r };
    }
  }
  return best;
}

// Front yard of a house: toward its nearest street, just outside the wall. Adds couch, string lights
// and a pong table to `out` (arrays of matrices); returns the cooler position.
export function addPorch(world, b, out) {
  const [x, z] = ringCentroid(b.ring);
  const rd = nearestRoad(world, x, z);
  if (!rd) return null;
  const dx = rd.px - x, dz = rd.pz - z, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
  let reach = 0; for (let i = 0; i < b.ring.length; i += 2) reach = Math.max(reach, (b.ring[i] - x) * ux + (b.ring[i + 1] - z) * uz);
  const fx = x + ux * (reach + 2.6), fz = z + uz * (reach + 2.6);
  const ry = Math.atan2(ux, uz);
  out.couch.push(M4(fx - uz * 1.6, 0, fz + ux * 1.6, ry + Math.PI));
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, sx = -4 + 8 * t, y = 2.7 - Math.sin(t * Math.PI) * 0.5;
    out.bulb.push(M4(fx - uz * sx - ux * 0.6, y, fz + ux * sx - uz * 0.6));
  }
  // Pong table off to the other side, long axis across the yard.
  const tx = fx + uz * 3.4 + ux * 0.8, tz = fz - ux * 3.4 + uz * 0.8;
  out.pong.push(M4(tx, 0, tz, ry + Math.PI / 2));
  return { x: fx, z: fz, table: [tx, tz] };
}

export function buildProps(world, places, collider, crowd, stadium) {
  const group = new THREE.Group(); group.name = 'props';
  const isCampus = (x, z) => { const p = places.at(x, z, 0); return p && /ECU|East Carolina/.test(p.name); };

  // ---- Lamps with purple and gold banners along campus walks.
  const lamps = [], banners = [[], []];
  let k = 0;
  for (const r of world.roads) {
    if (r.k !== 'walk' || r.w < 2) continue;
    let acc = 14;
    for (let i = 0; i < r.pts.length - 2; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], L = Math.hypot(bx - ax, bz - az);
      while (acc < L) {
        const t = acc / L, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const nx = -(bz - az) / L, nz = (bx - ax) / L, side = (k % 2 ? 1 : -1) * (r.w / 2 + 0.6);
        const lx = x + nx * side, lz = z + nz * side;
        if (isCampus(lx, lz)) {
          const ry = Math.atan2(bx - ax, bz - az);
          lamps.push(M4(lx, 0, lz, ry));
          if (k % 2 === 0) banners[(k / 2) % 2].push(M4(lx, 0, lz, ry));
          collider.addCircle(lx, lz, 0.18);
          k++;
        }
        acc += 34;
      }
      acc -= L;
    }
  }
  const pole = mergeGeometries([
    clean(colored(new THREE.CylinderGeometry(0.07, 0.1, 4.2, 6).translate(0, 2.1, 0), '#2c3530')),
    clean(colored(new THREE.CylinderGeometry(0.18, 0.12, 0.3, 6).translate(0, 4.25, 0), '#2c3530')),
    clean(colored(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 4).rotateZ(Math.PI / 2).translate(0.45, 3.6, 0), '#2c3530')),
  ]);
  const globe = clean(colored(new THREE.SphereGeometry(0.22, 8, 6).translate(0, 4.55, 0), '#fff1cf'));
  const banner = (hex) => clean(colored(new THREE.BoxGeometry(0.04, 1.4, 0.6).translate(0.62, 2.85, 0).rotateY(Math.PI / 2), hex));
  const vmat = litMaterial({ vertexColors: true });
  const emat = litMaterial({ vertexColors: true, emissiveNight: true });
  group.add(inst(pole, vmat, lamps));
  group.add(inst(globe, emat, lamps, false));
  group.add(inst(banner(PALETTE.purple), vmat, banners[0]));
  group.add(inst(banner(PALETTE.gold), vmat, banners[1]));

  // ---- Coolers, tents, couches, string lights, pong tables, and the people around them.
  const spots = [];
  const out = { cooler: [], jug: [], tent: [[], [], []], couch: [], bulb: [], pong: [] };
  let n = 0;
  const houseByPos = new Map(world.buildings.filter((b) => b.party).map((b) => [ringCentroid(b.ring).map((v) => Math.round(v)).join(','), b]));
  for (const c of world.coolers) {
    let { x, z, kind } = c;
    const seed = (n++ * 0.6180339) % 1;
    const spot = { kind };
    if (kind === PORCH) {
      const b = houseByPos.get([Math.round(x), Math.round(z)].join(','));
      const p = b && addPorch(world, b, out);
      if (p) { x = p.x; z = p.z; spot.table = p.table; collider.addCircle(p.table[0], p.table[1], 0.9); }
      out.cooler.push(M4(x, 0, z, seed * 6));
      crowd.add(x, z, 4 + Math.floor(seed * 3), seed * 6.28);
    } else if (kind === BEER) {
      out.cooler.push(M4(x, 0, z, seed * 6));
      const nearStadium = stadium && Math.hypot(x - stadium.pos[0], z - stadium.pos[1]) < 600;
      if (nearStadium) out.tent[n % 3].push(M4(x + 2.5, 0, z - 1.5, seed * 1.2));
      crowd.add(x, z, 5 + Math.floor(seed * 4), seed * 6.28);
    } else if (kind === WATER) {
      out.jug.push(M4(x, 0, z, seed * 6));
    }
    if (kind !== FOUNTAIN) collider.addCircle(x, z, 0.45);
    spots.push(Object.assign(spot, { x, z }));
  }
  addPropMeshes(group, out, collider);
  const lights = [];
  for (const m of lamps) { const p = posOf(m); lights.push([p.x, p.z, 10, 1]); }
  for (let i = 0; i < out.bulb.length; i += 5) { const p = posOf(out.bulb[i]); lights.push([p.x, p.z, 7, 0.8]); }
  if (stadium) lights.push([stadium.pos[0], stadium.pos[1], 110, 0.7]);
  return { group, spots, lights };
}

// Instanced meshes for a bag of prop matrices (shared by the base props, game day and late parties).
export function addPropMeshes(group, out, collider) {
  const G = propGeos();
  const vmat = litMaterial({ vertexColors: true });
  if (out.cooler?.length) group.add(inst(G.cooler, vmat, out.cooler));
  if (out.jug?.length) group.add(inst(G.jug, vmat, out.jug));
  if (out.tent) [PALETTE.purple, PALETTE.gold, '#f6f1e6'].forEach((h, i) => { if (out.tent[i].length) group.add(inst(G.tent(h), litMaterial({ vertexColors: true, side: THREE.DoubleSide }), out.tent[i])); });
  if (out.couch?.length) group.add(inst(G.couch, vmat, out.couch));
  if (out.pong?.length) group.add(inst(G.pong, vmat, out.pong));
  if (out.bulb?.length) group.add(inst(G.bulb, litMaterial({ vertexColors: true, emissiveNight: true }), out.bulb, false));
  if (collider) for (const m of out.couch || []) { const p = posOf(m); collider.addCircle(p.x, p.z, 0.9); }
}

// ------------------------------------------------------------------ the mechanic
export class Tailgate {
  constructor(spots, ui) {
    this.spots = spots; this.ui = ui;
    this.buzz = 0; this.count = 0; this.shotguns = 0; this.hydrates = 0;
    this.best = Number(safeGet('ecu.bestShotgun')) || null;
    this.near = null; this.cool = 0;
    this.sg = null; // active shotgun attempt
    this.active = () => true;               // spot filter (time of day, game day)
    this.on = {};                            // hooks: passOut, cheer, sound(name), shotgun(time), sip(spot), hydrate(), pong(spot)
  }
  emit(name, ...a) { this.on[name]?.(...a); }
  nearest(x, z) {
    let best = null;
    for (const s of this.spots) {
      if (!this.active(s)) continue;
      const r = s.kind === FOUNTAIN ? 7.6 : s.r || 2.4;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < r && (!best || d < best.d)) best = { s, d };
    }
    return best && best.s;
  }
  isBeer(s) { return s && (s.kind === BEER || s.kind === PORCH); }
  update(dt, px, pz, input, character) {
    this.cool = Math.max(0, this.cool - dt);
    this.buzz = Math.max(0, this.buzz - dt * 0.16);
    const s = this.near = this.nearest(px, pz);
    if (this.sg) return this.updateShotgun(dt, input, character);
    document.body.classList.toggle('can-pong', !!(s && s.table));
    if (!s) { this.ui.prompt(null); return; }
    if (this.isBeer(s)) {
      const where = s.bar ? 'grab a drink' : 'crack a cold one';
      const pong = s.table ? (this.ui.touch ? ' · 🏓 pong' : ' · <b>F</b> beer pong') : '';
      this.ui.prompt(this.ui.touch ? `🥤 ${where} · hold 🍺 shotgun${pong}` : `<b>E</b> ${where} · hold <b>Q</b> to shotgun${pong}`);
      if (input.consume('act') && this.cool === 0) this.sip(character, s);
      if (input.held('shotgun') && this.cool === 0) this.startShotgun();
      if (s.table && input.consume('pong')) this.emit('pong', s);
    } else {
      this.ui.prompt(this.ui.touch ? 'Tap 🥤 to hydrate' : '<b>E</b> hydrate');
      if (input.consume('act') && this.cool === 0) this.hydrate(s);
    }
  }
  sip(character, s) {
    this.cool = 1.2; this.count++; character.drink = 1.6;
    this.emit('sound', 'crack'); this.emit('sip', s);
    this.addBuzz(12);
    this.ui.toast(s?.bar ? ['Two-dollar Tuesday energy. 🍻', 'The bartender knows your name. 🍺', 'Cheers to Fifth Street! 🎉'][this.count % 3]
      : ['Cheers! 🍻', 'Ice cold. 🧊', 'Go Pirates! 🏴‍☠️', 'Purple and gold forever. 💜💛'][this.count % 4]);
  }
  hydrate(s) {
    this.cool = 1.0; this.hydrates++;
    this.buzz = Math.max(0, this.buzz - (s.kind === FOUNTAIN ? 45 : 30));
    this.emit('sound', 'splash'); this.emit('hydrate', this.hydrates);
    this.ui.toast(s.kind === FOUNTAIN ? 'Splashed some Wright Fountain water on your face. 💦' : 'Hydrated. Your future self says thanks. 💧');
    this.ui.buzz(this.buzz);
  }
  // Shotgun: the needle sweeps while Q is held; release inside the gold zone.
  startShotgun() {
    this.sg = { t: 0, zone: 0.55 + Math.random() * 0.25, width: 0.12 };
    this.emit('sound', 'crack');
    this.ui.shotgun(this.sg, 0);
  }
  updateShotgun(dt, input, character) {
    const sg = this.sg;
    sg.t += dt;
    const needle = 0.5 - 0.5 * Math.cos(sg.t * 3.4);        // back and forth, 0..1
    this.ui.shotgun(sg, needle);
    if (!input.held('shotgun') || sg.t > 6) {
      const off = Math.abs(needle - sg.zone) / (sg.width / 2);
      this.sg = null; this.ui.shotgun(null);
      this.cool = 2; character.drink = 1.6;
      if (off < 1) {
        const time = +(2.15 + off * 1.6 + Math.random() * 0.3).toFixed(2);
        this.shotguns++; this.count++;
        const pb = !this.best || time < this.best;
        if (pb) { this.best = time; safeSet('ecu.bestShotgun', String(time)); }
        this.ui.toast(`SHOTGUN! 🍺💥 ${time}s${pb ? ' · new personal best!' : ''}`, true);
        this.emit('sound', 'gulp'); this.emit('shotgun', time);
        this.addBuzz(28);
        this.emit('cheer');
      } else {
        this.count++;
        this.emit('sound', 'splash');
        this.ui.toast('Foam everywhere. 🫧 Half of it went on your shirt.');
        this.addBuzz(16);
      }
      this.ui.stats(this);
    }
  }
  addBuzz(v) {
    this.buzz = Math.min(100, this.buzz + v);
    this.ui.buzz(this.buzz); this.ui.stats(this);
    if (this.buzz >= 100) { this.buzz = 0; this.ui.buzz(0); this.emit('passOut'); }
  }
}

export function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
export function safeSet(k, v) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } }
