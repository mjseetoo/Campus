// Hand-built landmarks: the Cupola, Wright Auditorium's portico and fountain, Dowdy-Ficklen Stadium.
// Modelled from the OSM footprints plus general knowledge of the buildings; no reference photos were viewed in
// this pass, so details marked "inferred" should be checked against real photos and corrected.
import * as THREE from 'three';
import { H } from './terrain.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { litMaterial } from './env.js';
import { colored, obbOf, ringCentroid, PALETTE, pointInRing } from './world.js';

const WHITE = '#f6efe2', CREAM = '#efe4cc', BRICK = '#a9503a', STONE = '#d8ccb4', CONCRETE = '#bdb5aa';

function at(geo, x, y, z, ry = 0) { geo.rotateY(ry); geo.translate(x, y, z); return geo; }

// ------------------------------------------------------------------ The Cupola (the Mall)
export function buildCupola(world, collider) {
  // From the Commons photo: a light grey cast-stone octagon standing on the brick path, eight open round
  // arches between pilastered piers, a heavy cornice, and a ribbed lead-grey dome with a pointed finial.
  const r = world.lm.cupola;
  if (!r) return null;
  const [cx, cz] = ringCentroid(r);
  const STONE_C = '#cfc9bb', STONE_D = '#bdb6a6', LEAD = '#7d8288';
  const P = [];
  const oct = (rt, rb, h, y, hex) => P.push(colored(at(new THREE.CylinderGeometry(rt, rb, h, 8), cx, y + h / 2, cz, Math.PI / 8), hex));
  // Brick paving circle under it.
  const pave = new THREE.CircleGeometry(4.6, 24).rotateX(-Math.PI / 2); pave.translate(cx, 0.07, cz); P.push(colored(pave, '#94442f'));
  oct(2.35, 2.4, 0.25, 0, STONE_D);                                  // plinth
  const R = 2.05, archTop = 3.0, spring = 2.25;
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    // Pier with a pilaster face and a capital.
    const pier = new THREE.BoxGeometry(0.62, archTop + 0.2, 0.5); pier.rotateY(-a + Math.PI / 2);
    pier.translate(cx + Math.cos(a) * R, 0.25 + (archTop + 0.2) / 2, cz + Math.sin(a) * R); P.push(colored(pier, STONE_C));
    const cap = new THREE.BoxGeometry(0.78, 0.16, 0.62); cap.rotateY(-a + Math.PI / 2);
    cap.translate(cx + Math.cos(a) * R, spring + 0.25, cz + Math.sin(a) * R); P.push(colored(cap, STONE_D));
    // Round arch between this pier and the next.
    const am = a + Math.PI / 8, chord = 2 * R * Math.sin(Math.PI / 8) - 0.62;
    const arch = new THREE.TorusGeometry(chord / 2 + 0.05, 0.13, 4, 10, Math.PI);
    arch.rotateY(-am + Math.PI / 2);
    arch.translate(cx + Math.cos(am) * R * Math.cos(Math.PI / 8), spring + 0.25, cz + Math.sin(am) * R * Math.cos(Math.PI / 8));
    P.push(colored(arch, STONE_C));
    // Spandrel above the arch (fills to the entablature).
    const sp = new THREE.BoxGeometry(chord + 0.2, archTop + 0.45 - (spring + 0.25 + chord / 2), 0.4); sp.rotateY(-am + Math.PI / 2);
    sp.translate(cx + Math.cos(am) * R * Math.cos(Math.PI / 8) * 1.02, (spring + 0.25 + chord / 2 + archTop + 0.45) / 2, cz + Math.sin(am) * R * Math.cos(Math.PI / 8) * 1.02);
    P.push(colored(sp, STONE_C));
  }
  oct(2.32, 2.32, 0.55, archTop + 0.2, STONE_C);                     // frieze
  oct(2.62, 2.4, 0.32, archTop + 0.75, STONE_D);                     // cornice
  // Ribbed lead dome: eight panels, slightly bell-shaped.
  const dome = new THREE.LatheGeometry([0, 0.15, 0.35, 0.55, 0.72, 0.86, 0.95, 1].map((t, i) => new THREE.Vector2(2.3 * Math.cos(t * Math.PI / 2) * (1 + 0.04 * Math.sin(t * Math.PI)), t * 2.1)), 16);
  dome.translate(cx, archTop + 1.07, cz);
  P.push(colored(dome, LEAD, (x, y, z) => { const a = Math.atan2(z - cz, x - cx); return 0.88 + 0.12 * Math.abs(Math.cos(a * 4)) + 0.06 * ((y - archTop - 1) / 2); }));
  // Lantern and pointed finial.
  oct(0.45, 0.6, 0.45, archTop + 3.1, LEAD);
  P.push(colored(at(new THREE.SphereGeometry(0.42, 10, 6), cx, archTop + 3.75, cz), LEAD));
  P.push(colored(at(new THREE.ConeGeometry(0.16, 0.9, 8), cx, archTop + 4.45, cz), '#6b7076'));
  P.push(colored(at(new THREE.SphereGeometry(0.11, 8, 6), cx, archTop + 4.95, cz), '#6b7076'));
  const mesh = new THREE.Mesh(mergeGeometries(P.map((g) => { g = g.index ? g.toNonIndexed() : g; if (g.attributes.uv) g.deleteAttribute('uv'); return g; })), litMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'cupola';
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; collider.addCircle(cx + Math.cos(a) * R, cz + Math.sin(a) * R, 0.4); }
  return { mesh, pos: [cx, cz], look: 6 };
}
// ------------------------------------------------------------------ Wright Auditorium portico + Wright Fountain
export function buildWright(world, collider) {
  const group = new THREE.Group(); group.name = 'wright';
  const out = { group, pos: null, fountain: null, sprays: [] };
  const r = world.lm.wright, f = world.lm.fountain;
  if (r) {
    const o = obbOf(r).pts;
    const [cx, cz] = ringCentroid(r);
    out.pos = [cx, cz];
    // Front = the side of the oriented box facing the fountain (the Mall side).
    let best = null;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4, mx = (o[2 * i] + o[2 * j]) / 2, mz = (o[2 * i + 1] + o[2 * j + 1]) / 2;
      const d = f ? Math.hypot(mx - f[0], mz - f[1]) : -Math.hypot(mx, mz);
      if (!best || d < best.d) best = { d, mx, mz, len: Math.hypot(o[2 * j] - o[2 * i], o[2 * j + 1] - o[2 * i + 1]), ax: o[2 * j] - o[2 * i], az: o[2 * j + 1] - o[2 * i + 1] };
    }
    const ox = best.mx - cx, oz = best.mz - cz, ol = Math.hypot(ox, oz);
    const nx = ox / ol, nz = oz / ol;                    // outward
    const ang = Math.atan2(nx, nz);                      // rotate local +z to outward
    const W = Math.min(best.len * 0.62, 22), D = 5.5, H = 9.2, base = 1.3;
    const P = [];
    const L = (geo, lx, ly, lz) => { geo.translate(lx, ly, lz); geo.rotateY(ang); geo.translate(best.mx, 0, best.mz); return geo; };
    P.push(colored(L(new THREE.BoxGeometry(W + 2, base, D + 1), 0, base / 2, D / 2), STONE));
    // Steps: proper stair (each step lower and further out).
    for (let s = 0; s < 4; s++) {
      const h = base * (4 - s) / 4;
      P.push(colored(L(new THREE.BoxGeometry(W * 0.7, h, 0.42), 0, h / 2, D + 0.5 + 0.21 + s * 0.42), STONE));
    }
    const nCol = 6;
    for (let i = 0; i < nCol; i++) {
      const lx = -W / 2 + 1.2 + i * (W - 2.4) / (nCol - 1);
      P.push(colored(L(new THREE.CylinderGeometry(0.46, 0.55, H - 1.6, 12), lx, base + 0.4 + (H - 1.6) / 2, D - 0.9), WHITE, (x, y) => 0.92 + 0.08 * ((y - base) / H)));
      P.push(colored(L(new THREE.BoxGeometry(1.3, 0.4, 1.3), lx, base + 0.2, D - 0.9), CREAM));
      P.push(colored(L(new THREE.BoxGeometry(1.4, 0.45, 1.4), lx, base + H - 1.2 + 0.22, D - 0.9), CREAM));
    }
    P.push(colored(L(new THREE.BoxGeometry(W + 0.6, 1.5, D + 0.4), 0, base + H - 0.75 + 0.45, D / 2), WHITE));
    // Pediment: a triangular prism.
    const tri = new THREE.Shape(); tri.moveTo(-W / 2 - 0.4, 0); tri.lineTo(W / 2 + 0.4, 0); tri.lineTo(0, 3.4); tri.closePath();
    const ped = new THREE.ExtrudeGeometry(tri, { depth: D + 0.6, bevelEnabled: false });
    P.push(colored(L(ped, 0, base + H + 0.45, -0.1), WHITE));
    // Tympanum inset (a slightly darker cream).
    const tri2 = new THREE.Shape(); tri2.moveTo(-W / 2 + 0.9, 0); tri2.lineTo(W / 2 - 0.9, 0); tri2.lineTo(0, 2.6); tri2.closePath();
    P.push(colored(L(new THREE.ShapeGeometry(tri2), 0, base + H + 0.75, D + 0.55), CREAM));
    const mesh = new THREE.Mesh(mergeGeometries(P.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; })), litMaterial({ vertexColors: true }));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    // Columns and the podium block the player; the steps are walkable up to the podium edge.
    for (let i = 0; i < nCol; i++) {
      const lx = -W / 2 + 1.2 + i * (W - 2.4) / (nCol - 1), lz = D - 0.9;
      const c = Math.cos(ang), s = Math.sin(ang);
      collider.addCircle(best.mx + lx * c + lz * s, best.mz - lx * s + lz * c, 0.6);
    }
    out.front = [best.mx + nx * (D + 8), best.mz + nz * (D + 8)];
  }
  if (f) {
    const [fx, fz] = f;
    out.fountain = [fx, fz];
    const P = [];
    // Basin: a round brick wall with a stone coping (inferred), water inside, a two-tier centrepiece.
    const wall = new THREE.LatheGeometry([new THREE.Vector2(5.4, 0), new THREE.Vector2(6.0, 0), new THREE.Vector2(6.0, 0.55), new THREE.Vector2(5.4, 0.55), new THREE.Vector2(5.4, 0)], 28);
    P.push(colored(at(wall, fx, 0, fz), BRICK));
    const cop = new THREE.LatheGeometry([new THREE.Vector2(5.3, 0.55), new THREE.Vector2(6.15, 0.55), new THREE.Vector2(6.15, 0.68), new THREE.Vector2(5.3, 0.68), new THREE.Vector2(5.3, 0.55)], 28);
    P.push(colored(at(cop, fx, 0, fz), STONE));
    P.push(colored(at(new THREE.CylinderGeometry(0.6, 0.85, 1.4, 12), fx, 0.7, fz), STONE));
    P.push(colored(at(new THREE.LatheGeometry([new THREE.Vector2(0.3, 0), new THREE.Vector2(2.2, 0.45), new THREE.Vector2(2.25, 0.6), new THREE.Vector2(0.3, 0.4)], 20), fx, 1.4, fz), STONE));
    P.push(colored(at(new THREE.CylinderGeometry(0.25, 0.35, 1.0, 10), fx, 2.3, fz), STONE));
    P.push(colored(at(new THREE.LatheGeometry([new THREE.Vector2(0.2, 0), new THREE.Vector2(1.1, 0.3), new THREE.Vector2(1.15, 0.4), new THREE.Vector2(0.2, 0.3)], 16), fx, 2.8, fz), STONE));
    const water = new THREE.CircleGeometry(5.4, 28).rotateX(-Math.PI / 2); water.translate(fx, 0.42, fz);
    P.push(colored(water, '#6aa9b4'));
    const mesh = new THREE.Mesh(mergeGeometries(P.map((g) => { if (g.attributes.uv) g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; })), litMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    // Spray: soft translucent jets, animated in update().
    const sprayMat = new THREE.MeshBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.45, depthWrite: false });
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.5, 2.6, 10, 1, true).translate(0, 1.3, 0), sprayMat);
    jet.position.set(fx, 3.1, fz); group.add(jet); out.sprays.push(jet);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.05, 4, 10, Math.PI * 0.8), sprayMat);
      arc.position.set(fx + Math.cos(a) * 2.9, 1.6, fz + Math.sin(a) * 2.9);
      arc.rotation.y = -a; arc.rotation.z = Math.PI * 0.1;
      group.add(arc); out.sprays.push(arc);
    }
    collider.addCircle(fx, fz, 6.25);
  }
  out.update = (t) => {
    out.sprays.forEach((s, i) => { s.scale.y = 0.9 + 0.12 * Math.sin(t * 9 + i * 1.7); });
  };
  return out;
}

