// 2D collision against footprints and hand-placed blockers, on a uniform grid of segment lists.
export class Collider {
  constructor(bounds, cell = 16) {
    this.b = bounds; this.cell = cell;
    this.nx = Math.ceil((bounds.x1 - bounds.x0) / cell) + 1; this.nz = Math.ceil((bounds.z1 - bounds.z0) / cell) + 1;
    this.grid = new Array(this.nx * this.nz);
    this.segs = [];   // flat: ax, az, bx, bz
    this.circles = []; // x, z, r
    this.stamp = 0; this.marks = [];
    this.rings = []; this.ringGrid = new Map();   // closed rings, for "am I inside a building?"
  }
  _cells(x0, z0, x1, z1, fn) {
    const a = Math.max(0, Math.floor((Math.min(x0, x1) - this.b.x0) / this.cell)), b = Math.min(this.nx - 1, Math.floor((Math.max(x0, x1) - this.b.x0) / this.cell));
    const c = Math.max(0, Math.floor((Math.min(z0, z1) - this.b.z0) / this.cell)), d = Math.min(this.nz - 1, Math.floor((Math.max(z0, z1) - this.b.z0) / this.cell));
    for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) fn(z * this.nx + x);
  }
  addSeg(ax, az, bx, bz) {
    const id = this.segs.length / 4; this.segs.push(ax, az, bx, bz); this.marks.push(0);
    this._cells(ax - 1, az - 1, bx + 1, bz + 1, (k) => (this.grid[k] ||= []).push(id));
  }
  addRing(r, closed = true) {
    const n = r.length / 2;
    if (closed && n >= 3) {
      let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
      for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); b = Math.max(b, r[i]); c = Math.min(c, r[i + 1]); d = Math.max(d, r[i + 1]); }
      const id = this.rings.length; this.rings.push({ r, bb: [a, b, c, d] });
      for (let x = Math.floor(a / 50); x <= Math.floor(b / 50); x++) for (let z = Math.floor(c / 50); z <= Math.floor(d / 50); z++) {
        const k = x + ',' + z; if (!this.ringGrid.has(k)) this.ringGrid.set(k, []); this.ringGrid.get(k).push(id);
      }
    }
    for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n; this.addSeg(r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1]); }
  }
  addCircle(x, z, r) {
    // Approximate as a 10-gon so one code path handles everything.
    const ring = []; for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; ring.push(x + Math.cos(a) * r, z + Math.sin(a) * r); }
    this.addRing(ring);
  }
  inside(x, z) {
    for (const id of this.ringGrid.get(Math.floor(x / 50) + ',' + Math.floor(z / 50)) || []) {
      const { r, bb } = this.rings[id];
      if (x < bb[0] || x > bb[1] || z < bb[2] || z > bb[3]) continue;
      let ins = false;
      for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) {
        const xi = r[2 * i], zi = r[2 * i + 1], xj = r[2 * j], zj = r[2 * j + 1];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
      }
      if (ins) return true;
    }
    return false;
  }
  // Nearest open spot (outside every building, porch and prop, with room to stand), spiralling outward.
  freeSpot(x, z, rad = 0.6) {
    for (let ring = 0; ring < 40; ring++) {
      const R = ring * 0.75, steps = ring === 0 ? 1 : 8 + ring * 2;
      for (let s = 0; s < steps; s++) {
        const a = s / steps * Math.PI * 2, px = x + Math.cos(a) * R, pz = z + Math.sin(a) * R;
        if (this.inside(px, pz)) continue;
        const p = { x: px, z: pz }; this.resolve(p, rad);
        if (Math.hypot(p.x - px, p.z - pz) < 0.01 && !this.inside(p.x, p.z)) return [px, pz];
      }
    }
    return [x, z];
  }
  // Push a circle (p.x, p.z, rad) out of every nearby segment. Mutates p.
  resolve(p, rad) {
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      this.stamp++;
      this._cells(p.x - rad, p.z - rad, p.x + rad, p.z + rad, (k) => {
        const list = this.grid[k]; if (!list) return;
        for (const id of list) {
          if (this.marks[id] === this.stamp) continue; this.marks[id] = this.stamp;
          const s = this.segs, ax = s[4 * id], az = s[4 * id + 1], bx = s[4 * id + 2], bz = s[4 * id + 3];
          const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-6;
          let t = ((p.x - ax) * dx + (p.z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const cx = ax + dx * t, cz = az + dz * t, ox = p.x - cx, oz = p.z - cz, d2 = ox * ox + oz * oz;
          if (d2 < rad * rad) {
            const d = Math.sqrt(d2) || 1e-4, push = rad - d;
            p.x += ox / d * push; p.z += oz / d * push; moved = true;
          }
        }
      });
      if (!moved) break;
    }
  }
  // Fraction (0..1) of the way from a to b before the segment hits anything (for the camera boom).
  ray(ax, az, bx, bz, pad = 0.3) {
    let best = 1;
    this.stamp++;
    this._cells(ax, az, bx, bz, (k) => {
      const list = this.grid[k]; if (!list) return;
      for (const id of list) {
        if (this.marks[id] === this.stamp) continue; this.marks[id] = this.stamp;
        const s = this.segs, cx = s[4 * id], cz = s[4 * id + 1], ex = s[4 * id + 2], ez = s[4 * id + 3];
        const rx = bx - ax, rz = bz - az, sx = ex - cx, sz = ez - cz;
        const den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) continue;
        const t = ((cx - ax) * sz - (cz - az) * sx) / den, u = ((cx - ax) * rz - (cz - az) * rx) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) best = Math.min(best, t - pad / Math.hypot(rx, rz));
      }
    });
    return Math.max(0, best);
  }
}
