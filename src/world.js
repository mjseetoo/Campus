// The campus: painted ground, batched buildings with one facade shader, water, instanced trees.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { U, GLSL_COMMON, SHADOW_VERT_PARS, SHADOW_VERT_MAIN, SHADOW_FRAG_PARS, litMaterial } from './env.js';

const C = (h) => new THREE.Color(h);

export const PALETTE = {
  brick: ['#a9503a', '#b85d42', '#9d4934'],
  trim: '#f4e8d0',
  campusRoof: '#5b4b4a',
  flatRoof: '#8c837c',
  siding: ['#f2e3c6', '#e9c79a', '#cfe3d4', '#f2cdb6', '#dcd3ef', '#f7f0e0'],
  houseTrim: '#fbf6ec',
  houseRoof: ['#6d5046', '#51494f', '#7a5a3c'],
  comm: ['#cdbb9f', '#d9c8a6', '#bba58b'],
  commTrim: '#efe6d6',
  wright: '#b0553c',
  lawn: '#86b04a', yard: '#7fa848', wood: '#557f38', walk: '#e5d4b2', asphalt: '#6f6762', parking: '#8b827b',
  pitch: '#6aa84f', track: '#b5523b', sand: '#e3cf9e', water: '#5f8d80', apron: '#bcae95',
  oak: '#5e9038', pine: '#3f6c3c', trunk: '#6b4a35',
  purple: '#592a8a', gold: '#fdc82f',
};

export function decodeWorld(w) {
  const d = (a) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] / 10; return o; };
  const b = w.bounds.map((v) => v / 10);
  return {
    raw: w, bounds: { x0: b[0], z0: b[1], x1: b[2], z1: b[3] },
    buildings: w.b.map((r) => ({ ring: d(r.r), h: r.h / 10, cls: r.c, v: r.v, roof: r.f, name: r.n >= 0 ? w.names[r.n] : null, obb: r.o ? d(r.o) : null, holes: (r.hl || []).map(d), grid: !!r.g, party: !!r.party, id: r.id })),
    areas: w.areas.map((a) => ({ k: a.k, ring: d(a.r), holes: (a.h || []).map(d) })),
    rivers: w.rivers.map((r) => ({ w: r.w / 10, pts: d(r.p) })),
    roads: w.roads.map((r) => ({ k: r.k, w: r.w / 10, pts: d(r.p), name: r.n })),
    trees: w.trees,
    places: w.places.map((p) => ({ name: p.n, imp: p.i, area: p.a, ring: d(p.r) })),
    coolers: w.coolers.map((c) => ({ x: c[0] / 10, z: c[1] / 10, kind: c[2] })),
    lm: Object.fromEntries(Object.entries(w.lm).map(([k, v]) => [k, v ? d(v) : null])),
  };
}

// ------------------------------------------------------------------ ground
export function paintGround(world, quality, opts = {}) {
  const { x0, z0, x1, z1 } = world.bounds;
  const maxPx = quality === 'low' ? 2048 : 4096;
  const s = maxPx / Math.max(x1 - x0, z1 - z0);       // pixels per metre
  const W = Math.round((x1 - x0) * s), H = Math.round((z1 - z0) * s);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const X = (x) => (x - x0) * s, Z = (z) => (z - z0) * s;
  const path = (ring) => { g.moveTo(X(ring[0]), Z(ring[1])); for (let i = 2; i < ring.length; i += 2) g.lineTo(X(ring[i]), Z(ring[i + 1])); g.closePath(); };
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  g.fillStyle = PALETTE.yard; g.fillRect(0, 0, W, H);
  // Macro patches (tens of metres): warmer and cooler greens.
  for (let i = 0; i < 900; i++) {
    const x = rnd() * W, y = rnd() * H, r = (20 + rnd() * 60) * s;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const c = rnd() < 0.5 ? 'rgba(150,170,70,0.22)' : 'rgba(70,120,50,0.18)';
    gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const fills = { campus: PALETTE.lawn, grass: '#8ab54d', wood: PALETTE.wood, sand: PALETTE.sand, parking: PALETTE.parking,
    pitch: PALETTE.pitch, track: PALETTE.track, stadium: '#86b04a', water: PALETTE.water };
  const soft = ['campus', 'grass', 'wood'];
  const fillArea = (a) => {
    g.beginPath(); path(a.ring); for (const h of a.holes) path(h);
    g.fillStyle = fills[a.k]; g.fill('evenodd');
  };
  for (const a of world.areas) if (soft.includes(a.k)) fillArea(a);
  // Clump dabs over the soft ground.
  for (let i = 0; i < 60000; i++) {
    const x = rnd() * W, y = rnd() * H, r = (0.8 + rnd() * 2.2) * s;
    g.fillStyle = rnd() < 0.5 ? 'rgba(170,190,90,0.10)' : 'rgba(40,80,30,0.10)';
    g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
  }
  for (const a of world.areas) if (!soft.includes(a.k)) fillArea(a);
  // Pitch stripes.
  g.save();
  for (const a of world.areas) if (a.k === 'pitch') {
    g.beginPath(); path(a.ring); g.clip();
    g.fillStyle = 'rgba(255,255,255,0.06)';
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    for (let i = 0; i < a.ring.length; i += 2) { mnx = Math.min(mnx, a.ring[i]); mxx = Math.max(mxx, a.ring[i]); mnz = Math.min(mnz, a.ring[i + 1]); mxz = Math.max(mxz, a.ring[i + 1]); }
    for (let z = mnz; z < mxz; z += 10) g.fillRect(X(mnx), Z(z), (mxx - mnx) * s, 5 * s);
    g.restore(); g.save();
  }
  g.restore();
  // Rivers drawn as wide water lines.
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const r of world.rivers) {
    g.strokeStyle = PALETTE.water; g.lineWidth = r.w * s; g.beginPath();
    g.moveTo(X(r.pts[0]), Z(r.pts[1])); for (let i = 2; i < r.pts.length; i += 2) g.lineTo(X(r.pts[i]), Z(r.pts[i + 1])); g.stroke();
  }
  // Building aprons (where a building meets the ground).
  g.fillStyle = PALETTE.apron; g.strokeStyle = PALETTE.apron; g.lineWidth = 2.4 * s;
  for (const b of world.buildings) { g.beginPath(); path(b.ring); g.fill(); g.stroke(); }
  if (opts.noRoads) return { canvas: cv, scale: s };
  // Walks, then roads with a soft kerb, then centre lines on wide roads.
  const line = (r) => { g.beginPath(); g.moveTo(X(r.pts[0]), Z(r.pts[1])); for (let i = 2; i < r.pts.length; i += 2) g.lineTo(X(r.pts[i]), Z(r.pts[i + 1])); };
  for (const r of world.roads) if (r.k !== 'road') { g.strokeStyle = PALETTE.walk; g.lineWidth = r.w * s; line(r); g.stroke(); }
  for (const r of world.roads) if (r.k === 'road') { g.strokeStyle = '#d8c9ab'; g.lineWidth = (r.w + 1.2) * s; line(r); g.stroke(); }
  for (const r of world.roads) if (r.k === 'road') { g.strokeStyle = PALETTE.asphalt; g.lineWidth = r.w * s; line(r); g.stroke(); }
  g.setLineDash([3 * s, 4 * s]);
  for (const r of world.roads) if (r.k === 'road' && r.w >= 9) { g.strokeStyle = '#e8c54a'; g.lineWidth = 0.25 * s; line(r); g.stroke(); }
  g.setLineDash([]);
  return { canvas: cv, scale: s };
}

