// Students walking the paths across campus and The Grid. Instanced, with legs and arms swung in the vertex
// shader; a few of them say something as you pass.
import * as THREE from 'three';
import { H } from './terrain.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { litMaterial } from './env.js';
import { PALETTE } from './world.js';

export const LINES = [
  "Don't eat the catfish out of the Tar River.",
  'Did you see the game last night?',
  'I parked in the stadium lot and walked a mile to class. Worth it.',
  'Has anyone actually found all the pirate flags?',
  'Joyner Library is a vibe until finals week.',
  'I swear the Cupola is haunted.',
  'Who keeps putting bubbles in the Wright Fountain?',
  'Purple and gold, baby! 💜💛',
  "I've been on Fifth Street so long the bartender knows my order.",
  'Arrr you going to the tailgate Saturday?',
  'Someone said Pee Dee high-fived them. Legend.',
  "The Grid's going crazy tonight.",
  'The golf carts at the Student Center are faster than the bus.',
  'I lost my student ID again.',
  "One more rainstorm and I'm building an ark on the Mall.",
  'Greenville humidity is a personality trait.',
  "I'm 90% sweet tea at this point.",
  "Who's got the aux at the porch party?",
  'Go Pirates! ARRR! 🏴‍☠️',
  'My 8 AM should be illegal.',
  'I only came to campus for the free pizza.',
  'Bro said he can shotgun in under two seconds. Bro cannot.',
  "Don't walk on the Mall grass, the squirrels will judge you.",
  "I told my mom I'm studying. I am at a porch party.",
  'Hydrate or diedrate.',
  'Is it a hurricane or just a Tuesday?',
  "That beer pong table on Fourth Street is undefeated.",
  'I would die for this campus. Respectfully.',
  'You ever just stare at the Tar River and think about life?',
  'Ten minutes to class and I live in The Grid. We ball.',
];

const SHIRTS = [PALETTE.purple, PALETTE.gold, '#f6f1e6', '#2b2b33', '#3f7fbf', '#d9544d', PALETTE.purple, '#6aa84f'];
const SKINS = ['#f1c9a5', '#d9a47c', '#b07a52', '#8a5a3a', '#6e4630'];
const PANTS = ['#3a4a6b', '#2b2b30', '#c9b48e', '#5b6e4a', '#1f2a44'];
const HAIR = ['#2a1d16', '#5a3a22', '#a8743c', '#e0c27a', '#1c1c22'];

