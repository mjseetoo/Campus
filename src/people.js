// The player character (animated limbs) and instanced partygoers.
import * as THREE from 'three';
import { H } from './terrain.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { litMaterial } from './env.js';
import { colored, PALETTE } from './world.js';

export const LOOKS = {
  skin: ['#f1c9a5', '#d9a47c', '#b07a52', '#8a5a3a', '#5e3b26'],
  hair: ['#2a1d16', '#5a3a22', '#a8743c', '#e0c27a', '#1c1c22', '#b5462f'],
  shirt: [PALETTE.purple, PALETTE.gold, '#f6f1e6', '#2b2b33', '#3f7fbf', '#d9544d'],
  pants: ['#3a4a6b', '#2b2b30', '#c9b48e', '#5b6e4a', '#6b3f7a'],
};

export class Character {
  constructor(look = {}) {
    this.look = { skin: 1, hair: 0, shirt: 0, pants: 0, ...look };
    this.mats = {
      skin: litMaterial({ color: LOOKS.skin[this.look.skin] }),
      hair: litMaterial({ color: LOOKS.hair[this.look.hair] }),
      shirt: litMaterial({ color: LOOKS.shirt[this.look.shirt] }),
      pants: litMaterial({ color: LOOKS.pants[this.look.pants] }),
      shoe: litMaterial({ color: '#f4f0ea' }),
      can: litMaterial({ color: '#d8b040' }),
    };
    const g = this.root = new THREE.Group(); g.name = 'player';
    const M = (geo, mat, parent = g) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    this.body = new THREE.Group(); g.add(this.body);
    const torso = new THREE.CylinderGeometry(0.2, 0.17, 0.58, 10); torso.scale(1.15, 1, 0.68);
    M(torso, this.mats.shirt, this.body).position.y = 1.2;
    M(new THREE.CylinderGeometry(0.17, 0.19, 0.16, 10).scale(1.15, 1, 0.7), this.mats.pants, this.body).position.y = 0.92;
    M(new THREE.CylinderGeometry(0.055, 0.06, 0.1, 8), this.mats.skin, this.body).position.y = 1.53;
    this.head = M(new THREE.SphereGeometry(0.125, 14, 10).scale(1, 1.12, 1.05), this.mats.skin, this.body); this.head.position.y = 1.66;
    const hair = new THREE.SphereGeometry(0.135, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55); hair.translate(0, 0.01, -0.01);
    M(hair, this.mats.hair, this.head).scale.set(1, 1.1, 1.08);
    this.limbs = {};
    const limb = (name, x, y, upper, lower, upMat, loMat, len, r) => {
      const piv = new THREE.Group(); piv.position.set(x, y, 0); this.body.add(piv);
      M(new THREE.CylinderGeometry(r, r * 0.9, len / 2, 8).translate(0, -len / 4, 0), upMat, piv);
      const knee = new THREE.Group(); knee.position.y = -len / 2; piv.add(knee);
      M(new THREE.CylinderGeometry(r * 0.9, r * 0.75, len / 2, 8).translate(0, -len / 4, 0), loMat, knee);
      this.limbs[name] = { piv, knee };
      return knee;
    };
    const kl = limb('legL', -0.1, 0.9, 0, 0, this.mats.pants, this.mats.pants, 0.86, 0.075);
    const kr = limb('legR', 0.1, 0.9, 0, 0, this.mats.pants, this.mats.pants, 0.86, 0.075);
    for (const k of [kl, kr]) { const s = M(new THREE.BoxGeometry(0.11, 0.07, 0.24), this.mats.shoe, k); s.position.set(0, -0.44, 0.05); }
    limb('armL', -0.27, 1.45, 0, 0, this.mats.shirt, this.mats.skin, 0.62, 0.052);
    const hand = limb('armR', 0.27, 1.45, 0, 0, this.mats.shirt, this.mats.skin, 0.62, 0.052);
    this.can = M(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 10), this.mats.can, hand);
    this.can.position.set(0, -0.32, 0.04); this.can.visible = false;
    this.consumeProps = {};
    const celsius = this.consumeProps.celsius = new THREE.Group();
    celsius.position.set(0, -0.32, 0.04);
    celsius.visible = false;
    M(new THREE.CylinderGeometry(0.034, 0.034, 0.12, 12), litMaterial({ color: '#e8e7df' }), celsius);
    M(new THREE.CylinderGeometry(0.035, 0.035, 0.038, 12), litMaterial({ color: '#50c7c1' }), celsius).position.y = -0.006;
    M(new THREE.CylinderGeometry(0.035, 0.035, 0.008, 12), litMaterial({ color: '#b7b9b8' }), celsius).position.y = 0.062;
    M(new THREE.CylinderGeometry(0.035, 0.035, 0.006, 12), litMaterial({ color: '#b7b9b8' }), celsius).position.y = -0.062;
    this.consumeProps.zyns = new THREE.Group();
    this.consumeProps.zyns.position.set(0, -0.32, 0.04);
    this.consumeProps.zyns.visible = false;
    M(new THREE.BoxGeometry(0.075, 0.018, 0.052), litMaterial({ color: '#f5f4ed' }), this.consumeProps.zyns);
    M(new THREE.BoxGeometry(0.045, 0.003, 0.006), litMaterial({ color: '#bcbfc2' }), this.consumeProps.zyns).position.set(0, 0.0105, 0);
    hand.add(celsius, this.consumeProps.zyns);
    this.phase = 0; this.drink = 0; this.sit = false; this.highFive = 0;
    this.consumeTimer = 0; this.consumeDuration = 0.85;
  }
  consume(item) {
    if (!this.consumeProps[item]) return false;
    this.consumeTimer = this.consumeDuration;
    for (const [key, prop] of Object.entries(this.consumeProps)) prop.visible = key === item;
    return true;
  }
  setLook(look) {
    Object.assign(this.look, look);
    for (const k of ['skin', 'hair', 'shirt', 'pants']) this.mats[k].uniforms.uColor.value.set(LOOKS[k][this.look[k]]);
  }
  // speed in m/s; dist travelled this frame; t time.
  animate(dt, speed, dist, t, airborne) {
    const stride = speed > 4.5 ? 1.5 : 1.05;
    if (!this.skateboarding) this.phase += dist / stride * Math.PI;
    const amt = Math.min(1, speed / 3) * (speed > 4.5 ? 1.25 : 1);
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    const L = this.limbs;
    if (this.skateboarding) {
      L.legL.piv.rotation.x = L.legR.piv.rotation.x = 0;
      L.legL.knee.rotation.x = L.legR.knee.rotation.x = 0;
      L.legL.piv.rotation.z = -0.08; L.legR.piv.rotation.z = 0.08;
    } else {
      const sw = airborne ? 0.25 : 0.55 * amt;
      L.legL.piv.rotation.x = s * sw; L.legR.piv.rotation.x = -s * sw;
      L.legL.knee.rotation.x = Math.max(0, -c) * 0.9 * amt + (airborne ? 0.6 : 0);
      L.legR.knee.rotation.x = Math.max(0, c) * 0.9 * amt + (airborne ? 0.6 : 0);
      L.legL.piv.rotation.z = L.legR.piv.rotation.z = 0;
    }
    L.armL.piv.rotation.x = -s * 0.5 * amt; L.armL.knee.rotation.x = -0.25 - 0.3 * amt;
    L.armL.piv.rotation.z = -0.08;
    // Right arm: swings, or raises a can while drinking.
    this.drink = Math.max(0, this.drink - dt);
    this.consumeTimer = Math.max(0, this.consumeTimer - dt);
    for (const prop of Object.values(this.consumeProps)) prop.visible = this.consumeTimer > 0 && prop.visible;
    const drinkPose = this.drink > 0 ? Math.max(0, Math.min(1, (1.6 - this.drink) / 0.3, this.drink / 0.3)) : 0;
    const consumePose = this.consumeTimer > 0 ? Math.max(0, Math.min(1, (this.consumeDuration - this.consumeTimer) / 0.12, this.consumeTimer / 0.12)) : 0;
    const d = Math.max(drinkPose, consumePose);
    this.can.visible = this.drink > 0;
    L.armR.piv.rotation.x = s * 0.5 * amt * (1 - d) - 2.4 * d;
    L.armR.knee.rotation.x = -0.25 - 0.3 * amt * (1 - d) - 1.3 * d;
    L.armR.piv.rotation.z = 0.08 + 0.25 * d;
    this.head.rotation.x = -0.45 * d;
    if (this.consumeTimer <= 0) for (const prop of Object.values(this.consumeProps)) prop.visible = false;
    this.body.position.y = this.skateboarding ? 0 : Math.abs(c) * 0.045 * amt + (speed < 0.1 ? Math.sin(t * 2) * 0.006 : 0);
    // High five: right arm straight up.
    this.highFive = Math.max(0, this.highFive - dt);
    if (this.highFive > 0) { L.armR.piv.rotation.x = -3.0; L.armR.knee.rotation.x = -0.1; L.armR.piv.rotation.z = 0.15; }
    // Seated (driving): thighs forward, shins down, hands on the wheel.
    if (this.sit) {
      L.legL.piv.rotation.x = L.legR.piv.rotation.x = -1.45;
      L.legL.knee.rotation.x = L.legR.knee.rotation.x = 1.45;
      L.armL.piv.rotation.x = -0.95; L.armL.knee.rotation.x = -0.5;
      if (this.drink <= 0) { L.armR.piv.rotation.x = -0.95; L.armR.knee.rotation.x = -0.5; }
      this.body.position.y = 0;
    }
  }
}