export function makeGround(world, ground) {
  const { x0, z0, x1, z1 } = world.bounds;
  const tex = new THREE.CanvasTexture(ground.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; tex.anisotropy = 8; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights]);
  Object.assign(uniforms, U, {
    uMap: { value: tex },
    uBounds: { value: new THREE.Vector4(x0, z0, x1 - x0, z1 - z0) },
    uEdge: { value: C(PALETTE.yard) },
    uLight: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) },
  });
  uniforms.uLight.value.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    uniforms, lights: true,
    vertexShader: `${SHADOW_VERT_PARS}
      varying vec3 vWorld;
      void main() { ${SHADOW_VERT_MAIN} vec4 wp = modelMatrix * vec4(transformed, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `${SHADOW_FRAG_PARS}${GLSL_COMMON}
      uniform sampler2D uMap, uLight; uniform vec4 uBounds; uniform vec3 uEdge;
      varying vec3 vWorld;
      void main() {
        vec2 uv = (vWorld.xz - uBounds.xy) / uBounds.zw;
        vec3 alb = texture2D(uMap, uv).rgb;
        float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        float n1 = noiseAt(vWorld.xz * 0.004), n2 = noiseAt(vWorld.xz * 0.045), n3 = noiseAt(vWorld.xz * 0.31);
        vec3 far = uEdge * (0.85 + 0.3 * n1);
        alb = mix(far, alb, inside);
        alb *= 0.86 + 0.12 * n2 + 0.12 * n3;
        // Water: a sky-reflection gradient and slow ripples where the paint is water-coloured.
        float wet = smoothstep(0.06, 0.0, distance(alb, vec3(0.115, 0.26, 0.215)));
        vec3 view = normalize(vWorld - cameraPosition);
        vec3 refl = horizonColor(vec3(view.x, 0.0, view.z)) * 0.9;
        float rip = noiseAt(vWorld.xz * 0.05 + vec2(uTime * 0.01, uTime * 0.006));
        alb = mix(alb, mix(alb, refl, 0.35 + 0.25 * rip), wet);
        vec3 col = twoTone(alb, vec3(0.0, 1.0, 0.0), getShadowMask());
        // Night: warm pools under lamps, porch lights and stadium lights (a painted light map).
        vec3 pool = texture2D(uLight, uv).rgb * inside;
        col += alb * pool * uNight * 3.2;
        col = applyFog(col, vWorld);
        gl_FragColor = vec4(tone(col), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const geo = new THREE.PlaneGeometry(14000, 14000, 1, 1).rotateX(-Math.PI / 2);
  geo.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.name = 'ground'; mesh.renderOrder = -5;
  return mesh;
}

// ------------------------------------------------------------------ buildings
const FACADE = {
  // floorH, spacing, winW, winH
  0: [3.8, 3.2, 1.3, 1.9],
  1: [3.0, 3.4, 0.95, 1.45],
  2: [3.8, 4.0, 2.2, 2.0],
  3: [7.6, 4.4, 1.9, 5.0],
  13: [3.2, 2.8, 0.9, 1.5],  // Craftsman bungalow: lap siding, 3-over-1 windows
  14: [3.1, 2.9, 0.85, 1.55], // Colonial Revival: clapboard, 6-over-6 with shutters
  15: [3.0, 2.6, 0.8, 1.4],  // Tudor Revival / brick bungalow: brick, casements
  16: [4.4, 1.5, 1.4, 3.0],  // white panels with full-height glass (Murphy Center)
  18: [3.6, 3.0, 1.6, 2.2],  // Brewster: exterior walkway on every floor
  19: [3.8, 9.0, 0.7, 2.6],  // 1970s arts: brick with sparse slit windows
  20: [3.0, 3.1, 0.9, 1.4],  // West End high-rises
  21: [3.1, 4.2, 1.0, 1.3],  // Fletcher: window columns with cream spandrel panels
  22: [4.0, 4.6, 2.2, 2.6],  // West End Dining: striped brick piers, big windows
  6: [4.0, 3.4, 1.0, 1.9],   // historic: 6-over-6 sash windows with stone sills and lintels
  7: [3.6, 6.0, 0.9, 2.6],   // striped brick (Joyner): narrow slots
  8: [3.6, 1.6, 1.0, 1.4],   // mid-century: ribbon windows between concrete floor bands
  9: [4.2, 1.5, 1.2, 3.4],   // glass curtain wall with brick piers
  10: [4.5, 6.0, 1.0, 2.2],  // tan panels over a glass ground floor (Student Center)
  11: [3.2, 3.0, 1.0, 1.6],  // College Hill: brick with a cream top floor
  12: [3.0, 2.6, 1.1, 1.4],  // beige tower
};

function facadeColors(b) {
  if (b.cls === 0) return [C(PALETTE.brick[b.v % 3]), C(PALETTE.trim), C(PALETTE.campusRoof), C(PALETTE.flatRoof)];
  if (b.cls === 1) return [C(PALETTE.siding[b.v % 6]), C(PALETTE.houseTrim), C(PALETTE.houseRoof[b.v % 3]), C(PALETTE.flatRoof)];
  if (b.cls === 3) return [C(PALETTE.wright), C(PALETTE.trim), C(PALETTE.campusRoof), C(PALETTE.flatRoof)];
  return [C(PALETTE.comm[b.v % 3]), C(PALETTE.commTrim), C('#6a5a50'), C('#837b74')];
}

class Batch {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.trim = []; this.wall = []; this.win = []; this.ex = []; this.cur = 0; }
  v(x, y, z, n, col, trim, wall, win) {
    this.ex.push(this.cur);
    this.pos.push(x, y, z); this.nrm.push(n[0], n[1], n[2]);
    this.col.push(col.r, col.g, col.b); this.trim.push(trim.r, trim.g, trim.b);
    this.wall.push(wall[0], wall[1], wall[2], wall[3]); this.win.push(win[0], win[1], win[2], win[3]);
  }
  tri(a, b, c, n, col, trim, wall, win) { this.v(...a, n, col, trim, wall, win); this.v(...b, n, col, trim, wall, win); this.v(...c, n, col, trim, wall, win); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aTrim', new THREE.Float32BufferAttribute(this.trim, 3));
    g.setAttribute('aWall', new THREE.Float32BufferAttribute(this.wall, 4));
    g.setAttribute('aWin', new THREE.Float32BufferAttribute(this.win, 4));
    g.setAttribute('aExtra', new THREE.Float32BufferAttribute(this.ex, 1));
    g.computeBoundingSphere();
    return g;
  }
}

const NOWIN = [0, 0, 0, 0];
function signedArea(r) { let a = 0; for (let i = 0, n = r.length / 2; i < n; i++) { const j = (i + 1) % n; a += r[2 * i] * r[2 * j + 1] - r[2 * j] * r[2 * i + 1]; } return a / 2; }
function polyArea(r) { return Math.abs(signedArea(r)); }

function addWalls(B, ring, y0, y1, col, trim, kind, win, uStart = 0, inward = false) {
  const n = ring.length / 2, sgn = (signedArea(ring) > 0 ? 1 : -1) * (inward ? -1 : 1);
  let u = uStart;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[2 * i], az = ring[2 * i + 1], bx = ring[2 * j], bz = ring[2 * j + 1];
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (L < 0.01) continue;
    // Outward normal in x/z for this winding.
    const nrm = [dz / L * sgn, 0, -dx / L * sgn];
    const w0 = [u, y0, y1, kind], w1 = [u + L, y0, y1, kind];
    const p = [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]];
    const wa = [w0, w1, w1, w0];
    // Wind the quad so the front face points along nrm.
    const order = sgn > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    for (const k of order) B.v(...p[k], nrm, col, trim, wa[k], win);
    u += L;
  }
}

function addCap(B, ring, y, col, trim, holes = []) {
  const pts = []; for (let i = 0; i < ring.length; i += 2) pts.push(new THREE.Vector2(ring[i], ring[i + 1]));
  const hs = holes.map((h) => { const q = []; for (let i = 0; i < h.length; i += 2) q.push(new THREE.Vector2(h[i], h[i + 1])); return q; });
  const tris = THREE.ShapeUtils.triangulateShape(pts, hs);
  pts.push(...hs.flat());
  const up = [0, 1, 0], w = [0, y, y, 4];
  for (const [a, b, c] of tris) {
    const A = pts[a], Bp = pts[b], Cp = pts[c];
    // Face up (+y): in x/z with y up, counter-clockwise seen from above means (b-a)x(c-a) has negative y component.
    const cr = (Bp.x - A.x) * (Cp.y - A.y) - (Bp.y - A.y) * (Cp.x - A.x);
    const tri = cr < 0 ? [A, Bp, Cp] : [A, Cp, Bp];
    B.tri([tri[0].x, y, tri[0].y], [tri[1].x, y, tri[1].y], [tri[2].x, y, tri[2].y], up, col, trim, w, NOWIN);
  }
}

function triNormal(a, b, c) {
  const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), v = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  return u.cross(v).normalize();
}
function addTriAuto(B, a, b, c, col, trim, kind, wantUp = true) {
  let n = triNormal(a, b, c);
  if ((n.y < 0) === wantUp) { [b, c] = [c, b]; n.negate(); }
  B.tri(a, b, c, [n.x, n.y, n.z], col, trim, [0, a[1], a[1], kind], NOWIN);
}

// Pitched roof over an oriented box (4 corners). hip=false: gable along the long axis.
function addPitchedRoof(B, obb, y, hip, roofCol, wallCol, trim, rise, over = 0.5) {
  const c = [];
  for (let i = 0; i < 8; i += 2) c.push(new THREE.Vector2(obb[i], obb[i + 1]));
  const e0 = c[1].clone().sub(c[0]), e1 = c[2].clone().sub(c[1]);
  const long = e0.length() >= e1.length() ? e0 : e1, short = long === e0 ? e1 : e0;
  const L = long.length(), S = short.length();
  const lu = long.clone().normalize(), su = short.clone().normalize();
  const ctr = c[0].clone().add(c[2]).multiplyScalar(0.5);
  const hl = L / 2 + over, hs = S / 2 + over;
  const P = (a, b, h) => [ctr.x + lu.x * a + su.x * b, h, ctr.y + lu.y * a + su.y * b];
  const top = y + rise;
  const ridge = hip ? Math.max(0, hl - hs) : hl;
  const eave = y - over * (rise / (S / 2));
  const r0 = P(-ridge, 0, top), r1 = P(ridge, 0, top);
  const a0 = P(-hl, -hs, eave), a1 = P(hl, -hs, eave), b1 = P(hl, hs, eave), b0 = P(-hl, hs, eave);
  // Two long slopes.
  addTriAuto(B, a0, a1, r1, roofCol, trim, 4); addTriAuto(B, a0, r1, r0, roofCol, trim, 4);
  addTriAuto(B, b0, r1, b1, roofCol, trim, 4); addTriAuto(B, b0, r0, r1, roofCol, trim, 4);
  if (hip) {
    addTriAuto(B, a0, r0, b0, roofCol, trim, 4); addTriAuto(B, a1, b1, r1, roofCol, trim, 4);
  } else {
    // Gable ends: vertical wall triangles in the wall colour.
    const g0 = [P(-L / 2, -S / 2, y), P(-L / 2, S / 2, y), P(-L / 2, 0, top)];
    const g1 = [P(L / 2, -S / 2, y), P(L / 2, S / 2, y), P(L / 2, 0, top)];
    for (const g of [g0, g1]) {
      const n = triNormal(...g);
      const out = new THREE.Vector3(g[0][0] - ctr.x, 0, g[0][2] - ctr.y);
      if (n.dot(out) < 0) { [g[1], g[2]] = [g[2], g[1]]; }
      const nn = triNormal(...g);
      B.tri(g[0], g[1], g[2], [nn.x, nn.y, nn.z], wallCol, trim, [0, y, top, 5], NOWIN);
    }
  }
}

