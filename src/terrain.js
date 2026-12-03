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

// The rendered ground is a regular triangle grid (cell metres) over the bounds. Everything else (roads, buildings,
// trees, the player) must stand on exactly that surface, so once the grid is set H() interpolates its triangles
// the same way the GPU does, instead of the finer LiDAR grid.
let M = null;
export function setMeshGrid(b, cell) {
  if (!T) { M = null; return null; }
  const nx = Math.ceil((b.x1 - b.x0) / cell), nz = Math.ceil((b.z1 - b.z0) / cell);
  const dx = (b.x1 - b.x0) / nx, dz = (b.z1 - b.z0) / nz, h = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) h[j * (nx + 1) + i] = rawH(b.x0 + i * dx, b.z0 + j * dz);
  M = { nx, nz, dx, dz, x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1, h };
  return M;
}
export function meshGrid() { return M; }

export function hasTerrain() { return !!T; }
export function terrainInfo() { return T; }

export function H(x, z) {
  if (!M) return rawH(x, z);
  let u = (x - M.x0) / M.dx, v = (z - M.z0) / M.dz;
  u = Math.min(Math.max(u, 0), M.nx - 1e-4); v = Math.min(Math.max(v, 0), M.nz - 1e-4);
  const i = u | 0, j = v | 0, fu = u - i, fv = v - j, W = M.nx + 1, h = M.h;
  const a = h[j * W + i], b = h[j * W + i + 1], c = h[(j + 1) * W + i], d = h[(j + 1) * W + i + 1];
  // Same split as the mesh: triangles (a, c, b) and (b, c, d).
  return fu + fv <= 1 ? a + (b - a) * fu + (c - a) * fv : d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
}

function rawH(x, z) {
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
