// Upgrades: golf carts, game day (fans, tailgates, Pee Dee the Pirate, crowd roar), downtown bars,
// late-night Grid parties, the pirate flag hunt, beer pong and achievements.
import * as THREE from 'three';
import { H } from './terrain.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { litMaterial, U, GLSL_COMMON } from './env.js';
import { colored, PALETTE, ringCentroid, pointInRing } from './world.js';
import { Character, Crowd, fanGeometry } from './people.js';
import { frontEdge } from './styles.js';
import { addPorch, addPropMeshes, nearestRoad, propGeos, inst, M4, clean, posOf, safeGet, safeSet, BEER, PORCH } from './tailgate.js';

const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hashId = (id) => ((id * 2654435761) >>> 0) / 4294967296;
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// ================================================================== achievements
export const ACH = [
  ['shotgun25', 'Under 2.5', 'Shotgun one in under 2.5 seconds'],
  ['landmarks', 'Campus tour', 'Visit the Cupola, Wright Auditorium, the Mall, Dowdy-Ficklen Stadium and The Grid'],
  ['gameday', 'Iron Pirate', 'Survive a full game day without passing out'],
  ['hydrate', 'Hydration hero', 'Hydrate 5 times'],
  ['pong', 'Pong champ', 'Win a game of beer pong'],
  ['flags', 'Flag hunter', 'Find all 25 pirate flags'],
  ['highfive', 'Up top!', 'High-five Pee Dee the Pirate'],
  ['cart', 'Joyrider', 'Drive a golf cart 2 km'],
  ['downtown', 'Night on the town', 'Grab a drink downtown after 10 PM'],
];
export class Achievements {
  constructor(ui, audio) {
    this.ui = ui; this.audio = audio;
    this.got = new Set(JSON.parse(safeGet('ecu.ach') || '[]'));
    this.stats = JSON.parse(safeGet('ecu.achStats') || '{}');
  }
  save() { safeSet('ecu.ach', JSON.stringify([...this.got])); safeSet('ecu.achStats', JSON.stringify(this.stats)); }
  unlock(id) {
    if (this.got.has(id)) return;
    const a = ACH.find((x) => x[0] === id); if (!a) return;
    this.got.add(id); this.save();
    this.audio?.fanfare();
    setTimeout(() => this.ui.toast(`🏆 ${a[1]}: ${a[2]}`, true), 900);
    this.render();
  }
  bump(stat, n = 1) { this.stats[stat] = (this.stats[stat] || 0) + n; this.save(); return this.stats[stat]; }
  visit(name) {
    const v = new Set(this.stats.visited || []);
    if (v.has(name)) return;
    v.add(name); this.stats.visited = [...v]; this.save();
    if (['The Cupola', 'Wright Auditorium', 'The Mall', 'Dowdy-Ficklen Stadium', 'The Grid'].every((k) => v.has(k))) this.unlock('landmarks');
  }
  render() {
    const el = document.querySelector('#achList'); if (!el) return;
    el.innerHTML = ACH.map(([id, t, d]) => `<div class="ach ${this.got.has(id) ? 'got' : ''}"><b>${this.got.has(id) ? '🏆' : '🔒'} ${t}</b><span>${d}</span></div>`).join('');
    const c = document.querySelector('#achCount'); if (c) c.textContent = `${this.got.size}/${ACH.length}`;
  }
}

// ================================================================== golf carts
function cartGeometry() {
  const P = [], add = (g, hex, x, y, z) => { g.translate(x, y, z); P.push(clean(colored(g, hex))); };
  add(new THREE.BoxGeometry(1.25, 0.35, 2.5), PALETTE.purple, 0, 0.45, 0);
  add(new THREE.BoxGeometry(1.25, 0.5, 0.6), PALETTE.purple, 0, 0.75, -0.95);
  add(new THREE.BoxGeometry(1.27, 0.08, 0.62), PALETTE.gold, 0, 0.92, -0.95);
  add(new THREE.BoxGeometry(1.15, 0.18, 0.6), '#f1e7d4', 0, 0.82, 0.3);
  add(new THREE.BoxGeometry(1.15, 0.5, 0.12), '#f1e7d4', 0, 1.15, 0.6);
  add(new THREE.BoxGeometry(1.1, 0.3, 0.55), '#5d5a63', 0, 0.78, 1.05);
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 5).rotateX(0.5), '#2b2b30', -0.3, 1.05, -0.5);
  add(new THREE.TorusGeometry(0.17, 0.03, 4, 12).rotateX(-1.0), '#2b2b30', -0.3, 1.32, -0.38);
  for (const [x, z] of [[-0.58, -0.62], [0.58, -0.62], [-0.58, 0.62], [0.58, 0.62]]) add(new THREE.CylinderGeometry(0.035, 0.035, 1.15, 5), '#e8e2d8', x, 1.5, z);
  add(new THREE.BoxGeometry(1.38, 0.08, 1.6), '#f6f1e6', 0, 2.1, 0);
  add(new THREE.BoxGeometry(1.4, 0.05, 1.62), PALETTE.gold, 0, 2.05, 0);
  for (const [x, z] of [[-0.62, -0.85], [0.62, -0.85], [-0.62, 0.85], [0.62, 0.85]]) add(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 10).rotateZ(Math.PI / 2), '#1e1e22', x, 0.24, z);
  add(new THREE.SphereGeometry(0.08, 6, 4), '#fff4cc', -0.45, 0.8, -1.26); add(new THREE.SphereGeometry(0.08, 6, 4), '#fff4cc', 0.45, 0.8, -1.26);
  return mergeGeometries(P);
}

function textPlane(lines, w, h, opts = {}) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.round(512 * h / w);
  const g = cv.getContext('2d');
  g.fillStyle = opts.bg || PALETTE.purple; g.fillRect(0, 0, cv.width, cv.height);
  g.strokeStyle = PALETTE.gold; g.lineWidth = 10; g.strokeRect(8, 8, cv.width - 16, cv.height - 16);
  g.fillStyle = opts.fg || '#fff4e2'; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((t, i) => { g.font = `bold ${i ? 40 : 64}px "Arial Black", Arial, sans-serif`; g.fillText(t, cv.width / 2, cv.height * (lines.length === 1 ? 0.5 : 0.36 + i * 0.36)); });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), litMaterial({ map: tex, emissiveNight: true, side: THREE.DoubleSide }));
}

