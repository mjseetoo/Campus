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
    buildings: w.b.map((r) => ({ ring: d(r.r), h: r.h / 10, cls: r.c, v: r.v, roof: r.f, name: r.n >= 0 ? w.names[r.n] : null, obb: r.o ? d(r.o) : null, grid: !!r.g, party: !!r.party, id: r.id })),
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
export function paintGround(world, quality) {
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
    pitch: PALETTE.pitch, track: PALETTE.track, stadium: '#9c948a', water: PALETTE.water };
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
  mesh.name = 'ground';
  return mesh;
}

// ------------------------------------------------------------------ buildings
const FACADE = {
  // floorH, spacing, winW, winH
  0: [3.8, 3.2, 1.3, 1.9],
  1: [3.0, 3.4, 0.95, 1.45],
  2: [3.8, 4.0, 2.2, 2.0],
  3: [7.6, 4.4, 1.9, 5.0],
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

function addWalls(B, ring, y0, y1, col, trim, kind, win, uStart = 0) {
  const n = ring.length / 2, sgn = signedArea(ring) > 0 ? 1 : -1;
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

function addCap(B, ring, y, col, trim) {
  const pts = []; for (let i = 0; i < ring.length; i += 2) pts.push(new THREE.Vector2(ring[i], ring[i + 1]));
  const tris = THREE.ShapeUtils.triangulateShape(pts, []);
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

// extra: Map of building id -> 1 party house, 2 late-night party house, 3 storefront (bars and shops).
export function buildBuildings(world, skip = new Set(), extra = new Map()) {
  const chunks = new Map();
  const CH = 250;
  for (const b of world.buildings) {
    if (skip.has(b.id)) continue;
    const r = b.ring;
    let cx = 0, cz = 0; for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1]; }
    cx /= r.length / 2; cz /= r.length / 2;
    const key = `${Math.floor(cx / CH)},${Math.floor(cz / CH)}`;
    if (!chunks.has(key)) chunks.set(key, new Batch());
    const B = chunks.get(key);
    B.cur = extra.get(b.id) || 0;
    const [wall, trim, roof, flat] = facadeColors(b);
    // Per-building jitter so neighbours differ a little.
    const j = 0.94 + ((b.id * 2654435761) >>> 0) % 1000 / 1000 * 0.12;
    wall.multiplyScalar(j);
    const kind = b.cls === 3 ? 3 : b.cls;
    const fw = FACADE[kind] || FACADE[2];
    const win = [fw[0], fw[1], fw[2], fw[3]];
    const area = polyArea(r);
    let roofType = b.roof;
    let obb = null;
    if (roofType) {
      obb = obbOf(r);
      if (!obb || area / obb.area < (roofType === 1 ? 0.72 : 0.8)) roofType = 0;
    }
    if (roofType === 0) {
      const parapet = b.h > 4.5 ? 0.9 : 0.25;
      addWalls(B, r, 0, b.h + parapet, wall, trim, kind, win);
      addCap(B, r, b.h, flat, trim);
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
        if (kind < 3.5) {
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
          if (fh > 0.0 && top > 2.6 && !shop) {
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
