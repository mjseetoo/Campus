// Terrain from the USGS 3DEP LiDAR ground model: a 2 m height grid relative to the Mall (y = 0 there).
// H(x, z) is the single height function every placement uses (bilinear, clamped at the map edge).
let T = null;

export function setTerrain(meta, buffer) {
  if (!meta || !buffer) { T = null; return; }
  const { nx, nz, cell, x0, z0 } = meta, unit = meta.unit || 0.01;
  const d = new Int16Array(buffer), h = new Float32Array(nx * nz);
  for (let z = 0; z < nz; z++) {          // undo the row-delta predictor
    let acc = 0;
    for (let x = 0; x < nx; x++) { acc += d[z * nx + x]; h[z * nx + x] = acc * unit; }
  }
  T = { nx, nz, cell, x0, z0, h, min: meta.min, max: meta.max };
}

export function hasTerrain() { return !!T; }
export function terrainInfo() { return T; }

export function H(x, z) {
  if (!T) return 0;
  let fx = (x - T.x0) / T.cell - 0.5, fz = (z - T.z0) / T.cell - 0.5;
  fx = Math.min(Math.max(fx, 0), T.nx - 1.001); fz = Math.min(Math.max(fz, 0), T.nz - 1.001);
  const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * T.nx + ix, h = T.h;
  const a = h[i], b = h[i + 1], c = h[i + T.nx], d = h[i + T.nx + 1];
  return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
}

// Lowest and median ground under a ring (for building bases).
export function ringGround(ring) {
  if (!T) return { min: 0, med: 0, max: 0 };
  const v = [];
  for (let i = 0; i < ring.length; i += 2) v.push(H(ring[i], ring[i + 1]));
  let cx = 0, cz = 0; for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cz += ring[i + 1]; }
  v.push(H(cx / (ring.length / 2), cz / (ring.length / 2)));
  v.sort((p, q) => p - q);
  return { min: v[0], med: v[v.length >> 1], max: v[v.length - 1] };
}