export class Carts {
  constructor(world, collider, audio, ui, ach) {
    this.audio = audio; this.ui = ui; this.ach = ach; this.col = collider; this.b = world.bounds;
    this.group = new THREE.Group(); this.group.name = 'carts';
    this.carts = []; this.riding = null; this.lookT = 0; this.km = 0;
    const sc = world.buildings.find((b) => b.name === 'Student Center') || world.buildings.find((b) => /Student Center/.test(b.name || ''));
    let kx = -235, kz = 200, ux = 0, uz = 1;
    if (sc) {
      const [cx, cz] = ringCentroid(sc.ring);
      const rd = nearestRoad(world, cx, cz, () => true);
      if (rd) { const L = Math.hypot(rd.px - cx, rd.pz - cz) || 1; ux = (rd.px - cx) / L; uz = (rd.pz - cz) / L; }
      let reach = 0; for (let i = 0; i < sc.ring.length; i += 2) reach = Math.max(reach, (sc.ring[i] - cx) * ux + (sc.ring[i + 1] - cz) * uz);
      kx = cx + ux * (reach + 4); kz = cz + uz * (reach + 4);
    }
    this.kiosk = { x: kx, z: kz };
    // Booth and sign.
    const booth = new THREE.Mesh(mergeGeometries([
      clean(colored(new THREE.BoxGeometry(2.2, 2.3, 1.6).translate(0, 1.15, 0), '#efe6d6')),
      clean(colored(new THREE.BoxGeometry(2.6, 0.2, 2.0).translate(0, 2.4, 0), PALETTE.purple)),
      clean(colored(new THREE.BoxGeometry(1.6, 0.9, 0.05).translate(0, 1.4, 0.81), '#2a2f3a')),
    ]), litMaterial({ vertexColors: true }));
    const ry = Math.atan2(ux, uz);
    booth.position.set(kx, H(kx, kz), kz); booth.rotation.y = ry; booth.castShadow = booth.receiveShadow = true;
    const sign = textPlane(['GOLF CARTS', 'rent one · E'], 2.4, 0.9);
    sign.position.set(kx, 3.0 + H(kx, kz), kz); sign.rotation.y = ry;
    this.group.add(booth, sign);
    collider.addCircle(kx, kz, 1.3);
    const geo = cartGeometry(), mat = litMaterial({ vertexColors: true });
    const lx = -uz, lz = ux;   // along the frontage
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true;
      const c = { g: m, x: kx + lx * (3.2 + i * 2.2) + ux * 1.5, z: kz + lz * (3.2 + i * 2.2) + uz * 1.5, h: Math.atan2(-ux, -uz), v: 0, home: true };
      this.carts.push(c); this.group.add(m); this.place(c);
    }
  }
  place(c) { c.g.position.set(c.x, H(c.x, c.z), c.z); c.g.rotation.y = c.h; }
  nearest(x, z, r = 2.8) { let best = null; for (const c of this.carts) { const d = Math.hypot(c.x - x, c.z - z); if (d < r && (!best || d < best.d)) best = { c, d }; } return best && best.c; }
  // Prompt and enter. Returns true if a cart is in reach.
  interact(px, pz, input, player) {
    const c = this.nearest(px, pz);
    if (!c) return false;
    this.ui.prompt(this.ui.touch ? `🥤 ${c.home ? 'rent a golf cart' : 'hop in'}` : `<b>E</b> ${c.home ? 'rent a golf cart 🛺' : 'hop in the golf cart'}`);
    if (input.consume('act')) this.enter(c, player);
    return true;
  }
  enter(c, player) {
    this.riding = c; c.home = false; player.ch.sit = true; document.body.classList.add('riding'); this.savedDist = player.dist; player.camYaw = c.h;
    this.audio.horn(); this.ui.banner('Golf cart', 'W/S drive · A/D steer · Space horn · E hop out');
  }
  exit(player) {
    const c = this.riding; this.riding = null; c.v = 0; document.body.classList.remove('riding');
    player.ch.sit = false; player.dist = this.savedDist || 4.6;
    player.place(c.x + Math.cos(c.h) * 1.8, c.z - Math.sin(c.h) * 1.8, c.h);
    this.col.resolve(player.pos, 0.34);
    this.audio.setEngine(-1);
  }
  drive(dt, input, player, camera, buzz) {
    const c = this.riding;
    player.camYaw -= input.look.x; player.camPitch = THREE.MathUtils.clamp(player.camPitch + input.look.y, -0.3, 1.2);
    if (Math.abs(input.look.x) > 1e-4) this.lookT = 1.5; this.lookT -= dt;
    const ax = input.axis(), thr = -ax.y, steer = ax.x;
    const max = input.held('sprint') ? 24 : 17;          // ~38 mph / 54 mph boosted
    if (thr > 0.05) c.v += (c.v < 0 ? 12 : c.v < 8 ? 9 : 6) * thr * dt;
    else if (thr < -0.05) c.v -= (c.v > 0 ? 9 : 2.5) * -thr * dt;
    else c.v -= Math.sign(c.v) * Math.min(Math.abs(c.v), 1.6 * dt);
    c.v = THREE.MathUtils.clamp(c.v, -3.5, max);
    const b = buzz / 100;
    const wobble = b * b * 0.35 * Math.sin(player.t * 1.9);
    c.h += (-steer * 1.6 * THREE.MathUtils.clamp(c.v / 4, -1, 1) * (1 - Math.min(0.4, Math.abs(c.v) / 50)) + wobble * Math.min(1, Math.abs(c.v) / 3)) * dt;
    const x0 = c.x, z0 = c.z;
    c.x += -Math.sin(c.h) * c.v * dt; c.z += -Math.cos(c.h) * c.v * dt;
    const p = { x: c.x, z: c.z }; this.col.resolve(p, 1.05);
    const pushed = Math.hypot(p.x - c.x, p.z - c.z);
    if (pushed > 0.02) { c.v *= 0.4; if (pushed > 0.05 && Math.abs(c.v) > 2) this.audio.burst({ dur: 0.15, vol: 0.4, f: 300, type: 'lowpass' }); }
    c.x = THREE.MathUtils.clamp(p.x, this.b.x0 + 5, this.b.x1 - 5); c.z = THREE.MathUtils.clamp(p.z, this.b.z0 + 5, this.b.z1 - 5);
    this.place(c);
    const moved = Math.hypot(c.x - x0, c.z - z0);
    this.km += moved;
    if (this.km > 50) { const tot = this.ach.bump('cartMeters', this.km); this.km = 0; if (tot >= 2000) this.ach.unlock('cart'); }
    if (input.consume('jump')) this.audio.horn();
    // Driver on the left of the bench.
    const lx = -0.3, lz = 0.25, s = Math.sin(c.h), co = Math.cos(c.h);
    player.pos.set(c.x, 0.2 + H(c.x, c.z), c.z); player.face = c.h; player.t += dt;
    player.ch.root.position.set(c.x + lx * co + lz * s, 0.12 + H(c.x, c.z), c.z - lx * s + lz * co);
    player.ch.root.rotation.set(0, c.h + Math.PI, 0);
    player.ch.animate(dt, 0, 0, player.t, false);
    if (this.lookT <= 0) player.camYaw += angDiff(c.h, player.camYaw) * Math.min(1, dt * 2.2);
    player.dist = 8 + Math.abs(c.v) * 0.15;
    player.updateCamera(dt, camera, Math.abs(c.v) > 12, b);
    this.audio.setEngine(Math.abs(c.v));
    this.ui.prompt(this.ui.touch ? '🥤 hop out · ⤒ horn' : '<b>E</b> hop out · <b>Space</b> horn');
    if (input.consume('act') && Math.abs(c.v) < 4) this.exit(player);
  }
}

