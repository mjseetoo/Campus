// Production build: bundle + minify src/ with esbuild, content-hash the files, copy the data pack,
// and fail if dev-only code reaches dist/. Usage: node tools/build.mjs   (CNAME=example.com to add a CNAME file)
import { build } from 'esbuild';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });

const res = await build({
  entryPoints: [path.join(root, 'src/main.js')], bundle: true, minify: true, format: 'esm', target: 'es2020',
  write: false, legalComments: 'none',
  alias: { three: path.join(root, 'vendor/three.module.min.js') },
});
const js = res.outputFiles[0].contents;
const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 10);
const jsName = `assets/main-${hash(js)}.js`;
fs.writeFileSync(path.join(dist, jsName), js);

// Data pack: hash the gz into its name and rewrite the manifest.
const packSrc = path.join(root, 'data/pack');
fs.mkdirSync(path.join(dist, 'data/pack'), { recursive: true });
const man = JSON.parse(fs.readFileSync(path.join(packSrc, 'manifest.json'), 'utf8'));
for (const f of man.files) {
  const buf = fs.readFileSync(path.join(packSrc, f.name));
  const name = f.name.replace(/\.(json\.gz|jpg|bin\.gz)$/, (m) => `-${hash(buf)}${m}`);
  fs.writeFileSync(path.join(dist, 'data/pack', name), buf);
  f.name = name;
}
fs.writeFileSync(path.join(dist, 'data/pack/manifest.json'), JSON.stringify(man));

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\n?/, '');
html = html.replace('<script type="module" src="./src/main.js"></script>', `<script type="module" src="./${jsName}"></script>`);
if (!html.includes(jsName)) throw new Error('index.html: could not point at the bundle');
fs.writeFileSync(path.join(dist, 'index.html'), html);
fs.writeFileSync(path.join(dist, '.nojekyll'), '');
const cname = process.env.CNAME || (fs.existsSync(path.join(root, 'CNAME')) ? fs.readFileSync(path.join(root, 'CNAME'), 'utf8') : '');
if (cname.trim()) fs.writeFileSync(path.join(dist, 'CNAME'), cname.trim() + '\n');

// Guard: nothing local-only may ship.
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : files.push(p); } };
walk(dist);
const bad = files.filter((f) => /labs\/|tools\/|\.env|osm\.json$|world\.json$/.test(path.relative(dist, f)));
if (bad.length) throw new Error('dev-only files in dist: ' + bad.join(', '));
const total = files.reduce((a, f) => a + fs.statSync(f).size, 0);
console.log(`dist: ${files.length} files, ${(total / 1e6).toFixed(2)} MB`);
for (const f of files) console.log('  ' + path.relative(dist, f), (fs.statSync(f).size / 1e3).toFixed(0) + ' kB');
