// Hand-built landmarks: the Cupola, Wright Auditorium's portico and fountain, Dowdy-Ficklen Stadium.
// Modelled from the OSM footprints plus general knowledge of the buildings; no reference photos were viewed in
// this pass, so details marked "inferred" should be checked against real photos and corrected.
import * as THREE from 'three';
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

export function buildStadium(world, collider) {
  const r = world.lm.stadium;
  if (!r) return null;
  const ob = obbOf(r).pts;
  const c0 = new THREE.Vector2(ob[0], ob[1]), c1 = new THREE.Vector2(ob[2], ob[3]), c2 = new THREE.Vector2(ob[4], ob[5]);
  const e0 = c1.clone().sub(c0), e1 = c2.clone().sub(c1);
  let lu = (e0.length() >= e1.length() ? e0 : e1).clone().normalize();
  let [cx, cz] = ringCentroid(r);
  // Prefer the mapped field (Bagwell Field, leisure=pitch): its centre and long axis set the bowl. The stadium
  // outline is nearly square, so its own long axis is unreliable.
  const pitch = world.areas.filter((a) => a.k === 'pitch').map((a) => ({ a, c: ringCentroid(a.ring) }))
    .filter(({ c }) => Math.hypot(c[0] - cx, c[1] - cz) < 60).sort((p, q) => Math.hypot(p.c[0] - cx, p.c[1] - cz) - Math.hypot(q.c[0] - cx, q.c[1] - cz))[0];
  if (pitch) {
    [cx, cz] = pitch.c;
    let sxx = 0, szz = 0, sxz = 0; const R0 = pitch.a.ring;
    for (let i = 0; i < R0.length; i += 2) { const x = R0[i] - cx, z = R0[i + 1] - cz; sxx += x * x; szz += z * z; sxz += x * z; }
    const t = 0.5 * Math.atan2(2 * sxz, sxx - szz);
    lu = new THREE.Vector2(Math.cos(t), Math.sin(t));
  }
  // lu points to the open end of the horseshoe: the Murphy Center end zone (photos), else north.
  const murphy = world.buildings.find((b) => /Murphy Center/.test(b.name || ''));
  if (murphy) { const [mx, mz] = ringCentroid(murphy.ring); if ((mx - cx) * lu.x + (mz - cz) * lu.y < 0) lu.negate(); }
  else if (lu.y > 0) lu.negate();
  let su = new THREE.Vector2(-lu.y, lu.x);
  // The big upper deck (the -su side) is on the south sideline.
  if (su.y < 0) { su.negate(); }
  const W = (a, b) => [cx + lu.x * a + su.x * b, cz + lu.y * a + su.y * b]; // a along field (north +), b across
  const group = new THREE.Group(); group.name = 'stadium';
  const ang = Math.atan2(lu.x, lu.y);                // rotation taking local +z to lu

  // Field.
  const fgeo = new THREE.PlaneGeometry(60, 125).rotateX(-Math.PI / 2);
  const uvs = fgeo.attributes.uv; for (let i = 0; i < uvs.count; i++) { const u = uvs.getX(i), v = uvs.getY(i); uvs.setXY(i, v, 1 - u); }
  fgeo.rotateY(ang); fgeo.translate(cx, 0.04, cz);
  const field = new THREE.Mesh(fgeo, litMaterial({ map: fieldTexture() }));
  field.receiveShadow = true; group.add(field);
  // Turf under the whole bowl floor (sidelines and the curved south end).
  const under = new THREE.Mesh(new THREE.PlaneGeometry(68, 150).rotateX(-Math.PI / 2).rotateY(ang).translate(cx - lu.x * 4, 0.025, cz - lu.y * 4), litMaterial({ color: '#4d963d' }));
  under.receiveShadow = true; group.add(under);

  // Bowl: stepped rows around a rounded rectangle, open at the north end (inferred).
  const HX = 33, HZ = 69, CR = 22, ROWS = 22, DEP = 1.8, RISE = 0.72, FRONT = 2.2;
  const loop = [];
  const step = 3;
  // Walk the rounded rectangle clockwise from the north end of the east side.
  const segs = [];
  const arc = (ax, az, a0, a1) => { const n = Math.ceil(Math.abs(a1 - a0) * CR / step); for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; segs.push([ax + Math.cos(a) * CR, az + Math.sin(a) * CR, Math.cos(a), Math.sin(a)]); } };
  const line = (x0, z0, x1, z1, nx, nz) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / step); for (let i = 0; i <= n; i++) segs.push([x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, nx, nz]); };
  // local frame: lx across (east +), lz along (north +)
  line(HX, HZ - CR - 6, HX, -HZ + CR, 1, 0);                        // east side, north to south
  arc(HX - CR, -HZ + CR, 0, -Math.PI / 2);                          // SE corner
  line(HX - CR, -HZ, -HX + CR, -HZ, 0, -1);                         // south end
  arc(-HX + CR, -HZ + CR, -Math.PI / 2, -Math.PI);                  // SW corner
  line(-HX, -HZ + CR, -HX, HZ - CR - 6, -1, 0);                     // west side, south to north
  for (const s of segs) if (!loop.length || Math.hypot(s[0] - loop[loop.length - 1][0], s[1] - loop[loop.length - 1][1]) > 0.3) loop.push(s);
  const toW = (lx, lz) => W(lz, lx);
  const pos = [], col = [];
  const seat = new THREE.Color('#5a3a8a'), seatGold = new THREE.Color('#d9b33a'), alum = new THREE.Color('#b9bdc2'), conc = new THREE.Color('#c9c4bb'), conc2 = new THREE.Color('#a7a199'), brick = new THREE.Color('#8e4535');
  const quad = (a, b, c, d, cc) => { for (const p of [a, b, c, a, c, d]) { pos.push(...p); col.push(cc.r, cc.g, cc.b); } };
  const P3 = (lx, lz, y) => { const [x, z] = toW(lx, lz); return [x, y, z]; };
  for (let k = 0; k < loop.length - 1; k++) {
    const [ax, az, anx, anz] = loop[k], [bx, bz, bnx, bnz] = loop[k + 1];
    for (let i = 0; i < ROWS; i++) {
      const o0 = i * DEP, o1 = (i + 1) * DEP, h0 = FRONT + i * RISE, h1 = FRONT + (i + 1) * RISE;
      // Aluminium benches, with purple and gold seat blocks in some sections (2008 photo); aisles every ~13 m.
      const blk = Math.floor(k / 4.5), aisle = k % 5 === 0;
      const sec = aisle ? conc : (blk % 7 === 2 && i < 12) ? seatGold : (blk % 7 === 3 && i < 12) ? seat : alum;
      quad(P3(ax + anx * o0, az + anz * o0, h0), P3(bx + bnx * o0, bz + bnz * o0, h0), P3(bx + bnx * o1, bz + bnz * o1, h0), P3(ax + anx * o1, az + anz * o1, h0), i % 2 ? sec : conc);
      quad(P3(ax + anx * o1, az + anz * o1, h0), P3(bx + bnx * o1, bz + bnz * o1, h0), P3(bx + bnx * o1, bz + bnz * o1, h1), P3(ax + anx * o1, az + anz * o1, h1), conc2);
    }
    const oN = ROWS * DEP, hN = FRONT + ROWS * RISE;
    quad(P3(ax, az, 0), P3(bx, bz, 0), P3(bx, bz, FRONT), P3(ax, az, FRONT), brick);   // brick field wall
    quad(P3(ax, az, FRONT), P3(bx, bz, FRONT), P3(bx, bz, FRONT + 0.9), P3(ax, az, FRONT + 0.9), new THREE.Color('#efeee9'));   // white rail
    quad(P3(ax + anx * oN, az + anz * oN, hN), P3(bx + bnx * oN, bz + bnz * oN, hN), P3(bx + bnx * oN, bz + bnz * oN, 0), P3(ax + anx * oN, az + anz * oN, 0), brick);  // back wall
    quad(P3(ax + anx * oN, az + anz * oN, hN), P3(bx + bnx * oN, bz + bnz * oN, hN), P3(bx + bnx * (oN + 0.6), bz + bnz * (oN + 0.6), hN), P3(ax + anx * (oN + 0.6), az + anz * (oN + 0.6), hN), conc);
  }
  // End caps at the open north ends: the stepped profile as a flat wall.
  for (const end of [loop[0], loop[loop.length - 1]]) {
    const [ex, ez, enx, enz] = end;
    for (let i = 0; i < ROWS; i++) {
      const o0 = i * DEP, o1 = (i + 1) * DEP, h = FRONT + (i + 1) * RISE;
      quad(P3(ex + enx * o0, ez + enz * o0, 0), P3(ex + enx * o1, ez + enz * o1, 0), P3(ex + enx * o1, ez + enz * o1, h), P3(ex + enx * o0, ez + enz * o0, h), brick);
    }
  }
  const bowl = new THREE.BufferGeometry();
  bowl.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bowl.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  bowl.computeVertexNormals();
  const parts = [bowl];
  // West-side press box and upper deck block (inferred massing).
  const hN = FRONT + ROWS * RISE, oN = ROWS * DEP;
  const box = (lx, lz, y, sx, sy, sz, hex) => {
    const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(lx, y + sy / 2, lz);
    // local (lx across, lz along) -> world: x' = cx + lu.x*lz + su.x*lx, z' = cz + lu.y*lz + su.y*lx
    const m = new THREE.Matrix4().set(su.x, 0, lu.x, cx, 0, 1, 0, 0, su.y, 0, lu.y, cz, 0, 0, 0, 1);
    g.applyMatrix4(m);
    return colored(g, hex);
  };
  // West sideline: the big upper deck (2011 exterior photo): a second tier over the back of the lower bowl,
  // a suite level with a glass band, a slanted roof canopy with a gold pipe along its edge, a concrete frame
  // and brick stair towers outside.
  const UROWS = 16, UDEP = 1.45, URISE = 0.82, ub = oN - 4, uh = hN + 7.5;
  const upos = [], ucol = [];
  const uquad = (a, b, c, d, cc) => { for (const p of [a, b, c, a, c, d]) { upos.push(...p); ucol.push(cc.r, cc.g, cc.b); } };
  const west = loop.filter(([, , nx]) => nx < -0.95);
  const zs = west.map((q) => q[1]), z0 = Math.min(...zs), z1 = Math.max(...zs);
  for (let i = 0; i < UROWS; i++) {
    const x0 = -HX - ub - i * UDEP, x1 = x0 - UDEP, y0 = uh + i * URISE, y1 = y0 + URISE;
    const sec = i < 4 ? seat : alum;
    uquad(P3(x0, z0, y0), P3(x0, z1, y0), P3(x1, z1, y0), P3(x1, z0, y0), i % 2 ? sec : conc);
    uquad(P3(x1, z0, y0), P3(x1, z1, y0), P3(x1, z1, y1), P3(x1, z0, y1), conc2);
  }
  const uxBack = -HX - ub - UROWS * UDEP, uTop = uh + UROWS * URISE;
  uquad(P3(-HX - ub, z0, uh - 2.2), P3(-HX - ub, z1, uh - 2.2), P3(-HX - ub, z1, uh), P3(-HX - ub, z0, uh), new THREE.Color('#efeee9'));   // fascia
  uquad(P3(-HX - ub, z0, uh - 2.2), P3(-HX - ub, z1, uh - 2.2), P3(-HX - ub - 3, z1, uh - 2.2), P3(-HX - ub - 3, z0, uh - 2.2), conc2);    // soffit
  for (const zz of [z0, z1]) for (let i = 0; i < UROWS; i++) {   // end walls of the upper tier
    const x0 = -HX - ub - i * UDEP, x1 = x0 - UDEP;
    uquad(P3(x0, zz, uh - 2.2), P3(x1, zz, uh - 2.2), P3(x1, zz, uh + (i + 1) * URISE), P3(x0, zz, uh + (i + 1) * URISE), conc);
  }
  const deck = new THREE.BufferGeometry();
  deck.setAttribute('position', new THREE.Float32BufferAttribute(upos, 3));
  deck.setAttribute('color', new THREE.Float32BufferAttribute(ucol, 3));
  deck.computeVertexNormals();
  parts.push(deck);
  const zc = (z0 + z1) / 2, zl = z1 - z0;
  parts.push(box(uxBack - 3, zc, uTop - 1, 6, 4.2, zl, '#d8d4cc'));            // suite level
  parts.push(box(uxBack - 0.2, zc, uTop, 0.6, 3.2, zl - 2, '#33404e'));       // suite glass
  // Roof canopy, sloping down toward the field over the upper rows.
  const roof = new THREE.BoxGeometry(UROWS * UDEP + 12, 0.7, zl + 4);
  roof.rotateZ(-0.16); roof.translate(-HX - ub - UROWS * UDEP / 2 - 3, uTop + 7.5, zc);
  roof.applyMatrix4(new THREE.Matrix4().set(su.x, 0, lu.x, cx, 0, 1, 0, 0, su.y, 0, lu.y, cz, 0, 0, 0, 1));
  parts.push(colored(roof, '#d9d6cf'));
  const pipe = new THREE.CylinderGeometry(0.35, 0.35, zl + 2, 10); pipe.rotateX(Math.PI / 2);
  pipe.translate(-HX - ub + 2.6, uTop + 6.6, zc);
  pipe.applyMatrix4(new THREE.Matrix4().set(su.x, 0, lu.x, cx, 0, 1, 0, 0, su.y, 0, lu.y, cz, 0, 0, 0, 1));
  parts.push(colored(pipe, PALETTE.gold));
  // Concrete frame and brick stair towers on the outside.
  const frameX = uxBack - 6.5;
  for (let zz = z0 + 4; zz <= z1 - 3; zz += 12) parts.push(box(frameX, zz, 0, 1.4, uTop + 8.5, 1.4, '#bdb8af'));
  for (const zz of [z0 + 14, zc, z1 - 14]) {
    parts.push(box(frameX - 4, zz, 0, 8, uTop - 2, 8, '#7e3f31'));
    for (let y = 4; y < uTop - 3; y += 4.5) parts.push(box(frameX - 4, zz, y, 8.08, 0.35, 8.08, '#d9cdb5'));   // cream bands
  }
  // East sideline: the older press box on top of the stands (2008 photo): white, two glass bands, a roof deck.
  const pex = HX + oN - 5;
  parts.push(box(pex, 0, hN, 10, 1.8, 46, '#f1efe9'));
  parts.push(box(pex - 0.2, 0, hN + 1.8, 9.4, 2.4, 45, '#3b4a58'));
  parts.push(box(pex, 0, hN + 4.2, 10, 1.2, 46, '#f1efe9'));
  parts.push(box(pex - 0.2, 0, hN + 5.4, 9.4, 2.0, 44, '#3b4a58'));
  parts.push(box(pex, 0, hN + 7.4, 10.4, 0.6, 46.5, '#f1efe9'));
  parts.push(box(pex + 1.5, 0, hN + 8.0, 6, 2.4, 20, '#e6e3dc'));
  for (let i = -2; i <= 2; i++) parts.push(box(pex + 2, i * 10, 0, 1.6, hN, 1.6, '#a7a199'));
  // Video board at the closed (south) end, raised on two legs behind the stands (2009/2011 photos).
  const vz = -HZ - oN - 6;
  for (const lx of [-9, 9]) parts.push(box(lx, vz, 0, 2.2, 26, 2.2, '#3d3d45'));
  parts.push(box(0, vz, 25, 34, 15, 2.2, '#24242b'));
  parts.push(box(0, vz, 40, 34, 2.4, 2.4, PALETTE.purple));
  // Lattice light towers at the corners.
  const towers = [[HX + oN + 5, -HZ + 12], [-HX - oN - 5, -HZ + 12], [HX + oN + 5, HZ - 16], [-HX - oN - 14, HZ - 16]];
  for (const [lx, lz] of towers) {
    for (const [dx, dz] of [[-1.1, -1.1], [1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]) parts.push(box(lx + dx, lz + dz, 0, 0.3, 44, 0.3, '#9a9ca2'));
    for (let y = 2; y < 44; y += 3.2) { parts.push(box(lx, lz - 1.1, y, 2.4, 0.18, 0.18, '#9a9ca2')); parts.push(box(lx, lz + 1.1, y, 2.4, 0.18, 0.18, '#9a9ca2')); parts.push(box(lx - 1.1, lz, y, 0.18, 0.18, 2.4, '#9a9ca2')); parts.push(box(lx + 1.1, lz, y, 0.18, 0.18, 2.4, '#9a9ca2')); }
    parts.push(box(lx, lz, 44, 10, 0.4, 2.2, '#8a8c92'));
  }
  const geo = mergeGeometries(parts.map((g) => { g = g.index ? g.toNonIndexed() : g; if (g.attributes.uv) g.deleteAttribute('uv'); if (!g.attributes.normal) g.computeVertexNormals(); return g; }));
  const mesh = new THREE.Mesh(geo, litMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
  // Emissive parts: light banks and the scoreboard screen glow at night.
  const em = [];
  for (const [lx, lz] of towers) em.push(box(lx, lz, 42, 9, 4, 1.2, '#fff2cf'));
  em.push(box(0, vz + 1.2, 26.2, 31, 12.4, 0.3, '#ffd88a'));
  const emesh = new THREE.Mesh(mergeGeometries(em.map((g) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g; })), litMaterial({ vertexColors: true, emissiveNight: true }));
  group.add(emesh);

  // Colliders: front wall and back wall of the bowl, end caps, tower and scoreboard legs.
  const front = [], back = [];
  for (const [x, z, nx, nz] of loop) { front.push(...toW(x, z)); back.push(...toW(x + nx * oN, z + nz * oN)); }
  collider.addRing(front, false); collider.addRing(back, false);
  for (const end of [loop[0], loop[loop.length - 1]]) { const [ex, ez, enx, enz] = end; collider.addRing([...toW(ex, ez), ...toW(ex + enx * oN, ez + enz * oN)], false); }
  for (const [lx, lz] of towers) { const [x, z] = toW(lx, lz); collider.addCircle(x, z, 0.9); }
  for (const lx of [-9, 9]) { const [x, z] = toW(lx, vz); collider.addCircle(x, z, 1.5); }
  for (let zz = z0 + 4; zz <= z1 - 3; zz += 12) { const [x, z] = toW(frameX, zz); collider.addCircle(x, z, 1.0); }
  for (const zz of [z0 + 14, zc, z1 - 14]) { const [x, z] = toW(frameX - 4, zz); collider.addCircle(x, z, 5.5); }

  // Footprint of the bowl (for skipping OSM buildings that overlap it).
  const foot = [];
  for (const [x, z, nx, nz] of loop) foot.push(...toW(x + nx * (oN + 2), z + nz * (oN + 2)));
  return { group, pos: [cx, cz], north: toW(0, HZ + 30), foot, frame: { cx, cz, lu, su, HX, HZ, oN }, toW, loop, rows: { ROWS, DEP, RISE, FRONT } };
}

export function stadiumSkipIds(world, stadium) {
  const ids = new Set();
  if (!stadium) return ids;
  for (const b of world.buildings) {
    const [x, z] = ringCentroid(b.ring);
    if (pointInRing(x, z, stadium.foot) && !/Murphy|Ward Sports/.test(b.name || '')) ids.add(b.id);
  }
  return ids;
}