// ================================================================== game day + Pee Dee the Pirate
function makePeeDee() {
  // An original cartoon pirate: big head, tricorne, beard, purple coat with gold trim, white trousers.
  const ch = new Character({ skin: 1, hair: 0, shirt: 0, pants: 0 });
  ch.mats.pants.uniforms.uColor.value.set('#f4f0e6');
  ch.mats.shoe.uniforms.uColor.value.set('#1d1a1f');
  ch.head.scale.set(1.75, 1.75, 1.75); ch.head.position.y = 1.78;
  const black = litMaterial({ color: '#17141a' }), gold = litMaterial({ color: PALETTE.gold }), beard = litMaterial({ color: '#4a2c1a' });
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.1, 3), black); hat.position.set(0, 0.15, 0); hat.rotation.y = Math.PI / 6;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.12, 8), black); crown.position.set(0, 0.22, 0);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.012, 4, 3), gold); trim.rotation.x = Math.PI / 2; trim.rotation.z = Math.PI / 6; trim.position.y = 0.16;
  const bd = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.14, 8), beard); bd.rotation.x = Math.PI; bd.position.set(0, -0.12, 0.06);
  const patch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.02), black); patch.position.set(0.045, 0.02, 0.12);
  const strap = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.006, 3, 16), black); strap.rotation.set(0.3, 0, 0.5);
  for (const m of [hat, crown, trim, bd, patch, strap]) { m.castShadow = true; ch.head.add(m); }
  const sash = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.3), gold); sash.position.y = 1.08; sash.rotation.z = 0.3; ch.body.add(sash);
  ch.root.scale.setScalar(1.06);
  return ch;
}

