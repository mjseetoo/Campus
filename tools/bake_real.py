#!/usr/bin/env python3
"""Realistic bake: aerial imagery tiles, roof colours, LiDAR building heights and LiDAR trees.

Run after build_world.py:  python3 -I tools/bake_real.py [lidar npz ...]
Reads   data/world.json, data/raw/naip.png(.json), data/raw/lidar_*.npz
Writes  data/world.json (heights, roof colours, trees replaced), data/pack/world.json.gz,
        data/pack/ground_hi_0.jpg, ground_hi_1.jpg (0.6 m/px, north and south halves), ground_lo.jpg (1.2 m/px),
        data/pack/manifest.json
"""
import glob, gzip, json, math, os, sys
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)

world = json.load(open(P("data", "world.json")))
x0, z0, x1, z1 = [v / 10 for v in world["bounds"]]

# ------------------------------------------------------------------ imagery
img = Image.open(P("data", "raw", "naip.png")).convert("RGB")
meta = json.load(open(P("data", "raw", "naip.png.json")))
mpp = meta["mpp"]
# NAIP is a little flat and cool: lift saturation and contrast slightly, warm it a touch.
img = ImageEnhance.Color(img).enhance(1.18)
img = ImageEnhance.Contrast(img).enhance(1.06)
arr = np.asarray(img).astype(np.float32)
arr[..., 0] *= 1.03; arr[..., 2] *= 0.96
img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
W, H = img.size
half = H // 2
imgW, imgH = W, H
rgb = np.asarray(img)

def px(x, z):
    return (np.clip(((x - x0) / mpp).astype(int), 0, W - 1), np.clip(((z - z0) / mpp).astype(int), 0, H - 1))

def ring_mask_points(ring, step):
    """Grid points (x, z) inside a ring, spaced `step` metres apart."""
    xs, zs = ring[0::2], ring[1::2]
    gx, gz = np.meshgrid(np.arange(min(xs), max(xs), step), np.arange(min(zs), max(zs), step))
    gx, gz = gx.ravel(), gz.ravel()
    inside = np.zeros(gx.shape, bool)
    n = len(xs)
    for i in range(n):
        j = (i - 1) % n
        xi, zi, xj, zj = xs[i], zs[i], xs[j], zs[j]
        c = ((zi > gz) != (zj > gz)) & (gx < (xj - xi) * (gz - zi) / ((zj - zi) or 1e-9) + xi)
        inside ^= c
    return gx[inside], gz[inside]

# ------------------------------------------------------------------ LiDAR
files = sys.argv[1:] or sorted(glob.glob(P("data", "raw", "lidar_*.npz")))
CELL = 1.0
NX, NZ = int((x1 - x0) / CELL) + 1, int((z1 - z0) / CELL) + 1
dtm = dsm = veg = None
if files:
    X, Z, Y, C = [], [], [], []
    for f in files:
        d = np.load(f); X.append(d["x"]); Z.append(d["z"]); Y.append(d["y"]); C.append(d["cls"])
    X, Z, Y, C = [np.concatenate(a) for a in (X, Z, Y, C)]
    print(f"lidar points {len(X)}", file=sys.stderr)
    ix = np.clip(((X - x0) / CELL).astype(int), 0, NX - 1); iz = np.clip(((Z - z0) / CELL).astype(int), 0, NZ - 1)
    flat = iz * NX + ix
    # Ground: mean of class 2 per cell, holes filled from coarser averages.
    g = C == 2
    s = np.bincount(flat[g], Y[g], NX * NZ); c = np.bincount(flat[g], None, NX * NZ)
    dtm = np.where(c > 0, s / np.maximum(c, 1), np.nan).reshape(NZ, NX)
    for k in (4, 16, 64):
        if not np.isnan(dtm).any(): break
        cz, cx = NZ // k + 1, NX // k + 1
        pad = np.full((cz * k, cx * k), np.nan); pad[:NZ, :NX] = dtm
        blk = pad.reshape(cz, k, cx, k)
        m = np.nanmean(np.where(np.isnan(blk), np.nan, blk), axis=(1, 3)) if not np.all(np.isnan(blk)) else None
        up = np.repeat(np.repeat(m, k, 0), k, 1)[:NZ, :NX]
        dtm = np.where(np.isnan(dtm), up, dtm)
    dtm = np.nan_to_num(dtm, nan=np.nanmedian(dtm))
    # Surface maxima: buildings (class 6) and vegetation (3, 4, 5) separately.
    def maxgrid(mask):
        out = np.full(NX * NZ, -1e9, np.float32)
        np.maximum.at(out, flat[mask], Y[mask])
        return out.reshape(NZ, NX)
    # This survey only separates ground (2) from everything else (1). Non-ground maxima form the surface model;
    # inside OSM building footprints that is roof, outside (with a 1.5 m margin) it is tree canopy.
    nonground = (C == 1) | ((C >= 3) & (C <= 6))
    dsm = maxgrid(nonground)
    from PIL import ImageDraw
    fp = Image.new("L", (NX, NZ), 0); dr = ImageDraw.Draw(fp)
    for b in world["b"]:
        ring = [v / 10 for v in b["r"]]
        dr.polygon([((ring[i] - x0) / CELL, (ring[i + 1] - z0) / CELL) for i in range(0, len(ring), 2)], fill=255, outline=255)
    from PIL import ImageFilter
    fp = np.asarray(fp.filter(ImageFilter.MaxFilter(5))) > 0
    veg = np.where(fp, -1e9, dsm).astype(np.float32)
    ground0 = float(np.median(dtm[max(0, int((0 - z0) / CELL) - 20):int((0 - z0) / CELL) + 20, max(0, int((0 - x0) / CELL) - 20):int((0 - x0) / CELL) + 20]))
    print(f"ground at origin {ground0:.2f} m; relief {np.percentile(dtm, 2):.1f}..{np.percentile(dtm, 98):.1f}", file=sys.stderr)

