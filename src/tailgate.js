// Props (lamps, banners, tents, coolers, porch string lights) and the tailgate mechanic:
// crack a cold one (E), shotgun one (hold Q, release in the gold zone), hydrate at fountains and water coolers.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { litMaterial } from './env.js';
import { colored, PALETTE, ringCentroid } from './world.js';

const BEER = 0, WATER = 1, FOUNTAIN = 2, PORCH = 3;

function inst(geo, mat, mats, shadow = true) {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length));
  im.count = mats.length; mats.forEach((m, i) => im.setMatrixAt(i, m));
  im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere();
  return im;
}
const M4 = (x, y, z, ry = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(s, s, s));
const clean = (g) => { g = g.index ? g.toNonIndexed() : g; if (g.attributes.uv) g.deleteAttribute('uv'); return g; };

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

  // ---- Coolers, tents, couches, string lights, and the people around them.
  const spots = [];
  const coolerM = [], jugM = [], tentM = [[], [], []], couchM = [], bulbM = [];
  let n = 0;
  const nearestRoadDir = (x, z) => {
    let best = null;
    for (const r of world.roads) {
      if (r.k !== 'road') continue;
      for (let i = 0; i < r.pts.length - 2; i += 2) {
        const ax = r.pts[i], az = r.pts[i + 1], dx = r.pts[i + 2] - ax, dz = r.pts[i + 3] - az, L2 = dx * dx + dz * dz || 1;
        let t = ((x - ax) * dx + (z - az) * dz) / L2; t = Math.max(0, Math.min(1, t));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
        if (!best || d < best.d) best = { d, px, pz };
      }
    }
    return best;
  };
  const houseById = new Map(world.buildings.filter((b) => b.party).map((b) => [ringCentroid(b.ring).map((v) => Math.round(v)).join(','), b]));
  for (const c of world.coolers) {
    let { x, z, kind } = c;
    const seed = (n++ * 0.6180339) % 1;
    if (kind === PORCH) {
      // Move to the front of the house: toward the nearest street, just outside the wall.
      const b = houseById.get([Math.round(x), Math.round(z)].join(','));
      const rd = nearestRoadDir(x, z);
      if (rd) {
        const dx = rd.px - x, dz = rd.pz - z, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
        let reach = 4;
        if (b) { let m = 0; for (let i = 0; i < b.ring.length; i += 2) m = Math.max(m, (b.ring[i] - x) * ux + (b.ring[i + 1] - z) * uz); reach = m; }
        const fx = x + ux * (reach + 2.6), fz = z + uz * (reach + 2.6);
        const ry = Math.atan2(ux, uz);
        couchM.push(M4(fx - uz * 1.6, 0, fz + ux * 1.6, ry + Math.PI));
        // String lights: a sagging run across the front yard.
        for (let i = 0; i <= 14; i++) {
          const t = i / 14, sx = -4 + 8 * t;
          const y = 2.7 - Math.sin(t * Math.PI) * 0.5;
          bulbM.push(M4(fx + uz * sx * -1 + ux * -0.6, y, fz + ux * sx * 1 + uz * -0.6));
          // keep two posts
        }
        x = fx; z = fz;
      }
      coolerM.push(M4(x, 0, z, seed * 6));
      crowd.add(x, z, 4 + Math.floor(seed * 3), seed * 6.28);
    } else if (kind === BEER) {
      coolerM.push(M4(x, 0, z, seed * 6));
      const nearStadium = stadium && Math.hypot(x - stadium.pos[0], z - stadium.pos[1]) < 600;
      if (nearStadium) tentM[n % 3].push(M4(x + 2.5, 0, z - 1.5, seed * 1.2));
      crowd.add(x, z, 5 + Math.floor(seed * 4), seed * 6.28);
    } else if (kind === WATER) {
      jugM.push(M4(x, 0, z, seed * 6));
    }
    if (kind !== FOUNTAIN) collider.addCircle(x, z, 0.45);
    spots.push({ x, z, kind });
  }
  const cooler = mergeGeometries([
    clean(colored(new THREE.BoxGeometry(0.72, 0.4, 0.44).translate(0, 0.2, 0), PALETTE.purple)),
    clean(colored(new THREE.BoxGeometry(0.76, 0.08, 0.48).translate(0, 0.44, 0), PALETTE.gold)),
    clean(colored(new THREE.BoxGeometry(0.4, 0.04, 0.06).translate(0, 0.5, 0), '#f6efe2')),
  ]);
  const jug = mergeGeometries([
    clean(colored(new THREE.BoxGeometry(0.9, 0.7, 0.6).translate(0, 0.35, 0), '#e9e2d6')),
    clean(colored(new THREE.CylinderGeometry(0.22, 0.22, 0.48, 12).translate(0, 0.94, 0), '#3f8fd0')),
    clean(colored(new THREE.CylinderGeometry(0.23, 0.23, 0.06, 12).translate(0, 1.2, 0), '#f6efe2')),
  ]);
  const tent = (hex) => mergeGeometries([
    clean(colored(new THREE.ConeGeometry(2.3, 0.9, 4, 1, true).rotateY(Math.PI / 4).translate(0, 2.65, 0), hex)),
    ...[[-1.55, -1.55], [1.55, -1.55], [1.55, 1.55], [-1.55, 1.55]].map(([a, b]) => clean(colored(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 4).translate(a, 1.1, b), '#d9d6d0'))),
  ]);
  const couch = mergeGeometries([
    clean(colored(new THREE.BoxGeometry(1.9, 0.42, 0.85).translate(0, 0.21, 0), '#7a4b6e')),
    clean(colored(new THREE.BoxGeometry(1.9, 0.5, 0.2).translate(0, 0.65, -0.33), '#6a3f5f')),
    clean(colored(new THREE.BoxGeometry(0.2, 0.3, 0.85).translate(-0.85, 0.57, 0), '#6a3f5f')),
    clean(colored(new THREE.BoxGeometry(0.2, 0.3, 0.85).translate(0.85, 0.57, 0), '#6a3f5f')),
  ]);
  const bulb = clean(colored(new THREE.IcosahedronGeometry(0.07, 0), '#ffd27a'));
  group.add(inst(cooler, vmat, coolerM));
  group.add(inst(jug, vmat, jugM));
  [PALETTE.purple, PALETTE.gold, '#f6f1e6'].forEach((h, i) => group.add(inst(tent(h), litMaterial({ vertexColors: true, side: THREE.DoubleSide }), tentM[i])));
  group.add(inst(couch, vmat, couchM));
  const bulbs = inst(bulb, litMaterial({ vertexColors: true, emissiveNight: true }), bulbM, false);
  group.add(bulbs);
  for (const m of couchM) { const p = new THREE.Vector3().setFromMatrixPosition(m); collider.addCircle(p.x, p.z, 0.9); }
  const lights = [];
  for (const m of lamps) { const p = new THREE.Vector3().setFromMatrixPosition(m); lights.push([p.x, p.z, 10, 1]); }
  for (let i = 0; i < bulbM.length; i += 5) { const p = new THREE.Vector3().setFromMatrixPosition(bulbM[i]); lights.push([p.x, p.z, 7, 0.8]); }
  if (stadium) lights.push([stadium.pos[0], stadium.pos[1], 110, 0.7]);
  return { group, spots, lights };
}

