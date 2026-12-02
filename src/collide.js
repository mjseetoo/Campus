// 2D collision against footprints and hand-placed blockers, on a uniform grid of segment lists.
export class Collider {
  constructor(bounds, cell = 16) {
    this.b = bounds; this.cell = cell;
    this.nx = Math.ceil((bounds.x1 - bounds.x0) / cell) + 1; this.nz = Math.ceil((bounds.z1 - bounds.z0) / cell) + 1;
    this.grid = new Array(this.nx * this.nz);
    this.segs = [];   // flat: ax, az, bx, bz
    this.circles = []; // x, z, r
    this.stamp = 0; this.marks = [];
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
    for (let i = 0; i < (closed ? n : n - 1); i++) { const j = (i + 1) % n; this.addSeg(r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1]); }
  }
  addCircle(x, z, r) {
    // Approximate as a 10-gon so one code path handles everything.
    const ring = []; for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; ring.push(x + Math.cos(a) * r, z + Math.sin(a) * r); }
    this.addRing(ring);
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
