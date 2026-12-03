// Lighting, sky, fog and time of day. Every material reads the same shared uniforms (U), so a clock change
// touches nothing per material. Recipe: two-tone light with hue-keeping shade, fog to the horizon colour.
import * as THREE from 'three';

const lin = (hex) => new THREE.Color(hex); // Color.set converts sRGB hex to linear working space
const v3 = (r, g, b) => new THREE.Vector3(r, g, b);

export const U = {
  uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.3).normalize() },
  uSunTint: { value: new THREE.Color(1, 1, 1) },
  uShadeMul: { value: new THREE.Color(0.45, 0.5, 0.62) },
  uBounce: { value: new THREE.Color(0.1, 0.07, 0.04) },
  uHorizon: { value: new THREE.Color() },
  uHorizonSun: { value: new THREE.Color() },
  uSkyTop: { value: new THREE.Color() },
  uSkyMid: { value: new THREE.Color() },
  uSunColor: { value: new THREE.Color() },
  uFog: { value: new THREE.Vector4(0.00022, 0.00008, 1 / 35, 0.9) },
  uFogDesat: { value: 0.18 },
  uNight: { value: 0 },
  uTime: { value: 0 },
  uNoise: { value: null },
  uParty: { value: 0 },
  uCheer: { value: 0 },
};

// ------------------------------------------------------------------ shared GLSL
export const GLSL_COMMON = /* glsl */`
uniform vec3 uSunDir, uSunTint, uShadeMul, uBounce, uHorizon, uHorizonSun, uSkyTop, uSkyMid, uSunColor;
uniform vec4 uFog;
uniform float uFogDesat, uNight, uTime;
uniform sampler2D uNoise;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float noiseAt(vec2 p) { return texture2D(uNoise, p).r; }      // small tiling value-noise texture, no sin hashes
float ihash(vec2 p) { vec2 q = fract(p * vec2(0.1031, 0.1030)); q += dot(q, q.yx + 33.33); return fract((q.x + q.y) * q.x); }

// Realistic lighting: direct sun (Lambert, soft terminator) + sky dome light (cool, from above) + warm ground
// bounce (from below) + a little ambient occlusion toward the ground. Shade keeps hue because sky and bounce are
// coloured, not grey. Names kept (twoTone) so every material picks it up.
vec3 twoTone(vec3 albedo, vec3 n, float shadow) {
  float ndl = max(dot(n, uSunDir), 0.0);
  float sunUp = clamp(uSunDir.y * 6.0, 0.0, 1.0);
  vec3 sun = uSunTint * 1.55 * ndl * shadow * mix(0.35, 1.0, sunUp);
  float up = n.y * 0.5 + 0.5;
  vec3 skyN = mix(vec3(dot(uSkyMid, vec3(0.333))), uSkyMid, 0.45);      // sky light, mostly neutral
  vec3 sky = mix(uShadeMul * 0.55, skyN * 0.95 + uShadeMul * 0.25, up) * mix(1.0, 0.75, uNight);
  vec3 bounce = uBounce * 2.2 * (1.0 - up) * (0.6 + 0.4 * sunUp);
  return albedo * (sun + sky + bounce);
}

vec3 horizonColor(vec3 dir) {
  vec2 a = normalize(dir.xz + 1e-5), b = normalize(uSunDir.xz + 1e-5);
  float toSun = pow(max(dot(a, b), 0.0), 4.0);
  return mix(uHorizon, uHorizonSun, toSun);
}

vec3 applyFog(vec3 col, vec3 wp) {
  vec3 v = wp - cameraPosition;
  float d = length(v);
  float fd = 1.0 - exp(-uFog.x * d);
  float k = uFog.z;
  float cy = max(cameraPosition.y, 0.0), wy = max(wp.y, 0.0);
  float dy = wy - cy;
  float hInt = abs(dy) > 0.01 ? (exp(-k * cy) - exp(-k * wy)) / (k * dy) * d : exp(-k * cy) * d;
  float fh = 1.0 - exp(-uFog.y * hInt);
  float f = min(1.0 - (1.0 - fd) * (1.0 - fh), uFog.w);
  vec3 grey = vec3(dot(col, vec3(0.299, 0.587, 0.114)));
  col = mix(col, grey, uFogDesat * f);
  return mix(col, horizonColor(v / max(d, 1e-3)), f);
}

// Soft shoulder: identity below 0.8, rolls toward white above.
// Filmic curve (ACES fitted) with a slight warm grade and a touch of saturation: realistic, but with the warm
// "Greenville afternoon" look that keeps it from feeling like any other campus.
vec3 tone(vec3 c) {
  c = max(c, 0.0) * 1.05;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  c *= vec3(1.03, 1.0, 0.95);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return clamp(mix(vec3(l), c, 1.08), 0.0, 1.0);
}
`;

