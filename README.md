# ECU Simulator

An unofficial, walkable, 1:1 stylised model of East Carolina University's main campus in Greenville, NC, with
The Grid (north of 5th Street down to the Tar River) and Dowdy-Ficklen Stadium. It runs in the browser
(three.js, WebGL 2) on desktop and phones.

Built with the `campus-simulator` skill (`.claude/skills/campus-simulator`). Design notes: [`DESIGN.md`](DESIGN.md).

## Play

- **Desktop:** WASD or arrows to move · mouse to look (click to lock) · Shift sprint · Space jump · scroll to zoom ·
  **E** crack a cold one / hydrate · **hold Q** to shotgun (release in the gold) · M map · T skip an hour · Esc settings.
- **Phone:** drag on the left to walk (push past the rim to sprint), drag on the right to look, buttons for jump,
  🥤 (crack / hydrate) and 🍺 (hold to shotgun).

Tailgate coolers are at the stadium lots, on the Mall and on Grid porches. Buzz builds with every beer; the Wright
Fountain and the water coolers bring it down. Max it out and your friends walk you home.

## Develop

```sh
npm install                 # three.js, esbuild, playwright (for the boot check)
npm run serve               # http://127.0.0.1:8123/  (no-cache dev server, plain ES modules, no build step)
```

Useful URL flags: `?play` (skip the title), `?q=low|medium|high` (force a quality preset), `?hour=21` (start time),
`?rawdata` (load `data/world.json` instead of the gzip pack).

Console handles live on `window.ecu`: `ecu.go('wright' | 'cupola' | 'stadium' | 'grid' | 'porch' | 'tailgate')`,
`ecu.tp(x, z)`, `ecu.lookAt('wright')`, `ecu.hour(21)`, `ecu.step(n)`, `ecu.bench(60)`, `ecu.layers('trees', false)`.

### Map data

```sh
sh tools/fetch_osm.sh          # Overpass -> data/osm.json         (main campus + stadium)
sh tools/fetch_osm_north.sh    # Overpass -> data/osm_north.json   (The Grid up to the Tar River)
npm run bake                   # -> data/world.json and data/pack/world.json.gz (needs python3 + shapely)
```

The browser never calls Overpass; everything is baked into a ~0.3 MB gzip pack.

### Build and deploy (GitHub Pages)

```sh
npm run build                  # -> dist/ (bundled, minified, content-hashed)
npm run serve:dist & npm run check   # headless boot check: fails on any console error
```

`.github/workflows/deploy.yml` builds, runs the boot check and publishes to GitHub Pages on every push.
One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**. The custom domain lives in the `CNAME` file
(`ecusimulator.live`); set the same domain under Settings → Pages → Custom domain, and point the
domain's DNS at GitHub Pages (`A` records to 185.199.108.153, .109.153, .110.153, .111.153 and a `www` `CNAME` to
`mjseetoo.github.io`).

## Budgets (judge every change against these)

| Item | Budget |
|---|---|
| Frame at the spawn view, High, recent laptop, dpr 2 | ~10 ms |
| One feature or change | ≤ ~0.5 ms |
| One landmark | ≤ ~20k triangles, ≤ 3 draw calls |
| Scene at spawn | ~100–150 draw calls, 1–2 M triangles (measured: 109 calls, 1.49 M tris on Low) |
| First load | a few MB (currently ~0.5 MB over the wire) |

## Credits and licences

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. The baked
  `data/world.json` and `data/pack/*` are derived databases and are also under the ODbL.
- [three.js](https://threejs.org) (MIT), vendored in `vendor/`.
- Unofficial fan project; not affiliated with or endorsed by East Carolina University. No official seals or logos.
  Please drink responsibly; 21+.
