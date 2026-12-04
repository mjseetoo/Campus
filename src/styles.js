// Per-building styles for the named campus buildings, researched from photos where available (Wikimedia
// Commons: Student Center, Joyner Library and clock tower, Jarvis Hall, Howell Science, College Hill dorms,
// campus streets). Buildings without a photo get the style of their era; see DESIGN.md for what was seen.
import * as THREE from 'three';
import { H } from './terrain.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { litMaterial, U } from './env.js';
import { colored, PALETTE, ringCentroid, obbOf } from './world.js';
import { nearestRoad, clean } from './tailgate.js';

// Facade kinds understood by the facade shader.
export const KIND = { historic: 6, striped: 7, mid: 8, curtain: 9, panel: 10, hill: 11, tower: 12, white: 16, yellow: 8, gallery: 18, blank: 19, highrise: 20, slab: 21, joyneast: 17, piers: 22, midtan: 8 };

const C = {
  historic: { wall: '#b04e36', trim: '#efe3c8', roof: '#b35a3c', roofType: 'tile' },
  striped: { wall: '#8e3b2d', trim: '#eadcbf', roof: '#7d756e' },
  mid: { wall: '#9f4a37', trim: '#d8d1c1', roof: '#8c837c' },
  curtain: { wall: '#a24a35', trim: '#e9e4da', roof: '#8c8680' },
  panel: { wall: '#cdb894', trim: '#f4f0e8', roof: '#8c8680' },
  hill: { wall: '#b05a40', trim: '#efe6d6', roof: '#6f747a', roofType: 'metal' },
  tower: { wall: '#d6ccb6', trim: '#eee8db', roof: '#8c8680' },
  white: { wall: '#ecebe6', trim: '#f7f6f2', roof: '#c9c7c2' },          // Murphy Center (2011 photo)
  yellow: { wall: '#cbb07a', trim: '#e2dccf', roof: '#8c837c' },          // Speight: yellow brick (ECU building history)
  gallery: { wall: '#a24f3a', trim: '#cfc8ba', roof: '#8c837c' },         // Brewster: exits onto exterior walkways on every floor
  blank: { wall: '#9c4b38', trim: '#d8d1c1', roof: '#8c837c' },           // 1970s arts buildings: big brick walls, few windows
  // West End, from ECU Housing photos: renovated high-rises (red brick, cream-brick top floors, white cornice,
  // glass ground floor), Fletcher's tan-brick slab with white floor bands, West End Dining's striped piers.
  highrise: { wall: '#9a4433', trim: '#e6dcc5', roof: '#8c8680' },
  slab: { wall: '#b98a5f', trim: '#ece8de', roof: '#9a958d' },
  piers: { wall: '#a24a35', trim: '#e3d6bb', roof: '#a9533a', roofType: 'tile' },
  midtan: { wall: '#bf9c76', trim: '#e6e0d3', roof: '#8c837c' },
  joyneast: { wall: '#9a4332', trim: '#eadfc6', roof: '#8c8680' },   // Joyner East (user photo): wide cream floor bands, big framed windows          // Rivers (1960s rendering): light brick, stone bands
};