// Vertex/fragment pieces that hook three's directional shadow map into our ShaderMaterials.
export const SHADOW_VERT_PARS = '#include <common>\n#include <shadowmap_pars_vertex>\n';
export const SHADOW_VERT_MAIN = /* glsl */`
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
`;
export const SHADOW_FRAG_PARS = '#include <common>\n#include <packing>\n#include <lights_pars_begin>\n#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>\n';

// Lit material factory. opts.vertexColors uses the `color` attribute; opts.color a flat colour;
// opts.gradient = [bottomHex, topHex, y0, y1] grades albedo with world height; opts.emissive (vec3 expr) at night.
export function litMaterial(opts = {}) {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights]);
  Object.assign(uniforms, U);
  uniforms.uColor = { value: new THREE.Color(opts.color ?? 0xffffff) };
  uniforms.uGrad = { value: new THREE.Vector4(0, 0, 0, 1) };
  uniforms.uGradB = { value: new THREE.Color(0xffffff) };
  uniforms.uGradT = { value: new THREE.Color(0xffffff) };
  if (opts.gradient) {
    uniforms.uGradB.value.set(opts.gradient[0]);
    uniforms.uGradT.value.set(opts.gradient[1]);
    uniforms.uGrad.value.set(1, 0, opts.gradient[2], opts.gradient[3]);
  }
  const defines = {};
  if (opts.vertexColors) defines.VCOL = 1;
  if (opts.instTint) defines.ITINT = 1;
  if (opts.emissiveNight) defines.EMIT = 1;
  if (opts.wind) defines.WIND = 1;
  if (opts.bob) defines.BOB = 1;
  if (opts.walk) defines.WALK = 1;
  if (opts.map) { defines.MAP = 1; uniforms.uMap = { value: opts.map }; }
  if (opts.alphaTest) defines.ALPHATEST = opts.alphaTest;
  if (opts.sphereNormals) defines.SPHN = 1;
  const m = new THREE.ShaderMaterial({
    uniforms, defines, lights: true, side: opts.side ?? THREE.FrontSide,
    vertexShader: /* glsl */`
      ${SHADOW_VERT_PARS}
      uniform float uTime, uCheer;
      varying vec3 vWorld; varying vec3 vN; varying vec3 vCol;
      #ifdef VCOL
      attribute vec3 color;
      #endif
      #ifdef ITINT
      attribute vec3 iTint;
      #endif
      #ifdef WALK
      attribute float aLimb; attribute float iPhase;
      #endif
      #ifdef MAP
      varying vec2 vUv;
      #endif
      void main() {
        #ifdef MAP
        vUv = uv;
        #endif
        ${opts.walk ? SHADOW_VERT_MAIN.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + opts.walk) : SHADOW_VERT_MAIN}
        vec4 wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        #ifdef BOB
        float ph = float(gl_InstanceID) * 1.731;
        wp.y += abs(sin(uTime * (5.0 + mod(ph, 3.0)) + ph)) * (0.06 + 0.32 * uCheer);
        #endif
        #ifdef WIND
        float sway = max(transformed.y - 2.0, 0.0) * 0.012;
        wp.x += sway * sin(uTime * 1.3 + wp.x * 0.05 + wp.z * 0.03);
        wp.z += sway * 0.6 * sin(uTime * 1.1 + wp.z * 0.05);
        #endif
        vWorld = wp.xyz;
        mat3 nm = mat3(modelMatrix);
        vec3 on = objectNormal;
        #ifdef USE_INSTANCING
        on = mat3(instanceMatrix) * on;
        #endif
        vN = normalize(nm * on);
        vCol = vec3(1.0);
        #ifdef VCOL
        vCol = color;
        #endif
        #ifdef ITINT
        vCol *= iTint;
        #endif
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${SHADOW_FRAG_PARS}
      ${GLSL_COMMON}
      uniform vec3 uColor, uGradB, uGradT; uniform vec4 uGrad;
      varying vec3 vWorld; varying vec3 vN; varying vec3 vCol;
      #ifdef MAP
      uniform sampler2D uMap; varying vec2 vUv;
      #endif
      void main() {
        vec3 alb = uColor * vCol;
        #ifdef MAP
        vec4 tx = texture2D(uMap, vUv);
        #ifdef ALPHATEST
        if (tx.a < float(ALPHATEST)) discard;
        #endif
        alb *= tx.rgb;
        #endif
        if (uGrad.x > 0.5) alb *= mix(uGradB, uGradT, smoothstep(uGrad.z, uGrad.w, vWorld.y));
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        vec3 col = twoTone(alb, n, getShadowMask());
        col = applyFog(col, vWorld);
        #ifdef EMIT
        col += alb * uNight * 1.6;
        #endif
        gl_FragColor = vec4(tone(col), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return m;
}

// ------------------------------------------------------------------ noise texture (value noise, 256^2)
export function makeNoiseTexture() {
  const N = 256, d = new Uint8Array(N * N * 4);
  const rnd = (i, j) => { let h = (i * 374761393 + j * 668265263) ^ 0x5bd1e995; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const oct = [[16, 0.5], [32, 0.3], [64, 0.2]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    for (const [f, w] of oct) {
      const fx = (x / N) * f, fy = (y / N) * f, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = rnd(ix % f, iy % f), b = rnd((ix + 1) % f, iy % f), c = rnd(ix % f, (iy + 1) % f), e = rnd((ix + 1) % f, (iy + 1) % f);
      v += w * (a + (b - a) * sx + (c - a) * sy + (a - b - c + e) * sx * sy);
    }
    const i = (y * N + x) * 4; d[i] = d[i + 1] = d[i + 2] = Math.round(v * 255); d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  U.uNoise.value = t;
  return t;
}

// ------------------------------------------------------------------ time of day
// [hour, skyTop, skyMid, horizon, horizonSun, sunTint(rgb), shadeMul(rgb), fogDist, night]
// Warm and happy: golden hour and the lamp-lit night get the widest spans.
const KEYS = [
  [0.0, '#0b1340', '#1c2766', '#3a3c78', '#44407c', [0.30, 0.34, 0.52], [0.26, 0.30, 0.52], 0.00030, 1],
  [5.2, '#121d56', '#334189', '#7d6c9e', '#9a7a9a', [0.32, 0.34, 0.50], [0.28, 0.31, 0.52], 0.00030, 1],
  [6.2, '#2a3c86', '#7a82bd', '#f0b2a4', '#ffae84', [0.85, 0.62, 0.55], [0.40, 0.40, 0.60], 0.00034, 0.45],
  [7.3, '#3b5aa8', '#90aad8', '#ffd0a6', '#ffb27a', [1.12, 0.86, 0.66], [0.46, 0.45, 0.62], 0.00030, 0],
  [9.5, '#3c69bd', '#9cc0ea', '#f6e7cf', '#ffe4bb', [1.06, 1.00, 0.90], [0.47, 0.52, 0.66], 0.00022, 0],
  [13.0, '#3869c5', '#a0c4ee', '#f4ecdb', '#fff0cf', [1.08, 1.04, 0.95], [0.46, 0.52, 0.65], 0.00020, 0],
  [16.0, '#3d63b2', '#98badf', '#ffe3ba', '#ffcb8f', [1.12, 1.00, 0.84], [0.48, 0.49, 0.64], 0.00022, 0],
  [17.6, '#3e60aa', '#93b5df', '#ffd9a6', '#ffb36b', [1.20, 0.94, 0.70], [0.50, 0.45, 0.62], 0.00024, 0],
  [18.6, '#36529a', '#a49dcc', '#ffb88c', '#ff8d58', [1.14, 0.74, 0.52], [0.48, 0.42, 0.60], 0.00027, 0.05],
  [19.3, '#243378', '#6a63a8', '#e8949c', '#f79a7a', [0.62, 0.46, 0.50], [0.40, 0.38, 0.60], 0.00030, 0.5],
  [20.3, '#111a4c', '#2a3274', '#584f88', '#6a5288', [0.32, 0.34, 0.52], [0.27, 0.30, 0.52], 0.00030, 1],
  [24.0, '#0b1340', '#1c2766', '#3a3c78', '#44407c', [0.30, 0.34, 0.52], [0.26, 0.30, 0.52], 0.00030, 1],
].map((k) => ({
  h: k[0], top: lin(k[1]), mid: lin(k[2]), hor: lin(k[3]), horSun: lin(k[4]),
  tint: new THREE.Color(...k[5]), shade: new THREE.Color(...k[6]), fog: k[7], night: k[8],
}));

const LAT = 35.607 * Math.PI / 180;
const DAY_OF_YEAR = 288; // mid October: football season
const DECL = -23.44 * Math.PI / 180 * Math.cos(2 * Math.PI / 365 * (DAY_OF_YEAR + 10));
const tmpC = new THREE.Color();

// Clock hour (EDT) to sun direction in world space (+x east, -z north).
export function sunDirection(hour, out = new THREE.Vector3()) {
  const solar = hour - 1.16;                        // EDT and longitude offset
  const H = (solar - 12) * 15 * Math.PI / 180;
  const sinEl = Math.sin(LAT) * Math.sin(DECL) + Math.cos(LAT) * Math.cos(DECL) * Math.cos(H);
  const el = Math.asin(sinEl);
  const cosAz = (Math.sin(DECL) - Math.sin(el) * Math.sin(LAT)) / (Math.cos(el) * Math.cos(LAT));
  let az = Math.acos(Math.min(1, Math.max(-1, cosAz)));  // from north, toward east
  if (H > 0) az = 2 * Math.PI - az;
  out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  return { dir: out, el };
}

const moonDir = new THREE.Vector3(-0.35, 0.72, 0.45).normalize();
export function applyTimeOfDay(hour) {
  hour = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= hour) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = THREE.MathUtils.smoothstep(hour, a.h, b.h);
  U.uSkyTop.value.copy(a.top).lerp(b.top, t);
  U.uSkyMid.value.copy(a.mid).lerp(b.mid, t);
  U.uHorizon.value.copy(a.hor).lerp(b.hor, t);
  U.uHorizonSun.value.copy(a.horSun).lerp(b.horSun, t);
  U.uSunTint.value.copy(a.tint).lerp(b.tint, t);
  U.uShadeMul.value.copy(a.shade).lerp(b.shade, t);
  const night = a.night + (b.night - a.night) * t;
  U.uNight.value = night;
  U.uFog.value.x = a.fog + (b.fog - a.fog) * t;
  U.uBounce.value.setRGB(0.10, 0.07, 0.04).multiplyScalar(1 - night);
  const { dir, el } = sunDirection(hour);
  // Below ~3 degrees the moon takes over as the light that casts shadows.
  const k = THREE.MathUtils.smoothstep(el * 180 / Math.PI, -4, 3);
  const d = U.uSunDir.value.copy(moonDir).lerp(dir, k);
  if (d.y < 0.08) d.y = 0.08;
  d.normalize();
  U.uSunColor.value.copy(U.uHorizonSun.value).multiplyScalar(1.2 * k);
  tmpC.copy(U.uSunTint.value);
  return { night, sunUp: k };
}

// ------------------------------------------------------------------ sky dome
export function makeSky() {
  const geo = new THREE.SphereGeometry(9000, 32, 16);
  const mat = new THREE.ShaderMaterial({
    uniforms: U, side: THREE.BackSide, depthWrite: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);
        vec3 hor = horizonColor(d);
        vec3 sky = h < 0.16 ? mix(hor, uSkyMid, smoothstep(0.0, 0.16, h)) : mix(uSkyMid, uSkyTop, smoothstep(0.16, 0.85, h));
        float away = 0.5 - 0.5 * dot(normalize(d.xz + 1e-4), normalize(uSunDir.xz + 1e-4));
        sky *= 1.0 - 0.10 * away * smoothstep(0.0, 0.5, h);
        float c = max(dot(d, uSunDir), 0.0);
        sky += uSunColor * (0.22 * pow(c, 8.0) + 0.35 * pow(c, 64.0));
        sky += uSunColor * smoothstep(0.9993, 0.9996, c) * 4.0;
        // Soft painted clouds: two noise reads in a projected plane, lit from the horizon colours.
        vec2 cp = d.xz / max(d.y + 0.12, 0.05) * 0.08 + vec2(uTime * 0.0015, 0.0);
        float cl = smoothstep(0.52, 0.78, noiseAt(cp) * 0.65 + noiseAt(cp * 2.7 + 3.1) * 0.35);
        cl *= smoothstep(0.02, 0.2, d.y);
        vec3 cloudCol = mix(hor * 1.08, uSkyMid * 1.25 + 0.05, 0.4) + uSunColor * 0.25 * pow(c, 3.0);
        sky = mix(sky, cloudCol, cl * mix(0.75, 0.35, uNight));
        // Stars at night.
        vec2 sp = floor(d.xz / (d.y + 0.3) * 260.0);
        float st = step(0.9975, ihash(sp)) * smoothstep(0.1, 0.4, d.y) * uNight * (1.0 - cl);
        sky += vec3(st * 1.2);
        if (d.y < 0.0) sky = hor;
        gl_FragColor = vec4(tone(sky), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}