# ------------------------------------------------------------------ buildings: roof colour (NAIP) and height (LiDAR)
changed = 0
for b in world["b"]:
    ring = [v / 10 for v in b["r"]]
    gx, gz = ring_mask_points(ring, 1.0)
    if len(gx) < 4:
        cx, cz = np.mean(ring[0::2]), np.mean(ring[1::2]); gx, gz = np.array([cx]), np.array([cz])
    # Roof colour: median of the inner part of the footprint (avoid walls and shadows at the edges).
    ux, uz = px(gx, gz)
    cols = rgb[uz, ux].astype(np.float32)
    lum = cols.mean(1)
    keep = lum > np.percentile(lum, 25)
    rc = np.median(cols[keep] if keep.sum() > 2 else cols, 0)
    b["rc"] = [int(v) for v in rc]
    if dsm is not None:
        ix = np.clip(((gx - x0) / CELL).astype(int), 0, NX - 1); iz = np.clip(((gz - z0) / CELL).astype(int), 0, NZ - 1)
        top = dsm[iz, ix]; base = dtm[iz, ix]
        ok = top > -1e8
        if ok.sum() >= max(4, 0.25 * len(gx)):
            hts = top[ok] - base[ok]
            eave = float(np.percentile(hts, 50)); ridge = float(np.percentile(hts, 97))
            if 2.5 < eave < 120:
                b["lh"] = int(round(eave * 10)); b["lr"] = int(round(max(ridge, eave) * 10)); changed += 1
print(f"buildings with LiDAR height: {changed}/{len(world['b'])}", file=sys.stderr)

# ------------------------------------------------------------------ grandstand heights (top of the seating, LiDAR)
if dsm is not None and world["lm"].get("stands"):
    sh = []
    for st in world["lm"]["stands"]:
        ring = [v / 10 for v in st]
        gx, gz = ring_mask_points(ring, 1.0)
        if len(gx) < 10: sh.append(None); continue
        ix = np.clip(((gx - x0) / CELL).astype(int), 0, NX - 1); iz = np.clip(((gz - z0) / CELL).astype(int), 0, NZ - 1)
        top = dsm[iz, ix]; ok = top > -1e8
        sh.append(round(float(np.percentile(top[ok] - dtm[iz, ix][ok], 92)), 1) if ok.sum() > 10 else None)
    world["lm"]["standsH"] = sh
    print(f"grandstand heights (LiDAR): {sh}", file=sys.stderr)