// ------------------------------------------------------------------ Dowdy-Ficklen Stadium
function fieldTexture() {
  const cv = document.createElement('canvas'); cv.width = 1600; cv.height = 768;
  const g = cv.getContext('2d');
  // 125 m x 60 m of turf; the field is 109.7 m x 48.8 m centred.
  const s = 1600 / 125, ox = (125 - 109.7) / 2 * s, oy = (60 - 48.8) / 2 * s, FW = 109.7 * s, FH = 48.8 * s;
  g.fillStyle = '#4f9a3f'; g.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < 24; i++) { g.fillStyle = i % 2 ? '#56a345' : '#4a933b'; g.fillRect(ox + 9.14 * s + i * 4.57 * s, oy, 4.57 * s, FH); }
  // End zones (purple) with gold lettering.
  g.fillStyle = '#4b2378'; g.fillRect(ox, oy, 9.14 * s, FH); g.fillRect(ox + FW - 9.14 * s, oy, 9.14 * s, FH);
  g.fillStyle = PALETTE.gold; g.font = `bold ${Math.round(6 * s)}px "Arial Black", Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${Math.round(5.2 * s)}px "Arial Black", Impact, sans-serif`;
  g.strokeStyle = '#2a1442'; g.lineWidth = 0.35 * s;
  for (const [x, rot] of [[ox + 4.57 * s, -Math.PI / 2], [ox + FW - 4.57 * s, Math.PI / 2]]) {
    g.save(); g.translate(x, oy + FH / 2); g.rotate(rot); g.strokeText('EAST CAROLINA', 0, 0); g.fillText('EAST CAROLINA', 0, 0); g.restore();
  }
  g.strokeStyle = '#ffffff'; g.lineWidth = 0.15 * s;
  g.strokeRect(ox, oy, FW, FH);
  for (let yd = 0; yd <= 100; yd += 5) {
    const x = ox + 9.14 * s + yd * 0.9144 * s;
    g.lineWidth = (yd % 10 === 0 ? 0.2 : 0.12) * s;
    g.beginPath(); g.moveTo(x, oy); g.lineTo(x, oy + FH); g.stroke();
  }
  g.fillStyle = '#ffffff'; g.font = `bold ${Math.round(1.8 * s)}px Arial, sans-serif`;
  for (let yd = 10; yd <= 90; yd += 10) {
    const x = ox + 9.14 * s + yd * 0.9144 * s, n = yd <= 50 ? yd : 100 - yd;
    g.fillText(String(n), x, oy + 7 * s); g.save(); g.translate(x, oy + FH - 7 * s); g.rotate(Math.PI); g.fillText(String(n), 0, 0); g.restore();
  }
  // Midfield: a simple gold star-burst (not a logo).
  g.fillStyle = 'rgba(253,200,47,0.85)'; g.beginPath(); g.arc(ox + FW / 2, oy + FH / 2, 4.5 * s, 0, 6.283); g.fill();
  g.fillStyle = '#4b2378'; g.beginPath(); g.arc(ox + FW / 2, oy + FH / 2, 3.6 * s, 0, 6.283); g.fill();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ Grady-White Boats Athletic Campus