export class GameDay {
  constructor(world, stadium, audio, ui, ach) {
    this.audio = audio; this.ui = ui; this.ach = ach; this.st = stadium;
    this.group = new THREE.Group(); this.group.name = 'gameday'; this.group.visible = false;
    this.active = false; this.spots = []; this.inField = false; this.cheer = 0;
    if (!stadium) return;
    const { loop, rows, toW, frame } = stadium;
    const stBase = H(stadium.pos[0], stadium.pos[1]);
    // Fans in the stands.
    const R = rng(4242), mats = [], tints = [];
    const tint = [[0.33, 0.1, 0.55], [0.95, 0.75, 0.1], [0.95, 0.93, 0.88], [0.12, 0.1, 0.14]];
    const [fcx, fcz] = stadium.pos;
    for (let k = 0; k < loop.length; k += 1) {
      const [x, z, nx, nz] = loop[k];
      for (let i = 0; i < rows.ROWS; i++) {
        if (R() < 0.3) continue;
        const o = (i + 0.5) * rows.DEP, [wx, wz] = toW(x + nx * o, z + nz * o);
        const face = Math.atan2(fcx - wx, fcz - wz);
        mats.push(M4(wx + (R() - 0.5) * 0.8, rows.FRONT + i * rows.RISE + stBase - H(wx, wz), wz, face));
        const r = R(), c = tint[r < 0.5 ? 0 : r < 0.75 ? 1 : r < 0.9 ? 2 : 3];
        tints.push(c[0], c[1], c[2]);
      }
    }
    const fg = fanGeometry();
    fg.setAttribute('iTint', new THREE.InstancedBufferAttribute(new Float32Array(tints), 3));
    const fans = inst(fg, litMaterial({ vertexColors: true, instTint: true, bob: true }), mats, false);
    this.group.add(fans);
    this.fanCount = mats.length;
    // Extra tailgates across the lots around the stadium.
    const out = { cooler: [], tent: [[], [], []], flagP: [], flagG: [] };
    this.crowd = new Crowd();
    let tc = 0;
    for (const a of world.areas) {
      if (a.k !== 'parking') continue;
      const [ax, az] = ringCentroid(a.ring);
      if (Math.hypot(ax - fcx, az - fcz) > 650) continue;
      let n = 0;
      let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
      for (let i = 0; i < a.ring.length; i += 2) { bx0 = Math.min(bx0, a.ring[i]); bx1 = Math.max(bx1, a.ring[i]); bz0 = Math.min(bz0, a.ring[i + 1]); bz1 = Math.max(bz1, a.ring[i + 1]); }
      for (let x = bx0 + 6; x < bx1 - 4 && n < 14; x += 15) for (let z = bz0 + 6; z < bz1 - 4 && n < 14; z += 15) {
        if (!pointInRing(x, z, a.ring) || tc > 150) continue;
        const jx = x + (R() - 0.5) * 5, jz = z + (R() - 0.5) * 5;
        out.tent[tc % 3].push(M4(jx + 2.4, 0, jz - 1.2, R() * 0.6));
        out.cooler.push(M4(jx, 0, jz, R() * 6));
        this.crowd.add(jx, jz, 3 + Math.floor(R() * 4), R() * 6.28);
        if (tc % 3 === 0) (tc % 2 ? out.flagG : out.flagP).push(M4(jx - 2.5, 0, jz + 2, R() * 6));
        this.spots.push({ x: jx, z: jz, kind: BEER, gameday: true });
        n++; tc++;
      }
    }
    addPropMeshes(this.group, out, null);
    // Grill smoke: soft sprites rising and drifting from every other tailgate (animated in the vertex shader).
    const sp = [], seeds = [];
    this.spots.forEach((s, i) => { if (i % 2) return; for (let k = 0; k < 14; k++) { sp.push(s.x + 1.2, H(s.x, s.z) + 0.9, s.z - 0.6); seeds.push(k / 14 + (i % 7) * 0.13); } });
    if (sp.length) {
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
      sg.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
      const smoke = new THREE.Points(sg, new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime, uNight: U.uNight }, transparent: true, depthWrite: false,
        vertexShader: `attribute float aSeed; uniform float uTime; varying float vA;
          void main() {
            float t = fract(uTime * 0.12 + aSeed);
            vec3 p = position + vec3(sin(aSeed * 40.0 + uTime * 0.3) * 0.8 + t * 3.0, t * 7.0, cos(aSeed * 31.0) * 0.6 + t * 1.5);
            vA = (1.0 - t) * smoothstep(0.0, 0.08, t) * 0.32;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = (1.6 + t * 5.0) * 260.0 / -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `uniform float uNight; varying float vA;
          void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard;
            gl_FragColor = vec4(mix(vec3(0.82, 0.8, 0.78), vec3(0.35, 0.33, 0.4), uNight), vA * smoothstep(0.5, 0.1, d)); }`,
      }));
      smoke.frustumCulled = false; this.group.add(smoke);
    }
    const flagGeo = (hex) => mergeGeometries([clean(colored(new THREE.CylinderGeometry(0.04, 0.05, 6.5, 5).translate(0, 3.25, 0), '#d8d8dc')), clean(colored(new THREE.BoxGeometry(0.03, 1.0, 1.6).translate(0, 5.8, 0.82), hex))]);
    const vmat = litMaterial({ vertexColors: true });
    // Flags ringing the stadium too.
    for (let k = 0; k < loop.length; k += 6) { const [x, z, nx, nz] = loop[k], [wx, wz] = toW(x + nx * (frame.oN + 3), z + nz * (frame.oN + 3)); (k % 12 ? out.flagG : out.flagP).push(M4(wx, 0, wz, 0)); }
    this.group.add(inst(flagGeo(PALETTE.purple), vmat, out.flagP), inst(flagGeo(PALETTE.gold), vmat, out.flagG));
    this.crowd.build(null); this.group.add(this.crowd.group);
    // Pee Dee walks a loop just outside the stands.
    this.pd = makePeeDee(); this.group.add(this.pd.root);
    this.path = [];
    for (let k = 0; k < loop.length; k += 2) { const [x, z, nx, nz] = loop[k]; this.path.push(toW(x + nx * (frame.oN + 8), z + nz * (frame.oN + 8))); }
    this.path.push(toW(0, frame.HZ + 22));
    this.seg = 0; this.segT = 0; this.pause = 0; this.pdPos = new THREE.Vector3(...[this.path[0][0], 0, this.path[0][1]]);
    this.music = [fcx, fcz];
  }
  setActive(on) { this.active = on; this.group.visible = on; }
  fieldLocal(x, z) { const f = this.st.frame, dx = x - f.cx, dz = z - f.cz; return [dx * f.su.x + dz * f.su.y, dx * f.lu.x + dz * f.lu.y]; }
  update(dt, t, player, input) {
    if (!this.active || !this.st) { U.uCheer.value = 0; return false; }
    this.cheer = Math.max(0.2, this.cheer - dt * 0.25); U.uCheer.value = this.cheer;
    // Crowd roars when you walk onto the field.
    const [lx, lz] = this.fieldLocal(player.pos.x, player.pos.z);
    const inField = Math.abs(lx) < 27 && Math.abs(lz) < 56;
    if (inField && !this.inField) { this.audio.roar(true); this.cheer = 1; this.ui.banner('THE CROWD GOES WILD', 'Welcome to Dowdy-Ficklen'); }
    this.inField = inField;
    // Pee Dee.
    const pd = this.pd, dP = Math.hypot(player.pos.x - this.pdPos.x, player.pos.z - this.pdPos.z);
    let speed = 0;
    if (this.pause > 0 || dP < 3.5) {
      this.pause = Math.max(0, this.pause - dt);
      const want = Math.atan2(player.pos.x - this.pdPos.x, player.pos.z - this.pdPos.z);
      pd.root.rotation.y += angDiff(want, pd.root.rotation.y) * Math.min(1, dt * 5);
    } else {
      const a = this.path[this.seg], b = this.path[(this.seg + 1) % this.path.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      this.segT += 1.4 * dt / L;
      if (this.segT >= 1) { this.segT = 0; this.seg = (this.seg + 1) % this.path.length; }
      const x = a[0] + (b[0] - a[0]) * this.segT, z = a[1] + (b[1] - a[1]) * this.segT;
      speed = 1.4;
      const want = Math.atan2(b[0] - a[0], b[1] - a[1]);
      pd.root.rotation.y += angDiff(want, pd.root.rotation.y) * Math.min(1, dt * 4);
      this.pdPos.set(x, H(x, z), z);
    }
    pd.root.position.copy(this.pdPos);
    pd.animate(dt, speed, speed * dt, t, false);
    if (dP < 3) {
      this.ui.prompt(this.ui.touch ? '🥤 high-five Pee Dee 🖐️' : '<b>E</b> high-five Pee Dee the Pirate 🖐️');
      if (input.consume('act')) {
        pd.highFive = 1.2; player.ch.highFive = 1.2; this.pause = 2.5;
        this.audio.clap(); this.ui.toast('🖐️ Up top! Pee Dee says ARRR! 🏴‍☠️', true);
        this.ach.unlock('highfive');
      }
      return true;
    }
    return false;
  }
}

// ================================================================== downtown: storefronts, neon, lines
const BARS = ['The Jolly Roger', 'Gold Rush', 'Purple Haze', 'Cannonball', 'Fifth St Social', 'Treasure Chest', 'Buccaneer',
  'Anchor & Oar', 'Plank Walk', 'Pieces of Eight', "Crow's Nest", 'Shipwreck', 'Peg Leg Pub', 'Skull & Bones', 'High Tide', 'The Brig',
  'Powder Keg', 'Rum Runner', 'The Galley', 'Spyglass', 'Port Side', 'Barnacle', 'Black Flag', 'Tar Heel Taproom',
  'Crossbones', 'Davy Jones', 'Mainsail', 'First Mate', 'Doubloon', 'Cutlass Club', 'Lagoon', 'Starboard'];
const NEON = ['#ff4fd8', '#4ff0ff', '#ffd23f', '#b56cff', '#7dff6a', '#ff7a3d'];
const DOWNTOWN_ST = /(5th|4th|Evans|Cotanche|Reade|Dickinson|Greene|Washington)/;

export function selectStorefronts(world) {
  const shops = [];
  const test = (r) => r.k === 'road' && DOWNTOWN_ST.test(r.name || '');
  for (const b of world.buildings) {
    if (b.cls !== 2 || b.h < 4.5) continue;
    const [cx, cz] = ringCentroid(b.ring);
    const rd = nearestRoad(world, cx, cz, test);
    if (!rd || rd.d > 45) continue;
    // The wall facing the street.
    let best = null; const r = b.ring, n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = r[2 * i], az = r[2 * i + 1], bx = r[2 * j], bz = r[2 * j + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 5) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, d = Math.hypot(mx - rd.px, mz - rd.pz);
      if (!best || d < best.d) {
        let nx = (bz - az) / L, nz = -(bx - ax) / L;
        if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
        best = { d, ax, az, bx, bz, mx, mz, nx, nz, L };
      }
    }
    if (best && best.d < 16) shops.push({ b, e: best });
  }
  return shops;
}

function neonAtlas() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 1024;
  const g = cv.getContext('2d');
  BARS.forEach((name, i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 128, c = NEON[i % NEON.length];
    g.fillStyle = '#120a1c'; g.fillRect(x + 4, y + 4, 248, 120);
    g.strokeStyle = c; g.lineWidth = 5; g.shadowColor = c; g.shadowBlur = 14; g.strokeRect(x + 12, y + 12, 232, 104);
    g.fillStyle = '#fff'; g.font = `bold ${name.length > 13 ? 30 : 38}px "Arial Rounded MT Bold", "Arial Black", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowBlur = 18;
    for (let k = 0; k < 2; k++) g.fillText(name, x + 128, y + 66);
    g.shadowBlur = 0;
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function buildDowntown(world, shops) {
  const group = new THREE.Group(); group.name = 'downtown';
  const pos = [], uv = [], spots = [], sources = [];
  const lineCrowd = new Crowd();
  shops.forEach(({ e }, i) => {
    const w = Math.min(e.L * 0.6, 5.2), h = w / 2.2, cx = e.mx + e.nx * 0.14, cz = e.mz + e.nz * 0.14, y0 = 4.15;
    const tx = -e.nz, tz = e.nx;  // along the wall, right-handed when facing out
    const P = (s, y) => [cx + tx * s, y + H(e.mx, e.mz), cz + tz * s];
    const a = P(-w / 2, y0), b = P(w / 2, y0), c = P(w / 2, y0 + h), d = P(-w / 2, y0 + h);
    const k = i % BARS.length, u0 = (k % 4) / 4, v1 = 1 - Math.floor(k / 4) / 8, u1 = u0 + 0.25, v0 = v1 - 0.125;
    // Facing out: wind so the front faces (nx, nz).
    for (const [p, q] of [[a, [u1, v0]], [c, [u0, v1]], [b, [u0, v0]], [a, [u1, v0]], [d, [u1, v1]], [c, [u0, v1]]]) { pos.push(...p); uv.push(...q); }
    const door = { x: e.mx + e.nx * 1.6, z: e.mz + e.nz * 1.6 };
    spots.push({ x: door.x, z: door.z, kind: BEER, bar: true, night: true, r: 2.6 });
    if (i % 3 === 0 && e.L > 8) {
      // A line out the door, along the wall.
      lineCrowd.addLine(e.mx + e.nx * 1.3 + tx * 1.6, e.mz + e.nz * 1.3 + tz * 1.6, tx, tz, 5 + (i % 4), Math.atan2(-tx, -tz), i * 0.37);
      sources.push([e.mx, e.mz]);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, U, { uMap: { value: neonAtlas() } }), side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; varying vec3 vWorld; void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `${GLSL_COMMON}
      uniform sampler2D uMap; varying vec2 vUv; varying vec3 vWorld;
      void main() {
        vec3 c = texture2D(uMap, vUv).rgb;
        float flick = 0.92 + 0.08 * step(0.3, fract(sin(floor(uTime * 9.0) + vWorld.x) * 43758.5));
        vec3 col = c * (0.55 + 1.7 * uNight) * flick;
        col = applyFog(col, vWorld);
        gl_FragColor = vec4(tone(col), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const signs = new THREE.Mesh(geo, mat); signs.name = 'neon';
  group.add(signs);
  lineCrowd.build(null);
  const night = new THREE.Group(); night.add(lineCrowd.group);
  // String lights zig-zagging across the bar streets, every ~24 m where there are storefronts.
  const bulbs = [], poles = [];
  const shopPts = shops.map(({ e }) => [e.mx, e.mz]);
  const nearShop = (x, z) => shopPts.some(([a, b]) => Math.hypot(a - x, b - z) < 45);
  for (const r of world.roads) {
    if (r.k !== 'road' || !DOWNTOWN_ST.test(r.name || '')) continue;
    let acc = 0, n = 0;
    for (let i = 0; i < r.pts.length - 2; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.1) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L, ux = (bx - ax) / L, uz = (bz - az) / L, half = r.w / 2 + 1.8;
      while (acc < L) {
        const cx = ax + ux * acc, cz = az + uz * acc;
        if (nearShop(cx, cz)) {
          const zig = (n++ % 2 ? 1 : -1) * 6;
          const p0 = [cx + nx * half, cz + nz * half], p1 = [cx - nx * half + ux * zig, cz - nz * half + uz * zig];
          poles.push(M4(p0[0], 0, p0[1]), M4(p1[0], 0, p1[1]));
          for (let k = 0; k <= 16; k++) {
            const t = k / 16, x = p0[0] + (p1[0] - p0[0]) * t, z = p0[1] + (p1[1] - p0[1]) * t;
            bulbs.push(M4(x, 6.2 - Math.sin(t * Math.PI) * 1.1, z, 0, 2.4));
          }
        }
        acc += 24;
      }
      acc -= L;
    }
  }
  if (bulbs.length) {
    const G = propGeos();
    const pole = clean(colored(new THREE.CylinderGeometry(0.06, 0.08, 6.4, 6).translate(0, 3.2, 0), '#2c2c30'));
    night.add(inst(pole, litMaterial({ vertexColors: true }), poles), inst(G.bulb, litMaterial({ vertexColors: true, emissiveNight: true }), bulbs, false));
  }
  group.add(night);
  return { group, night, spots, sources, count: shops.length };
}

// ================================================================== late-night Grid parties
export function pickLateParties(world, n = 40) {
  const c = world.buildings.filter((b) => b.grid && b.cls === 1 && !b.party && b.ring.length >= 8);
  c.sort((a, b) => hashId(a.id) - hashId(b.id));
  return c.slice(0, n);
}
export function buildLateParties(world, houses) {
  const group = new THREE.Group(); group.name = 'lateParties';
  const out = { cooler: [], couch: [], bulb: [], pong: [] }, spots = [], sources = [];
  const crowd = new Crowd();
  houses.forEach((b, i) => {
    const p = addPorch(world, b, out); if (!p) return;
    out.cooler.push(M4(p.x, 0, p.z, i));
    crowd.add(p.x, p.z, 4 + (i % 4), i * 0.77);
    spots.push({ x: p.x, z: p.z, kind: PORCH, late: true, table: p.table });
    sources.push([p.x, p.z]);
  });
  addPropMeshes(group, out, null);
  crowd.build(null); group.add(crowd.group);
  const lights = out.bulb.filter((_, i) => i % 5 === 0).map((m) => { const p = posOf(m); return [p.x, p.z, 7, 0.8]; });
  return { group, spots, sources, lights };
}

// ================================================================== pirate flag hunt
export class FlagHunt {
  constructor(world, places, marks, audio, ui, ach) {
    this.audio = audio; this.ui = ui; this.ach = ach; this.total = 25;
    const R = rng(1907);
    const inZone = (x, z) => { const p = places.at(x, z, 0); return p && /ECU|East Carolina|The Grid/.test(p.name); };
    const bb = world.buildings.map((b) => { let a = 1e9, c = -1e9, d = 1e9, e = -1e9; for (let i = 0; i < b.ring.length; i += 2) { a = Math.min(a, b.ring[i]); c = Math.max(c, b.ring[i]); d = Math.min(d, b.ring[i + 1]); e = Math.max(e, b.ring[i + 1]); } return [a, c, d, e, b]; });
    const blocked = (x, z) => bb.some(([a, c, d, e, b]) => x > a - 1.5 && x < c + 1.5 && z > d - 1.5 && z < e + 1.5 && pointInRing(x, z, b.ring)) || marks.some(([mx, mz, r]) => Math.hypot(x - mx, z - mz) < r);
    const pts = [];
    const far = (x, z, min) => pts.every((p) => Math.hypot(p[0] - x, p[1] - z) > min);
    // A few at the landmarks, then spread along paths across campus and The Grid.
    for (const [x, z] of marks.filter((m) => m[3]).map((m) => [m[0] + m[3][0], m[1] + m[3][1]])) if (!blocked(x, z)) pts.push([x, z]);
    const cand = [];
    for (const r of world.roads) for (let i = 0; i < r.pts.length; i += 2) cand.push([r.pts[i], r.pts[i + 1], r.w]);
    for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
    for (const [x0, z0, w] of cand) {
      if (pts.length >= this.total) break;
      const a = R() * 6.283, x = x0 + Math.cos(a) * (w / 2 + 2.5), z = z0 + Math.sin(a) * (w / 2 + 2.5);
      if (inZone(x, z) && far(x, z, 110) && !blocked(x, z)) pts.push([x, z]);
    }
    this.pts = pts.slice(0, this.total);
    this.total = this.pts.length;
    this.found = new Set((JSON.parse(safeGet('ecu.flags') || '[]')).filter((i) => i < this.total));
    const geo = mergeGeometries([
      clean(colored(new THREE.CylinderGeometry(0.03, 0.04, 2.2, 5).translate(0, 1.1, 0), '#3b2a1e')),
      clean(colored(new THREE.BoxGeometry(0.02, 0.55, 0.85).translate(0, 1.85, 0.43), '#141018')),
      clean(colored(new THREE.SphereGeometry(0.09, 6, 4).translate(0.02, 1.9, 0.43), '#f4f0e6')),
      clean(colored(new THREE.BoxGeometry(0.03, 0.05, 0.36).rotateX(0.7).translate(0.02, 1.76, 0.43), '#f4f0e6')),
      clean(colored(new THREE.BoxGeometry(0.03, 0.05, 0.36).rotateX(-0.7).translate(0.02, 1.76, 0.43), '#f4f0e6')),
    ]);
    this.mesh = new THREE.InstancedMesh(geo, litMaterial({ vertexColors: true }), Math.max(1, this.total));
    this.mesh.castShadow = true; this.mesh.name = 'flags';
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
    this.update(0, 0, 1e9, 1e9);
    this.mesh.computeBoundingSphere();
    this.ui.flags(this.found.size, this.total);
  }
  update(dt, t, px, pz) {
    const v = new THREE.Vector3(), s = new THREE.Vector3();
    this.pts.forEach(([x, z], i) => {
      const got = this.found.has(i);
      if (!got && Math.hypot(px - x, pz - z) < 2.4) this.collect(i);
      this.e.set(0, t * 0.8 + i, 0); this.q.setFromEuler(this.e);
      s.setScalar(this.found.has(i) ? 0 : 1);
      this.m.compose(v.set(x, H(x, z), z), this.q, s); this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  collect(i) {
    this.found.add(i); safeSet('ecu.flags', JSON.stringify([...this.found]));
    this.audio.pickup();
    const n = this.found.size;
    this.ui.flags(n, this.total);
    if (n >= this.total) { this.ui.banner('🏴‍☠️ All flags found!', `You found all ${this.total} pirate flags`); this.ach.unlock('flags'); }
    else this.ui.toast(`🏴‍☠️ Pirate flag ${n}/${this.total}`);
  }
  nearby(px, pz, r = 90) { return this.pts.filter((p, i) => !this.found.has(i) && Math.hypot(p[0] - px, p[1] - pz) < r); }
}

// ================================================================== beer pong (overlay minigame)
const CUPS = [[0, 0.80], [-0.065, 0.865], [0.065, 0.865], [-0.13, 0.93], [0, 0.93], [0.13, 0.93]];
export class BeerPong {
  constructor(audio, ui, ach, tailgate) {
    this.audio = audio; this.ui = ui; this.ach = ach; this.tg = tailgate; this.active = false;
    this.el = document.querySelector('#pong'); this.cv = this.el.querySelector('canvas'); this.msg = this.el.querySelector('.msg');
    this.g = this.cv.getContext('2d');
    this.cv.addEventListener('pointerdown', (e) => { e.preventDefault(); this.action(); });
    this.el.querySelector('.close').onclick = () => this.close();
    addEventListener('keydown', (e) => { if (!this.active) return; if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyF') { e.preventDefault(); this.action(); } if (e.code === 'Escape') this.close(); });
  }
  open() {
    this.active = true; this.el.classList.add('on');
    if (document.pointerLockElement) document.exitPointerLock();
    this.opp = CUPS.map(() => true); this.mine = CUPS.map(() => true);
    this.phase = 'aim'; this.t = 0; this.aim = 0; this.power = 0; this.ball = null; this.wait = 0;
    this.say('Your shot. Tap / Space to lock your aim.');
  }
  close() { this.active = false; this.el.classList.remove('on'); }
  say(s) { this.msg.textContent = s; }
  action() {
    if (this.phase === 'aim') { this.phase = 'power'; this.t = 0; this.say('Now the power…'); }
    else if (this.phase === 'power') {
      this.phase = 'fly'; this.t = 0;
      const u = this.aim * 0.3, v = 0.6 + this.power * 0.4;
      this.ball = { u0: 0, v0: 0.02, u, v, mine: true };
    } else if (this.phase === 'done') this.open();
  }
  update(dt) {
    if (!this.active) return;
    this.t += dt;
    if (this.phase === 'aim') this.aim = Math.sin(this.t * 2.3);
    if (this.phase === 'power') this.power = 0.5 - 0.5 * Math.cos(this.t * 3.1);
    if (this.phase === 'fly' || this.phase === 'oppfly') {
      const k = Math.min(1, this.t / 0.75);
      this.ball.k = k;
      if (k >= 1) this.land();
    }
    if (this.phase === 'oppwait' && (this.wait -= dt) <= 0) {
      const left = this.mine.map((m, i) => m ? i : -1).filter((i) => i >= 0);
      const target = left[Math.floor(Math.random() * left.length)];
      const hit = Math.random() < 0.38;
      const [cu, cv] = CUPS[target];
      const u = hit ? cu : cu + (Math.random() < 0.5 ? -1 : 1) * (0.07 + Math.random() * 0.1), v = 1 - (hit ? cv : cv - 0.05 - Math.random() * 0.08);
      this.ball = { u0: 0, v0: 0.98, u, v, mine: false, target: hit ? target : -1 };
      this.phase = 'oppfly'; this.t = 0;
    }
    this.draw();
  }
  land() {
    const b = this.ball;
    if (b.mine) {
      let hit = -1;
      CUPS.forEach(([cu, cv], i) => { if (this.opp[i] && Math.abs(b.u - cu) < 0.05 && Math.abs(b.v - cv) < 0.042) hit = i; });
      if (hit >= 0) { this.opp[hit] = false; this.audio.plink(); this.say('SUNK IT! 🎯 They drink.'); }
      else { this.audio.beep(60, 0.06, 'sine', 0.15); this.say(b.v > 0.99 ? 'Long! Off the end of the table.' : 'Rimmed out. So close.'); }
      if (!this.opp.some(Boolean)) { this.phase = 'done'; this.ball = null; this.say('YOU WIN! 🏆 Tap for a rematch.'); this.audio.roar(false); this.ach.unlock('pong'); this.ui.toast('🏓 Beer pong champion of the porch!', true); return; }
      this.phase = 'oppwait'; this.wait = 1.2; this.ball = null;
    } else {
      if (b.target >= 0) { this.mine[b.target] = false; this.audio.plink(); this.say('They sank one. Drink up! 🍺'); this.tg.addBuzz(6); }
      else this.say('They missed. Your shot.');
      if (!this.mine.some(Boolean)) { this.phase = 'done'; this.ball = null; this.say('They cleared your cups. 😵 Tap for a rematch.'); return; }
      this.phase = 'aim'; this.t = 0; this.ball = null;
    }
  }
  draw() {
    const c = this.cv, g = this.g, W = c.width, H = c.height;
    const nearY = H * 0.94, farY = H * 0.2, nearHW = W * 0.42, farHW = W * 0.16;
    const P = (u, v, h = 0) => { const t = v, y = nearY + (farY - nearY) * Math.pow(t, 0.9), hw = nearHW + (farHW - nearHW) * t; return [W / 2 + (u / 0.31) * hw, y - h * hw, hw / nearHW]; };
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#2a1442'); bg.addColorStop(1, '#5a2f4f'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // String lights.
    for (let i = 0; i < 14; i++) { const x = (i + 0.5) * W / 14, y = 18 + Math.sin(i / 13 * Math.PI) * 18; g.fillStyle = ['#ffd27a', '#ff7ad8', '#7ae8ff'][i % 3]; g.beginPath(); g.arc(x, y, 5, 0, 6.3); g.fill(); }
    // Table.
    const a = P(-0.31, 0), b = P(0.31, 0), d = P(-0.31, 1), e = P(0.31, 1);
    g.fillStyle = '#f3efe6'; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(e[0], e[1]); g.lineTo(d[0], d[1]); g.closePath(); g.fill();
    g.strokeStyle = PALETTE.purple; g.lineWidth = 6; g.stroke();
    const m = P(0, 0.5); g.strokeStyle = 'rgba(89,42,138,0.35)'; g.lineWidth = 3; g.beginPath(); g.moveTo(P(-0.31, 0.5)[0], m[1]); g.lineTo(P(0.31, 0.5)[0], m[1]); g.stroke();
    const cup = (u, v) => {
      const [x, y, s] = P(u, v), r = 26 * s, h = 34 * s;
      g.fillStyle = '#c93030'; g.beginPath(); g.moveTo(x - r, y - h); g.lineTo(x + r, y - h); g.lineTo(x + r * 0.75, y); g.lineTo(x - r * 0.75, y); g.closePath(); g.fill();
      g.fillStyle = '#f4f0e6'; g.beginPath(); g.ellipse(x, y - h, r, r * 0.35, 0, 0, 6.3); g.fill();
      g.fillStyle = '#c9a75a'; g.beginPath(); g.ellipse(x, y - h + 2 * s, r * 0.8, r * 0.25, 0, 0, 6.3); g.fill();
    };
    // Far cups first.
    [...CUPS.keys()].sort((i, j) => CUPS[j][1] - CUPS[i][1]).forEach((i) => { if (this.opp[i]) cup(CUPS[i][0], CUPS[i][1]); });
    [...CUPS.keys()].forEach((i) => { if (this.mine[i]) cup(CUPS[i][0], 1 - CUPS[i][1]); });
    // Opponent.
    const o = P(0, 1.08); g.fillStyle = '#f1c9a5'; g.beginPath(); g.arc(o[0], o[1] - 70, 18, 0, 6.3); g.fill(); g.fillStyle = PALETTE.gold; g.fillRect(o[0] - 22, o[1] - 52, 44, 50);
    // Aim marker and power bar.
    if (this.phase === 'aim' || this.phase === 'power') {
      const [x, y] = P(this.aim * 0.3, 0.86);
      g.strokeStyle = PALETTE.gold; g.lineWidth = 3; g.setLineDash([6, 6]); g.beginPath(); g.moveTo(W / 2, nearY - 10); g.lineTo(x, y); g.stroke(); g.setLineDash([]);
      g.fillStyle = PALETTE.gold; g.beginPath(); g.arc(x, y, 6, 0, 6.3); g.fill();
    }
    if (this.phase === 'power') {
      const bx = W - 34, by = H * 0.25, bh = H * 0.6;
      g.fillStyle = 'rgba(255,244,226,0.2)'; g.fillRect(bx, by, 16, bh);
      g.fillStyle = PALETTE.gold; g.fillRect(bx, by + bh * (1 - this.power), 16, bh * this.power);
      g.fillStyle = 'rgba(253,200,47,0.35)'; g.fillRect(bx - 4, by + bh * (1 - 0.78), 24, bh * 0.2);
    }
    if (this.ball) {
      const b = this.ball, k = b.k || 0;
      const u = b.u0 + (b.u - b.u0) * k, v = b.v0 + (b.v - b.v0) * k, h = Math.sin(k * Math.PI) * 0.55;
      const [sx, sy, ss] = P(u, v); g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(sx, sy, 9 * ss, 3 * ss, 0, 0, 6.3); g.fill();
      const [x, y, s] = P(u, v, h); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, y - 8 * s, 8 * s + 2, 0, 6.3); g.fill();
    }
    g.fillStyle = '#fff4e2'; g.font = '600 15px ui-rounded, system-ui, sans-serif'; g.textAlign = 'left';
    g.fillText(`Their cups: ${this.opp.filter(Boolean).length}`, 14, H - 14);
    g.textAlign = 'right'; g.fillText(`Your cups: ${this.mine.filter(Boolean).length}`, W - 14, H - 14);
  }
}

// ================================================================== Franlitty at Campus Towers
// Walk into Campus Towers and Franlitty asks if you want to go skiing. Say yes and you run everywhere for 5 minutes.
export class Franlitty {
  constructor(world, collider, ui, audio) {
    this.ui = ui; this.audio = audio; this.asked = false; this.cool = 0; this.open = false;
    this.group = new THREE.Group(); this.group.name = 'franlitty';
    const b = world.buildings.find((x) => x.name === 'Campus Towers');
    if (!b) { this.door = null; return; }
    const e = frontEdge(world, b);
    this.door = [e.mx + e.nx * 0.6, e.mz + e.nz * 0.6];
    const ry = Math.atan2(e.nx, e.nz);
    // Entrance: glass doors under a small canopy, so the way in reads at a glance.
    const P = [];
    const at = (geo, along, out, y) => { geo.rotateY(ry); geo.translate(e.mx + e.tx * along + e.nx * out, y, e.mz + e.tz * along + e.nz * out); return geo; };
    P.push(colored(at(new THREE.BoxGeometry(3.2, 2.6, 0.12), 0, 0.08, 1.3), '#2c3a48'));
    P.push(colored(at(new THREE.BoxGeometry(3.6, 0.25, 0.2), 0, 0.12, 2.7), '#eee8db'));
    P.push(colored(at(new THREE.BoxGeometry(4.6, 0.25, 2.6), 0, 1.3, 3.3), '#eee8db'));
    for (const a of [-2.1, 2.1]) P.push(colored(at(new THREE.CylinderGeometry(0.09, 0.09, 3.2, 8), a, 2.4, 1.6), '#eee8db'));
    const ent = new THREE.Mesh(mergeGeometries(P.map((q) => { q = q.index ? q.toNonIndexed() : q; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), litMaterial({ vertexColors: true }));
    ent.castShadow = ent.receiveShadow = true; this.group.add(ent);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.6), litMaterial({ map: (() => { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 90; const g = cv.getContext('2d'); g.fillStyle = '#eee8db'; g.fillRect(0, 0, 512, 90); g.fillStyle = '#2a1d3a'; g.font = '700 54px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CAMPUS TOWERS', 256, 48); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })(), side: THREE.DoubleSide }));
    sign.position.set(e.mx + e.nx * 2.62, 2.95, e.mz + e.nz * 2.62); sign.rotation.y = ry; this.group.add(sign);
    for (const a of [-2.1, 2.1]) collider.addCircle(e.mx + e.tx * a + e.nx * 2.4, e.mz + e.tz * a + e.nz * 2.4, 0.25);
    // Franlitty, standing just outside the doors.
    this.npc = new Character({ skin: 2, hair: 4, shirt: 4, pants: 1 });
    { const nx_ = e.mx + e.tx * 1.3 + e.nx * 1.4, nz_ = e.mz + e.tz * 1.3 + e.nz * 1.4; this.npc.root.position.set(nx_, H(nx_, nz_), nz_); }
    this.npc.root.rotation.y = ry;
    this.group.add(this.npc.root);
    // Dialog.
    this.el = document.querySelector('#dialog');
    this.el.querySelector('.yes').onclick = () => this.answer(true);
    this.el.querySelector('.no').onclick = () => this.answer(false);
    addEventListener('keydown', (ev) => { if (!this.open) return; if (ev.code === 'KeyY') this.answer(true); if (ev.code === 'KeyN' || ev.code === 'Escape') this.answer(false); });
    this.chip = document.querySelector('#skichip');
  }
  answer(yes) {
    this.open = false; this.el.classList.remove('on'); this.cool = 20;
    if (!this.player) return;
    if (yes) {
      this.player.forceRun = 300;
      this.audio.fanfare();
      this.ui.banner('⛷️ Skiing with Franlitty', 'You run everywhere for the next 5 minutes');
    } else this.ui.toast('Franlitty: "Your loss, man."');
  }
  update(dt, t, player) {
    this.player = player;
    if (!this.door) return false;
    this.npc.animate(dt, 0, 0, t, false);
    const d = Math.hypot(player.pos.x - this.door[0], player.pos.z - this.door[1]);
    this.npc.root.rotation.y = Math.atan2(player.pos.x - this.npc.root.position.x, player.pos.z - this.npc.root.position.z);
    this.cool = Math.max(0, this.cool - dt);
    // Walking into the doors asks the question.
    if (d < 2.2 && !this.open && this.cool === 0 && player.forceRun <= 0) {
      this.open = true; this.el.classList.add('on');
      if (document.pointerLockElement) document.exitPointerLock();
      this.audio.beep(76, 0.12, 'triangle', 0.2);
    }
    const left = player.forceRun;
    this.chip.style.display = left > 0 ? '' : 'none';
    if (left > 0) this.chip.textContent = `⛷️ Skiing: ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    return this.open;
  }
}