// limb codes: 0 body, 1 left leg, 2 right leg, 3 left arm, 4 right arm
function walkerGeometry(v) {
  const P = [];
  const add = (geo, hex, limb) => {
    geo = geo.index ? geo.toNonIndexed() : geo; geo.deleteAttribute('uv');
    const n = geo.attributes.position.count, c = new THREE.Color(hex), col = new Float32Array(n * 3), lb = new Float32Array(n).fill(limb);
    for (let i = 0; i < n; i++) { col[3 * i] = c.r; col[3 * i + 1] = c.g; col[3 * i + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aLimb', new THREE.BufferAttribute(lb, 1));
    P.push(geo);
  };
  const shirt = SHIRTS[v % SHIRTS.length], skin = SKINS[(v * 3) % SKINS.length], pants = PANTS[(v * 7) % PANTS.length], hair = HAIR[(v * 5) % HAIR.length];
  add(new THREE.CylinderGeometry(0.2, 0.17, 0.58, 8).scale(1.15, 1, 0.68).translate(0, 1.2, 0), shirt, 0);
  add(new THREE.SphereGeometry(0.125, 10, 8).scale(1, 1.12, 1.05).translate(0, 1.66, 0), skin, 0);
  add(new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 1.68, -0.01), hair, 0);
  if (v % 3 === 0) add(new THREE.BoxGeometry(0.3, 0.36, 0.14).translate(0, 1.22, -0.2), v % 2 ? PALETTE.gold : '#3a3f4a', 0);  // backpack
  add(new THREE.CylinderGeometry(0.075, 0.065, 0.88, 6).translate(-0.1, 0.46, 0), pants, 1);
  add(new THREE.CylinderGeometry(0.075, 0.065, 0.88, 6).translate(0.1, 0.46, 0), pants, 2);
  add(new THREE.BoxGeometry(0.11, 0.07, 0.24).translate(-0.1, 0.035, 0.05), '#f4f0ea', 1);
  add(new THREE.BoxGeometry(0.11, 0.07, 0.24).translate(0.1, 0.035, 0.05), '#f4f0ea', 2);
  add(new THREE.CylinderGeometry(0.05, 0.045, 0.6, 6).translate(-0.27, 1.16, 0), shirt, 3);
  add(new THREE.CylinderGeometry(0.05, 0.045, 0.6, 6).translate(0.27, 1.16, 0), shirt, 4);
  return mergeGeometries(P);
}

const WALK_GLSL = /* glsl */`
  {
    float sw = sin(iPhase);
    float piv = aLimb < 2.5 ? 0.9 : 1.45;
    float ang = aLimb < 0.5 ? 0.0 : aLimb < 1.5 ? sw * 0.5 : aLimb < 2.5 ? -sw * 0.5 : aLimb < 3.5 ? -sw * 0.45 : sw * 0.45;
    float y = transformed.y - piv, z = transformed.z;
    float c = cos(ang), s = sin(ang);
    transformed.y = piv + y * c - z * s;
    transformed.z = y * s + z * c;
    transformed.y += abs(cos(iPhase)) * 0.04;
  }
`;

export class Walkers {
  constructor(world, places, count = 150) {
    this.group = new THREE.Group(); this.group.name = 'walkers';
    const inZone = (x, z) => { const p = places.at(x, z, 0); return p && /ECU|East Carolina|The Grid/.test(p.name); };
    // Routes: walkable polylines in the zone, at least 30 m long.
    this.routes = [];
    for (const r of world.roads) {
      if (r.k === 'road') continue;
      const pts = []; let len = 0;
      for (let i = 0; i < r.pts.length; i += 2) { pts.push([r.pts[i], r.pts[i + 1]]); if (i) len += Math.hypot(r.pts[i] - r.pts[i - 2], r.pts[i + 1] - r.pts[i - 1]); }
      if (len < 30) continue;
      const mid = pts[Math.floor(pts.length / 2)];
      if (!inZone(mid[0], mid[1])) continue;
      const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      this.routes.push({ pts, cum, len: cum[cum.length - 1] });
    }
    // Endpoint index so walkers can turn onto connecting paths.
    this.ends = new Map();
    const key = (p) => `${Math.round(p[0] / 4)},${Math.round(p[1] / 4)}`;
    this.routes.forEach((r, i) => { for (const [p, at] of [[r.pts[0], 0], [r.pts[r.pts.length - 1], 1]]) { const k = key(p); if (!this.ends.has(k)) this.ends.set(k, []); this.ends.get(k).push([i, at]); } });
    this.key = key;
    let seed = 99; const R = this.R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const VARIANTS = 8;
    this.list = [];
    if (!this.routes.length) return;
    // Weight routes by length so long walks get more people.
    const total = this.routes.reduce((a, r) => a + r.len, 0);
    for (let i = 0; i < count; i++) {
      let t = R() * total, ri = 0;
      while (t > this.routes[ri].len && ri < this.routes.length - 1) { t -= this.routes[ri].len; ri++; }
      this.list.push({ ri, s: t, dir: R() < 0.5 ? 1 : -1, speed: 1.05 + R() * 0.55, off: (R() - 0.5) * 1.2, v: i % VARIANTS, ph: R() * 6.28, line: R() < 0.55, cool: 0, x: 0, z: 0, face: 0 });
    }
    const mat = litMaterial({ vertexColors: true, walk: WALK_GLSL });
    this.meshes = [];
    for (let v = 0; v < VARIANTS; v++) {
      const members = this.list.filter((w) => w.v === v);
      const geo = walkerGeometry(v);
      const phase = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, members.length)), 1);
      phase.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('iPhase', phase);
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, members.length));
      im.count = members.length; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      members.forEach((w, i) => { w.mi = i; w.mesh = im; });
      this.meshes.push(im); this.group.add(im);
    }
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.p = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1);
    this.frame = 0;
    this.update(0);
  }
  posAt(r, s) {
    let i = 1; while (i < r.cum.length - 1 && r.cum[i] < s) i++;
    const a = r.pts[i - 1], b = r.pts[i], L = r.cum[i] - r.cum[i - 1] || 1, t = Math.max(0, Math.min(1, (s - r.cum[i - 1]) / L));
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / L, (b[1] - a[1]) / L];
  }
  update(dt, cam = null) {
    this.frame++;
    const far = 260;
    for (const w of this.list) {
      const r = this.routes[w.ri];
      const near = !cam || Math.hypot(w.x - cam.x, w.z - cam.z) < far;
      // Far walkers update at a lower rate (and are fogged out anyway).
      if (!near && this.frame % 8 !== w.mi % 8) continue;
      const step = dt * (near ? 1 : 8);
      w.cool = Math.max(0, w.cool - step);
      if (w.pause > 0) { w.pause -= step; } else w.s += w.dir * w.speed * step;
      if (w.s < 0 || w.s > r.len) {
        // At the end: turn onto a connecting path, or turn around.
        const endPt = w.s < 0 ? r.pts[0] : r.pts[r.pts.length - 1];
        const opts = (this.ends.get(this.key(endPt)) || []).filter(([i]) => i !== w.ri);
        if (opts.length && this.R() < 0.85) {
          const [ni, at] = opts[Math.floor(this.R() * opts.length)];
          w.ri = ni; const nr = this.routes[ni];
          w.s = at === 0 ? 0.01 : nr.len - 0.01; w.dir = at === 0 ? 1 : -1;
        } else { w.dir = -w.dir; w.s = Math.max(0, Math.min(r.len, w.s)); }
      }
      const rr = this.routes[w.ri];
      const [x, z, dx, dz] = this.posAt(rr, w.s);
      const fx = dx * w.dir, fz = dz * w.dir;
      w.x = x - fz * w.off; w.z = z + fx * w.off;
      w.face = Math.atan2(fx, fz);
      w.ph += (w.pause > 0 ? 0 : w.speed * step / 0.55 * Math.PI) ;
      this.e.set(0, w.face, 0); this.q.setFromEuler(this.e);
      this.m.compose(this.p.set(w.x, H(w.x, w.z), w.z), this.q, this.one);
      w.mesh.setMatrixAt(w.mi, this.m);
      w.mesh.geometry.attributes.iPhase.array[w.mi] = w.pause > 0 ? 0 : w.ph;
    }
    for (const im of this.meshes) { im.instanceMatrix.needsUpdate = true; im.geometry.attributes.iPhase.needsUpdate = true; }
  }
}