// [name pattern, style, overrides]
const TABLE = [
  [/^Campus Towers$/, 'tower', { h: 24, anyCls: true }],
  [/^Student Center$/, 'panel', { h: 15, special: 'studentCenter' }],
  [/Joyner Library/, 'striped', { h: 21, special: 'joyner' }],
  [/Joyner East/, 'joyneast', { h: 9.5, special: 'joynerEast' }],   // two-story (ECU building history), round corner tower (user photo)
  [/Murphy Center|Ward Sports Medicine/, 'white', {}],
  [/^Speight/, 'yellow', { h: 12 }],                    // three stories
  [/^Brewster/, 'gallery', { h: 15 }],                  // four stories
  [/Jenkins Fine Arts/, 'blank', { h: 15 }],
  [/Messick/, 'blank', { h: 11 }],
  [/^Rivers/, 'midtan', { h: 12 }],
  [/Fletcher Music|Croatan/, 'blank', { h: 12 }],
  [/Christianbury/, 'blank', { h: 11 }],
  [/^Howell/, 'mid', { h: 16 }],
  [/^Flanagan/, 'mid', { h: 15 }],
  [/^Bate/, 'mid', { h: 12 }],
  [/Todd Dining Hall/, 'curtain', { h: 11, special: 'dining' }],
  [/West End Dining Hall/, 'piers', { h: 8, special: 'westEnd' }],
  [/^(Clement|Greene|White) Residence/, 'highrise', { h: 33 }],   // ten stories
  [/^Fletcher Residence/, 'slab', { h: 23 }],                      // seven stories
  [/Garrett Residence/, 'mid', { h: 11 }],                         // three stories
  [/^(Jarvis|Fleming|Cotten|Ragsdale|Graham|Spilman|Whichard|Wright Annex|Mamie Jenkins|Old Cafeteria|Erwin|Austin|Redditt|Bloxton)/, 'historic', {}],
  [/^(Whichard Annex|Rawl Annex)/, 'historic', { h: 9 }],
  [/Life Sciences|Science and Technology|Eakin|Ballard/, 'curtain', {}],
  [/College Hill Suites|Legacy Residence|Tyler Residence/, 'hill', {}],
  [/Howell|^Rawl Building|^Bate|Flanagan|Christianbury|Minges|Jenkins Fine Arts|Messick|Rivers|Fletcher Music|Mendenhall|Croatan|Student Health|Building 43|Murphy|Ward Sports|Garrett|Fletcher Residence|White Residence|Umstead|Slay|Jones Residence|Scott Residence|Parking|Police|Career/, 'mid', {}],
];

export function styleFor(b) {
  if (!b.name) return null;
  for (const [re, s, o] of TABLE) if (re.test(b.name) && (o.anyCls || b.cls === 0 || b.cls === 3)) return { style: s, kind: KIND[s], ...C[s], ...o };
  return null;
}

// Map of building id -> style, applied before the buildings are batched.
export function campusStyles(world) {
  const m = new Map();
  for (const b of world.buildings) { const s = styleFor(b); if (s) { m.set(b.id, s); if (s.h && !b.lidar) b.h = s.h; } }   // LiDAR heights win
  return m;
}

// The wall of a footprint that faces its nearest street or path (for entrances, signs and canopies).
export function frontEdge(world, b, test = () => true, target = null) {
  const [cx, cz] = ringCentroid(b.ring);
  const rd = target ? { px: target[0], pz: target[1] } : nearestRoad(world, cx, cz, test);
  const r = b.ring, n = r.length / 2;
  let best = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = r[2 * i], az = r[2 * i + 1], bx = r[2 * j], bz = r[2 * j + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 6) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
    const facing = rd ? (rd.px - mx) * nx + (rd.pz - mz) * nz : 1;
    const d = rd ? Math.hypot(mx - rd.px, mz - rd.pz) - L * 0.15 + (target && facing < 0 ? 1e4 : 0) : -L;
    if (!best || d < best.d) best = { d, ax, az, bx, bz, mx, mz, nx, nz, L, tx: -nz, tz: nx };
  }
  return best;
}