export function obbOf(ring) {
  // Minimum-area rectangle via rotating the edges (small rings only).
  let best = null;
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, dx = ring[2 * j] - ring[2 * i], dz = ring[2 * j + 1] - ring[2 * i + 1], L = Math.hypot(dx, dz);
    if (L < 0.5) continue;
    const ux = dx / L, uz = dz / L;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (let k = 0; k < n; k++) { const x = ring[2 * k], z = ring[2 * k + 1], a = x * ux + z * uz, b = -x * uz + z * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  const { ux, uz, a0, a1, b0, b1 } = best;
  const P = (a, b) => [a * ux - b * uz, a * uz + b * ux];
  return { area: best.area, pts: [...P(a0, b0), ...P(a1, b0), ...P(a1, b1), ...P(a0, b1)] };
}


// Hipped roof for any simple footprint: inset the ring along vertex bisectors, slope up to it, cap it.
function addInsetRoof(B, ring, y, roofCol, trim) {
  const n = ring.length / 2;
  let area = 0, per = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += ring[2 * i] * ring[2 * j + 1] - ring[2 * j] * ring[2 * i + 1]; per += Math.hypot(ring[2 * j] - ring[2 * i], ring[2 * j + 1] - ring[2 * i + 1]); }
  const sgn = area > 0 ? 1 : -1; area = Math.abs(area) / 2;
  const d = Math.min(6.5, 0.85 * area / per), rise = d * 0.62, over = 0.6;
  const inward = (i) => { // inward unit normal of edge i -> i+1
    const j = (i + 1) % n, dx = ring[2 * j] - ring[2 * i], dz = ring[2 * j + 1] - ring[2 * i + 1], L = Math.hypot(dx, dz) || 1;
    return [-dz / L * sgn, dx / L * sgn];
  };
  const off = (dist) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = inward((i - 1 + n) % n), b = inward(i);
      let bx = a[0] + b[0], bz = a[1] + b[1]; const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl;
      const m = Math.min(3, 1 / Math.max(0.33, bx * b[0] + bz * b[1]));
      out.push(ring[2 * i] + bx * dist * m, ring[2 * i + 1] + bz * dist * m);
    }
    return out;
  };
  const outer = off(-over), inner = off(d);
  const ye = y - over * rise / d, yt = y + rise;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = [outer[2 * i], ye, outer[2 * i + 1]], b = [outer[2 * j], ye, outer[2 * j + 1]];
    const c = [inner[2 * j], yt, inner[2 * j + 1]], e = [inner[2 * i], yt, inner[2 * i + 1]];
    addTriAuto(B, a, b, c, roofCol, trim, 4); addTriAuto(B, a, c, e, roofCol, trim, 4);
  }
  addCap(B, inner, yt, roofCol.clone().multiplyScalar(0.92), trim);
  addCap(B, ring, y - 0.05, roofCol, trim);
}


// ------------------------------------------------------------------ houses (The Grid and the neighbourhoods)
// College View Historic District survey (National Register 1992): Craftsman bungalows, Colonial Revival and Tudor
// Revival houses, c. 1909-1940s, on sidewalked streets under big oaks. Archetype by hash; porch faces the street.
const HOUSE = {
  craft: { kind: 13, walls: ['#7d8f6a', '#b49a72', '#8a9aa8', '#e8dcc0', '#f4f1ea', '#9c5a45', '#5f7a7a', '#c9b48a'], trim: '#f6f2e8', roofs: ['#4b4a4c', '#5a4b42', '#3f4a45', '#57524d'], h: 3.7, pitch: 0.3, over: 0.85 },
  colonial: { kind: 14, walls: ['#f4f1ea', '#efe3c2', '#e6d8b8', '#dfe6ea', '#f2e6d0', '#e9e4da'], trim: '#fbf8f1', roofs: ['#3d3f44', '#4a4744', '#33373b'], h: 6.3, pitch: 0.45, over: 0.3 },
  tudor: { kind: 15, walls: ['#8e4a36', '#7a4334', '#9a5a42', '#a0533c'], trim: '#efe6d2', roofs: ['#3d3f44', '#4d4a48', '#35383c'], h: 5.6, pitch: 0.68, over: 0.35 },
  brickbung: { kind: 15, walls: ['#a0533c', '#8e4a36', '#b0644a'], trim: '#f6f2e8', roofs: ['#4b4a4c', '#3f4a45', '#2f5246'], h: 3.6, pitch: 0.3, over: 0.75, hip: true },
};

function roadIndex(world) {
  const cell = 40, grid = new Map();
  for (const r of world.roads) {
    if (r.k !== 'road') continue;
    for (let i = 0; i < r.pts.length - 2; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3];
      const seg = [ax, az, bx, bz, r.w];
      for (let x = Math.floor(Math.min(ax, bx) / cell); x <= Math.floor(Math.max(ax, bx) / cell); x++)
        for (let z = Math.floor(Math.min(az, bz) / cell); z <= Math.floor(Math.max(az, bz) / cell); z++) {
          const k = x + ',' + z; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(seg);
        }
    }
  }
  return (x, z) => {
    let best = null;
    for (let rad = 1; rad <= 3 && !best; rad++)
      for (let gx = Math.floor(x / cell) - rad; gx <= Math.floor(x / cell) + rad; gx++)
        for (let gz = Math.floor(z / cell) - rad; gz <= Math.floor(z / cell) + rad; gz++)
          for (const [ax, az, bx, bz, w] of grid.get(gx + ',' + gz) || []) {
            const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
            let t = ((x - ax) * dx + (z - az) * dz) / L2; t = Math.max(0, Math.min(1, t));
            const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
            if (!best || d < best.d) { const L = Math.sqrt(L2); best = { d, px, pz, w, ux: dx / L, uz: dz / L }; }
          }
    return best;
  };
}

// An oriented box into a batch (kind 5: plain coloured surface, no windows).
function addBox(B, cx, cy, cz, sx, sy, sz, ang, col, trim) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const faces = [
    [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz], [1, 0, 0]],
    [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz], [-1, 0, 0]],
    [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [0, 1, 0]],
    [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [0, 0, 1]],
    [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [0, 0, -1]],
  ];
  const w = [0, cy - hy, cy + hy, 5];
  for (const [a, b, d, e, n] of faces) {
    const nn = [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
    const A = P(...a), Bq = P(...b), Cq = P(...d), D = P(...e);
    // Wind each face so its front faces outward.
    const tn = triNormal(A, Bq, Cq);
    const order = tn.x * nn[0] + tn.y * nn[1] + tn.z * nn[2] > 0 ? [A, Bq, Cq, A, Cq, D] : [A, Cq, Bq, A, D, Cq];
    for (const v of order) B.v(...v, nn, col, trim, w, NOWIN);
  }
}

function buildHouse(B, b, nearRoad, rings) {
  const hv = ((b.id * 2654435761) >>> 0) / 4294967296, h2 = ((b.id * 40503 + 7) >>> 0) % 1000 / 1000;
  const r = b.ring, area = polyArea(r);
  const type = area < 45 ? 'shed' : hv < 0.45 ? 'craft' : hv < 0.75 ? 'colonial' : hv < 0.9 ? 'tudor' : 'brickbung';
  if (type === 'shed') {
    const col = C('#d9d2c4'), roof = C('#5a5652');
    addWalls(B, r, 0, 2.6, col, col, 5, NOWIN); addCap(B, r, 2.6, roof, col);
    return;
  }
  const H = HOUSE[type];
  const wall = C(H.walls[Math.floor(h2 * H.walls.length)]), trim = C(H.trim), roof = C(H.roofs[Math.floor(hv * 97) % H.roofs.length]);
  const fw = FACADE[H.kind], win = [fw[0], fw[1], fw[2], fw[3]];
  const wallH = H.h * (area > 220 && type === 'craft' ? 1.25 : 1);
  addWalls(B, r, 0, wallH, wall, trim, H.kind, win);
  // Roof: gable along the long axis (hip for brick bungalows) when the plan is near-rectangular, else hipped.
  const obb = obbOf(r);
  let ridgeEnds = null;
  if (obb && area / obb.area > 0.72) {
    const p = obb.pts;
    const e0 = Math.hypot(p[2] - p[0], p[3] - p[1]), e1 = Math.hypot(p[4] - p[2], p[5] - p[3]);
    const S = Math.min(e0, e1), rise = Math.min(S * H.pitch, 6);
    addCap(B, r, wallH - 0.05, roof, trim);
    addPitchedRoof(B, p, wallH, !!H.hip, roof, wall, trim, rise, H.over);
    const long0 = e0 >= e1, ux = long0 ? (p[2] - p[0]) / e0 : (p[4] - p[2]) / e1, uz = long0 ? (p[3] - p[1]) / e0 : (p[5] - p[3]) / e1;
    const cx = (p[0] + p[4]) / 2, cz = (p[1] + p[5]) / 2, Lh = (long0 ? e0 : e1) / 2;
    ridgeEnds = { cx, cz, ux, uz, Lh, top: wallH + rise };
  } else {
    addInsetRoof(B, r, wallH, roof, trim);
  }
  // Chimney at one gable end on brick and Colonial houses.
  if (ridgeEnds && (type === 'tudor' || (type === 'colonial' && h2 > 0.4) || (type === 'craft' && h2 > 0.7))) {
    const s = h2 > 0.55 ? 1 : -1, d = ridgeEnds.Lh - 0.5;
    addBox(B, ridgeEnds.cx + ridgeEnds.ux * d * s, ridgeEnds.top / 2 + 0.4, ridgeEnds.cz + ridgeEnds.uz * d * s, 0.8, ridgeEnds.top + 0.8, 1.0, Math.atan2(ridgeEnds.ux, ridgeEnds.uz), C('#8e4a36'), trim);
  }
  // Front porch facing the street.
  const [cx, cz] = ringCentroid(r);
  const rd = nearRoad(cx, cz);
  if (!rd) return;
  const n = r.length / 2;
  let best = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = r[2 * i], az = r[2 * i + 1], bx = r[2 * j], bz = r[2 * j + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 4) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
    const facing = (rd.px - mx) * nx + (rd.pz - mz) * nz;
    if (facing <= 0) continue;
    const d = Math.hypot(rd.px - mx, rd.pz - mz) - facing * 0.5;
    if (!best || d < best.d) best = { d, mx, mz, nx, nz, L, tx: -nz, tz: nx };
  }
  if (!best) return;
  const e = best, ang = Math.atan2(e.nx, e.nz);
  const W = type === 'colonial' ? Math.min(3.4, e.L - 1) : type === 'tudor' ? Math.min(2.4, e.L - 1) : Math.min(e.L - 0.8, 9.5);
  const D = type === 'colonial' ? 1.8 : type === 'tudor' ? 1.3 : 2.6;
  const at = (along, out) => [e.mx + e.tx * along + e.nx * out, e.mz + e.tz * along + e.nz * out];
  const floorC = C('#8f8a84'), white = C('#f6f2e8'), brick = C('#8e4a36');
  const [fx, fz] = at(0, D / 2);
  addBox(B, fx, 0.3, fz, W, 0.6, D, ang, floorC, trim);                              // porch floor
  const [sx, sz] = at(0, D + 0.35); addBox(B, sx, 0.2, sz, Math.min(2, W), 0.4, 0.7, ang, floorC, trim);   // steps
  const roofY = type === 'colonial' ? 3.4 : 3.0;
  const [rx, rz] = at(0, D / 2 - 0.1);
  addBox(B, rx, roofY + 0.12, rz, W + 0.5, 0.24, D + 0.5, ang, roof, trim);          // porch roof
  addBox(B, rx, roofY - 0.05, rz, W + 0.4, 0.14, D + 0.35, ang, white, trim);       // fascia
  const cols = type === 'craft' || type === 'brickbung' ? Math.max(2, Math.round(W / 3.2) + 1) : 2;
  for (let i = 0; i < cols; i++) {
    const along = cols === 1 ? 0 : -W / 2 + 0.3 + i * (W - 0.6) / (cols - 1);
    const [qx, qz] = at(along, D - 0.25);
    if (type === 'craft' || type === 'brickbung') {
      addBox(B, qx, 0.6 + 0.55, qz, 0.6, 1.1, 0.6, ang, brick, trim);               // brick pier
      addBox(B, qx, 1.7 + (roofY - 1.7) / 2, qz, 0.34, roofY - 1.7, 0.34, ang, white, trim);  // tapered post
      addBox(B, qx, 1.75, qz, 0.44, 0.1, 0.44, ang, white, trim);
    } else addBox(B, qx, 0.6 + (roofY - 0.6) / 2, qz, 0.26, roofY - 0.6, 0.26, ang, white, trim);
  }
  if (type === 'craft' || type === 'colonial') {   // railings either side of the steps
    for (const sgn of [-1, 1]) {
      const len = W / 2 - 1.1; if (len < 0.6) continue;
      const [qx, qz] = at(sgn * (1.1 + len / 2), D - 0.25);
      addBox(B, qx, 1.5, qz, len, 0.08, 0.1, ang, white, trim);
      addBox(B, qx, 0.75, qz, len, 0.06, 0.06, ang, white, trim);
    }
  }
  // Front walk to the street.
  const walkLen = Math.max(0, best.d - (rd.w || 7) / 2 - D - 0.7);
  if (walkLen > 0.5) { const [wx, wz] = at(0, D + 0.7 + walkLen / 2); addBox(B, wx, 0.03, wz, 1.2, 0.06, walkLen, ang, C('#b9b1a3'), trim); }
  // Porch footprint blocks the player (the walk and steps stay open).
  const c1 = at(-W / 2, 0), c2 = at(W / 2, 0), c3 = at(W / 2, D), c4 = at(-W / 2, D);
  rings.push([...c1, ...c2, ...c3, ...c4]);
}