// ------------------------------------------------------------------ partygoers (instanced, posed)
function personGeometry(shirt, skin, pants, hair, cheers) {
  const P = [];
  const add = (geo, hex, x, y, z, rx = 0, rz = 0) => { geo.rotateX(rx); geo.rotateZ(rz); geo.translate(x, y, z); P.push(colored(geo, hex)); };
  add(new THREE.CylinderGeometry(0.2, 0.17, 0.58, 8).scale(1.15, 1, 0.68), shirt, 0, 1.2, 0);
  add(new THREE.SphereGeometry(0.125, 10, 8).scale(1, 1.12, 1.05), skin, 0, 1.66, 0);
  add(new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 1.68, -0.01);
  add(new THREE.CylinderGeometry(0.075, 0.065, 0.88, 6), pants, -0.1, 0.46, 0);
  add(new THREE.CylinderGeometry(0.075, 0.065, 0.88, 6), pants, 0.1, 0.46, 0);
  add(new THREE.CylinderGeometry(0.05, 0.045, 0.6, 6), skin, -0.3, 1.18, 0, 0, -0.15);
  if (cheers) {
    add(new THREE.CylinderGeometry(0.05, 0.045, 0.6, 6), skin, 0.33, 1.72, 0.05, 0, 0.35);
    add(new THREE.CylinderGeometry(0.06, 0.05, 0.14, 8), '#d63b3b', 0.42, 2.06, 0.05);   // a red party cup
  } else {
    add(new THREE.CylinderGeometry(0.05, 0.045, 0.6, 6), skin, 0.3, 1.18, 0, 0, 0.15);
  }
  return mergeGeometries(P);
}