// ------------------------------------------------------------------ name signs (monument signs out front)
function signAtlas(names) {
  const cols = 4, rows = Math.ceil(names.length / cols), cw = 512, ch = 112;
  const cv = document.createElement('canvas'); cv.width = cols * cw; cv.height = THREE.MathUtils.ceilPowerOfTwo(rows * ch);
  const g = cv.getContext('2d');
  names.forEach((n, i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    g.fillStyle = '#f2ead8'; g.fillRect(x, y, cw, ch);
    g.fillStyle = PALETTE.purple; g.fillRect(x, y + ch - 14, cw, 14);
    g.fillStyle = '#2a1d3a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 46; g.font = `600 ${size}px Georgia, "Times New Roman", serif`;
    while (g.measureText(n).width > cw - 40 && size > 18) { size -= 2; g.font = `600 ${size}px Georgia, "Times New Roman", serif`; }
    g.fillText(n, x + cw / 2, y + ch / 2 - 6);
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { tex: t, cols, rows, cw, ch, W: cv.width, H: cv.height };
}

export function buildSigns(world, styles, collider) {
  const named = world.buildings.filter((b) => b.name && (styles.has(b.id) || b.cls === 0 || b.cls === 3) && !/Parking|Building 43/.test(b.name));
  const names = [...new Set(named.map((b) => b.name.replace('Christianbury', 'Christenbury').replace('Colliseum', 'Coliseum')))];
  const at = signAtlas(names);
  const base = [], face = [], uvs = [];
  for (const b of named) {
    const e = frontEdge(world, b); if (!e) continue;
    const nm = b.name.replace('Christianbury', 'Christenbury').replace('Colliseum', 'Coliseum');
    const i = names.indexOf(nm);
    const x = e.mx + e.nx * 5.5, z = e.mz + e.nz * 5.5, ry = Math.atan2(e.nx, e.nz);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, H(x, z), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
    base.push(clean(colored(new THREE.BoxGeometry(2.9, 1.05, 0.4).translate(0, 0.52, 0), '#a24a35')).applyMatrix4(m));
    base.push(clean(colored(new THREE.BoxGeometry(3.05, 0.1, 0.5).translate(0, 1.1, 0), '#e9e1cf')).applyMatrix4(m));
    const u0 = (i % at.cols) * at.cw / at.W, u1 = u0 + at.cw / at.W, v1 = 1 - Math.floor(i / at.cols) * at.ch / at.H, v0 = v1 - at.ch / at.H;
    for (const s of [1, -1]) {
      const pl = new THREE.PlaneGeometry(2.6, 0.57); pl.translate(0, 0.55, 0.205); if (s < 0) pl.rotateY(Math.PI);
      const uv = pl.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) ? u1 : u0, uv.getY(k) ? v1 : v0);
      face.push(pl.applyMatrix4(m));
    }
    collider.addCircle(x, z, 1.3);
  }
  const group = new THREE.Group(); group.name = 'signs';
  if (base.length) { const mb = new THREE.Mesh(mergeGeometries(base), litMaterial({ vertexColors: true })); mb.castShadow = mb.receiveShadow = true; group.add(mb); }
  if (face.length) { const mf = new THREE.Mesh(mergeGeometries(face.map((g) => { g.deleteAttribute('normal'); g.computeVertexNormals(); return g; })), litMaterial({ map: at.tex })); group.add(mf); }
  return group;
}