// extra: Map of building id -> 1 party house, 2 late-night party house, 3 storefront (bars and shops).
export function buildBuildings(world, skip = new Set(), extra = new Map(), styles = new Map()) {
  const chunks = new Map();
  const CH = 250;
  const nearRoad = roadIndex(world), rings = [];
  for (const b of world.buildings) {
    if (skip.has(b.id)) continue;
    const r = b.ring;
    let cx = 0, cz = 0; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1]; }
    cx /= r.length / 2; cz /= r.length / 2;
    const key = `${Math.floor(cx / CH)},${Math.floor(cz / CH)}`;
    if (!chunks.has(key)) chunks.set(key, new Batch());
    const B = chunks.get(key);
    B.cur = extra.get(b.id) || 0;
    const st = styles.get(b.id);
    const [wall, trim, roof, flat] = st ? [C(st.wall), C(st.trim), C(st.roof), C(st.roof)] : facadeColors(b);
    // Per-building jitter so neighbours differ a little.
    const j = 0.94 + ((b.id * 2654435761) >>> 0) % 1000 / 1000 * 0.12;
    wall.multiplyScalar(j);
    const kind = st ? st.kind : b.cls === 3 ? 3 : b.cls;
    const fw = FACADE[kind] || FACADE[2];
    const win = [fw[0], fw[1], fw[2], fw[3]];
    const area = polyArea(r);
    let roofType = b.roof;
    let obb = null;
    if (b.cls === 1 && !st) { B.cur = extra.get(b.id) || 0; buildHouse(B, b, nearRoad, rings); continue; }
    if (st && (st.roofType === 'tile' || st.roofType === 'metal') && b.cls !== 3) {
      // Hipped roof on any footprint: slopes from the eaves up to an inset ring, then a flat crown.
      addWalls(B, r, 0, b.h, wall, trim, kind, win);
      addInsetRoof(B, r, b.h, roof, trim);
      continue;
    }
    if (roofType) {
      obb = obbOf(r);
      if (!obb || area / obb.area < (roofType === 1 ? 0.72 : 0.8)) roofType = 0;
    }
    if (roofType === 0) {
      const parapet = b.h > 4.5 ? 0.9 : 0.25;
      addWalls(B, r, 0, b.h + parapet, wall, trim, kind, win);
      for (const h of b.holes) addWalls(B, h, 0, b.h + parapet, wall, trim, kind, win, 0, true);
      addCap(B, r, b.h, flat, trim, b.holes);
    } else {
      addWalls(B, r, 0, b.h, wall, trim, kind, win);
      addCap(B, r, b.h - 0.05, roof, trim);
      const p = obb.pts;
      const e0 = Math.hypot(p[2] - p[0], p[3] - p[1]), e1 = Math.hypot(p[4] - p[2], p[5] - p[3]);
      const S = Math.min(e0, e1);
      const rise = roofType === 1 ? Math.min(S * 0.42, 5) : Math.min(S * 0.3, 7);
      addPitchedRoof(B, p, b.h, roofType === 2, roof, wall, trim, rise, roofType === 1 ? 0.45 : 0.7);
    }
  }
  const mat = facadeMaterial();
  const group = new THREE.Group(); group.name = 'buildings';
  for (const B of chunks.values()) {
    const m = new THREE.Mesh(B.geometry(), mat);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }
  group.userData.rings = rings;
  return group;
}

