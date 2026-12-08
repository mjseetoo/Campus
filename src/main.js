// ECU Simulator: boot, build, title flyover, game loop, quality, debug handles.
import * as THREE from 'three';
import { U, makeSky, makeNoiseTexture, applyTimeOfDay } from './env.js';
import { decodeWorld, paintGround, paintLightMap, makeGround, buildRoads, buildBuildings, buildWater, buildTrees, cullTrees, Places, ringCentroid } from './world.js';
import { Collider } from './collide.js';
import { buildCupola, buildWright, buildStadium, stadiumSkipIds } from './landmarks.js';
import { Character, Crowd, LOOKS } from './people.js';
import { buildProps, Tailgate, safeGet, safeSet } from './tailgate.js';
import { Input, Player } from './player.js';
import { Skateboard } from './skateboard.js';
import { UI, MiniMap, InventoryPanel, placeLabels } from './ui.js';
import { Audio } from './audio.js';
import { setTerrain, setMeshGrid, cutUnder, H } from './terrain.js';
import { Walkers, Chatter } from './walkers.js';
import { campusStyles, buildSigns, buildSpecials } from './styles.js';
import { Franlitty, Achievements, Carts, GameDay, selectStorefronts, buildDowntown, pickLateParties, buildLateParties, FlagHunt, BeerPong } from './features.js';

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