// ------------------------------------------------------------------ signature pieces
function textTexture(text, w = 1024, h = 160, fg = '#f4f0e8', bg = null, font = '700 104px "Arial Black", Arial, sans-serif') {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  let s = 104; while (g.measureText(text).width > w - 30 && s > 30) { s -= 4; g.font = font.replace(/\d+px/, `${s}px`); }
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function lettering(text, e, y, width, height, opts = {}) {
  const tex = textTexture(text, 1024, Math.round(1024 * height / width), opts.fg, opts.bg);
  const mat = litMaterial({ map: tex, side: THREE.DoubleSide, emissiveNight: !!opts.glow });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  m.position.set(e.mx + e.nx * (opts.out ?? 0.15), y, e.mz + e.nz * (opts.out ?? 0.15));
  m.rotation.y = Math.atan2(e.nx, e.nz);
  return m;
}

// Main Campus Student Center: a long white canopy roof with a wood soffit on brick piers and angled white
// struts over the glass hall, and the big cream ECU letters out front (from the Commons photo).
const SONIC_PLAZA = [-138, 95];          // round brick plaza at the library clock tower (OSM way 253127029)
const CLOCK_TOWER = [-119.5, 83.5];      // OSM way 253127039

function studentCenter(world, b, s, collider) {
  const g = new THREE.Group();
  const e = frontEdge(world, b, undefined, SONIC_PLAZA); if (!e) return g;
  const len = Math.min(e.L * 0.75, 70), dep = 16, H = s.h + 2.2;
  const P = [], W = [];
  const at = (geo, along, out, y) => { geo.rotateY(Math.atan2(e.nx, e.nz)); geo.translate(e.mx + e.tx * along + e.nx * out, y, e.mz + e.tz * along + e.nz * out); return geo; };
  P.push(colored(at(new THREE.BoxGeometry(len, 0.7, dep), 0, dep / 2 - 6, H + 0.35), '#f6f4ef'));
  P.push(colored(at(new THREE.BoxGeometry(len - 0.6, 0.12, dep - 0.6), 0, dep / 2 - 6, H - 0.05), '#9b5a33'));   // wood soffit
  const piers = Math.max(3, Math.round(len / 13));
  for (let i = 0; i < piers; i++) {
    const along = -len / 2 + 4 + i * (len - 8) / (piers - 1);
    P.push(colored(at(new THREE.BoxGeometry(1.4, 7.5, 1.4), along, 6, 3.75), '#a1412e'));
    // White struts fanning up from the pier tops to the canopy.
    for (const [dx, dz] of [[-2.2, -2.5], [2.2, -2.5], [0, 3.5]]) {
      const a = new THREE.Vector3(0, 7.5, 0), bb = new THREE.Vector3(dx, H - 0.1, dz);
      const L = a.distanceTo(bb), c = new THREE.CylinderGeometry(0.09, 0.09, L, 6);
      c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), bb.clone().sub(a).normalize()));
      const mid = a.clone().add(bb).multiplyScalar(0.5);
      c.translate(mid.x, mid.y, mid.z);
      P.push(colored(at(c, along, 6, 0), '#f1efe9'));
    }
    collider.addCircle(...(() => { const x = e.mx + e.tx * along + e.nx * 6, z = e.mz + e.tz * along + e.nz * 6; return [x, z]; })(), 1.0);
  }
  const mesh = new THREE.Mesh(mergeGeometries(P.map((q) => { q = q.index ? q.toNonIndexed() : q; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), litMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
  // Big ECU letters on the lawn in front.
  const L = [];
  const cream = '#e6dcc4', y0 = 0.3, out = 18, h = 3.0;
  const box = (w, hh, d, along, yy) => L.push(colored(at(new THREE.BoxGeometry(w, hh, d), along, out, yy), cream));
  box(0.5, h, 0.6, 5.2, y0 + h / 2); for (const yy of [y0 + 0.25, y0 + h / 2, y0 + h - 0.25]) box(1.7, 0.5, 0.6, 4.6, yy);
  const cArc = new THREE.TorusGeometry(1.25, 0.27, 6, 14, Math.PI * 1.45); cArc.rotateZ(Math.PI * 0.27); cArc.scale(1, 1.2, 1); cArc.rotateY(0);
  L.push(colored(at(cArc, 0, out, y0 + h / 2), cream));
  const uArc = new THREE.TorusGeometry(0.95, 0.27, 6, 12, Math.PI); uArc.rotateZ(Math.PI);
  L.push(colored(at(uArc, -4.4, out, y0 + 1.25), cream));
  box(0.54, h - 1.25, 0.6, -3.45, y0 + 1.25 + (h - 1.25) / 2); box(0.54, h - 1.25, 0.6, -5.35, y0 + 1.25 + (h - 1.25) / 2);
  box(12.5, 0.3, 1.2, 0, 0.15);
  const lm = new THREE.Mesh(mergeGeometries(L.map((q) => { q = q.index ? q.toNonIndexed() : q; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), litMaterial({ vertexColors: true }));
  lm.castShadow = lm.receiveShadow = true; g.add(lm);
  for (const along of [4.6, 0, -4.4]) collider.addCircle(e.mx + e.tx * along + e.nx * out, e.mz + e.tz * along + e.nz * out, 1.5);
  g.add(lettering('STUDENT CENTER', e, s.h - 2.5, Math.min(18, e.L * 0.4), 1.4, { out: 0.2, fg: '#3a2552', bg: '#cdb894' }));
  return g;
}

// Joyner Library clock tower (red brick with cream bands, a glass slot, round clock faces and a glass
// pyramid lantern) and its round brick plaza with the fountain jets, from the Commons photos.
function joyner(world, b, s, collider) {
  const g = new THREE.Group();
  const e = frontEdge(world, b, undefined, SONIC_PLAZA); if (!e) return g;
  const [tx, tz] = CLOCK_TOWER;
  const ry = Math.atan2(SONIC_PLAZA[0] - tx, SONIC_PLAZA[1] - tz);
  const P = [];
  const T = 6.4, H = 30;
  for (let y = 0; y < H; y += 1.8) {
    P.push(colored(new THREE.BoxGeometry(T, 1.45, T).translate(0, y + 0.72, 0), '#8e3b2d'));
    P.push(colored(new THREE.BoxGeometry(T + 0.12, 0.35, T + 0.12).translate(0, y + 1.62, 0), '#eadcbf'));
  }
  P.push(colored(new THREE.BoxGeometry(T + 0.3, 1.2, T + 0.3).translate(0, 0.6, 0), '#e6d8bb'));
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const slot = new THREE.BoxGeometry(1.5, 14, 0.2).translate(0, 17, T / 2 + 0.06); slot.rotateY(r); P.push(colored(slot, '#4c5a68'));
  }
  P.push(colored(new THREE.BoxGeometry(T + 0.6, 0.6, T + 0.6).translate(0, H + 0.3, 0), '#eadcbf'));
  const lantern = new THREE.BoxGeometry(T - 0.4, 2.6, T - 0.4).translate(0, H + 1.9, 0); P.push(colored(lantern, '#a9c4c9'));
  const pyr = new THREE.ConeGeometry((T - 0.2) * 0.72, 2.6, 4).rotateY(Math.PI / 4).translate(0, H + 4.5, 0); P.push(colored(pyr, '#b9d2d6'));
  const tower = new THREE.Mesh(mergeGeometries(P.map((q) => { q = q.index ? q.toNonIndexed() : q; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), litMaterial({ vertexColors: true }));
  tower.position.set(tx, 0, tz); tower.rotation.y = ry; tower.castShadow = tower.receiveShadow = true; g.add(tower);
  // Clock faces (big round one low, small ones in the lantern).
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d');
  c.fillStyle = '#f4f2ec'; c.beginPath(); c.arc(128, 128, 124, 0, 6.3); c.fill(); c.strokeStyle = '#6f7378'; c.lineWidth = 10; c.stroke();
  c.fillStyle = '#3d4248'; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; c.save(); c.translate(128 + Math.sin(a) * 96, 128 - Math.cos(a) * 96); c.rotate(a); c.fillRect(-6, -14, 12, 28); c.restore(); }
  c.strokeStyle = '#2a2e33'; c.lineCap = 'round'; c.lineWidth = 10; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 + 50, 128 - 20); c.stroke(); c.lineWidth = 7; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 - 10, 128 - 85); c.stroke();
  const ct = new THREE.CanvasTexture(cv); ct.colorSpace = THREE.SRGBColorSpace;
  const cmat = litMaterial({ map: ct, emissiveNight: true });
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    for (const [y, rad] of [[8.2, 2.3], [H + 1.9, 1.05]]) {
      const f = new THREE.Mesh(new THREE.CircleGeometry(rad, 24), cmat);
      f.position.set(Math.sin(r) * (T / 2 + 0.08 - (y > H ? 0.25 : 0)), y, Math.cos(r) * (T / 2 + 0.08 - (y > H ? 0.25 : 0))); f.rotation.y = r;
      tower.add(f);
    }
  }
  collider.addCircle(tx, tz, T * 0.75);
  // Round brick plaza with concentric cream rings, centred in front of the tower.
  const [px, pz] = SONIC_PLAZA;
  const plaza = [];
  for (const [r0, r1, col, y] of [[10.5, 11.6, '#e5dcc8', 0.065], [17.6, 19, '#e5dcc8', 0.065], [0, 5.5, '#8a3d2b', 0.068], [5.5, 6.1, '#e5dcc8', 0.067]]) {
    const ring = new THREE.RingGeometry(Math.max(r0, 0.001), r1, 48).rotateX(-Math.PI / 2); ring.translate(px, y, pz); plaza.push(colored(ring, col));
  }
  const pm = new THREE.Mesh(mergeGeometries(plaza.map((q) => { q = q.index ? q.toNonIndexed() : q; q.deleteAttribute('uv'); return q; })), litMaterial({ vertexColors: true }));
  pm.receiveShadow = true; g.add(pm);
  const jets = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.6, 1.6, 10, 1, true).translate(0, 0.8, 0), new THREE.MeshBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.4, depthWrite: false }));
  jets.position.set(px, 0.06, pz); g.add(jets);
  g.userData.update = (t) => { jets.scale.y = 0.85 + 0.2 * Math.sin(t * 7); };
  g.add(colonnade(collider));
  return g;
}