export function facadeMaterial() {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights]);
  Object.assign(uniforms, U);
  return new THREE.ShaderMaterial({
    uniforms, lights: true,
    vertexShader: `${SHADOW_VERT_PARS}
      attribute vec3 color; attribute vec3 aTrim; attribute vec4 aWall; attribute vec4 aWin; attribute float aExtra;
      varying vec3 vWorld, vN, vCol, vTrim; varying vec4 vWall, vWin; varying float vExtra;
      void main() {
        ${SHADOW_VERT_MAIN}
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz; vN = normalize(mat3(modelMatrix) * normal);
        vCol = color; vTrim = aTrim; vWall = aWall; vWin = aWin; vExtra = aExtra;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `${SHADOW_FRAG_PARS}${GLSL_COMMON}
      varying vec3 vWorld, vN, vCol, vTrim; varying vec4 vWall, vWin; varying float vExtra;
      uniform float uParty;
      vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
      void main() {
        vec3 n = normalize(vN);
        vec3 alb = vCol;
        vec3 emit = vec3(0.0);
        float kind = vWall.w;
        float y = vWorld.y - vWall.y, top = vWall.z - vWall.y;
        if (kind < 3.5 || kind > 5.5) {
          // Wall: gentle vertical gradient, base course, eave band, procedural windows.
          alb *= mix(0.86, 1.05, smoothstep(0.0, max(top, 1.0), y));
          float brick = noiseAt(vec2(vWall.x * 0.9, vWorld.y * 2.6) * 0.25);
          alb *= 0.94 + 0.1 * brick;
          if (y < 0.55) alb = mix(alb, vTrim * 0.62, 0.7);
          if (top - y < 0.5 && top > 3.0) alb = vTrim;
          float fh = vWin.x, sp = vWin.y;
          bool shop = vExtra > 2.5 && y < 4.4 && top > 4.0;
          if (shop) {
            // Storefront: a glass band with mullions, a door, and a coloured awning above.
            float m = fract(vWall.x / 3.0);
            float cellS = floor(vWall.x / 3.0);
            bool glass = y > 0.45 && y < 3.2 && m > 0.06 && m < 0.94;
            if (y > 3.3 && y < 3.85) {
              float a = ihash(vec2(floor(vWall.z * 3.0), 7.0));
              alb = a < 0.25 ? vec3(0.17, 0.05, 0.33) : a < 0.5 ? vec3(0.85, 0.6, 0.05) : a < 0.75 ? vec3(0.45, 0.07, 0.07) : vec3(0.05, 0.2, 0.12);
              alb *= 0.8 + 0.2 * step(0.5, fract(vWall.x * 1.2));
            } else if (glass) {
              alb = vec3(0.09, 0.1, 0.12);
              float h = ihash(vec2(cellS, floor(vWall.z * 5.0)));
              float gy = (y - 0.45) / 2.75;
              vec3 warm = mix(vec3(1.0, 0.55, 0.25), vec3(0.85, 0.35, 0.9), step(0.7, h));
              emit = warm * (0.05 + 0.7 * uNight) * (0.45 + 0.55 * gy) * (0.6 + 0.5 * h);
              emit *= 0.7 + 0.3 * step(0.45, fract(vWall.x * 0.8 + h * 3.0));   // people and shelves inside
            } else alb = vTrim * 0.7;
          }
          if (kind > 5.5) {
            // Researched campus styles.
            float ww = vWin.z, wh = vWin.w;
            float fl = floor(y / fh), fy = fract(y / fh) * fh;
            float cx = vWall.x / sp, cell = floor(cx), fx = (fract(cx) - 0.5) * sp;
            bool inBody = y > 0.6 && y < top - 0.7;
            bool glass = false; float gy = 0.0;
            if (kind < 6.5) {            // historic: stone water table and cornice, 6-over-6 sash windows
              if (y < 0.9) alb = vTrim * 0.86;
              if (top - y < 0.75) alb = vTrim;
              float y0 = 1.0;
              bool win = abs(fx) < ww * 0.5 && fy > y0 && fy < y0 + wh && inBody;
              bool fr = abs(fx) < ww * 0.5 + 0.1 && fy > y0 - 0.1 && fy < y0 + wh + 0.1 && inBody;
              bool stone = abs(fx) < ww * 0.5 + 0.2 && ((fy > y0 - 0.24 && fy < y0 - 0.1) || (fy > y0 + wh + 0.1 && fy < y0 + wh + 0.34)) && inBody;
              if (stone) alb = vTrim;
              if (fr) alb = vec3(0.92, 0.91, 0.88);
              if (win) { glass = true; gy = (fy - y0) / wh;
                if (abs(fx) < 0.035 || abs(fy - (y0 + wh * 0.5)) < 0.04 || abs(abs(fx) - ww * 0.25) < 0.02 || abs(fy - (y0 + wh * 0.25)) < 0.02 || abs(fy - (y0 + wh * 0.75)) < 0.02) { glass = false; alb = vec3(0.92, 0.91, 0.88); } }
            } else if (kind < 7.5) {     // Joyner: red brick with a deep cream band at every floor and a thin one between,
              // a cream stone base, windows in pairs between brick piers (Commons clock-tower photos)
              float fy2 = fract(y / fh) * fh;
              if (y < 1.2) alb = vTrim * 0.95;
              else if (fy2 < 0.55 || abs(fy2 - fh * 0.55) < 0.12) alb = vTrim;
              float bay = fract(vWall.x / 7.2) * 7.2;
              bool pair = (bay > 1.3 && bay < 2.6) || (bay > 3.0 && bay < 4.3);
              if (pair && fy2 > 0.95 && fy2 < 0.95 + wh && y > 1.2 && y < top - 0.8) { glass = true; gy = (fy2 - 0.95) / wh; }
            } else if (kind < 8.5) {     // mid-century: concrete floor bands, ribbon windows
              if (fy < 0.55 || top - y < 0.8) alb = vTrim;
              else if (fy > 1.0 && fy < 1.0 + wh && inBody) { if (fract(vWall.x / sp) > 0.07) { glass = true; gy = (fy - 1.0) / wh; } else alb = vTrim * 0.92; }
            } else if (kind < 9.5) {     // glass curtain wall with brick piers
              float pier = fract(vWall.x / 9.0);
              if (top - y < 0.7) alb = vTrim;
              else if (pier > 0.13 && y > 0.4) {
                float mx = fract(vWall.x / 1.5), my = fract(y / 1.2);
                if (mx < 0.05 || my < 0.05) alb = vec3(0.5, 0.52, 0.55); else { glass = true; gy = fract(y / fh); }
              }
            } else if (kind < 10.5) {    // tan cast-stone panels over a glass ground floor
              if (fract(vWall.x / 1.6) < 0.02 || fract(y / 0.8) < 0.035) alb *= 0.88;
              if (y < 4.6) {
                float pier = fract(vWall.x / 9.0);
                if (pier < 0.13) alb = vec3(0.58, 0.24, 0.17);
                else if (fract(vWall.x / 1.5) < 0.05 || abs(y - 2.5) < 0.05) alb = vec3(0.5, 0.52, 0.55);
                else { glass = true; gy = y / 4.6; }
              } else if (abs(fx) < ww * 0.5 && fy > 0.8 && fy < 0.8 + wh && y < top - 0.8) { glass = true; gy = (fy - 0.8) / wh; }
              if (top - y < 0.6) alb = vTrim;
            } else if (kind < 11.5) {    // College Hill: brick, cream top floor, dark base
              if (y > top - 3.8) alb = vTrim; else if (y < 1.0) alb = vec3(0.3, 0.2, 0.16);
              bool fr = abs(fx) < ww * 0.5 + 0.08 && fy > 0.82 && fy < 0.98 + wh && inBody;
              if (fr) alb = vec3(0.92);
              if (abs(fx) < ww * 0.5 && fy > 0.9 && fy < 0.9 + wh && inBody) { glass = true; gy = (fy - 0.9) / wh; }
            } else if (kind > 21.5) {     // West End Dining: brick piers banded in cream stone, tall windows between
              float pier = fract(vWall.x / 4.6) * 4.6;
              bool isPier = pier < 1.1;
              if (isPier && (fract(y / 1.3) < 0.18 || y < 0.6)) alb = vTrim;
              if (!isPier && y > 0.5 && y < top - 1.0) {
                if (abs(y - 3.4) < 0.25 || top - y < 1.4) alb = vTrim;
                else if (fract(vWall.x / 1.15) < 0.06 || abs(y - 1.8) < 0.04) alb = vec3(0.92);
                else { glass = true; gy = y / top; }
              }
              if (top - y < 0.5) alb = vTrim;
            } else if (kind > 20.5) {     // Fletcher: tan brick, white band at each floor, window + cream panel columns
              float fy2 = fract(y / fh) * fh;
              if (fy2 < 0.22 && y > 1.0) alb = vTrim;
              float c2 = fract(vWall.x / sp) * sp;
              if (c2 > 1.4 && c2 < 2.4 && y > 1.0 && y < top - 0.4) {
                if (fy2 > 0.3 && fy2 < 1.3) alb = vec3(0.9, 0.88, 0.82);                         // cream panel below
                else if (fy2 >= 1.3 && fy2 < 2.85) { glass = true; gy = (fy2 - 1.3) / 1.55; if (fy2 > 2.55 && abs(c2 - 1.9) < 0.3) { glass = false; alb = vec3(0.93); } }  // window, AC unit at top
              }
              if (top - y < 0.35) alb = vec3(0.86);
            } else if (kind > 19.5) {     // West End high-rises: red brick, cream brick top floors, white cornice,
              // cream brick piers every few bays, a glass ground floor and a stone base
              float topBand = top - 9.5;
              float pierX = fract(vWall.x / 15.5) * 15.5;
              bool cream = y > topBand || pierX < 1.6;
              if (cream) alb = vTrim * (0.95 + 0.05 * noiseAt(vec2(vWall.x, y) * 0.3));
              if (abs(y - topBand) < 0.25 || top - y < 0.9) alb = vec3(0.95, 0.95, 0.93);
              if (y < 4.4) {
                alb = vec3(0.55, 0.53, 0.5);
                float bay = fract(vWall.x / 6.0) * 6.0;
                if (bay > 0.7 && y > 0.4 && y < 3.9) { if (fract(vWall.x / 1.5) < 0.05 || abs(y - 2.6) < 0.05) alb = vec3(0.85); else { glass = true; gy = y / 4.4; } }
              } else if (abs(fx) < ww * 0.5 && fy > 0.9 && fy < 0.9 + wh && y < top - 1.2) {
                glass = true; gy = (fy - 0.9) / wh;
                if (fy > 0.9 + wh - 0.38 && abs(fx) < ww * 0.32) { glass = false; alb = vec3(0.92); }   // window AC unit
              }
            } else if (kind > 18.5) {     // 1970s arts buildings: blank brick, a concrete fascia, sparse tall slits
              if (top - y < 1.4) alb = vTrim;
              else if (y < 0.6) alb = vTrim * 0.85;
              float sl = fract(vWall.x / 9.0) * 9.0;
              if (sl > 4.2 && sl < 4.9 && y > 1.0 && y < top - 2.0) { glass = true; gy = y / top; }
            } else if (kind > 17.5) {     // Brewster: a concrete walkway slab and rail at every floor, recessed doors and windows
              float fy2 = fract(y / fh) * fh;
              if (fy2 < 0.35) alb = vTrim;                                          // slab edge
              else if (fy2 > 0.35 && fy2 < 1.25) alb = mix(vTrim * 0.9, vec3(0.2), step(0.5, fract(vWall.x / 0.18)) * 0.25);  // rail
              else if (abs(fx) < ww * 0.5 && fy2 > 1.25 && fy2 < 1.25 + wh && inBody) { glass = true; gy = (fy2 - 1.25) / wh; }
              else alb *= 0.8;                                                      // in the shade of the walkway above
            } else if (kind > 15.5) {     // white panels, full-height glass bands
              if (fract(vWall.x / 3.0) < 0.012 || fract(y / 1.1) < 0.02) alb *= 0.93;
              float bnd = fract(vWall.x / 24.0);
              if (bnd > 0.25 && bnd < 0.85 && y > 0.4 && y < top - 1.2) { if (fract(vWall.x / 1.5) < 0.04 || fract(y / 1.4) < 0.04) alb = vec3(0.75); else { glass = true; gy = fract(y / fh); } }
            } else if (kind > 12.5) {     // houses
              float y0 = 0.9;
              bool win = abs(fx) < ww * 0.5 && fy > y0 && fy < y0 + wh && inBody;
              bool fr = abs(fx) < ww * 0.5 + 0.09 && fy > y0 - 0.09 && fy < y0 + wh + 0.09 && inBody;
              if (kind < 14.5) {
                alb *= 0.9 + 0.1 * smoothstep(0.0, 0.16, fract(y / 0.2));           // lap siding / clapboard
                if (y < 0.55) alb = vec3(0.42, 0.2, 0.15);                           // brick foundation
                if (top - y < 0.25) alb = vTrim;
              } else {
                float row = floor(y / 0.075), fwb = fwidth(y) * 20.0;
                float mortar = max(step(fract(y / 0.075), 0.12), step(fract(vWall.x / 0.21 + 0.5 * mod(row, 2.0)), 0.05));
                alb = mix(alb * (0.92 + 0.12 * ihash(vec2(row, floor(vWall.x / 0.21)))), vec3(0.72, 0.68, 0.6), mortar * 0.6 * (1.0 - clamp(fwb, 0.0, 1.0)));
                if (top - y < 0.3) alb = vTrim;
              }
              if (kind > 13.5 && kind < 14.5 && abs(abs(fx) - ww * 0.5 - 0.33) < 0.24 && fy > y0 && fy < y0 + wh && inBody) {
                // Louvered shutters in a dark green, black or navy.
                float sh = ihash(vec2(floor(vWall.z * 3.0), 3.0));
                alb = (sh < 0.4 ? vec3(0.07, 0.13, 0.09) : sh < 0.7 ? vec3(0.05, 0.05, 0.06) : vec3(0.06, 0.08, 0.15)) * (0.85 + 0.15 * step(0.5, fract(fy * 9.0)));
              }
              if (fr) alb = vTrim;
              if (win) {
                glass = true; gy = (fy - y0) / wh;
                float t = (fy - y0) / wh;
                bool bar = false;
                if (kind < 13.5) bar = t > 0.62 && (abs(fx) < 0.025 || abs(abs(fx) - ww * 0.25) < 0.02) || abs(t - 0.6) < 0.025;   // 3-over-1
                else if (kind < 14.5) bar = abs(fx) < 0.03 || abs(abs(fx) - ww * 0.25) < 0.02 || abs(t - 0.5) < 0.03 || abs(t - 0.25) < 0.015 || abs(t - 0.75) < 0.015; // 6-over-6
                else bar = abs(fx) < 0.03 || abs(t - 0.33) < 0.02 || abs(t - 0.66) < 0.02;   // casement
                if (bar) { glass = false; alb = vTrim; }
              }
            } else {                      // beige tower
              if (abs(fx) < ww * 0.5 && fy > 0.8 && fy < 0.8 + wh && inBody && fract(vWall.x / 40.0) > 0.06) { glass = true; gy = (fy - 0.8) / wh; }
            }
            if (glass) {
              float h = ihash(vec2(cell * 1.37 + floor(vWall.z * 7.0), fl * 3.1 + 0.5));
              bool big = (kind > 8.5 && kind < 10.5) || (kind > 15.5 && kind < 16.5);
              alb = mix(vec3(0.07, 0.085, 0.10), vec3(0.17, 0.19, 0.22), gy);
              if (big) alb = mix(alb, uSkyMid * 0.55 + 0.03, 0.35 * (1.0 - uNight));
              emit = vec3(1.0, 0.62, 0.28) * step(big ? 0.25 : 0.42, h) * uNight * (0.6 + 0.5 * h);
              bool partyW = (vExtra > 0.5 && vExtra < 1.5) || (vExtra > 1.5 && vExtra < 2.5 && uParty > 0.5);
              if (partyW) emit = hue(fract(uTime * 0.12 + cell * 0.21 + fl * 0.37)) * uNight * 1.15;
            }
          }
          if (fh > 0.0 && top > 2.6 && !shop && kind < 5.5) {
            float fl = floor(y / fh), fy = fract(y / fh) * fh;
            float cx = vWall.x / sp, cell = floor(cx), fx = (fract(cx) - 0.5) * sp;
            float y0 = kind > 2.5 ? 1.4 : (kind > 0.5 && kind < 1.5 ? 0.9 : 1.0);
            bool inW = abs(fx) < vWin.z * 0.5 && fy > y0 && fy < y0 + vWin.w && y > 0.6 && y < top - 0.75;
            // Round-headed windows on the big halls.
            if (kind > 2.5 && inW) { float ax = fx / (vWin.z * 0.5); inW = fy < y0 + vWin.w - 0.9 || (fy - (y0 + vWin.w - 0.9)) < 0.9 * sqrt(max(0.0, 1.0 - ax * ax)); }
            bool frame = abs(fx) < vWin.z * 0.5 + 0.12 && fy > y0 - 0.14 && fy < y0 + vWin.w + 0.14 && y > 0.6 && y < top - 0.75;
            if (frame) alb = vTrim * 0.95;
            if (inW) {
              float h = ihash(vec2(cell * 1.37 + floor(vWall.z * 7.0), fl * 3.1 + 0.5));
              alb = mix(vec3(0.075, 0.085, 0.10), vec3(0.16, 0.18, 0.21), fy / (y0 + vWin.w));
              float on = step(0.42, h);
              emit = vec3(1.0, 0.62, 0.28) * on * uNight * (0.7 + 0.6 * h);
              // Party houses: every window glows and cycles colour after dark.
              bool party = (vExtra > 0.5 && vExtra < 1.5) || (vExtra > 1.5 && vExtra < 2.5 && uParty > 0.5);
              if (party) emit = hue(fract(uTime * 0.12 + cell * 0.21 + fl * 0.37)) * uNight * 1.15;
            }
          }
        } else if (kind < 4.5) {
          // Roof: faint tile rows on slopes, gravel speckle on flats.
          float rows = abs(n.y) < 0.97 ? 0.92 + 0.08 * step(0.5, fract(vWorld.y * 3.2)) : 0.9 + 0.15 * noiseAt(vWorld.xz * 0.3);
          alb *= rows;
        }
        vec3 col = twoTone(alb, n, getShadowMask());
        col = applyFog(col, vWorld);
        gl_FragColor = vec4(tone(col) + emit, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

// ------------------------------------------------------------------ water polygons (sit just above the ground paint)
export function buildWater(world) {
  const geos = [];
  for (const a of world.areas) {
    if (a.k !== 'water') continue;
    const shape = new THREE.Shape(); const r = a.ring;
    shape.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) shape.lineTo(r[i], r[i + 1]);
    for (const h of a.holes) { const p = new THREE.Path(); p.moveTo(h[0], h[1]); for (let i = 2; i < h.length; i += 2) p.lineTo(h[i], h[i + 1]); shape.holes.push(p); }
    const g = new THREE.ShapeGeometry(shape); g.rotateX(Math.PI / 2); g.translate(0, 0.05, 0);
    geos.push(g.toNonIndexed ? g.toNonIndexed() : g);
  }
  if (!geos.length) return null;
  geos.forEach((g) => { g.deleteAttribute('uv'); });
  const geo = mergeGeometries(geos);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights]);
  Object.assign(uniforms, U, { uWater: { value: C(PALETTE.water) } });
  const mat = new THREE.ShaderMaterial({
    uniforms, lights: true, side: THREE.DoubleSide,
    vertexShader: `${SHADOW_VERT_PARS} varying vec3 vWorld; void main() { ${SHADOW_VERT_MAIN} vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `${SHADOW_FRAG_PARS}${GLSL_COMMON}
      uniform vec3 uWater; varying vec3 vWorld;
      void main() {
        vec3 view = normalize(vWorld - cameraPosition);
        float fres = pow(1.0 - abs(view.y), 3.0);
        float rip = noiseAt(vWorld.xz * 0.04 + vec2(uTime * 0.012, uTime * 0.007)) * 0.6 + noiseAt(vWorld.xz * 0.13 - uTime * 0.01) * 0.4;
        vec3 sky = mix(uSkyMid, horizonColor(view), 0.6);
        vec3 alb = mix(uWater * (0.85 + 0.3 * rip), sky, 0.25 + 0.5 * fres);
        vec3 col = twoTone(alb, vec3(0.0, 1.0, 0.0), getShadowMask());
        float glint = pow(max(dot(reflect(view, vec3(0.0, 1.0, 0.0)), uSunDir), 0.0), 120.0) * step(0.62, rip);
        col += uSunColor * glint * 2.0 * (1.0 - uNight);
        col = applyFog(col, vWorld);
        gl_FragColor = vec4(tone(col), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.name = 'water';
  return m;
}

// ------------------------------------------------------------------ trees
export function colored(geo, hex, shadeFn) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  geo.deleteAttribute('uv');
  const c = C(hex), pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = shadeFn ? shadeFn(pos.getX(i), pos.getY(i), pos.getZ(i)) : 1;
    col[3 * i] = c.r * k; col[3 * i + 1] = c.g * k; col[3 * i + 2] = c.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export function treeGeometries() {
  // Live oak / willow oak: a short trunk, two limbs and a layered crown of clusters.
  const oakParts = [];
  oakParts.push(colored(new THREE.CylinderGeometry(0.22, 0.38, 4.2, 6, 1).translate(0, 2.1, 0), PALETTE.trunk));
  oakParts.push(colored(new THREE.CylinderGeometry(0.1, 0.18, 3.2, 5).rotateZ(0.7).translate(1.0, 4.6, 0), PALETTE.trunk));
  oakParts.push(colored(new THREE.CylinderGeometry(0.1, 0.18, 3.0, 5).rotateZ(-0.6).rotateY(2).translate(-0.6, 4.5, 0.7), PALETTE.trunk));
  const blobs = [[0, 7.2, 0, 3.1], [2.3, 6.3, 0.6, 2.3], [-2.0, 6.5, 1.1, 2.2], [0.6, 6.0, -2.2, 2.3], [-1.2, 8.3, -0.9, 2.0], [1.4, 8.4, 1.3, 1.8], [-2.3, 5.8, -1.4, 1.7]];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, r > 3 ? 1 : 0); g.scale(1, 0.78, 1); g.translate(x, y, z);
    oakParts.push(colored(g, PALETTE.oak, (px, py, pz) => {
      // Darker toward the crown's heart and underside, lighter on the outer top.
      const d = Math.hypot(px, (py - 7) * 1.2, pz) / 4.2;
      return 0.62 + 0.45 * Math.min(1, d) + 0.12 * Math.max(0, (py - 6.5) / 3);
    }));
  }
  const oak = mergeGeometries(oakParts);
  // Loblolly pine: a tall bare trunk with a high, ragged crown.
  const pineParts = [colored(new THREE.CylinderGeometry(0.16, 0.32, 13, 6).translate(0, 6.5, 0), '#7a5538')];
  const tufts = [[0, 14.6, 0, 2.6, 3.2], [1.3, 12.6, 0.4, 2.0, 2.4], [-1.2, 12.9, -0.6, 2.1, 2.4], [0.3, 11.3, -1.3, 1.8, 2.0], [-0.7, 16.2, 0.5, 1.5, 2.2]];
  for (const [x, y, z, r, h] of tufts) {
    const g = new THREE.IcosahedronGeometry(r, 0); g.scale(1, h / r * 0.5, 1); g.translate(x, y, z);
    pineParts.push(colored(g, PALETTE.pine, (px, py, pz) => 0.7 + 0.35 * Math.min(1, Math.hypot(px, pz) / 2.4) + 0.1 * Math.max(0, (py - 13) / 3)));
  }
  const pine = mergeGeometries(pineParts);
  return { oak, pine };
}

// Hide whole tree chunks beyond range (they are fogged out by then anyway).
export function cullTrees(group, x, z, range) {
  for (const im of group.children) { const c = im.userData.c; im.visible = Math.hypot(c[0] - x, c[1] - z) < range + 360; }
}

export function buildTrees(world, detail = 1) {
  const { oak, pine } = treeGeometries();
  const mat = litMaterial({ vertexColors: true, instTint: true, wind: true });
  const CH = 500;
  const buckets = new Map();
  const t = world.trees;
  for (let i = 0; i < t.length; i += 4) {
    const x = t[i] / 10, z = t[i + 1] / 10, sp = t[i + 2], s = t[i + 3] / 100;
    const h = ((i * 2654435761) >>> 0) / 4294967296;
    if (h > detail) continue;
    const key = `${Math.floor(x / CH)},${Math.floor(z / CH)},${sp}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push([x, z, s, h]);
  }
  const group = new THREE.Group(); group.name = 'trees';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color(), hsl = {};
  for (const [key, list] of buckets) {
    const sp = +key.split(',')[2];
    const im = new THREE.InstancedMesh(sp ? pine : oak, mat, list.length);
    const tints = new Float32Array(list.length * 3);
    list.forEach(([x, z, s, h], i) => {
      e.set(0, h * 6.283, 0); q.setFromEuler(e);
      const ss = sp ? s * (0.95 + h * 0.3) : s;
      sc.set(ss * (0.9 + 0.2 * ((h * 7.3) % 1)), ss, ss * (0.9 + 0.2 * ((h * 3.1) % 1)));
      m4.compose(p.set(x, 0, z), q, sc); im.setMatrixAt(i, m4);
      // Per-tree hue, value and saturation jitter.
      tint.setRGB(1, 1, 1).getHSL(hsl);
      tint.setHSL(0.08 + ((h * 13.7) % 1 - 0.5) * 0.06, 0.25 * ((h * 5.3) % 1), 0.5);
      const v = 0.88 + 0.24 * ((h * 9.1) % 1);
      tints[3 * i] = (0.95 + 0.1 * ((h * 4.7) % 1)) * v; tints[3 * i + 1] = v; tints[3 * i + 2] = (0.9 + 0.1 * ((h * 2.9) % 1)) * v;
    });
    im.geometry = im.geometry.clone();
    im.geometry.setAttribute('iTint', new THREE.InstancedBufferAttribute(tints, 3));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = true; im.receiveShadow = true;
    const [cx, cz] = key.split(',').map(Number);
    im.userData.c = [(cx + 0.5) * CH, (cz + 0.5) * CH];
    group.add(im);
  }
  return group;
}

// ------------------------------------------------------------------ places (banners, map labels)
export class Places {
  constructor(places, bounds) {
    this.places = places; this.cell = 60; this.b = bounds;
    this.nx = Math.ceil((bounds.x1 - bounds.x0) / this.cell); this.nz = Math.ceil((bounds.z1 - bounds.z0) / this.cell);
    this.grid = new Array(this.nx * this.nz).fill(null).map(() => []);
    places.forEach((p, idx) => {
      let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
      for (let i = 0; i < p.ring.length; i += 2) { a = Math.min(a, p.ring[i]); b = Math.max(b, p.ring[i]); c = Math.min(c, p.ring[i + 1]); d = Math.max(d, p.ring[i + 1]); }
      p.bb = [a, b, c, d];
      for (let x = Math.max(0, Math.floor((a - bounds.x0) / this.cell)); x <= Math.min(this.nx - 1, Math.floor((b - bounds.x0) / this.cell)); x++)
        for (let z = Math.max(0, Math.floor((c - bounds.z0) / this.cell)); z <= Math.min(this.nz - 1, Math.floor((d - bounds.z0) / this.cell)); z++)
          this.grid[z * this.nx + x].push(idx);
    });
  }
  // Smallest named place containing (x, z), optionally limited to an importance level.
  at(x, z, maxImp = 9) {
    const gx = Math.floor((x - this.b.x0) / this.cell), gz = Math.floor((z - this.b.z0) / this.cell);
    if (gx < 0 || gz < 0 || gx >= this.nx || gz >= this.nz) return null;
    let best = null;
    for (const idx of this.grid[gz * this.nx + gx]) {
      const p = this.places[idx];
      if (p.imp > maxImp || x < p.bb[0] || x > p.bb[1] || z < p.bb[2] || z > p.bb[3]) continue;
      if (pointInRing(x, z, p.ring) && (!best || p.area < best.area)) best = p;
    }
    return best;
  }
}

export function pointInRing(x, z, r) {
  let inside = false;
  for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) {
    const xi = r[2 * i], zi = r[2 * i + 1], xj = r[2 * j], zj = r[2 * j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function ringCentroid(r) {
  let x = 0, z = 0; const n = r.length / 2;
  for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; }
  return [x / n, z / n];
}

// Paint warm light pools (x, z, radius, strength) into a small texture the ground reads at night.
export function paintLightMap(world, groundMesh, lights) {
  const { x0, z0, x1, z1 } = world.bounds;
  const s = 1024 / Math.max(x1 - x0, z1 - z0);
  const cv = document.createElement('canvas'); cv.width = Math.round((x1 - x0) * s); cv.height = Math.round((z1 - z0) * s);
  const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
  g.globalCompositeOperation = 'lighter';
  for (const [x, z, r, k] of lights) {
    const px = (x - x0) * s, pz = (z - z0) * s, pr = Math.max(1.5, r * s);
    const gr = g.createRadialGradient(px, pz, 0, px, pz, pr);
    gr.addColorStop(0, `rgba(255,170,90,${0.55 * k})`); gr.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = gr; g.fillRect(px - pr, pz - pr, 2 * pr, 2 * pr);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace;
  groundMesh.material.uniforms.uLight.value = tex;
}

// ------------------------------------------------------------------ roads and paths as crisp geometry
// Ribbons with miter joins and round end caps; u runs across (-1..1), v along (metres). Parking lots too.
export function buildRoads(world, places = null) {
  const onCampus = (x, z) => { const p = places && places.at(x, z, 0); return !!(p && /ECU|East Carolina/.test(p.name)); };
  // info: kind (0 road, 1 walk, 2 sidewalk, 3 parking, 4 brick walk, 5 plaza, 6 crosswalk), width,
  // and the distance along the road of the junctions before/after this segment (markings stop there).
  // Layers are drawn in order without depth writes, so overlapping pieces never z-fight (that showed as white
  // speckle where roads overlap at junctions): parking, roads, walks, crosswalks, plazas.
  const layers = [0, 1, 2, 3, 4].map(() => ({ pos: [], uv: [], info: [] }));
  const layerOf = (k) => { const b = k % 10; return b === 3 ? 0 : b === 0 ? 1 : b === 6 ? 3 : b === 5 ? 4 : 2; };
  let J0 = -1e6, J1 = 1e6;
  const push = (x, y, z, u, v, k, w) => { const L = layers[layerOf(k)]; L.pos.push(x, y, z); L.uv.push(u, v); L.info.push(k, w, J0, J1); };
  // Junctions: road vertices shared by two or more roads (OSM roads share nodes where they meet).
  const jkey = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2);
  const jcount = new Map();
  for (const r of world.roads) {
    if (r.k !== 'road') continue;
    const seen = new Set();
    for (let i = 0; i < r.pts.length; i += 2) { const kk = jkey(r.pts[i], r.pts[i + 1]); if (!seen.has(kk)) { seen.add(kk); jcount.set(kk, (jcount.get(kk) || 0) + 1); } }
  }
  const nearRoad = roadIndex(world);
  world.roads.forEach((r, ri) => {
    const p = r.pts, n = p.length / 2;
    if (n < 2) return;
    const mi = Math.floor(n / 2);
    // Campus walks and sidewalks are red brick pavers; elsewhere concrete.
    const k = r.k === 'road' ? 0 : onCampus(p[2 * mi], p[2 * mi + 1]) ? 4 : r.k === 'side' ? 2 : 1;
    const hw = r.w / 2;
    // Every road gets its own height so overlapping roads at a junction never z-fight (that flickered
    // as white speckle); walks sit above all roads, crosswalks above walks.
    const y = k === 0 ? 0.02 + (ri % 60) * 0.0004 : 0.05 + (ri % 9) * 0.0015;
    // Each segment is its own straight strip (no mitred corners: sharp mitres folded over and squeezed the
    // lane markings into speckle); bends get a round plain join instead.
    const V = [0];
    for (let i = 1; i < n; i++) V.push(V[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]));
    const L = [], R = [], L2 = [], R2 = [];
    for (let i = 0; i < n - 1; i++) {
      const dx = p[2 * i + 2] - p[2 * i], dz = p[2 * i + 3] - p[2 * i + 1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * hw, nz = dx / l * hw;
      L.push([p[2 * i] + nx, p[2 * i + 1] + nz]); R.push([p[2 * i] - nx, p[2 * i + 1] - nz]);
      L2.push([p[2 * i + 2] + nx, p[2 * i + 3] + nz]); R2.push([p[2 * i + 2] - nx, p[2 * i + 3] - nz]);
    }
    for (let i = 1; i < n - 1; i++) {
      const ax = p[2 * i] - p[2 * i - 2], az = p[2 * i + 1] - p[2 * i - 1], bx = p[2 * i + 2] - p[2 * i], bz = p[2 * i + 3] - p[2 * i + 1];
      const c = (ax * bx + az * bz) / ((Math.hypot(ax, az) * Math.hypot(bx, bz)) || 1);
      if (c > 0.995) continue;                       // nearly straight: the strips already meet
      const cx = p[2 * i], cz = p[2 * i + 1], S = 10;
      for (let s2 = 0; s2 < S; s2++) {
        const a0 = s2 / S * Math.PI * 2, a1 = (s2 + 1) / S * Math.PI * 2;
        push(cx, y - 0.0005, cz, 0, V[i], k + 10, r.w);
        push(cx + Math.cos(a1) * hw, y - 0.0005, cz + Math.sin(a1) * hw, 1, V[i], k + 10, r.w);
        push(cx + Math.cos(a0) * hw, y - 0.0005, cz + Math.sin(a0) * hw, 1, V[i], k + 10, r.w);
      }
    }
    const isJ = (i) => k === 0 && (jcount.get(jkey(p[2 * i], p[2 * i + 1])) || 0) >= 2;
    for (let i = 0; i < n - 1; i++) {
      const a = L[i], b = R[i], c = L2[i], d = R2[i];
      J0 = -1e6; J1 = 1e6;
      for (let j = i; j >= 0; j--) if (isJ(j)) { J0 = V[j]; break; }
      for (let j = i + 1; j < n; j++) if (isJ(j)) { J1 = V[j]; break; }
      // A walk segment lying across a road is a crosswalk, drawn as zebra stripes on asphalt.
      // Only a short piece that runs across the road counts (not a sidewalk mapped close to it).
      let ks = k, ys = y;
      if (k !== 0) {
        const sx = p[2 * i + 2] - p[2 * i], sz = p[2 * i + 3] - p[2 * i + 1], sl = Math.hypot(sx, sz) || 1;
        const nr = nearRoad((p[2 * i] + p[2 * i + 2]) / 2, (p[2 * i + 1] + p[2 * i + 3]) / 2);
        if (nr && nr.d < nr.w / 2 - 0.2 && sl < nr.w + 8 && Math.abs((sx * nr.ux + sz * nr.uz) / sl) < 0.5) { ks = 6; ys = 0.066 + ((ri * 7 + i) % 40) * 0.0004; }
      }
      push(a[0], ys, a[1], -1, V[i], ks, r.w); push(d[0], ys, d[1], 1, V[i + 1], ks, r.w); push(b[0], ys, b[1], 1, V[i], ks, r.w);
      push(a[0], ys, a[1], -1, V[i], ks, r.w); push(c[0], ys, c[1], -1, V[i + 1], ks, r.w); push(d[0], ys, d[1], 1, V[i + 1], ks, r.w);
    }
    J0 = -1e6; J1 = 1e6;
    // Round caps fill the gaps at junctions.
    for (const i of [0, n - 1]) {
      const cx = p[2 * i], cz = p[2 * i + 1], S = 10;
      for (let s = 0; s < S; s++) {
        const a0 = s / S * Math.PI * 2, a1 = (s + 1) / S * Math.PI * 2;
        push(cx, y - 0.001, cz, 0, V[i], k + 10, r.w);
        push(cx + Math.cos(a1) * hw, y - 0.001, cz + Math.sin(a1) * hw, 1, V[i], k + 10, r.w);
        push(cx + Math.cos(a0) * hw, y - 0.001, cz + Math.sin(a0) * hw, 1, V[i], k + 10, r.w);
      }
    }
  });
  // Parking lots (asphalt with painted stalls) and brick plazas, as polygons in world space.
  for (const a of world.areas) {
    if (a.k !== 'parking' && a.k !== 'plaza') continue;
    const plaza = a.k === 'plaza';
    const pts = []; for (let i = 0; i < a.ring.length; i += 2) pts.push(new THREE.Vector2(a.ring[i], a.ring[i + 1]));
    const holes = a.holes.map((h) => { const q = []; for (let i = 0; i < h.length; i += 2) q.push(new THREE.Vector2(h[i], h[i + 1])); return q; });
    let tris; try { tris = THREE.ShapeUtils.triangulateShape(pts, holes); } catch { continue; }
    const all = pts.concat(...holes);
    for (const t of tris) {
      const [A, B, Cc] = t.map((i) => all[i]);
      const cr = (B.x - A.x) * (Cc.y - A.y) - (B.y - A.y) * (Cc.x - A.x);
      for (const P of cr < 0 ? [A, B, Cc] : [A, Cc, B]) plaza ? push(P.x, 0.05, P.y, P.x, P.y, 5, 2) : push(P.x, 0.025, P.y, 0, 0, 3, 0);
    }
  }
  const pos = layers.flatMap((l) => l.pos), uv = layers.flatMap((l) => l.uv), info = layers.flatMap((l) => l.info);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  g.computeBoundingSphere();
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights]);
  Object.assign(uniforms, U);
  const mat = new THREE.ShaderMaterial({
    uniforms, lights: true, side: THREE.DoubleSide, depthWrite: false,
    vertexShader: `${SHADOW_VERT_PARS}
      attribute vec2 aUV; attribute vec4 aInfo;
      varying vec3 vWorld; varying vec2 vUV; varying vec4 vInfo;
      void main() {
        vec3 objectNormal = vec3(0.0, 1.0, 0.0);
        ${SHADOW_VERT_MAIN.replace('#include <beginnormal_vertex>', '')}
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz; vUV = aUV; vInfo = aInfo;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `${SHADOW_FRAG_PARS}${GLSL_COMMON}
      varying vec3 vWorld; varying vec2 vUV; varying vec4 vInfo;
      void main() {
        // Caps store kind + 10; subtract and round (mod() can return 9.9999 for 10.0 on some GPUs,
        // which drew road caps as crosswalk stripes: the white discs at junctions).
        float k = vInfo.x, cap = step(9.5, k); k = floor(k - 10.0 * cap + 0.5);
        // Inside a junction the road is plain asphalt: no kerb stripes or lane lines from either road.
        float dj = min(vUV.y - vInfo.z, vInfo.w - vUV.y);
        float inJ = 1.0 - step(vInfo.y * 0.5 + 2.5, dj);
        float w = vInfo.y, u = vUV.x, v = vUV.y, au = abs(u);
        float n1 = noiseAt(vWorld.xz * 0.37), n2 = noiseAt(vWorld.xz * 1.9);
        vec3 alb;
        if (k < 0.5) {
          // Asphalt: speckle, darker wheel tracks, a pale kerb, white edge lines and a dashed centre line.
          alb = vec3(0.105, 0.098, 0.095) * (0.85 + 0.25 * n1 + 0.12 * n2);
          alb *= 1.0 - 0.08 * smoothstep(0.25, 0.0, abs(au - 0.5)) * (1.0 - cap);
          if (cap < 0.5 && inJ < 0.5) {
            float px = 1.0 / max(w * 0.5, 0.5);                 // metres -> u units
            if (au > 1.0 - 0.25 * px) alb = vec3(0.55, 0.52, 0.47);
            if (w >= 9.0 && au > 1.0 - 0.75 * px && au < 1.0 - 0.6 * px) alb = vec3(0.8);
            // Double yellow centre line on two-way streets, dashed white lane lines on wide ones.
            float um = u * w * 0.5;
            if (w >= 6.5 && abs(abs(um) - 0.14) < 0.055) alb = vec3(0.85, 0.66, 0.12);
            if (w >= 12.0 && abs(abs(um) - w * 0.25) < 0.06 && fract(v / 9.0) < 0.35) alb = vec3(0.8);
          }
        } else if (k < 2.5) {
          // Concrete walks: expansion joints every ~1.6 m, slightly darker edges, warm on campus paths.
          alb = (k < 1.5 ? vec3(0.66, 0.6, 0.5) : vec3(0.6, 0.58, 0.54)) * (0.9 + 0.12 * n1 + 0.06 * n2);
          if (cap < 0.5) {
            float px = 1.0 / max(w * 0.5, 0.5);
            if (fract(v / 1.6) < 0.025) alb *= 0.78;
            if (au > 1.0 - 0.12 * px) alb *= 0.8;
          }
        } else if (k > 5.5) {
          // Crosswalk: white zebra bars across the walk, on asphalt.
          alb = vec3(0.105, 0.098, 0.095) * (0.85 + 0.25 * n1 + 0.12 * n2);
          if (fract(v / 0.9) < 0.5 && au < 0.92) alb = vec3(0.8, 0.8, 0.78) * (0.92 + 0.1 * n2);
        } else if (k > 3.5) {
          // Red brick pavers in running bond, with a soldier course along each edge.
          float um = u * w * 0.5, fw = fwidth(v) * 6.0;
          float row = floor(um / 0.1), br = fract(v / 0.2 + 0.5 * mod(row, 2.0));
          float id = ihash(vec2(row, floor(v / 0.2 + 0.5 * mod(row, 2.0))));
          alb = mix(vec3(0.42, 0.15, 0.1), vec3(0.52, 0.2, 0.13), id) * (0.9 + 0.12 * n1);
          float joint = max(step(fract(um / 0.1), 0.1), step(br, 0.06));
          alb = mix(alb, vec3(0.5, 0.46, 0.4), joint * (1.0 - clamp(fw, 0.0, 1.0)) * 0.7);
          if (k < 4.5 && cap < 0.5 && au > 1.0 - 0.22 / max(w * 0.5, 0.5)) alb = vec3(0.36, 0.13, 0.09);
        } else {
          // Parking: asphalt with stall stripes laid on a world grid.
          alb = vec3(0.12, 0.115, 0.11) * (0.85 + 0.25 * n1 + 0.1 * n2);
          vec2 g = vWorld.xz / vec2(2.7, 11.0);
          if (fract(g.x) < 0.04 && fract(g.y) > 0.12 && fract(g.y) < 0.88) alb = vec3(0.75);
        }
        vec3 col = twoTone(alb, vec3(0.0, 1.0, 0.0), getShadowMask());
        col = applyFog(col, vWorld);
        gl_FragColor = vec4(tone(col), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true; mesh.name = 'roads'; mesh.renderOrder = -4;   // right after the ground (-5)
  return mesh;
}