// Downloads the world pack and the aerial imagery (high-res halves, or one low-res image on phones / Low).
async function fetchPack(onBytes, hiRes) {
  const base = new URL('./data/pack/', document.baseURI);
  const man = await (await fetch(new URL('manifest.json', base), { cache: 'no-cache' })).json();
  const want = man.files.filter((f) => !f.kind || f.kind === 'height' || (hiRes ? /ground_hi/.test(f.name) : /ground_lo/.test(f.name)));
  const total = want.reduce((a, f) => a + f.bytes, 0);
  const got = new Map();
  const tick = () => onBytes([...got.values()].reduce((a, b) => a + b, 0) / total);
  const load = async (file) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(new URL(file.name, base));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const reader = res.body.getReader(), chunks = []; let n = 0;
        for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; got.set(file.name, n); tick(); }
        return new Blob(chunks);
      } catch (e) {
        if (attempt >= 2) throw new Error(`Could not load the map data (${e.message}). Check your connection and reload.`);
        got.set(file.name, 0); await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  };
  const blobs = await Promise.all(want.map(load));
  const out = { world: null, images: {} };
  for (let i = 0; i < want.length; i++) {
    const blob = blobs[i], f = want[i];
    if (f.kind === 'image') { out.images[f.name.replace(/-[0-9a-f]{10}(?=\.jpg$)/, '')] = await createImageBitmap(blob); continue; }
    if (f.kind === 'height') {
      const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
      const stream = head[0] === 0x1f && head[1] === 0x8b ? blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob.stream();
      out.height = await new Response(stream).arrayBuffer(); continue;
    }
    // Some hosts decode gzip already (Content-Encoding); only inflate if the gzip magic is still there.
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    const stream = head[0] === 0x1f && head[1] === 0x8b ? blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob.stream();
    out.world = JSON.parse(await new Response(stream).text());
  }
  return out;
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
  const qual0 = settings.quality === 'auto' ? (isPhone ? 'medium' : 'high') : settings.quality;
  const hiRes = !isPhone && qual0 !== 'low';
  const pack = await fetchPack((f) => progress(0.03 + f * 0.67), hiRes);
  setTerrain(pack.world.terrain, pack.height);
  const world = decodeWorld(pack.world);
  // One ground surface for drawing and for standing on (4 m desktop High, 6 m Medium, 8 m Low / phones).
  setMeshGrid(world.bounds, isPhone || qual0 === 'low' ? 8 : qual0 === 'medium' ? 6 : 4);
  {
    const segs = [];
    for (const r of world.roads) for (let i = 0; i < r.pts.length - 2; i += 2) segs.push([r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3], r.w / 2]);
    cutUnder(segs, world.areas.filter((a) => a.k === 'parking' || a.k === 'plaza').map((a) => a.ring));
  }
  const im = pack.images;
  const imagery = im['ground_hi_0.jpg'] ? { a: new THREE.Texture(im['ground_hi_0.jpg']), b: new THREE.Texture(im['ground_hi_1.jpg']), split: pack.world.ground.split / pack.world.ground.h }
    : im['ground_lo.jpg'] ? { a: new THREE.Texture(im['ground_lo.jpg']) } : null;
  progress(0.72, 'Painting the ground…'); await frame();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.3, 12000);
  makeNoiseTexture();
  scene.add(makeSky());
  const qual = settings.quality === 'auto' ? (isPhone ? 'medium' : 'high') : settings.quality;
  // Roads and paths are real geometry now; the painted ground only carries grass, lots and aprons.
  const ground = paintGround(world, qual === 'low' || isPhone ? 'low' : 'high', { noRoads: !!imagery });
  ground.cell = isPhone || qual === 'low' ? 8 : 5;   // terrain mesh spacing (m)
  const groundMesh = makeGround(world, ground, imagery);
  scene.add(groundMesh);
  const water = buildWater(world); if (water) scene.add(water);

  progress(0.78, 'Raising the buildings…'); await frame();

  const collider = new Collider(world.bounds);
  const stadium = buildStadium(world, collider);
  const skip = stadiumSkipIds(world, stadium);
  skip.add(253127039);   // Joyner clock tower: hand-built in styles.js
  // Facade modes: 1 party house, 2 late-night party house, 3 storefront.
  const shops = selectStorefronts(world), lateHouses = pickLateParties(world);
  const extra = new Map();
  for (const b of world.buildings) if (b.party) extra.set(b.id, 1);
  for (const b of lateHouses) extra.set(b.id, 2);
  for (const { b } of shops) extra.set(b.id, 3);
  const styles = campusStyles(world);
  const buildings = buildBuildings(world, skip, extra, styles);
  scene.add(buildings);
  for (const b of world.buildings) if (!skip.has(b.id)) { collider.addRing(b.ring); for (const h of b.holes) collider.addRing(h); }
  for (const r of buildings.userData.rings) collider.addRing(r);
  if (stadium) { stadium.group.position.y = H(...stadium.pos); scene.add(stadium.group, stadium.stands); }
  scene.add(buildSigns(world, styles, collider));
  const specials = buildSpecials(world, styles, collider); scene.add(specials);
  const cupola = buildCupola(world, collider); if (cupola) { cupola.mesh.position.y = H(...cupola.pos); scene.add(cupola.mesh); }
  const wright = buildWright(world, collider); wright.group.position.y = H(...(wright.fountain || wright.pos || [0, 0])); scene.add(wright.group);
  progress(0.86, 'Planting oaks and pines…'); await frame();

  let trees = buildTrees(world, PRESETS[qual].trees); scene.add(trees);
  const places = new Places(world.places, world.bounds);
  scene.add(buildRoads(world, places));
  const crowd = new Crowd();
  const props = buildProps(world, places, collider, crowd, stadium);
  scene.add(props.group);
  crowd.build(collider); scene.add(crowd.group);
  const downtown = buildDowntown(world, shops); scene.add(downtown.group);
  const late = buildLateParties(world, lateHouses); scene.add(late.group);
  paintLightMap(world, groundMesh, [...props.lights, ...late.lights, ...downtown.spots.map((s) => [s.x, s.z, 9, 0.9])]);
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
  const inventory = new InventoryPanel(player, (item) => {
    if (!character.consume(item)) return false;
    player.speedBoostRemaining = 30;
    inventory.setOpen(false);
    const name = item === 'celsius' ? 'Celsius' : 'Zyn';
    ui.toast(`${name} used · 1.5× speed for 30 seconds`, true);
    return true;
  });
  const mall = world.lm.mall ? ringCentroid(world.lm.mall) : [0, 0];
  const spawn = () => {
    // On the Mall between the Cupola and Wright, facing the fountain.
    const c = cupola ? cupola.pos : mall, f = wright.fountain || [c[0] + 60, c[1]];
    const x = c[0] + (f[0] - c[0]) * 0.35, z = c[1] + (f[1] - c[1]) * 0.35 + 8;
    player.place(x, z, Math.atan2(-(f[0] - x), -(f[1] - z)));
  };
  spawn();
  const skateboard = new Skateboard(
    player.pos.x + Math.cos(player.face) * 1.8,
    player.pos.z - Math.sin(player.face) * 1.8,
    ui,
  );
  scene.add(skateboard.group);
  const tailgate = new Tailgate(props.spots, ui);
  ui.stats(tailgate);
  const audio = new Audio();
  audio.muted = settings.sound === 0;
  const ach = new Achievements(ui, audio); ach.render();
  const carts = new Carts(world, collider, audio, ui, ach); scene.add(carts.group);
  const gameDay = new GameDay(world, stadium, audio, ui, ach); scene.add(gameDay.group);
  const marks = [
    cupola && [cupola.pos[0], cupola.pos[1], 4.2, [0, -7]],
    wright.fountain && [wright.fountain[0], wright.fountain[1], 6.8, [9, 0]],
    stadium && [stadium.pos[0], stadium.pos[1], 0, [0, 0]],
  ].filter(Boolean);
  const flags = new FlagHunt(world, places, marks, audio, ui, ach); scene.add(flags.mesh);
  const pong = new BeerPong(audio, ui, ach, tailgate);
  const franlitty = new Franlitty(world, collider, ui, audio); scene.add(franlitty.group);
  const walkers = new Walkers(world, places, { low: 80, medium: 130, high: 170 }[qual]); scene.add(walkers.group);
  const chatter = new Chatter(walkers, $('#bubbles'));
  tailgate.spots.push(...downtown.spots, ...late.spots, ...gameDay.spots);
  const minimap = new MiniMap(world, ground.canvas, ui);
  for (const l of placeLabels(world)) minimap.addLabel(l.name, l.x, l.z, l.hood);
  if (cupola) minimap.addLabel('The Cupola', ...cupola.pos);
  if (wright.pos) minimap.addLabel('Wright Auditorium', ...wright.pos);

  // Time of day: starts Friday late afternoon; one game hour per 90 s on "Chill". Saturdays are game days.
  let hour = Number(new URLSearchParams(location.search).get('hour')) || 16.5, day = 0;
  const DAYS = ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
  const advance = (h) => { hour += h; while (hour >= 24) { hour -= 24; day++; } };
  const isNight = () => hour >= 20.5 || hour < 3;
  const isLate = () => hour >= 22 || hour < 3;
  let forceGameDay = false, gdClean = false, wasNaturalGD = false;
  const naturalGameDay = () => day % 7 === 1 && hour >= 9;
  tailgate.active = (s) => (!s.night || isNight()) && (!s.late || isLate()) && (!s.gameday || gameDay.active);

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
    const gh = H(s.p[0], s.p[1]);
    camera.position.set(s.p[0] + Math.cos(a) * s.r, s.h + gh, s.p[1] + Math.sin(a) * s.r);
    camera.lookAt(s.p[0], s.h * 0.25 + gh, s.p[1]);
    if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
    sunFollow(s.p[0], s.p[1]);
  };
  const snapV = new THREE.Vector3();
  function sunFollow(x, z) {
    const d = U.uSunDir.value, texel = (2 * SH) / sun.shadow.mapSize.x;
    const sx = Math.round(x / texel) * texel, sz = Math.round(z / texel) * texel;
    const sy = H(x, z);
    sun.target.position.set(sx, sy, sz);
    sun.position.copy(snapV.set(sx, sy, sz).addScaledVector(d, 300));
    sun.target.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- menus
  const sheets = { settings: $('#settings'), custom: $('#custom') };
  const openSheet = (k, on = true) => {
    sheets[k].classList.toggle('on', on);
    if (on) inventory.setOpen(false);
    if (on && document.pointerLockElement) document.exitPointerLock();
  };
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
  const toggleMap = (on = !mapEl.classList.contains('on')) => {
    mapEl.classList.toggle('on', on);
    if (on) {
      inventory.setOpen(false);
      minimap.drawFull(player.pos.x, player.pos.z, player.face);
      if (document.pointerLockElement) document.exitPointerLock();
    }
  };
  mapEl.onclick = () => toggleMap(false);
  $('#mapBtn').onclick = () => toggleMap();
  $('#timeBtn').onclick = () => advance(1);
  $('#gameBtn').onclick = () => { forceGameDay = !forceGameDay; ui.toast(forceGameDay ? '🏈 GAME DAY! Head to Dowdy-Ficklen.' : 'Game day off.'); };
  sheets.ach = $('#ach');
  $('#achBtn').onclick = () => { openSheet('settings', false); openSheet('ach'); };
  $('#closeAch').onclick = () => openSheet('ach', false);
  segSel('#snd', settings.sound ?? 1);
  $('#snd').onclick = (e) => { const v = e.target.dataset.v; if (v) { settings.sound = +v; saveSettings(); audio.setMuted(!+v); segSel('#snd', v); } };
  const play = () => {
    mode = 'play'; $('#title').classList.remove('on'); ui.show(true); input.enabled = true;
    audio.start(); audio.setMuted(settings.sound === 0);
    if (!input.touch) { const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); }
    ui.banner('The Mall', 'East Carolina University');
    lastPlace = 'The Mall';
  };
  const toTitle = () => { mode = 'title'; inventory.setOpen(false); if (skateboard.riding) skateboard.dismount(player); ui.show(false); input.enabled = false; $('#title').classList.add('on'); if (document.pointerLockElement) document.exitPointerLock(); };
  $('#play').onclick = play;

  // Pass out: your friends walk you home to a porch in The Grid.
  const porches = props.spots.filter((s) => s.kind === 3);
  tailgate.on.passOut = () => {
    if (carts.riding) carts.exit(player);
    gdClean = false;
    const f = $('#fade');
    f.innerHTML = '<div>Things got a little blurry…<br><span style="opacity:.7;font-size:16px">Your friends walked you to a porch in The Grid. Water first next time. 💧</span></div>';
    f.classList.add('on'); input.enabled = false;
    setTimeout(() => {
      const p = porches[Math.floor(Math.random() * porches.length)] || { x: 0, z: 0 };
      player.place(p.x + 2, p.z + 2, 0); advance(3);
      setTimeout(() => { f.classList.remove('on'); input.enabled = true; ui.banner('The Grid', 'Good morning, sunshine'); }, 1600);
    }, 1400);
  };
  tailgate.on.cheer = () => { ui.banner('🍺 SHOTGUN! 🍺', 'The whole tailgate goes wild'); audio.roar(false); };
  tailgate.on.sound = (n) => audio[n]?.();
  tailgate.on.shotgun = (t) => { if (t < 2.5) ach.unlock('shotgun25'); };
  tailgate.on.hydrate = () => { if (ach.bump('hydrates') >= 5) ach.unlock('hydrate'); };
  tailgate.on.sip = (s) => { if (s?.bar && isLate()) ach.unlock('downtown'); };
  tailgate.on.pong = () => pong.open();
  const partySources = [...props.spots.filter((s) => s.kind === 3).map((s) => [s.x, s.z, 'night']), ...late.sources.map(([x, z]) => [x, z, 'late']), ...downtown.sources.map(([x, z]) => [x, z, 'night'])];
  let musicT = 0;
  const updateWorldState = (dt) => {
    // Game day: Saturday from 9 AM, or forced with the button.
    const nat = naturalGameDay();
    if (nat && !wasNaturalGD) gdClean = true;
    if (!nat && wasNaturalGD && gdClean) ach.unlock('gameday');
    wasNaturalGD = nat;
    const gd = forceGameDay || nat;
    if (gd !== gameDay.active) { gameDay.setActive(gd); if (gd && mode === 'play') ui.banner('🏈 GAME DAY', 'Tailgates are up around Dowdy-Ficklen'); }
    late.group.visible = isLate();
    downtown.night.visible = isNight();
    U.uParty.value = isLate() ? 1 : 0;
    musicT -= dt;
    if (musicT <= 0 && mode === 'play') {
      musicT = 0.25;
      const px = player.pos.x, pz = player.pos.z;
      let level = 0, style = 'party';
      for (const [x, z, when] of partySources) {
        if ((when === 'late' && !isLate()) || (when === 'night' && !isNight())) continue;
        level = Math.max(level, Math.pow(Math.max(0, 1 - Math.hypot(x - px, z - pz) / 150), 1.3));
      }
      if (gd && stadium) { const b = Math.pow(Math.max(0, 1 - Math.hypot(stadium.pos[0] - px, stadium.pos[1] - pz) / 450), 1.4); if (b > level) { level = b; style = 'band'; } }
      audio.setMusic(level, style);
    }
  };

  // ---------------------------------------------------------------- loop
  const clock = new THREE.Clock();
  let lastPlace = null, placeT = 0, fpsAcc = 0, fpsN = 0, frameNo = 0;
  const step = (dt) => {
    U.uTime.value += dt;
    if (mode === 'play' && !sheets.settings.classList.contains('on') && !inventory.isOpen()) advance(dt * settings.tspeed / 90);
    updateWorldState(dt);
    applyTimeOfDay(hour);
    if (mode === 'play') {
      if (input.consume('menu')) {
        if (inventory.isOpen()) inventory.setOpen(false);
        else openSheet('settings', !sheets.settings.classList.contains('on'));
      }
      if (input.consume('inventory') && !sheets.settings.classList.contains('on') && !sheets.ach.classList.contains('on')) {
        if (inventory.toggle()) toggleMap(false);
      }
      if (input.consume('map')) toggleMap();
      if (input.consume('time')) advance(1);
      if (input.consume('gameday')) $('#gameBtn').onclick();
      const talking = franlitty.update(dt, U.uTime.value, player);
      const paused = sheets.settings.classList.contains('on') || sheets.ach.classList.contains('on') || mapEl.classList.contains('on') || inventory.isOpen() || pong.active || talking;
      pong.update(dt);
      if (!paused) {
        if (carts.riding) carts.drive(dt, input, player, camera, tailgate.buzz);
        else if (skateboard.riding) {
          skateboard.update(dt, input, player, camera, tailgate.buzz);
          gameDay.update(dt, U.uTime.value, player, { consume: () => false });
        }
        else {
          player.update(dt, input, camera, tailgate.buzz);
          const busy = carts.interact(player.pos.x, player.pos.z, input, player) || skateboard.interact(player.pos.x, player.pos.z, input, player) || gameDay.update(dt, U.uTime.value, player, input);
          if (!busy) tailgate.update(dt, player.pos.x, player.pos.z, input, character);
        }
        if (carts.riding) gameDay.update(dt, U.uTime.value, player, { consume: () => false });
        tailgate.buzz = Math.max(0, tailgate.buzz - dt * 0.04);
        ui.speedBoost(player.speedBoostRemaining);
      }
      flags.update(dt, U.uTime.value, player.pos.x, player.pos.z);
      sunFollow(player.pos.x, player.pos.z);
      minimap.draw(player.pos.x, player.pos.z, player.camYaw, player.face, flags.nearby(player.pos.x, player.pos.z));
      placeT -= dt;
      if (placeT <= 0) {
        placeT = 0.25;
        const p = places.at(player.pos.x, player.pos.z, 1);
        const name = p ? p.name : null;
        if (name && name !== lastPlace && !/ECU|East Carolina/.test(name)) ui.banner(name, { 'The Grid': 'North of Fifth, down to the Tar River', 'College Hill': 'Up the hill: Jones, Scott, Tyler, Legacy and Todd', 'West End': 'Clement, Greene, White, Fletcher and West End Dining' }[name] || 'Greenville, NC');
        lastPlace = name;
        if (name) ach.visit(name);
        if (cupola && Math.hypot(player.pos.x - cupola.pos[0], player.pos.z - cupola.pos[1]) < 18) ach.visit('The Cupola');
        if (wright.pos && Math.hypot(player.pos.x - wright.pos[0], player.pos.z - wright.pos[1]) < 50) ach.visit('Wright Auditorium');
        if (stadium && Math.hypot(player.pos.x - stadium.pos[0], player.pos.z - stadium.pos[1]) < 120) ach.visit('Dowdy-Ficklen Stadium');
      }
      ui.clock(hour, DAYS[day % 7], gameDay.active);
    } else if (mode === 'custom') {
      // Camera turns to face the player.
      const p = player.pos, f = player.face;
      camera.position.set(p.x - Math.sin(f) * 3.2, 1.5 + p.y, p.z - Math.cos(f) * 3.2);
      camera.lookAt(p.x, 1.1 + p.y, p.z);
      character.animate(dt, 0, 0, U.uTime.value, false);
      sunFollow(p.x, p.z);
    } else if (mode === 'free') {
      camera.position.set(...freeCam[0]); camera.lookAt(...freeCam[1]); sunFollow(freeCam[1][0], freeCam[1][2]);
    } else titleCam(dt);
    walkers.update(dt, camera.position);
    chatter.update(dt, camera, player, mode === 'play' && !pong.active);
    if (frameNo++ % 2 === 0) crowd.update(U.uTime.value);
    if (frameNo % 20 === 0) cullTrees(trees, camera.position.x, camera.position.z, preset.range);
    wright.update(U.uTime.value);
    specials.userData.update(U.uTime.value);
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

  let stepErr = false;
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    // One bad frame must never freeze the game: log it once and keep rendering.
    try { step(dt); } catch (e) { if (!stepErr) { stepErr = true; console.error(e); } }
    render(); autoTune(dt);
  });

  // ---------------------------------------------------------------- debug handles (console)
  window.ecu = {
    THREE, scene, camera, renderer, world, player, tailgate, collider, places, skateboard,
    tp(x, z, face = player.face) { player.place(x, z, face); },
    free(px, py, pz, tx, ty, tz) { freeCam = [[px, py, pz], [tx, ty, tz]]; mode = 'free'; },
    unfree() { mode = 'play'; },
    go(name) { const sp = (k) => { const c = props.spots.find((s) => s.kind === k); return c && [c.x + 3, c.z + 3]; };
      const t = { cupola: cupola && [cupola.pos[0] + 9, cupola.pos[1] + 9], wright: wright.front || wright.pos, fountain: wright.fountain, stadium: stadium?.north, grid: gridPoint(world), porch: sp(3), tailgate: sp(0), kiosk: [carts.kiosk.x + 2, carts.kiosk.z + 2], bar: downtown.spots[0] && [downtown.spots[0].x, downtown.spots[0].z], late: late.spots[0] && [late.spots[0].x + 2, late.spots[0].z + 2], flag: flags.pts[0] }[name]; if (t) player.place(t[0], t[1], player.face); return t; },
    hour(h) { if (h !== undefined) hour = h; return hour; },
    setGameDay(on = true) { forceGameDay = on; updateWorldState(0); return gameDay.active; },
    carts, gameDay, flags, pong, ach, audio, downtown, late, walkers, chatter, franlitty,
    goto(x, z) { player.place(x, z, player.face); },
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