// ------------------------------------------------------------------ the mechanic
export class Tailgate {
  constructor(spots, ui) {
    this.spots = spots; this.ui = ui;
    this.buzz = 0; this.count = 0; this.shotguns = 0;
    this.best = Number(safeGet('ecu.bestShotgun')) || null;
    this.near = null; this.cool = 0;
    this.sg = null; // active shotgun attempt
    this.onPassOut = null; this.onCheer = null;
  }
  nearest(x, z) {
    let best = null;
    for (const s of this.spots) {
      const r = s.kind === FOUNTAIN ? 7.6 : 2.4;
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
    if (!s) { this.ui.prompt(null); return; }
    if (this.isBeer(s)) {
      this.ui.prompt(this.ui.touch ? 'Tap 🥤 to crack one · Hold 🍺 to shotgun' : '<b>E</b> crack a cold one · hold <b>Q</b> to shotgun');
      if (input.consume('act') && this.cool === 0) this.sip(character);
      if (input.held('shotgun') && this.cool === 0) this.startShotgun();
    } else {
      this.ui.prompt(this.ui.touch ? 'Tap 🥤 to hydrate' : '<b>E</b> hydrate');
      if (input.consume('act') && this.cool === 0) this.hydrate(s);
    }
  }
  sip(character) {
    this.cool = 1.2; this.count++; character.drink = 1.6;
    this.addBuzz(12);
    this.ui.toast(['Cheers! 🍻', 'Ice cold. 🧊', 'Go Pirates! 🏴‍☠️', 'Purple and gold forever. 💜💛'][this.count % 4]);
  }
  hydrate(s) {
    this.cool = 1.0;
    this.buzz = Math.max(0, this.buzz - (s.kind === FOUNTAIN ? 45 : 30));
    this.ui.toast(s.kind === FOUNTAIN ? 'Splashed some Wright Fountain water on your face. 💦' : 'Hydrated. Your future self says thanks. 💧');
    this.ui.buzz(this.buzz);
  }
  // Shotgun: the needle sweeps while Q is held; release inside the gold zone.
  startShotgun() {
    this.sg = { t: 0, zone: 0.55 + Math.random() * 0.25, width: 0.12 };
    this.ui.shotgun(this.sg, 0);
  }
  updateShotgun(dt, input, character) {
    const sg = this.sg;
    sg.t += dt;
    const needle = 0.5 - 0.5 * Math.cos(sg.t * 3.4);        // back and forth, 0..1
    this.ui.shotgun(sg, needle);
    if (!input.held('shotgun') || sg.t > 6) {
      const hit = Math.abs(needle - sg.zone) < sg.width / 2;
      this.sg = null; this.ui.shotgun(null);
      this.cool = 2; character.drink = 1.6;
      if (hit) {
        const time = +(2.4 + Math.abs(needle - sg.zone) / (sg.width / 2) * 1.6 + Math.random() * 0.3).toFixed(2);
        this.shotguns++; this.count++;
        const pb = !this.best || time < this.best;
        if (pb) { this.best = time; safeSet('ecu.bestShotgun', String(time)); }
        this.ui.toast(`SHOTGUN! 🍺💥 ${time}s${pb ? ' · new personal best!' : ''}`, true);
        this.addBuzz(28);
        if (this.onCheer) this.onCheer();
      } else {
        this.count++;
        this.ui.toast('Foam everywhere. 🫧 Half of it went on your shirt.');
        this.addBuzz(16);
      }
      this.ui.stats(this);
    }
  }
  addBuzz(v) {
    this.buzz = Math.min(100, this.buzz + v);
    this.ui.buzz(this.buzz); this.ui.stats(this);
    if (this.buzz >= 100 && this.onPassOut) { this.buzz = 0; this.ui.buzz(0); this.onPassOut(); }
  }
}

export function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
export function safeSet(k, v) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } }
