// Headless boot check: loads the game, fails on any console error, optionally saves screenshots.
// node tools/check.mjs [url] [outdir]
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://127.0.0.1:8123/';
const out = process.argv[3];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
try {
  await page.waitForFunction(() => document.querySelector('#curtain.done') || document.querySelector('#status.err'), null, { timeout: 180000 });
} catch (e) { errors.push('timeout waiting for boot'); }
const st = await page.evaluate(() => ({ status: document.querySelector('#status').textContent, err: !!document.querySelector('#status.err') }));
if (st.err) errors.push('loading screen error: ' + st.status);
if (out && !st.err) await page.screenshot({ path: `${out}/title.png` });
const info = await page.evaluate(() => window.ecu && { gl: window.ecu.renderer.getContext().getError() });
if (info && info.gl !== 0) errors.push('GL error ' + info.gl);
await browser.close();
if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }
console.log('OK');