export class Crowd {
  constructor() {
    this.spots = []; this.group = new THREE.Group(); this.group.name = 'crowd';
  }
  // A queue out of a door: n people from (x, z) along (dx, dz), all facing `face`.
  addLine(x, z, dx, dz, n, face, seed = 0) {
    for (let i = 0; i < n; i++) this.spots.push({ x: x + dx * i * 0.85, z: z + dz * i * 0.85, face: face + Math.sin(i * 2.1 + seed) * 0.4, ph: (seed * 7 + i * 1.9) % 6.28, v: (Math.floor(seed * 10) + i * 5) % 12 });
  }
  add(x, z, n, seed = 0) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + seed, r = 1.6 + ((seed * 7 + i * 3.1) % 1) * 1.2;
      this.spots.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, face: Math.atan2(-Math.cos(a), -Math.sin(a)), ph: (seed * 13 + i * 2.3) % 6.28, v: (Math.floor(seed * 10) + i) % 12 });
    }
  }
  build(collider) {
    const variants = [];
    const shirts = [PALETTE.purple, PALETTE.gold, '#f6f1e6', PALETTE.purple];
    for (let v = 0; v < 12; v++) variants.push(personGeometry(shirts[v % 4], ['#f1c9a5', '#b07a52', '#d9a47c', '#6e4630'][v % 4], ['#3a4a6b', '#2b2b30', '#c9b48e'][v % 3], ['#2a1d16', '#a8743c', '#1c1c22'][v % 3], v % 3 !== 1));
    const mat = litMaterial({ vertexColors: true });
    this.meshes = variants.map((geo, v) => {
      const list = this.spots.filter((s) => s.v === v);
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
      im.count = list.length; im.castShadow = true; im.receiveShadow = true;
      im.userData.list = list;
      this.group.add(im);
      return im;
    });
    if (collider) for (const s of this.spots) collider.addCircle(s.x, s.z, 0.3);
    this.update(0, true);
  }
  update(t, force = false) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
    for (const im of this.meshes) {
      const list = im.userData.list;
      if (!list.length) continue;
      list.forEach((s, i) => {
        const bob = Math.abs(Math.sin(t * 3.2 + s.ph)) * 0.06;
        e.set(0, s.face + Math.sin(t * 0.7 + s.ph) * 0.35, Math.sin(t * 1.6 + s.ph) * 0.03); q.setFromEuler(e);
        m.compose(p.set(s.x, bob + (s.y ??= H(s.x, s.z)), s.z), q, sc); im.setMatrixAt(i, m);
      });
      im.instanceMatrix.needsUpdate = true;
      if (force) im.computeBoundingSphere();
    }
  }
}

// Stadium fans: a cheap body and head, tinted per instance; they bounce in the vertex shader.
export function fanGeometry() {
  const P = [];
  const add = (geo, hex, y) => { geo.translate(0, y, 0); P.push(colored(geo, hex)); };
  add(new THREE.CylinderGeometry(0.2, 0.18, 0.62, 6), '#ffffff', 0.95);
  add(new THREE.IcosahedronGeometry(0.13, 0), '#d9a47c', 1.4);
  add(new THREE.CylinderGeometry(0.06, 0.05, 0.55, 4).rotateZ(2.6), '#ffffff', 1.45);
  return mergeGeometries(P.map((g) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g; }));
}
