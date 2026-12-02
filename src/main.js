// ECU Simulator: boot, build, title flyover, game loop, quality, debug handles.
import * as THREE from 'three';
import { U, makeSky, makeNoiseTexture, applyTimeOfDay } from './env.js';
import { decodeWorld, paintGround, paintLightMap, makeGround, buildBuildings, buildWater, buildTrees, cullTrees, Places, ringCentroid } from './world.js';
import { Collider } from './collide.js';
import { buildCupola, buildWright, buildStadium, stadiumSkipIds } from './landmarks.js';
import { Character, Crowd, LOOKS } from './people.js';
import { buildProps, Tailgate, safeGet, safeSet } from './tailgate.js';
import { Input, Player } from './player.js';
import { UI, MiniMap, placeLabels } from './ui.js';

const $ = (s) => document.querySelector(s);
const bar = $('#bar i'), status = $('#status');
const progress = (f, msg) => { bar.style.transform = `scaleX(${Math.max(0.02, Math.min(1, f))})`; if (msg) status.textContent = msg; };
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;

const PRESETS = {
  low: { px: 1.0e6, shadow: 1024, trees: 0.55, range: 600, dpr: isPhone ? 2 : 1 },
  medium: { px: 2.3e6, shadow: 2048, trees: 0.8, range: 850, dpr: 2 },
  high: { px: isPhone ? 2.0e6 : 3.7e6, shadow: isPhone ? 2048 : 4096, trees: 1, range: 1200, dpr: 2 },
};
const settings = Object.assign({ quality: 'auto', sens: 1, invert: 0, tspeed: 1 }, JSON.parse(safeGet('ecu.settings') || '{}'));
const saveSettings = () => safeSet('ecu.settings', JSON.stringify(settings));
const qParam = new URLSearchParams(location.search).get('q');
if (qParam && PRESETS[qParam]) settings.quality = qParam;  // for checks; not saved

async function fetchPack(onBytes) {
  const base = new URL('./data/pack/', document.baseURI);
  const raw = new URLSearchParams(location.search).has('rawdata');
  if (raw) return (await fetch(new URL('../world.json', base))).json();
  const man = await (await fetch(new URL('manifest.json', base), { cache: 'no-cache' })).json();
  const total = man.files.reduce((a, f) => a + f.bytes, 0);
  const file = man.files[0];
  let got = 0;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(new URL(file.name, base));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader(), chunks = [];
      for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onBytes(got / total); }
      const blob = new Blob(chunks);
      // Some hosts decode gzip already (Content-Encoding); only inflate if the gzip magic is still there.
      const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
      const stream = head[0] === 0x1f && head[1] === 0x8b ? blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob.stream();
      return JSON.parse(await new Response(stream).text());
    } catch (e) {
      if (attempt >= 2) throw new Error(`Could not load the map data (${e.message}). Check your connection and reload.`);
      got = 0; await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
}