// Grandstands are built from their mapped outlines (OSM building=grandstand): seating rises away from the field
// it faces, the back and ends drop to the ground along the real edge, rows and seat colours come from a texture.
// That puts Dowdy-Ficklen (194 x 193 m horseshoe), Clark-LeClair and Johnson Stadium at their true size.
function ringDist(x, z, r) {
  if (pointInRing(x, z, r)) return 0;
  let best = 1e9;
  for (let i = 0, n = r.length / 2; i < n; i++) {
    const j = (i + 1) % n, ax = r[2 * i], az = r[2 * i + 1], dx = r[2 * j] - ax, dz = r[2 * j + 1] - az, L2 = dx * dx + dz * dz || 1e-6;
    let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

function seatTexture() {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256;
  const g = cv.getContext('2d');
  const sectors = ['#b9bdc2', '#4e2b7c', '#4e2b7c', '#b9bdc2', '#d9b33a', '#4e2b7c', '#b9bdc2', '#4e2b7c'];
  sectors.forEach((c, i) => {
    const y = i * 32;
    g.fillStyle = c; g.fillRect(0, y, 40, 32);              // seat
    g.fillStyle = '#5c5852'; g.fillRect(40, y, 9, 32);      // riser in shadow
    g.fillStyle = '#c9c4bb'; g.fillRect(49, y, 15, 32);     // concrete tread
    g.fillStyle = '#c9c4bb'; g.fillRect(0, y, 64, 2);        // aisle between sections
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

function buildStand(ring, pitch, base, wantSeats, topH = null) {
  const ROW = 0.9, FRONT = 1.8;
  let SLOPE = 0.45;
  const [pcx, pcz] = ringCentroid(pitch);
  const pts = []; for (let i = 0; i < ring.length; i += 2) pts.push(new THREE.Vector2(ring[i], ring[i + 1]));
  let tris; try { tris = THREE.ShapeUtils.triangulateShape(pts, []); } catch { return null; }
  const flat = [];
  const split = (A, B, Cc, dep) => {
    const ab = A.distanceTo(B), bc = B.distanceTo(Cc), ca = Cc.distanceTo(A), m = Math.max(ab, bc, ca);
    if (m > 2.2 && dep < 12) {
      if (m === ab) { const M = A.clone().add(B).multiplyScalar(0.5); split(A, M, Cc, dep + 1); split(M, B, Cc, dep + 1); }
      else if (m === bc) { const M = B.clone().add(Cc).multiplyScalar(0.5); split(A, B, M, dep + 1); split(A, M, Cc, dep + 1); }
      else { const M = Cc.clone().add(A).multiplyScalar(0.5); split(A, B, M, dep + 1); split(M, B, Cc, dep + 1); }
      return;
    }
    flat.push(A, B, Cc);
  };
  for (const t of tris) split(pts[t[0]], pts[t[1]], pts[t[2]], 0);
  let dmin = 1e9, dmax = 0; const dist = flat.map((v) => { const d = ringDist(v.x, v.y, pitch); dmin = Math.min(dmin, d); dmax = Math.max(dmax, d); return d; });
  // Fit the rake so the back of the stand reaches the LiDAR-measured height (relative to the field).
  if (topH && dmax - dmin > 3) SLOPE = THREE.MathUtils.clamp((topH - (base - H(...ringCentroid(ring))) - FRONT) / (dmax - dmin), 0.2, 0.7);
  const hAt = (d) => FRONT + Math.max(0, d - dmin) * SLOPE;
  const pos = [], uv = [];
  for (let i = 0; i < flat.length; i += 3) {
    const tri = [0, 1, 2].map((k) => flat[i + k]);
    const cr = (tri[1].x - tri[0].x) * (tri[2].y - tri[0].y) - (tri[1].y - tri[0].y) * (tri[2].x - tri[0].x);
    const order = cr < 0 ? [0, 1, 2] : [0, 2, 1];
    for (const k of order) {
      const v = tri[k], d = dist[i + k];
      pos.push(v.x, base + hAt(d), v.y);
      uv.push(d / ROW, Math.atan2(v.y - pcz, v.x - pcx) / (Math.PI * 2) * 3);
    }
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  sg.computeVertexNormals();
  // Walls: every mapped edge drops from the seating down into the ground, subdivided so the top follows the rake.
  const wp = [];
  for (let i = 0, n = ring.length / 2; i < n; i++) {
    const j = (i + 1) % n, ax = ring[2 * i], az = ring[2 * i + 1], bx = ring[2 * j], bz = ring[2 * j + 1];
    const L = Math.hypot(bx - ax, bz - az), S = Math.max(1, Math.ceil(L / 2));
    for (let k = 0; k < S; k++) {
      const x0 = ax + (bx - ax) * k / S, z0 = az + (bz - az) * k / S, x1 = ax + (bx - ax) * (k + 1) / S, z1 = az + (bz - az) * (k + 1) / S;
      const h0 = base + hAt(ringDist(x0, z0, pitch)), h1 = base + hAt(ringDist(x1, z1, pitch)), g0 = Math.min(H(x0, z0), base) - 0.5, g1 = Math.min(H(x1, z1), base) - 0.5;
      wp.push(x0, g0, z0, x1, g1, z1, x1, h1, z1, x0, g0, z0, x1, h1, z1, x0, h0, z0);
    }
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.computeVertexNormals();
  const g = new THREE.Group();
  const seats = new THREE.Mesh(sg, litMaterial({ map: seatTexture(), side: THREE.DoubleSide }));
  const walls = new THREE.Mesh(wg, litMaterial({ color: '#6f3a2e', gradient: ['#b9b2a6', '#7a3f31', base, base + 4], side: THREE.DoubleSide }));   // concrete base, brick above
  seats.castShadow = seats.receiveShadow = walls.castShadow = walls.receiveShadow = true;
  g.add(seats, walls);
  // Seat positions for game-day fans (about one per 2.5 m2 of seating).
  const fans = [];
  if (wantSeats) {
    let seed = 77; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < flat.length; i += 3) {
      const [A, B, Cc] = [flat[i], flat[i + 1], flat[i + 2]];
      const area = Math.abs((B.x - A.x) * (Cc.y - A.y) - (B.y - A.y) * (Cc.x - A.x)) / 2;
      let n = area / 2.5; while (n > 0) { if (R() < n) {
        let u = R(), v = R(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
        const x = A.x + (B.x - A.x) * u + (Cc.x - A.x) * v, z = A.y + (B.y - A.y) * u + (Cc.y - A.y) * v, d = ringDist(x, z, pitch);
        if (d - dmin > 0.6) fans.push([x, base + hAt(d), z, Math.atan2(pcx - x, pcz - z)]);
      } n -= 1; }
    }
  }
  return { group: g, fans };
}

export function buildStadium(world, collider) {
  const r = world.lm.stadium;
  if (!r) return null;
  const ob = obbOf(r).pts;
  const c0 = new THREE.Vector2(ob[0], ob[1]), c1 = new THREE.Vector2(ob[2], ob[3]), c2 = new THREE.Vector2(ob[4], ob[5]);
  const e0 = c1.clone().sub(c0), e1 = c2.clone().sub(c1);
  let lu = (e0.length() >= e1.length() ? e0 : e1).clone().normalize();
  let [cx, cz] = ringCentroid(r);
  const pitches = world.areas.filter((a) => a.k === 'pitch');
  const pitchRec = pitches.map((a) => ({ a, c: ringCentroid(a.ring) })).filter(({ c }) => Math.hypot(c[0] - cx, c[1] - cz) < 60)
    .sort((p, q) => Math.hypot(p.c[0] - cx, p.c[1] - cz) - Math.hypot(q.c[0] - cx, q.c[1] - cz))[0];
  if (pitchRec) {
    [cx, cz] = pitchRec.c;
    let sxx = 0, szz = 0, sxz = 0; const R0 = pitchRec.a.ring;
    for (let i = 0; i < R0.length; i += 2) { const x = R0[i] - cx, z = R0[i + 1] - cz; sxx += x * x; szz += z * z; sxz += x * z; }
    const t = 0.5 * Math.atan2(2 * sxz, sxx - szz);
    lu = new THREE.Vector2(Math.cos(t), Math.sin(t));
  }
  // lu points to the open end of the horseshoe (toward the Murphy Center).
  const murphy = world.buildings.find((b) => /Murphy Center/.test(b.name || ''));
  if (murphy) { const [mx, mz] = ringCentroid(murphy.ring); if ((mx - cx) * lu.x + (mz - cz) * lu.y < 0) lu.negate(); }
  const su = new THREE.Vector2(-lu.y, lu.x);
  const base = H(cx, cz);
  const group = new THREE.Group(); group.name = 'stadium';
  const ang = Math.atan2(lu.x, lu.y);
  // Field (Bagwell Field) and the turf around it, relative to the group's base height.
  const fgeo = new THREE.PlaneGeometry(60, 125).rotateX(-Math.PI / 2);
  const uvs = fgeo.attributes.uv; for (let i = 0; i < uvs.count; i++) { const u = uvs.getX(i), v = uvs.getY(i); uvs.setXY(i, v, 1 - u); }
  fgeo.rotateY(ang); fgeo.translate(cx, 0.08, cz);
  const field = new THREE.Mesh(fgeo, litMaterial({ map: fieldTexture() })); field.receiveShadow = true; group.add(field);
  const under = new THREE.Mesh(new THREE.PlaneGeometry(76, 150).rotateX(-Math.PI / 2).rotateY(ang).translate(cx - lu.x * 4, 0.05, cz - lu.y * 4), litMaterial({ color: '#4d963d' }));
  under.receiveShadow = true; group.add(under);

  // Every mapped grandstand in the map, facing its nearest field.
  const stands = new THREE.Group(); stands.name = 'stands';
  let dowdy = null, seats = [];
  (world.lm.stands || []).forEach((ring, si) => {
    const [sx, sz] = ringCentroid(ring);
    const pitch = pitches.map((a) => ({ a, d: ringDist(sx, sz, a.ring) })).sort((p, q) => p.d - q.d)[0];
    if (!pitch || pitch.d > 120) return;
    const isDowdy = pitchRec && pitch.a === pitchRec.a;
    const pb = isDowdy ? base : H(...ringCentroid(pitch.a.ring));
    const st = buildStand(ring, pitch.a.ring, pb, isDowdy, world.raw.lm.standsH?.[si]);
    if (!st) return;
    stands.add(st.group); collider.addRing(ring);
    if (isDowdy && (!dowdy || st.fans.length > seats.length)) { dowdy = ring; seats = st.fans; }
  });
  const foot = dowdy || r;
  // Around the bowl: points just outside the stands (for Pee Dee's walk, flags and the light towers).
  const [dcx, dcz] = ringCentroid(foot);
  const outside = (d) => { const out = []; for (let i = 0; i < foot.length; i += 2) { const x = foot[i], z = foot[i + 1], L = Math.hypot(x - dcx, z - dcz) || 1; out.push([x + (x - dcx) / L * d, z + (z - dcz) / L * d]); } return out; };
  const path = outside(10), flagPts = outside(4);
  // Light towers (lattice) at the four corners of the bowl, video board beyond the closed end, facing the field.
  const parts = [], em = [];
  const boxW = (x, z, y, sx, sy, sz, rot, hex) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(0, y + sy / 2, 0); g.rotateY(rot); g.translate(x, 0, z); return colored(g, hex); };
  const extreme = (fx, fz) => { let best = null; for (let i = 0; i < foot.length; i += 2) { const v = (foot[i] - cx) * fx + (foot[i + 1] - cz) * fz; if (!best || v > best.v) best = { v, x: foot[i], z: foot[i + 1] }; } return best; };
  const towers = [];
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const e = extreme(lu.x * a * 0.7 + su.x * b, lu.y * a * 0.7 + su.y * b), L = Math.hypot(e.x - cx, e.z - cz) || 1;
    towers.push([e.x + (e.x - cx) / L * 6, e.z + (e.z - cz) / L * 6]);
  }
  for (const [x, z] of towers) {
    const y0 = H(x, z) - base, top = 46;
    for (const [dx, dz] of [[-1.1, -1.1], [1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]) parts.push(boxW(x + dx, z + dz, y0, 0.3, top, 0.3, 0, '#9a9ca2'));
    for (let y = 2; y < top; y += 3.2) { parts.push(boxW(x, z, y0 + y, 2.4, 0.18, 0.18, 0, '#9a9ca2')); parts.push(boxW(x, z, y0 + y, 0.18, 0.18, 2.4, 0, '#9a9ca2')); }
    const face = Math.atan2(cx - x, cz - z);
    parts.push(boxW(x, z, y0 + top, 10, 0.4, 2.2, face, '#8a8c92'));
    em.push(boxW(x, z, y0 + top - 4, 9, 4, 1.2, face, '#fff2cf'));
    collider.addCircle(x, z, 1.6);
  }
  const closed = extreme(-lu.x, -lu.y), vx = closed.x - lu.x * 10, vz = closed.z - lu.y * 10, vy = H(vx, vz) - base;
  for (const off of [-9, 9]) { const x = vx + su.x * off, z = vz + su.y * off; parts.push(boxW(x, z, vy, 2.2, 28, 2.2, ang, '#3d3d45')); collider.addCircle(x, z, 1.5); }
  parts.push(boxW(vx, vz, vy + 27, 34, 15, 2.2, ang, '#24242b'));
  parts.push(boxW(vx, vz, vy + 42, 34, 2.4, 2.4, ang, PALETTE.purple));
  em.push(boxW(vx + lu.x * 1.2, vz + lu.y * 1.2, vy + 28.2, 31, 12.4, 0.3, ang, '#ffd88a'));
  const mesh = new THREE.Mesh(mergeGeometries(parts.map((g) => { g = g.index ? g.toNonIndexed() : g; if (g.attributes.uv) g.deleteAttribute('uv'); return g; })), litMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
  const emesh = new THREE.Mesh(mergeGeometries(em.map((g) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g; })), litMaterial({ vertexColors: true, emissiveNight: true }));
  group.add(emesh);
  const toW = (lx, lz) => [cx + lu.x * lz + su.x * lx, cz + lu.y * lz + su.y * lx];
  return { group, stands, pos: [cx, cz], north: toW(0, 95), foot, frame: { cx, cz, lu, su, HX: 33, HZ: 69, oN: 40 }, toW, seats, path, flagPts };
}

export function stadiumSkipIds() { return new Set(); }   // grandstands aren't buildings any more; nothing to skip