# ------------------------------------------------------------------ trees from the canopy height model
if veg is not None:
    chm = np.where(veg > -1e8, veg - dtm, 0).astype(np.float32)
    chm[chm < 0] = 0
    # Local maxima in a 5 m window above 4 m are tree tops; crown radius from the size of the canopy blob.
    from numpy.lib.stride_tricks import sliding_window_view
    r = 2
    pad = np.pad(chm, r, constant_values=0)
    win = sliding_window_view(pad, (2 * r + 1, 2 * r + 1))
    mx = win.max(axis=(2, 3))
    peaks = (chm >= mx) & (chm > 4.0)
    pz, pxs = np.nonzero(peaks)
    hts = chm[pz, pxs]
    # Thin: keep the tallest peak within 3.5 m.
    order = np.argsort(-hts)
    taken = np.zeros_like(chm, bool); trees = []
    for k in order:
        zz, xx = pz[k], pxs[k]
        h = float(chm[zz, xx])
        # One tree per crown: suppress lower peaks within ~0.3 x height (crowns of big oaks have many bumps).
        rr = int(max(3, min(9, 0.3 * h)))
        if taken[max(0, zz - rr):zz + rr + 1, max(0, xx - rr):xx + rr + 1].any(): continue
        taken[zz, xx] = True
        # Crown radius: distance to where the canopy drops below 55% of the top, along 8 directions.
        rads = []
        for dz, dx in ((0, 1), (1, 0), (0, -1), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            s = 1.414 if dz and dx else 1.0
            for d in range(1, 12):
                z2, x2 = zz + dz * d, xx + dx * d
                if not (0 <= z2 < NZ and 0 <= x2 < NX) or chm[z2, x2] < 0.55 * h: break
            rads.append(d * s)
        cr = float(np.clip(np.median(rads), 1.5, 11))
        x = x0 + (xx + 0.5) * CELL; z = z0 + (zz + 0.5) * CELL
        # Species guess: tall, narrow crowns are loblolly pines; broad ones hardwoods.
        pine = 1 if (h > 17 and cr < h * 0.22) else 0
        trees.append((x, z, h, cr, pine))
    print(f"lidar trees {len(trees)}", file=sys.stderr)
    # Trunks must stand on open ground. LiDAR finds the crown top, and street trees lean over the road, so trunks
    # landed in streets and on sidewalks. Move each blocked trunk to the nearest open spot within its crown's reach
    # (so the crown still overhangs the street, as it does), else drop the tree.
    from shapely.geometry import LineString as _LS, Polygon as _Poly, Point as _Pt
    from shapely.ops import unary_union as _uu
    from shapely.prepared import prep as _prep
    blk = []
    for r in world["roads"]:
        pts = [(r["p"][i] / 10, r["p"][i + 1] / 10) for i in range(0, len(r["p"]), 2)]
        if len(pts) >= 2: blk.append(_LS(pts).buffer(r["w"] / 20 + (0.9 if r["k"] == "road" else 0.6)))
    for a_ in world["areas"]:
        if a_["k"] in ("parking", "plaza", "water", "pitch", "track", "stadium"):
            rr = [(a_["r"][i] / 10, a_["r"][i + 1] / 10) for i in range(0, len(a_["r"]), 2)]
            if len(rr) >= 3: blk.append(_Poly(rr).buffer(0.5))
    for b in world["b"]:
        rr = [(b["r"][i] / 10, b["r"][i + 1] / 10) for i in range(0, len(b["r"]), 2)]
        if len(rr) >= 3: blk.append(_Poly(rr).buffer(1.2))
    BLK = _prep(_uu([g.buffer(0) for g in blk]))
    moved = dropped = 0; kept = []
    dirs = [(math.cos(k * math.pi / 8), math.sin(k * math.pi / 8)) for k in range(16)]
    for (x, z, h, cr, sp) in trees:
        if not BLK.contains(_Pt(x, z)): kept.append((x, z, h, cr, sp)); continue
        spot = None
        for d in np.arange(1.0, min(max(cr, 3.0), 7.0) + 0.01, 0.75):
            for (ux, uz) in dirs:
                if not BLK.contains(_Pt(x + ux * d, z + uz * d)): spot = (x + ux * d, z + uz * d); break
            if spot: break
        if spot: kept.append((spot[0], spot[1], h, cr, sp)); moved += 1
        else: dropped += 1
    trees = kept
    print(f"trees off paving: moved {moved}, dropped {dropped}, kept {len(trees)}", file=sys.stderr)
    world["trees"] = []
    world["trees_v"] = 2
    world["trees"] = [v for x, z, h, cr, sp in trees for v in (int(round(x * 10)), int(round(z * 10)), sp, int(round(h * 10)), int(round(cr * 10)))]

# ------------------------------------------------------------------ ground imagery with tree canopy painted out
# The aerial photo shows treetops, but the 3D trees now stand there; underneath should be lawn, not leaves.
if veg is not None:
    from PIL import ImageFilter
    can = (np.where(veg > -1e8, veg - dtm, 0) > 2.5).astype(np.uint8) * 255
    canI = Image.fromarray(can).resize((W, H), Image.NEAREST).filter(ImageFilter.MaxFilter(3))
    cm = np.asarray(canI) > 0
    # Never paint over water (the river keeps its real colour under the water surface).
    from PIL import ImageDraw as _D
    wm = Image.new("L", (W, H), 0); _d = _D.Draw(wm)
    for a_ in world["areas"]:
        if a_["k"] == "water":
            rr = [v / 10 for v in a_["r"]]
            _d.polygon([((rr[i] - x0) / mpp, (rr[i + 1] - z0) / mpp) for i in range(0, len(rr), 2)], fill=255)
    water_px = np.asarray(wm) > 0
    cm &= ~water_px
    canI = Image.fromarray((cm * 255).astype(np.uint8))
    a = np.asarray(img).astype(np.float32)
    grass = (~cm) & (a[..., 1] > a[..., 0] + 4) & (a[..., 1] > a[..., 2] + 4)
    def blur(x, r):
        return np.asarray(Image.fromarray(x).filter(ImageFilter.GaussianBlur(r)), dtype=np.float32)
    wsum = blur((grass * 255).astype(np.uint8), 30) / 255 + 1e-3
    fill = np.zeros_like(a)
    for c in range(3):
        fill[..., c] = blur(np.clip(a[..., c] * grass, 0, 255).astype(np.uint8), 30) / wsum
    lawn = np.array([112, 134, 70], np.float32)          # shaded Greenville lawn where no open grass is nearby
    k = np.clip(wsum * 3, 0, 1)[..., None]
    fill = fill * k + lawn * (1 - k)
    rng = np.random.default_rng(7)
    fill *= (0.9 + 0.2 * rng.random((H, W, 1))).astype(np.float32)   # break up the smoothness a little
    # Tree shadows baked into the photo would double up with the engine's own shadows: lift dark, non-roof
    # pixels near canopy to the lawn fill as well.
    near = np.asarray(canI.filter(ImageFilter.MaxFilter(25))) > 0
    lum = a.mean(2)
    fpI = Image.fromarray((fp.astype(np.uint8) * 255)).resize((W, H), Image.NEAREST)
    shadow = near & (lum < 80) & ~(np.asarray(fpI) > 0) & ~water_px
    canI = Image.fromarray(((cm | shadow) * 255).astype(np.uint8))
    soft = np.asarray(canI.filter(ImageFilter.GaussianBlur(2)), dtype=np.float32)[..., None] / 255
    a = a * (1 - soft) + fill * soft * 1.05
    img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    print(f"canopy painted out: {cm.mean()*100:.0f}% of the map", file=sys.stderr)
# Sharpen the 0.6 m photo a little (it is soft from resampling) so edges of walks, lots and lawns read crisply.
img = img.filter(ImageFilter.UnsharpMask(radius=1.6, percent=70, threshold=2))
os.makedirs(P("data", "pack"), exist_ok=True)
img.crop((0, 0, W, half)).save(P("data", "pack", "ground_hi_0.jpg"), quality=80, optimize=True, progressive=True)
img.crop((0, half, W, H)).save(P("data", "pack", "ground_hi_1.jpg"), quality=80, optimize=True, progressive=True)
img.resize((W // 2, H // 2), Image.LANCZOS).save(P("data", "pack", "ground_lo.jpg"), quality=78, optimize=True, progressive=True)
world["ground"] = {"mpp": mpp, "w": W, "h": H, "split": half, "x0": x0, "z0": z0}

# ------------------------------------------------------------------ water: level surfaces over carved beds
# LiDAR has no ground points on water; use its water-surface returns (class 9) for the level and dig the bed.
if dtm is not None:
    from PIL import ImageDraw
    wl_pts = (C == 9)
    for a in world["areas"]:
        if a["k"] != "water": continue
        ring = [v / 10 for v in a["r"]]
        im_ = Image.new("L", (NX, NZ), 0)
        ImageDraw.Draw(im_).polygon([((ring[i] - x0) / CELL, (ring[i + 1] - z0) / CELL) for i in range(0, len(ring), 2)], fill=255)
        m_ = np.asarray(im_) > 0
        if m_.sum() < 4: continue
        cells = flat[wl_pts]; inside = m_.ravel()[cells]
        if inside.sum() > 20: level = float(np.median(Y[wl_pts][inside]))
        else:
            shore = [dtm[min(NZ - 1, max(0, int((ring[i + 1] - z0) / CELL))), min(NX - 1, max(0, int((ring[i] - x0) / CELL)))] for i in range(0, len(ring), 2)]
            level = float(np.percentile(shore, 10)) - 0.3
        dtm[m_] = np.minimum(dtm[m_], level - 1.2)
        a["wl"] = round(level - ground0, 2)
        print(f"water level {level - ground0:.2f} m rel. origin ({'lidar' if inside.sum() > 20 else 'shore'})", file=sys.stderr)

# ------------------------------------------------------------------ terrain: 2 m height grid relative to the origin
if dtm is not None:
    from PIL import ImageFilter
    TC = 2.0
    k = int(TC / CELL)
    hz, hx = NZ // k, NX // k
    t = dtm[:hz * k, :hx * k].reshape(hz, k, hx, k).mean(axis=(1, 3)) - ground0
    # Smooth LiDAR noise (cars, curbs, small berms) but keep the slopes and the river bluff.
    # (separable 5-tap binomial, twice ~ gaussian sigma 1.4 cells)
    for _ in range(2):
        for ax in (0, 1):
            p_ = np.pad(t, [(2, 2) if i == ax else (0, 0) for i in range(2)], mode="edge")
            sl = lambda o: np.take(p_, range(o, o + t.shape[ax]), axis=ax)
            t = (sl(0) + 4 * sl(1) + 6 * sl(2) + 4 * sl(3) + sl(4)) / 16
    cm_ = np.round(t * 20).astype(np.int16)                     # 5 cm steps
    # Row-delta predictor makes it compress well.
    delta = np.diff(cm_.astype(np.int32), axis=1, prepend=0).astype(np.int16)
    open(P("data", "pack", "height.bin.gz"), "wb").write(gzip.compress(delta.tobytes(), 9, mtime=0))
    world["terrain"] = {"unit": 0.05, "cell": TC, "nx": int(hx), "nz": int(hz), "x0": x0, "z0": z0, "base": round(ground0, 2),
                        "min": round(float(t.min()), 2), "max": round(float(t.max()), 2)}
    print(f"terrain {hx}x{hz} @ {TC} m, {t.min():.1f}..{t.max():.1f} m rel. origin", file=sys.stderr)

# ------------------------------------------------------------------ write
raw = json.dumps(world, separators=(",", ":")).encode()
open(P("data", "world.json"), "wb").write(raw)
gz = gzip.compress(raw, 9, mtime=0)
open(P("data", "pack", "world.json.gz"), "wb").write(gz)
files_out = [{"name": "world.json.gz", "bytes": len(gz)}]
if os.path.exists(P("data", "pack", "height.bin.gz")):
    files_out.append({"name": "height.bin.gz", "bytes": os.path.getsize(P("data", "pack", "height.bin.gz")), "kind": "height"})
for n in ("ground_lo.jpg", "ground_hi_0.jpg", "ground_hi_1.jpg"):
    files_out.append({"name": n, "bytes": os.path.getsize(P("data", "pack", n)), "kind": "image"})
json.dump({"files": files_out}, open(P("data", "pack", "manifest.json"), "w"))
print(f"world.json.gz {len(gz)/1e6:.2f} MB; imagery {sum(f['bytes'] for f in files_out[1:])/1e6:.2f} MB", file=sys.stderr)