// The colonnade: a freestanding cast-stone gateway at the lawn end of the brick walk between Joyner Library and
// Joyner East. From the user's photo: two rows of four tall fluted columns (three bays), as tall as the
// two-story Joyner East roofline, each on a square plinth with a plain square capital, carrying a plain beam
// frame that is open to the sky (no roof, no lettering on the walk faces).
function colonnade(collider) {
  const A = new THREE.Vector2(-128.5, 74.5), Bp = new THREE.Vector2(-107.5, 33.5);
  const d = Bp.clone().sub(A), L = d.length(); d.normalize();
  const n = new THREE.Vector2(-d.y, d.x);
  const bays = 3, bay = 5.2, half = 3.5, colH = 8.4, R = 0.42, base = 0.55;
  const Lc = bays * bay, s0 = L - Lc - 1.0;            // the gateway stands at the north (lawn) end of the walk
  const STONE = '#e6dcc4', STONE_D = '#d3c6aa';
  const P = [];
  const rot = Math.atan2(d.x, d.y);
  const place = (geo, s, o, y, hex = STONE) => { geo.rotateY(rot); geo.translate(A.x + d.x * s + n.x * o, y, A.y + d.y * s + n.y * o); P.push(colored(geo, hex)); };
  // Fluted shaft: 16 shallow flutes, a slight taper.
  const fluted = () => {
    const g = new THREE.CylinderGeometry(R * 0.88, R, colH, 48, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), r = Math.hypot(x, z); if (r > 0.01) { const k = 1 - 0.07 * Math.pow(Math.abs(Math.sin(a * 8)), 0.5); p.setX(i, x * k); p.setZ(i, z * k); } }
    g.computeVertexNormals(); return g;
  };
  const top = base + 0.25 + colH;                           // underside of the capital
  for (const side of [-1, 1]) {
    for (let i = 0; i <= bays; i++) {
      const s = s0 + i * bay, o = side * half;
      place(new THREE.BoxGeometry(1.35, base, 1.35).translate(0, base / 2, 0), s, o, 0, STONE_D);              // plinth
      place(new THREE.CylinderGeometry(R * 1.25, R * 1.4, 0.25, 32).translate(0, base + 0.125, 0), s, o, 0);   // torus base
      place(fluted().translate(0, base + 0.25 + colH / 2, 0), s, o, 0);
      place(new THREE.CylinderGeometry(R * 1.2, R * 0.9, 0.3, 32).translate(0, top + 0.15, 0), s, o, 0, STONE_D); // echinus
      place(new THREE.BoxGeometry(1.15, 0.28, 1.15).translate(0, top + 0.44, 0), s, o, 0);                    // abacus
      collider.addCircle(A.x + d.x * s + n.x * o, A.y + d.y * s + n.y * o, 0.7);
    }
  }
  // Open beam frame: two long beams over the rows and a cross beam over each end pair, each with a thin cornice.
  const by = top + 0.58, bh = 1.25, bw = 1.0;
  for (const side of [-1, 1]) {
    place(new THREE.BoxGeometry(bw, bh, Lc + bw).translate(0, bh / 2, 0), s0 + Lc / 2, side * half, by);
    place(new THREE.BoxGeometry(bw + 0.3, 0.22, Lc + bw + 0.3).translate(0, 0.11, 0), s0 + Lc / 2, side * half, by + bh, STONE_D);
    place(new THREE.BoxGeometry(bw + 0.08, 0.12, Lc + bw + 0.08).translate(0, 0.06, 0), s0 + Lc / 2, side * half, by + 0.32, STONE_D); // fillet line
  }
  for (const s of [s0, s0 + Lc]) {
    place(new THREE.BoxGeometry(2 * half, bh, bw).translate(0, bh / 2, 0), s, 0, by);
    place(new THREE.BoxGeometry(2 * half, 0.22, bw + 0.3).translate(0, 0.11, 0), s, 0, by + bh, STONE_D);
  }
  const mesh = new THREE.Mesh(mergeGeometries(P.map((q) => { q = q.index ? q.toNonIndexed() : q; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), litMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'colonnade';
  const g = new THREE.Group(); g.add(mesh);
  // Brick paving in running bond under the colonnade, continuous with Sonic Plaza.
  const bc = document.createElement('canvas'); bc.width = 256; bc.height = 256; const b2 = bc.getContext('2d');
  b2.fillStyle = '#8a7f72'; b2.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 16; y++) for (let x = -1; x < 9; x++) {
    const h = ((x * 73 + y * 151) % 17) / 17;
    b2.fillStyle = `rgb(${130 + h * 30 | 0},${48 + h * 14 | 0},${34 + h * 8 | 0})`;
    b2.fillRect(x * 32 + (y % 2) * 16 + 1, y * 16 + 1, 30, 14);
  }
  const btex = new THREE.CanvasTexture(bc); btex.colorSpace = THREE.SRGBColorSpace; btex.wrapS = btex.wrapT = THREE.RepeatWrapping; btex.anisotropy = 4;
  const PW = 2 * half + 3, PL = L + 8;
  const pg = new THREE.PlaneGeometry(PW, PL).rotateX(-Math.PI / 2);
  const puv = pg.attributes.uv; for (let i = 0; i < puv.count; i++) puv.setXY(i, puv.getX(i) * PW / 2.5, puv.getY(i) * PL / 2.5);
  pg.rotateY(rot); pg.translate(A.x + d.x * L / 2, 0.08, A.y + d.y * L / 2);
  const pave = new THREE.Mesh(pg, litMaterial({ map: btex })); pave.receiveShadow = true; pave.renderOrder = -3;
  g.add(pave);
  return g;
}

// Dining halls: a glass front under a white canopy edge, with the hall's name in big letters.
function dining(world, b, s, collider) {
  const g = new THREE.Group();
  const e = frontEdge(world, b); if (!e) return g;
  const len = Math.min(e.L * 0.7, 40);
  const P = [];
  const at = (geo, along, out, y) => { geo.rotateY(Math.atan2(e.nx, e.nz)); geo.translate(e.mx + e.tx * along + e.nx * out, y, e.mz + e.tz * along + e.nz * out); return geo; };
  P.push(colored(at(new THREE.BoxGeometry(len, 0.45, 4.5), 0, 2.25, 4.6), '#f4f2ec'));
  P.push(colored(at(new THREE.BoxGeometry(len - 0.3, 0.08, 4.2), 0, 2.25, 4.35), '#9b5a33'));
  for (const along of [-len / 2 + 1, len / 2 - 1]) { P.push(colored(at(new THREE.CylinderGeometry(0.16, 0.16, 4.4, 8), along, 4.2, 2.2), '#f1efe9')); collider.addCircle(e.mx + e.tx * along + e.nx * 4.2, e.mz + e.tz * along + e.nz * 4.2, 0.4); }
  const mesh = new THREE.Mesh(mergeGeometries(P.map((q) => { q = q.index ? q.toNonIndexed() : q; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), litMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
  g.add(lettering(b.name.toUpperCase(), e, s.h - 1.8, Math.min(20, e.L * 0.6), 1.3, { out: 0.2, fg: '#3a2552', bg: '#e9e4da' }));
  return g;
}

// West End Dining Hall (2010s photo): white pergolas on brick piers along the walks, a white entry canopy.
function westEnd(world, b, s, collider) {
  const g = new THREE.Group();
  const e = frontEdge(world, b); if (!e) return g;
  const P = [];
  const at = (geo, along, out, y) => { geo.rotateY(Math.atan2(e.nx, e.nz)); geo.translate(e.mx + e.tx * along + e.nx * out, y, e.mz + e.tz * along + e.nz * out); return geo; };
  const len = Math.min(e.L * 0.9, 34);
  for (const side of [-1, 1]) {
    const a0 = side * (len / 2 - 4);
    for (const o of [2.2, 5.4]) {
      P.push(colored(at(new THREE.BoxGeometry(0.7, 3.0, 0.7), a0, o, 1.5), '#a24a35'));
      P.push(colored(at(new THREE.BoxGeometry(0.75, 0.25, 0.75), a0, o, 1.1), '#e3d6bb'));
      collider.addCircle(e.mx + e.tx * a0 + e.nx * o, e.mz + e.tz * a0 + e.nz * o, 0.5);
    }
    P.push(colored(at(new THREE.BoxGeometry(0.35, 0.35, 5.0), a0 - 0.35, 3.8, 3.15), '#f6f4ef'));
    P.push(colored(at(new THREE.BoxGeometry(0.35, 0.35, 5.0), a0 + 0.35, 3.8, 3.15), '#f6f4ef'));
    for (let k = 0; k < 7; k++) P.push(colored(at(new THREE.BoxGeometry(2.6, 0.22, 0.16), a0, 1.6 + k * 0.75, 3.42), '#f6f4ef'));
  }
  const mesh = new THREE.Mesh(mergeGeometries(P.map((q) => { q = q.index ? q.toNonIndexed() : q; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), litMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true; g.add(mesh);
  g.add(lettering('WEST END DINING HALL', e, s.h - 1.4, Math.min(14, e.L * 0.5), 0.9, { out: 0.2, fg: '#3a2552', bg: '#e3d6bb' }));
  return g;
}

// Joyner East's rounded corner tower at the lawn end of the colonnade walk (user photo): red brick drum with a
// cream base, cream bands at each floor and a cream cornice, curved glass on the lawn side, taller than the wings.
function joynerEast(world, b, s, collider) {
  const g = new THREE.Group();
  const r = b.ring, near = [];
  for (let i = 0; i < r.length; i += 2) if (Math.hypot(r[i] + 99, r[i + 1] - 34) < 6) near.push([r[i], r[i + 1]]);
  if (!near.length) return g;
  const tx = near.reduce((a, p) => a + p[0], 0) / near.length, tz = near.reduce((a, p) => a + p[1], 0) / near.length;
  const [bx, bz] = ringCentroid(r);
  const out = Math.atan2(tx - bx, tz - bz);                  // direction away from the building, toward the lawn
  const R = 4.2, TH = 12.4, WALL = '#5f2a20', CREAM = '#eadfc6', GLASS = '#56697a';
  const P = [];
  const drum = (r0, y0, y1, hex, a0 = 0, al = Math.PI * 2) => P.push(colored(new THREE.CylinderGeometry(r0, r0, y1 - y0, 40, 1, al < 6, a0, al).translate(0, (y0 + y1) / 2, 0), hex));
  drum(R + 0.08, 0, 1.0, CREAM);
  drum(R, 1.0, TH - 0.8, WALL);
  for (const y of [4.6, 8.9]) drum(R + 0.1, y, y + 0.6, CREAM);
  drum(R + 0.35, TH - 0.8, TH, CREAM);                         // cornice
  P.push(colored(new THREE.CylinderGeometry(R, R, 0.1, 40).translate(0, TH - 0.1, 0), '#8c8680'));
  // Curved glass on the lawn side, both floors: a cream frame with glass panes between mullions.
  const span = Math.PI * 0.95, a0 = out - span / 2;   // CylinderGeometry measures theta from +z toward +x, like atan2(x, z)
  for (const [y0, y1] of [[1.3, 4.4], [5.4, 8.7]]) {
    drum(R + 0.04, y0 - 0.15, y1 + 0.15, CREAM, a0, span);
    const n = 9, gap = 0.025;
    for (let i = 0; i < n; i++) drum(R + 0.08, y0, y1, GLASS, a0 + (i / n) * span + gap, span / n - 2 * gap);
  }
  // Upper drum above the top band: glass clerestory slot facing out.
  drum(R + 0.06, 9.8, TH - 1.0, GLASS, out - 0.5, 1.0);
  const m = new THREE.Mesh(mergeGeometries(P.map((q) => { q = q.index ? q.toNonIndexed() : q; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })), litMaterial({ vertexColors: true }));
  m.position.set(tx, 0, tz); m.castShadow = m.receiveShadow = true; g.add(m);
  collider.addCircle(tx, tz, R + 0.2);
  return g;
}

export function buildSpecials(world, styles, collider) {
  const group = new THREE.Group(); group.name = 'specials';
  const updates = [];
  for (const b of world.buildings) {
    const s = styles.get(b.id); if (!s || !s.special) continue;
    const fn = { studentCenter, joyner, joynerEast, dining, westEnd }[s.special];
    const g = fn(world, b, s, collider);
    g.position.y = b.base ?? H(...ringCentroid(b.ring));   // stand on the building's terrain base
    group.add(g); if (g.userData.update) updates.push(g.userData.update);
  }
  group.userData.update = (t) => updates.forEach((u) => u(t));
  return group;
}
