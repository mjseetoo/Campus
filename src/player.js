// Input (keyboard, mouse with pointer lock, touch), the third-person controller and camera rig.
import * as THREE from 'three';
import { H } from './terrain.js';

export class Input {
  constructor(canvas, touchRoot) {
    this.keys = new Set(); this.edges = new Set(); this.look = { x: 0, y: 0 }; this.move = { x: 0, y: 0, mag: 0 };
    this.touchHeld = new Set(); this.zoom = 0; this.enabled = false;
    this.touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.sens = 1; this.invertY = false;
    const map = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump', KeyE: 'act', KeyQ: 'shotgun', KeyF: 'pong', KeyG: 'gameday', KeyI: 'inventory', KeyM: 'map', KeyT: 'time', Escape: 'menu', KeyC: 'cam' };
    addEventListener('keydown', (e) => {
      const a = map[e.code]; if (!a) return;
      if (!this.keys.has(a)) this.edges.add(a);
      this.keys.add(a);
      if (a !== 'menu' && this.enabled) e.preventDefault();
    });
    addEventListener('keyup', (e) => { const a = map[e.code]; if (a) this.keys.delete(a); });
    addEventListener('blur', () => { this.keys.clear(); this.touchHeld.clear(); });
    canvas.addEventListener('click', () => { if (this.enabled && !this.touch && document.pointerLockElement !== canvas) { const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); } });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) { this.look.x += e.movementX * 0.0022 * this.sens; this.look.y += e.movementY * 0.0022 * this.sens * (this.invertY ? -1 : 1); }
    });
    addEventListener('wheel', (e) => { if (this.enabled) this.zoom += Math.sign(e.deltaY) * 0.6; }, { passive: true });
    if (touchRoot) this.bindTouch(canvas, touchRoot);
  }
  bindTouch(canvas, root) {
    const stick = root.querySelector('.stick'), knob = root.querySelector('.knob');
    let sid = null, sx = 0, sy = 0, lid = null, lx = 0, ly = 0;
    const R = 56;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.pointerType === 'mouse') return;
      if (e.clientX < innerWidth * 0.45 && sid === null) {
        sid = e.pointerId; sx = e.clientX; sy = e.clientY;
        stick.style.left = `${sx}px`; stick.style.top = `${sy}px`; stick.classList.add('on');
      } else if (lid === null) { lid = e.pointerId; lx = e.clientX; ly = e.clientY; }
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === sid) {
        let dx = e.clientX - sx, dy = e.clientY - sy; const L = Math.hypot(dx, dy);
        this.move.mag = Math.min(1.35, L / R);
        const k = L > R ? R / L : 1; dx *= k; dy *= k;
        this.move.x = dx / R; this.move.y = dy / R;
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
      } else if (e.pointerId === lid) {
        this.look.x += (e.clientX - lx) * 0.006 * this.sens; this.look.y += (e.clientY - ly) * 0.005 * this.sens * (this.invertY ? -1 : 1);
        lx = e.clientX; ly = e.clientY;
      }
    });
    const end = (e) => {
      if (e.pointerId === sid) { sid = null; this.move.x = this.move.y = this.move.mag = 0; knob.style.transform = ''; stick.classList.remove('on'); }
      if (e.pointerId === lid) lid = null;
    };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    for (const b of root.querySelectorAll('[data-act]')) {
      const a = b.dataset.act;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.touchHeld.add(a); this.edges.add(a); b.setPointerCapture(e.pointerId); });
      const up = (e) => { e.preventDefault(); this.touchHeld.delete(a); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    }
  }
  held(a) { return this.keys.has(a) || this.touchHeld.has(a); }
  consume(a) { const had = this.edges.has(a); this.edges.delete(a); return had; }
  endFrame() { this.edges.clear(); this.look.x = this.look.y = 0; this.zoom = 0; }
  axis() {
    let x = (this.held('r') ? 1 : 0) - (this.held('l') ? 1 : 0), y = (this.held('b') ? 1 : 0) - (this.held('f') ? 1 : 0);
    let mag = Math.hypot(x, y);
    if (mag > 0) { x /= mag; y /= mag; mag = 1; }
    if (this.move.mag > 0.08) { x = this.move.x; y = this.move.y; mag = this.move.mag; }
    return { x, y, mag };
  }
}

