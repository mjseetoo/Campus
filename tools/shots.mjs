// Screenshots from the player's camera at named spots: node tools/shots.mjs outdir [scenario.json]
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const out = process.argv[2];
const url = process.argv[4] || 'http://127.0.0.1:8123/?play';
const shots = JSON.parse(process.argv[3] || '[]');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const cdp = await page.context().newCDPSession(page);
import('fs').then(() => {});
const fs = await import('fs');
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
await page.waitForFunction(() => document.querySelector('#curtain.done') || document.querySelector('#status.err'), null, { timeout: 180000 });
for (const s of shots) {
  const r = await page.evaluate((s) => {
    const e = window.ecu;
    if (s.free) e.free(...s.free); else e.unfree();
    if (s.go) e.go(s.go);
    if (s.tp) e.tp(s.tp[0], s.tp[1], s.tp[2]);
    if (s.hour !== undefined) e.hour(s.hour);
    if (s.look) e.lookAt(s.look);
    if (s.view) e.view(...s.view);
    if (s.buzz !== undefined) e.tailgate.buzz = s.buzz;
    if (s.js) (new Function('e', s.js))(e);
    e.step(s.steps || 8);
    return { pos: [e.player.pos.x.toFixed(1), e.player.pos.z.toFixed(1)], bench: s.bench ? e.bench(30) : null };
  }, s);
  { const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${out}/${s.name}.png`, Buffer.from(data, 'base64')); }
  console.log(s.name, JSON.stringify(r));
}
console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no console errors');
await browser.close();