// Speech bubbles: a small pool of DOM labels pinned above the walkers' heads.
export class Chatter {
  constructor(walkers, root) {
    this.w = walkers; this.root = root; this.active = []; this.t = 0; this.lastLine = -1;
    this.v = new THREE.Vector3();
  }
  update(dt, camera, player, enabled = true) {
    this.t -= dt;
    if (enabled && this.t <= 0) {
      this.t = 0.4;
      if (this.active.length < 2) {
        let best = null;
        for (const w of this.w.list) {
          if (!w.line || w.cool > 0 || this.active.some((a) => a.w === w)) continue;
          const d = Math.hypot(w.x - player.pos.x, w.z - player.pos.z);
          if (d < 9 && (!best || d < best.d)) best = { w, d };
        }
        if (best && Math.random() < 0.6) this.say(best.w);
      }
    }
    // Position and expire.
    const SW = innerWidth, SH = innerHeight;   // not H: that's the terrain height function
    this.active = this.active.filter((a) => {
      a.life -= dt;
      const gone = a.life <= 0 || !enabled || Math.hypot(a.w.x - player.pos.x, a.w.z - player.pos.z) > 22;
      if (gone) { a.el.classList.remove('on'); setTimeout(() => a.el.remove(), 300); return false; }
      this.v.set(a.w.x, 2.15 + H(a.w.x, a.w.z), a.w.z).project(camera);
      const vis = this.v.z < 1 && Math.abs(this.v.x) < 1.1 && Math.abs(this.v.y) < 1.1;
      a.el.style.opacity = vis ? '' : '0';
      a.el.style.transform = `translate(${(this.v.x * 0.5 + 0.5) * SW}px, ${(-this.v.y * 0.5 + 0.5) * SH}px) translate(-50%, -100%)`;
      return true;
    });
  }
  say(w) {
    let i; do { i = Math.floor(Math.random() * LINES.length); } while (i === this.lastLine && LINES.length > 1);
    this.lastLine = i;
    const el = document.createElement('div'); el.className = 'bubble'; el.textContent = LINES[i];
    this.root.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
    w.cool = 45; w.pause = 1.2;
    this.active.push({ w, el, life: 4.2 });
  }
}