async function main() {
  const canvas = $('#c');
  const gl2 = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
  if (!gl2) { window.__fail('This game needs WebGL 2, which this browser or device does not support.'); return; }
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl2, antialias: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = true;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    const f = $('#fade'); f.innerHTML = '<div>The graphics context was lost.<br><br><button class="primary" id="reload">Tap to reload on Low</button></div>'; f.classList.add('on');
    $('#reload').onclick = () => { settings.quality = 'low'; saveSettings(); location.reload(); };
  });

  progress(0.03, 'Downloading the campus…');
  const raw = await fetchPack((f) => progress(0.03 + f * 0.67));
  const world = decodeWorld(raw);
  progress(0.72, 'Painting the ground…'); await frame();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.3, 12000);
  makeNoiseTexture();
  scene.add(makeSky());
  const qual = settings.quality === 'auto' ? (isPhone ? 'medium' : 'high') : settings.quality;
  const ground = paintGround(world, qual === 'low' || isPhone ? 'low' : 'high');
  const groundMesh = makeGround(world, ground);
  scene.add(groundMesh);
  const water = buildWater(world); if (water) scene.add(water);
  progress(0.78, 'Raising the buildings…'); await frame();

  const collider = new Collider(world.bounds);
  const stadium = buildStadium(world, collider);
  const skip = stadiumSkipIds(world, stadium);
  const buildings = buildBuildings(world, skip);
  scene.add(buildings);
  for (const b of world.buildings) if (!skip.has(b.id)) collider.addRing(b.ring);
  if (stadium) scene.add(stadium.group);
  const cupola = buildCupola(world, collider); if (cupola) scene.add(cupola.mesh);
  const wright = buildWright(world, collider); scene.add(wright.group);
  progress(0.86, 'Planting oaks and pines…'); await frame();

  let trees = buildTrees(world, PRESETS[qual].trees); scene.add(trees);
  const places = new Places(world.places, world.bounds);
  const crowd = new Crowd();
  const props = buildProps(world, places, collider, crowd, stadium);
  scene.add(props.group);
  paintLightMap(world, groundMesh, props.lights);
  crowd.build(collider); scene.add(crowd.group);
  progress(0.93, 'Icing the coolers…'); await frame();

  // Sun shadow: one orthographic map that follows the player, snapped to texels.
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  const SH = 75;
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 600 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const setShadowSize = (n) => { if (sun.shadow.mapSize.x === n) return; sun.shadow.mapSize.set(n, n); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } };

  // Player.
  const look = JSON.parse(safeGet('ecu.look') || '{}');
  const character = new Character(look);
  scene.add(character.root);
  const input = new Input(canvas, $('#touch'));
  input.sens = settings.sens; input.invertY = !!settings.invert;
  const ui = new UI(input.touch);
  const player = new Player(character, collider, world.bounds);
  const mall = world.lm.mall ? ringCentroid(world.lm.mall) : [0, 0];
  const spawn = () => {
    // On the Mall between the Cupola and Wright, facing the fountain.
    const c = cupola ? cupola.pos : mall, f = wright.fountain || [c[0] + 60, c[1]];
    const x = c[0] + (f[0] - c[0]) * 0.35, z = c[1] + (f[1] - c[1]) * 0.35 + 8;
    player.place(x, z, Math.atan2(-(f[0] - x), -(f[1] - z)));
  };
  spawn();
  const tailgate = new Tailgate(props.spots, ui);
  ui.stats(tailgate);
  const minimap = new MiniMap(world, ground.canvas, ui);
  for (const l of placeLabels(world)) minimap.addLabel(l.name, l.x, l.z);
  if (cupola) minimap.addLabel('The Cupola', ...cupola.pos);
  if (wright.pos) minimap.addLabel('Wright Auditorium', ...wright.pos);

  // Time of day: starts in late afternoon; one game hour per 90 s on "Chill".
  let hour = Number(new URLSearchParams(location.search).get('hour')) || 16.5;

  // ---------------------------------------------------------------- quality and resolution
  let scale = 1, preset = PRESETS[qual], activeQual = qual;
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, preset.dpr);
    let w = innerWidth * dpr * scale, h = innerHeight * dpr * scale;
    const k = Math.sqrt(Math.min(1, preset.px / (w * h))); w *= k; h *= k;
    renderer.setPixelRatio(1); renderer.setSize(Math.round(w), Math.round(h), false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  };
  const setQuality = (q) => {
    settings.quality = q; saveSettings();
    const want = q === 'auto' ? (isPhone ? 'medium' : 'high') : q;
    preset = PRESETS[want]; scale = 1; setShadowSize(preset.shadow);
    if (want !== activeQual) { scene.remove(trees); trees.traverse((o) => o.geometry?.dispose()); trees = buildTrees(world, preset.trees); scene.add(trees); activeQual = want; }
    resize();
  };
  setShadowSize(preset.shadow); resize();
  addEventListener('resize', resize);

  // ---------------------------------------------------------------- title flyover
  const tour = [
    cupola && { p: cupola.pos, r: 26, h: 12, name: 'The Cupola' },
    wright.fountain && { p: wright.fountain, r: 55, h: 18, name: 'Wright Auditorium' },
    stadium && { p: stadium.pos, r: 190, h: 75, name: 'Dowdy-Ficklen Stadium' },
    { p: gridPoint(world), r: 70, h: 26, name: 'The Grid' },
  ].filter(Boolean);
  let mode = 'title', tourT = 0;
  let freeCam = null;
  const titleCam = (dt) => {
    tourT += dt;
    const seg = 9, i = Math.floor(tourT / seg) % tour.length, t = (tourT % seg) / seg, s = tour[i];
    const a = t * 0.9 + i * 1.7;
    camera.position.set(s.p[0] + Math.cos(a) * s.r, s.h, s.p[1] + Math.sin(a) * s.r);
    camera.lookAt(s.p[0], s.h * 0.25, s.p[1]);
    if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
    sunFollow(s.p[0], s.p[1]);
  };
  const snapV = new THREE.Vector3();
  function sunFollow(x, z) {
    const d = U.uSunDir.value, texel = (2 * SH) / sun.shadow.mapSize.x;
    const sx = Math.round(x / texel) * texel, sz = Math.round(z / texel) * texel;
    sun.target.position.set(sx, 0, sz);
    sun.position.copy(snapV.set(sx, 0, sz).addScaledVector(d, 300));
    sun.target.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- menus
  const sheets = { settings: $('#settings'), custom: $('#custom') };
  const openSheet = (k, on = true) => { sheets[k].classList.toggle('on', on); if (on && document.pointerLockElement) document.exitPointerLock(); };
  const segSel = (id, v) => { for (const b of $(id).querySelectorAll('button')) b.classList.toggle('sel', b.dataset.v === String(v)); };
  segSel('#q', settings.quality); segSel('#inv', settings.invert); segSel('#tspeed', settings.tspeed);
  $('#sens').value = settings.sens;
  $('#q').onclick = (e) => { const v = e.target.dataset.v; if (v) { setQuality(v); segSel('#q', v); } };
  $('#inv').onclick = (e) => { const v = e.target.dataset.v; if (v) { settings.invert = +v; input.invertY = !!+v; saveSettings(); segSel('#inv', v); } };
  $('#tspeed').onclick = (e) => { const v = e.target.dataset.v; if (v) { settings.tspeed = +v; saveSettings(); segSel('#tspeed', v); } };
  $('#sens').oninput = (e) => { settings.sens = +e.target.value; input.sens = settings.sens; saveSettings(); };
  $('#hour').oninput = (e) => { hour = +e.target.value; };
  $('#closeSettings').onclick = () => openSheet('settings', false);
  $('#settingsBtn').onclick = () => openSheet('settings');
  $('#menuBtn').onclick = () => openSheet('settings');
  $('#title2').onclick = () => { openSheet('settings', false); toTitle(); };
  $('#customize').onclick = () => { openSheet('custom'); mode = 'custom'; };
  $('#closeCustom').onclick = () => { openSheet('custom', false); mode = 'title'; };
  for (const sw of document.querySelectorAll('.swatches')) {
    const k = sw.dataset.k;
    LOOKS[k].forEach((hex, i) => {
      const b = document.createElement('button'); b.style.background = hex; b.title = `${k} ${i + 1}`;
      b.onclick = () => { character.setLook({ [k]: i }); safeSet('ecu.look', JSON.stringify(character.look)); for (const o of sw.children) o.classList.toggle('sel', o === b); };
      if (character.look[k] === i) b.classList.add('sel');
      sw.appendChild(b);
    });
  }
  const mapEl = $('#map');
  const toggleMap = (on = !mapEl.classList.contains('on')) => { mapEl.classList.toggle('on', on); if (on) { minimap.drawFull(player.pos.x, player.pos.z, player.face); if (document.pointerLockElement) document.exitPointerLock(); } };
  mapEl.onclick = () => toggleMap(false);
  $('#mapBtn').onclick = () => toggleMap();
  $('#timeBtn').onclick = () => { hour = (hour + 1) % 24; };
  const play = () => {
    mode = 'play'; $('#title').classList.remove('on'); ui.show(true); input.enabled = true;
    if (!input.touch) canvas.requestPointerLock?.();
    ui.banner('The Mall', 'East Carolina University');
    lastPlace = 'The Mall';
  };
  const toTitle = () => { mode = 'title'; ui.show(false); input.enabled = false; $('#title').classList.add('on'); if (document.pointerLockElement) document.exitPointerLock(); };
  $('#play').onclick = play;

  // Pass out: your friends walk you home to a porch in The Grid.
  const porches = props.spots.filter((s) => s.kind === 3);
  tailgate.onPassOut = () => {
    const f = $('#fade');
    f.innerHTML = '<div>Things got a little blurry…<br><span style="opacity:.7;font-size:16px">Your friends walked you to a porch in The Grid. Water first next time. 💧</span></div>';
    f.classList.add('on'); input.enabled = false;
    setTimeout(() => {
      const p = porches[Math.floor(Math.random() * porches.length)] || { x: 0, z: 0 };
      player.place(p.x + 2, p.z + 2, 0); hour = (hour + 3) % 24;
      setTimeout(() => { f.classList.remove('on'); input.enabled = true; ui.banner('The Grid', 'Good morning, sunshine'); }, 1600);
    }, 1400);
  };
  tailgate.onCheer = () => { ui.banner('🍺 SHOTGUN! 🍺', 'The whole tailgate goes wild'); };

  // ---------------------------------------------------------------- loop
  const clock = new THREE.Clock();
  let lastPlace = null, placeT = 0, fpsAcc = 0, fpsN = 0, frameNo = 0;
  const step = (dt) => {
    U.uTime.value += dt;
    if (mode === 'play' && !sheets.settings.classList.contains('on')) hour = (hour + dt * settings.tspeed / 90) % 24;
    applyTimeOfDay(hour);
    if (mode === 'play') {
      if (input.consume('menu')) openSheet('settings', !sheets.settings.classList.contains('on'));
      if (input.consume('map')) toggleMap();
      if (input.consume('time')) hour = (hour + 1) % 24;
      const paused = sheets.settings.classList.contains('on') || mapEl.classList.contains('on');
      if (!paused) {
        player.update(dt, input, camera, tailgate.buzz);
        tailgate.update(dt, player.pos.x, player.pos.z, input, character);
      }
      sunFollow(player.pos.x, player.pos.z);
      minimap.draw(player.pos.x, player.pos.z, player.camYaw, player.face);
      placeT -= dt;
      if (placeT <= 0) {
        placeT = 0.25;
        const p = places.at(player.pos.x, player.pos.z, 1);
        const name = p ? p.name : null;
        if (name && name !== lastPlace && !/ECU|East Carolina/.test(name)) ui.banner(name, name === 'The Grid' ? 'North of Fifth, down to the Tar River' : 'Greenville, NC');
        lastPlace = name;
      }
      ui.clock(hour);
    } else if (mode === 'custom') {
      // Camera turns to face the player.
      const p = player.pos, f = player.face;
      camera.position.set(p.x - Math.sin(f) * 3.2, 1.5, p.z - Math.cos(f) * 3.2);
      camera.lookAt(p.x, 1.1, p.z);
      character.animate(dt, 0, 0, U.uTime.value, false);
      sunFollow(p.x, p.z);
    } else if (mode === 'free') {
      camera.position.set(...freeCam[0]); camera.lookAt(...freeCam[1]); sunFollow(freeCam[1][0], freeCam[1][2]);
    } else titleCam(dt);
    if (frameNo++ % 2 === 0) crowd.update(U.uTime.value);
    if (frameNo % 20 === 0) cullTrees(trees, camera.position.x, camera.position.z, preset.range);
    wright.update(U.uTime.value);
    input.endFrame();
  };
  const render = () => renderer.render(scene, camera);

  // Auto quality: steer resolution from measured frame time, then step the preset.
  const autoTune = (dt) => {
    if (settings.quality !== 'auto') return;
    fpsAcc += dt; fpsN++;
    if (fpsAcc < 1.5) return;
    const ms = fpsAcc / fpsN * 1000; fpsAcc = 0; fpsN = 0;
    if (ms > 21 && scale > 0.62) { scale = Math.max(0.6, scale - 0.1); resize(); }
    else if (ms < 14 && scale < 1) { scale = Math.min(1, scale + 0.05); resize(); }
  };

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    step(dt); render(); autoTune(dt);
  });

  // ---------------------------------------------------------------- debug handles (console)
  window.ecu = {
    THREE, scene, camera, renderer, world, player, tailgate, collider, places,
    tp(x, z, face = player.face) { player.place(x, z, face); },
    free(px, py, pz, tx, ty, tz) { freeCam = [[px, py, pz], [tx, ty, tz]]; mode = 'free'; },
    unfree() { mode = 'play'; },
    go(name) { const sp = (k) => { const c = props.spots.find((s) => s.kind === k); return c && [c.x + 3, c.z + 3]; };
      const t = { cupola: cupola && [cupola.pos[0] + 9, cupola.pos[1] + 9], wright: wright.front || wright.pos, fountain: wright.fountain, stadium: stadium?.north, grid: gridPoint(world), porch: sp(3), tailgate: sp(0) }[name]; if (t) player.place(t[0], t[1], player.face); return t; },
    hour(h) { if (h !== undefined) hour = h; return hour; },
    play, toTitle, setQuality,
    lookAt(name) { const t = { cupola: cupola?.pos, wright: wright.pos, fountain: wright.fountain, stadium: stadium?.pos }[name] || name; player.camYaw = Math.atan2(player.pos.x - t[0], player.pos.z - t[1]); player.face = player.camYaw; return t; },
    view(yaw, pitch, dist) { if (yaw != null) player.camYaw = yaw; if (pitch !== undefined) player.camPitch = pitch; if (dist !== undefined) player.dist = dist; },
    step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) step(dt); render(); },  // simulate n frames, draw the last
    bench(n = 120) {
      const gl = renderer.getContext(), px = new Uint8Array(4);
      render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t0 = performance.now();
      for (let i = 0; i < n; i++) render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const ms = (performance.now() - t0) / n;
      return { ms: +ms.toFixed(2), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, glError: gl.getError() };
    },
    layers(name, on) { const o = scene.getObjectByName(name); if (o) o.visible = on; return !!o; },
  };

  // First frame, then lift the curtain.
  progress(0.97, 'Almost there…');
  step(0.016); render();
  await frame();
  progress(1, '');
  $('#curtain').classList.add('done');
  $('#title').classList.add('on');
  if (new URLSearchParams(location.search).has('play')) play();
}

function gridPoint(world) {
  const g = world.places.find((p) => p.name === 'The Grid');
  if (!g) return [0, -400];
  // A Grid house with a porch party, else the Grid's centroid.
  const h = world.buildings.find((b) => b.party);
  return h ? ringCentroid(h.ring) : ringCentroid(g.ring);
}

main().catch((e) => { console.error(e); window.__fail(e.message || String(e)); });