export class Player {
  constructor(character, collider, bounds) {
    this.ch = character; this.col = collider; this.b = bounds;
    this.pos = new THREE.Vector3(); this.vy = 0; this.onGround = true;
    this.face = 0; this.camYaw = 0; this.camPitch = 0.22; this.dist = 4.6; this.speed = 0; this.t = 0;
    this.camPos = new THREE.Vector3(); this.wobble = 0; this.forceRun = 0;
    this.pirateBucks = 100;
    this.consumables = { zyns: 10, celsius: 3 };
    this.speedBoostRemaining = 0;
    this.speedMultiplier = 1; this.jumpMultiplier = 1; this.rideHeight = 0;
  }
  // Teleports always land somewhere open, never inside a building, porch or prop.
  place(x, z, face = 0) { const [fx, fz] = this.col.freeSpot(x, z); this.pos.set(fx, H(fx, fz), fz); this.face = face; this.camYaw = face; this.vy = 0; }
  update(dt, input, camera, buzz = 0) {
    this.t += dt;
    this.camYaw -= input.look.x; this.camPitch = THREE.MathUtils.clamp(this.camPitch + input.look.y, -0.5, 1.25);
    this.dist = THREE.MathUtils.clamp(this.dist + input.zoom, 2.2, 14);
    const ax = input.axis();
    this.forceRun = Math.max(0, this.forceRun - dt);
    this.speedBoostRemaining = Math.max(0, this.speedBoostRemaining - dt);
    const sprint = input.held('sprint') || ax.mag > 1.05 || this.forceRun > 0;
    const boost = this.speedBoostRemaining > 0 ? 1.5 : 1;
    const target = (ax.mag > 0.05 ? (sprint ? 6.4 : 2.6 * Math.min(1, ax.mag * 1.2)) : 0) * boost * this.speedMultiplier;
    this.speed += (target - this.speed) * Math.min(1, dt * (target > this.speed ? 6 : 9));
    const b = buzz / 100;
    const x0 = this.pos.x, z0 = this.pos.z;
    if (ax.mag > 0.05) {
      // Camera-relative direction; with a buzz on, the walk drifts a little.
      const s = Math.sin(this.camYaw), c = Math.cos(this.camYaw);
      let dx = ax.x * c + ax.y * s, dz = -ax.x * s + ax.y * c;
      const drift = b * b * 0.55 * Math.sin(this.t * 1.7) + b * 0.2 * Math.sin(this.t * 3.1);
      const cd = Math.cos(drift), sd = Math.sin(drift);
      [dx, dz] = [dx * cd - dz * sd, dx * sd + dz * cd];
      const want = Math.atan2(-dx, -dz);
      let d = want - this.face; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.face += d * Math.min(1, dt * 10);
    }
    if (this.speed > 0.01) {
      this.pos.x += -Math.sin(this.face) * this.speed * dt;
      this.pos.z += -Math.cos(this.face) * this.speed * dt;
    }
    if (input.consume('jump') && this.onGround) { this.vy = 4.6 * this.jumpMultiplier; this.onGround = false; }
    this.vy -= 13 * dt; this.pos.y += this.vy * dt;
    const gy = H(this.pos.x, this.pos.z);
    if (this.pos.y <= gy) { this.pos.y = gy; this.vy = 0; this.onGround = true; }
    this.col.resolve(this.pos, 0.34);
    if (this.col.inside(this.pos.x, this.pos.z)) { const [fx, fz] = this.col.freeSpot(this.pos.x, this.pos.z); this.pos.x = fx; this.pos.z = fz; }
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, this.b.x0 + 5, this.b.x1 - 5);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, this.b.z0 + 5, this.b.z1 - 5);
    const moved = Math.hypot(this.pos.x - x0, this.pos.z - z0);
    this.ch.root.position.copy(this.pos); this.ch.root.position.y += this.rideHeight;
    this.ch.root.rotation.y = this.face + Math.PI + (this.ch.skateboarding ? Math.PI / 2 : 0);
    this.ch.root.rotation.z = Math.sin(this.t * 1.3) * 0.05 * b * b;
    this.ch.animate(dt, moved / Math.max(dt, 1e-4), moved, this.t, !this.onGround);
    this.updateCamera(dt, camera, sprint && this.speed > 4, b);
  }
  updateCamera(dt, camera, sprinting, b) {
    const tx = this.pos.x, ty = this.pos.y + 1.55 + this.rideHeight, tz = this.pos.z;
    const d = this.dist * (sprinting ? 1.12 : 1);
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    let cx = tx + Math.sin(this.camYaw) * cp * d, cz = tz + Math.cos(this.camYaw) * cp * d, cy = ty + sp * d;
    // Pull the boom in when a wall is between the player and the camera.
    const f = this.col.ray(tx, tz, cx, cz, 0.35);
    if (f < 1) { cx = tx + (cx - tx) * f; cz = tz + (cz - tz) * f; cy = ty + (cy - ty) * Math.max(f, 0.35); }
    cy = Math.max(cy, H(cx, cz) + 0.35);
    // Slight lateral offset over the shoulder.
    const sx = Math.cos(this.camYaw) * 0.45, sz = -Math.sin(this.camYaw) * 0.45;
    this.camPos.set(cx + sx, cy, cz + sz);
    camera.position.copy(this.camPos);
    camera.lookAt(tx + sx, ty, tz + sz);
    camera.rotateZ(Math.sin(this.t * 0.9) * 0.05 * b * b);
    const portrait = innerHeight > innerWidth;
    const fov = (portrait ? 75 : 55) + (sprinting ? 5 : 0) + b * 4;
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); }
  }
}
