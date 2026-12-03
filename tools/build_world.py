#!/usr/bin/env python3
"""Bake OpenStreetMap data for ECU into a compact world pack.

Inputs:  data/osm.json (+ data/osm_north.json if present)
Outputs: data/world.json (readable), data/pack/world.json.gz, data/pack/manifest.json

Coordinates are local metres around LAT0/LON0 (+x east, +z south), stored as decimetre integers.
Run: python3 -I tools/build_world.py
"""
import gzip, json, math, os, random, sys
from shapely.geometry import Polygon, LineString, Point, MultiPolygon, box
from shapely.ops import unary_union, linemerge, polygonize
from shapely.prepared import prep
from shapely.strtree import STRtree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAT0, LON0 = 35.6074, -77.3665
BBOX = (35.5925, -77.3770, 35.6230, -77.3540)  # S W N E
KX = 111320 * math.cos(math.radians(LAT0))
KZ = 110574

def proj(lat, lon):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)

S, W, N, E = BBOX
X0, Z1 = proj(S, W)
X1, Z0 = proj(N, E)
WORLD = box(X0, Z0, X1, Z1)

def dm(v):
    return int(round(v * 10))

def h32(n):
    n = (n ^ 61) ^ (n >> 16); n = (n + (n << 3)) & 0xFFFFFFFF
    n ^= n >> 4; n = (n * 0x27d4eb2d) & 0xFFFFFFFF; n ^= n >> 15
    return n

# ---------------------------------------------------------------- load
els = {}
for fn in ("osm.json", "osm_north.json"):
    p = os.path.join(ROOT, "data", fn)
    if os.path.exists(p):
        for e in json.load(open(p))["elements"]:
            k = (e["type"], e["id"])
            if k not in els or "tags" in e:
                els[k] = e
nodes = {i: proj(e["lat"], e["lon"]) for (t, i), e in els.items() if t == "node"}
ways = {i: e for (t, i), e in els.items() if t == "way"}
rels = {i: e for (t, i), e in els.items() if t == "relation"}
print(f"nodes {len(nodes)} ways {len(ways)} relations {len(rels)}", file=sys.stderr)

def way_coords(w):
    return [nodes[n] for n in w.get("nodes", []) if n in nodes]

def ring_poly(coords):
    if len(coords) < 4 or coords[0] != coords[-1]:
        return None
    p = Polygon(coords)
    if not p.is_valid:
        p = p.buffer(0)
    return p if not p.is_empty else None

def rel_poly(r):
    outers, inners = [], []
    for m in r.get("members", []):
        if m["type"] != "way" or m["ref"] not in ways:
            continue
        c = way_coords(ways[m["ref"]])
        if len(c) >= 2:
            (inners if m.get("role") == "inner" else outers).append(LineString(c))
    if not outers:
        return None
    polys = list(polygonize(linemerge(outers) if len(outers) > 1 else outers))
    if not polys:
        return None
    g = unary_union(polys)
    if inners:
        ip = list(polygonize(linemerge(inners) if len(inners) > 1 else inners))
        if ip:
            g = g.difference(unary_union(ip))
    return g if g.is_valid else g.buffer(0)

def polys_of(g):
    if g is None or g.is_empty:
        return []
    if isinstance(g, Polygon):
        return [g]
    return [p for p in getattr(g, "geoms", []) if isinstance(p, Polygon)]

def tagged_polys():
    for i, w in ways.items():
        t = w.get("tags")
        if t:
            p = ring_poly(way_coords(w))
            if p is not None:
                yield ("w", i, t, p)
    for i, r in rels.items():
        t = r.get("tags")
        if t and t.get("type") in ("multipolygon", "boundary", None) or (t and "building" in t):
            p = rel_poly(r)
            if p is not None:
                yield ("r", i, t, p)

TP = list(tagged_polys())

# ---------------------------------------------------------------- campus outline
campus = []
for kind, i, t, p in TP:
    if t.get("amenity") in ("university", "college") or (kind == "r" and i in (13499895, 13499893, 13499890)):
        campus.append(p)
CAMPUS = unary_union(campus).buffer(0) if campus else Polygon()
CAMPUS_P = prep(CAMPUS)

# ---------------------------------------------------------------- landmarks
LM = {}
for kind, i, t, p in TP:
    if kind == "w" and i == 170965116:
        LM["stadium"] = p
    if kind == "w" and i == 364547020:
        LM["mall"] = p
    if kind == "w" and i == 253124610:
        LM["wright"] = p
    if kind == "w" and i == 267463522:
        LM["cupola"] = p
fountain = None
for (t, i), e in els.items():
    if t == "node" and i == 2589916673:
        fountain = proj(e["lat"], e["lon"])
STADIUM = LM.get("stadium", Polygon())
STADIUM_P = prep(STADIUM.buffer(4))

# ---------------------------------------------------------------- The Grid (not in OSM): north of E 5th St
fifth = []
for i, w in ways.items():
    t = w.get("tags", {})
    nm = t.get("name", "")
    if "highway" in t and nm.replace("East ", "E ").replace("Fifth", "5th") in ("E 5th Street", "E 5th St"):
        fifth.append(LineString(way_coords(w)))
GRID = Polygon()
if fifth:
    pts = sorted([c for l in fifth for c in l.coords], key=lambda c: c[0])
    # keep the northernmost z for each 20 m x-bin so the line is single-valued
    bins = {}
    for x, z in pts:
        b = round(x / 20)
        bins[b] = min(bins.get(b, (x, z)), (x, z), key=lambda c: c[1])
    line = [bins[b] for b in sorted(bins)]
    line = [(X0, line[0][1])] + line + [(X1, line[-1][1])]
    GRID = Polygon(line + [(X1, Z0), (X0, Z0)]).buffer(0)
    main = [p for kind, i, t, p in TP if kind == "r" and i == 13499895]
    if main:
        cx0, _, cx1, _ = main[0].bounds  # "next to campus": the blocks across 5th St from Main Campus
        GRID = GRID.intersection(box(cx0 - 80, Z0, cx1 + 80, Z1))
    # ...and it ends at the Tar River: drop everything north of the river's south bank.
    tar = [LineString(way_coords(w)) for w in ways.values()
           if w.get("tags", {}).get("waterway") == "river" and "Tar" in w.get("tags", {}).get("name", "")]
    if tar:
        rb = {}
        for l in tar:
            for x, z in l.coords:
                b = round(x / 20)
                rb[b] = max(rb.get(b, z), z)
        rl = [(b * 20, rb[b] + 35) for b in sorted(rb)]  # ~35 m: half the river plus the bank
        rl = [(X0 - 50, rl[0][1])] + rl + [(X1 + 50, rl[-1][1])]
        GRID = GRID.difference(Polygon(rl + [(X1 + 50, Z0 - 50), (X0 - 50, Z0 - 50)]).buffer(0))
    GRID = GRID.difference(CAMPUS.buffer(-5)) if not CAMPUS.is_empty else GRID
print(f"5th St segments {len(fifth)}, Grid area {GRID.area/1e6:.2f} km2", file=sys.stderr)
GRID_P = prep(GRID)

# ---------------------------------------------------------------- areas (land cover)
def area_kind(t):
    if t.get("natural") == "water" or t.get("waterway") == "riverbank" or t.get("water"):
        return "water"
    if t.get("natural") in ("wood",) or t.get("landuse") == "forest":
        return "wood"
    if t.get("natural") in ("scrub", "grassland", "wetland"):
        return "wood" if t.get("natural") == "wetland" else "grass"
    if t.get("leisure") in ("pitch", "track"):
        return "track" if t.get("leisure") == "track" else "pitch"
    if t.get("leisure") == "stadium":
        return "stadium"
    if t.get("leisure") in ("park", "garden", "playground", "dog_park") or t.get("landuse") in (
            "grass", "meadow", "recreation_ground", "village_green", "cemetery"):
        return "grass"
    if t.get("amenity") == "parking" or t.get("parking"):
        return "parking"
    if t.get("natural") == "sand":
        return "sand"
    if t.get("highway") == "pedestrian" and t.get("area") == "yes":
        return "plaza"
    if t.get("amenity") in ("university", "college"):
        return "campus"
    return None

AREA_ORDER = ["campus", "grass", "wood", "sand", "parking", "plaza", "pitch", "track", "stadium", "water"]
areas = []
named = []  # (name, polygon, importance)
for kind, i, t, p in TP:
    if "building" in t:
        continue
    k = area_kind(t)
    if k is None:
        continue
    p = p.intersection(WORLD)
    for pp in polys_of(p):
        pp = pp.simplify(0.8)
        if pp.area < 20 or pp.is_empty:
            continue
        areas.append((k, pp, t.get("name")))
    if t.get("name") and k in ("grass", "stadium", "pitch", "campus", "water", "wood"):
        named.append((t["name"], p, 1 if k != "campus" else 0))

# The river line, if only a waterway centreline is mapped
rivers = []
for i, w in ways.items():
    t = w.get("tags", {})
    if t.get("waterway") in ("river", "stream", "canal", "drain", "ditch"):
        c = way_coords(w)
        if len(c) >= 2:
            wd = {"river": 60, "canal": 8, "stream": 4}.get(t["waterway"], 2.5)
            rivers.append((LineString(c), wd, t.get("name")))
            if t.get("name"):
                named.append((t["name"], LineString(c).buffer(wd), 1))

# ---------------------------------------------------------------- roads
ROAD_W = {"motorway": 16, "trunk": 14, "primary": 13, "secondary": 11, "tertiary": 9.5, "primary_link": 7,
          "secondary_link": 7, "tertiary_link": 6, "residential": 7.5, "unclassified": 7, "living_street": 6,
          "service": 4.5, "pedestrian": 6, "footway": 2.6, "cycleway": 2.6, "path": 1.8, "steps": 2.6,
          "track": 3, "corridor": 0}
WALK = {"pedestrian", "footway", "cycleway", "path", "steps", "track"}
roads = []
road_geoms = []
for i, w in ways.items():
    t = w.get("tags", {})
    hw = t.get("highway")
    if not hw or hw not in ROAD_W or ROAD_W[hw] == 0 or t.get("area") == "yes":
        continue
    c = way_coords(w)
    if len(c) < 2:
        continue
    ls = LineString(c).simplify(0.4)
    width = ROAD_W[hw]
    try:
        if "width" in t:
            width = max(1.5, min(30, float(t["width"].split()[0])))
        elif "lanes" in t and hw not in WALK:
            width = max(width, int(t["lanes"]) * 3.4)
    except ValueError:
        pass
    k = "walk" if hw in WALK else "road"
    if hw == "footway" and t.get("footway") == "sidewalk":
        k = "side"
    roads.append({"k": k, "w": dm(width), "p": [v for xy in ls.coords for v in (dm(xy[0]), dm(xy[1]))],
                  "n": t.get("name", ""), **({"o": 1} if t.get("oneway") in ("yes", "1", "-1", "true") or t.get("junction") == "roundabout" else {})})
    road_geoms.append(ls.buffer(width / 2 + 0.6, cap_style=2))
    if t.get("name") and k == "road":
        named.append((t["name"], ls.buffer(width / 2 + 3), 3))
ROADS = unary_union(road_geoms) if road_geoms else Polygon()
print(f"roads {len(roads)}", file=sys.stderr)

# ---------------------------------------------------------------- buildings
BRICK = 3      # campus brick variants
HOUSE = 6      # Grid house siding variants
COMM = 3
buildings = []
stands = []
bpolys = []
names = []
def name_idx(n):
    if not n:
        return -1
    if n not in names:
        names.append(n)
    return names.index(n)

def obb(p):
    r = p.minimum_rotated_rectangle
    c = list(r.exterior.coords)[:4]
    return c

for kind, i, t, p in TP:
    b = t.get("building") or t.get("building:part")
    if not b or b in ("roof", "construction", "no"):
        continue
    if i == 267463522:          # The Cupola: hand-built landmark
        continue
    gp = p.intersection(WORLD)
    for pp in polys_of(gp):
        a0 = pp.area
        if a0 < 12:
            continue
        # Stadium stands are hand-built; drop OSM grandstands inside the bowl.
        # Grandstands are built as seating from their mapped outlines (client), not as boxes.
        if b == "grandstand":
            stands.append([v for xy in list(pp.simplify(0.4).exterior.coords)[:-1] for v in (dm(xy[0]), dm(xy[1]))])
            continue
        pp = pp.simplify(0.5)
        if not pp.is_valid:
            pp = pp.buffer(0)
            if not isinstance(pp, Polygon):
                continue
        # Keep real courtyards (e.g. Joyner Library's), drop tiny light wells.
        holes = [h for h in pp.interiors if Polygon(h).area > 60]
        a = pp.area
        c = pp.centroid
        on_campus = CAMPUS_P.contains(c)
        in_grid = GRID_P.contains(c)
        lv = None
        try:
            lv = float(t["building:levels"]) if "building:levels" in t else None
        except ValueError:
            pass
        hgt = None
        try:
            hgt = float(t["height"].split()[0]) if "height" in t else None
        except ValueError:
            pass
        roof = 0  # 0 flat+parapet, 1 gable along OBB long axis, 2 hip
        hv = h32(i)
        if on_campus or b in ("university", "dormitory", "college", "school", "public"):
            cls, var = 0, hv % BRICK
            H = hgt or (lv * 3.8 + 1.5 if lv else min(8 + math.sqrt(a) / 7.5, 18.5))
            if a < 120:
                H = min(H, 6)
            if a < 900 and not lv:
                roof = 2
        elif b in ("house", "detached", "residential", "semidetached_house", "bungalow") or (
                a < 260 and b == "yes" and not CAMPUS_P.contains(c)):
            cls, var = 1, hv % HOUSE
            H = hgt or (lv * 3.2 + 1.0 if lv else (3.6 if a < 45 else 6.2 + (hv % 3) * 0.6))
            roof = 1 if a >= 45 else 0
        else:
            cls, var = 2, hv % COMM
            H = hgt or (lv * 3.6 + 1.5 if lv else (3.5 if a < 40 else min(6 + math.sqrt(a) / 7, 15)))
        if i == 253124610:  # Wright Auditorium
            cls, var, H, roof = 3, 0, 15.5, 2
        nm = t.get("name")
        ring = list(pp.exterior.coords)[:-1]
        if Polygon(ring).exterior.is_ccw:  # store clockwise in x/z (consistent outward normals)
            ring = ring[::-1]
        rec = {"r": [v for xy in ring for v in (dm(xy[0]), dm(xy[1]))], "h": dm(H), "c": cls, "v": var,
               "f": roof, "n": name_idx(nm), "id": i}
        if holes:
            rec["hl"] = []
            for h in holes:
                hr = list(h.coords)[:-1]
                rec["hl"].append([v for xy in hr for v in (dm(xy[0]), dm(xy[1]))])
        if roof == 1:
            rec["o"] = [v for xy in obb(pp) for v in (dm(xy[0]), dm(xy[1]))]
        if in_grid:
            rec["g"] = 1
        buildings.append(rec)
        bpolys.append(pp)
        if nm:
            named.append((nm, pp.buffer(6), 2))
print(f"buildings {len(buildings)}", file=sys.stderr)
BLD = unary_union([p.buffer(2.0) for p in bpolys])

# ---------------------------------------------------------------- trees
random.seed(1907)  # ECU founded 1907
WATER = unary_union([p for k, p, n in areas if k == "water"] + [l.buffer(w / 2) for l, w, n in rivers]) \
    if areas else Polygon()
HARD = unary_union([p for k, p, n in areas if k in ("parking", "plaza", "pitch", "track", "stadium", "sand")])
BLOCK = prep(unary_union([BLD, ROADS, WATER, HARD, STADIUM.buffer(8)]))

def grove(x, z):
    # low-frequency clustering field in 0..1
    return 0.5 + 0.25 * math.sin(x * 0.021 + 1.3) * math.cos(z * 0.017 - 0.4) + 0.25 * math.sin((x + z) * 0.009)

trees = []
def try_tree(x, z, sp):
    if not WORLD.contains(Point(x, z)) or BLOCK.contains(Point(x, z)):
        return
    s = 0.75 + random.random() * 0.6
    trees.append((x, z, sp, s))

def scatter(poly, spacing, pine_p, cluster=0.45):
    minx, minz, maxx, maxz = poly.bounds
    pp = prep(poly)
    x = minx
    while x < maxx:
        z = minz
        while z < maxz:
            jx = x + random.uniform(-0.45, 0.45) * spacing
            jz = z + random.uniform(-0.45, 0.45) * spacing
            if grove(jx, jz) > cluster and pp.contains(Point(jx, jz)):
                try_tree(jx, jz, 1 if random.random() < pine_p else 0)
            z += spacing
        x += spacing

for k, p, n in areas:
    if k == "wood":
        scatter(p, 7, 0.55, 0.2)
    elif k == "grass" and p.area < 400000:
        scatter(p, 16, 0.15, 0.5)
if "mall" in LM:
    scatter(LM["mall"], 11, 0.0, 0.28)  # the Mall's big oaks
# Campus walks lined with oaks (the Mall especially)
for r in roads:
    if r["k"] != "walk":
        continue
    pts = [(r["p"][j] / 10, r["p"][j + 1] / 10) for j in range(0, len(r["p"]), 2)]
    ls = LineString(pts)
    if not CAMPUS_P.intersects(ls):
        continue
    d = random.uniform(0, 8)
    off = r["w"] / 20 + 4.5
    while d < ls.length:
        a = ls.interpolate(d); b = ls.interpolate(min(d + 1, ls.length))
        dx, dz = b.x - a.x, b.y - a.y
        L = math.hypot(dx, dz) or 1
        nx, nz = -dz / L, dx / L
        side = 1 if random.random() < 0.5 else -1
        if grove(a.x, a.y) > 0.42:
            try_tree(a.x + nx * off * side, a.y + nz * off * side, 0)
        d += random.uniform(13, 22)
# Residential lots (outside campus): yard trees, more pines, clustered
yards = WORLD.difference(CAMPUS.buffer(0))
scatter(yards, 19, 0.45, 0.52)
print(f"trees {len(trees)}", file=sys.stderr)

# ---------------------------------------------------------------- named places for banners
named.append(("The Grid", GRID, 0))
# Neighbourhoods students actually call them: College Hill (OSM's "ECU College Hill District") and the West End
# (not mapped: the hull of its residence halls and dining hall, with a margin).
for nm_, g_, imp_ in list(named):
    if nm_ == "ECU College Hill District":
        named.append(("College Hill", g_, 0))
we = [bp for bp, rec in zip(bpolys, buildings) if rec["n"] >= 0 and any(k in names[rec["n"]] for k in
      ("Clement Residence", "Greene Residence", "White Residence", "Fletcher Residence", "Garrett Residence", "West End Dining"))]
if we:
    named.append(("West End", unary_union(we).convex_hull.buffer(45), 0))
if "mall" in LM:
    named.append(("The Mall", LM["mall"], 1))
places = []
seen = set()
for nm, g, imp in named:
    for pp in polys_of(g.intersection(WORLD)) if not isinstance(g, LineString) else []:
        pp = pp.simplify(1.5)
        if pp.area < 30:
            continue
        ring = list(pp.exterior.coords)[:-1]
        places.append({"n": nm, "i": imp, "a": round(pp.area),
                       "r": [v for xy in ring for v in (dm(xy[0]), dm(xy[1]))]})
places.sort(key=lambda p: -p["a"])  # big first; the client keeps the smallest match

# ---------------------------------------------------------------- tailgate / cooler spots
coolers = []
if fountain:
    coolers.append([dm(fountain[0]), dm(fountain[1]), 2])  # Wright Fountain: hydrate
for k, p, n in areas:
    if k == "parking" and STADIUM.distance(p) < 450 and p.area > 1500:
        c = p.representative_point()
        coolers.append([dm(c.x), dm(c.y), 0])
if "mall" in LM:
    m = LM["mall"]
    for _ in range(4):
        for __ in range(40):
            minx, minz, maxx, maxz = m.bounds
            x, z = random.uniform(minx, maxx), random.uniform(minz, maxz)
            if m.contains(Point(x, z)) and not BLD.contains(Point(x, z)):
                coolers.append([dm(x), dm(z), 0]); break
grid_houses = [b for b in buildings if b.get("g") and b["c"] == 1]
random.shuffle(grid_houses)
for b in grid_houses[:26]:
    xs, zs = b["r"][0::2], b["r"][1::2]
    cx, cz = sum(xs) / len(xs) / 10, sum(zs) / len(zs) / 10
    b["party"] = 1
    coolers.append([dm(cx), dm(cz), 3])  # porch party: placed at the house by the client
water_spots = 0
for k, p, n in areas:
    if k in ("pitch", "grass") and CAMPUS_P.contains(p.centroid) and p.area > 3000 and water_spots < 8:
        c = p.representative_point(); coolers.append([dm(c.x), dm(c.y), 1]); water_spots += 1

# ---------------------------------------------------------------- write
def ringdm(p):
    out = []
    for pp in polys_of(p):
        out.append([v for xy in list(pp.exterior.coords)[:-1] for v in (dm(xy[0]), dm(xy[1]))])
    return out

world = {
    "v": 1,
    "origin": [LAT0, LON0],
    "bounds": [dm(X0), dm(Z0), dm(X1), dm(Z1)],
    "names": names,
    "b": buildings,
    "areas": [{"k": k, "r": ringdm(p)[0], "h": [[v for xy in list(i.coords)[:-1] for v in (dm(xy[0]), dm(xy[1]))]
                                                  for i in p.interiors]}
              for k, p, n in sorted(areas, key=lambda a: AREA_ORDER.index(a[0])) if ringdm(p)],
    "rivers": [{"w": dm(w), "p": [v for xy in l.coords for v in (dm(xy[0]), dm(xy[1]))]} for l, w, n in rivers],
    "roads": roads,
    "trees": [v for x, z, sp, s in trees for v in (dm(x), dm(z), sp, int(s * 100))],
    "places": places,
    "coolers": coolers,
    "lm": {
        "fountain": [dm(fountain[0]), dm(fountain[1])] if fountain else None,
        "cupola": ringdm(LM["cupola"])[0] if "cupola" in LM else None,
        "wright": ringdm(LM["wright"])[0] if "wright" in LM else None,
        "stadium": ringdm(LM["stadium"])[0] if "stadium" in LM else None,
        "mall": ringdm(LM["mall"])[0] if "mall" in LM else None,
        "stands": stands,
    },
    "credit": "Map data (c) OpenStreetMap contributors, ODbL",
}
os.makedirs(os.path.join(ROOT, "data", "pack"), exist_ok=True)
raw = json.dumps(world, separators=(",", ":")).encode()
open(os.path.join(ROOT, "data", "world.json"), "wb").write(raw)
gz = gzip.compress(raw, 9, mtime=0)
open(os.path.join(ROOT, "data", "pack", "world.json.gz"), "wb").write(gz)
json.dump({"files": [{"name": "world.json.gz", "bytes": len(gz)}]},
          open(os.path.join(ROOT, "data", "pack", "manifest.json"), "w"))
print(f"world.json {len(raw)/1e6:.2f} MB, gz {len(gz)/1e6:.2f} MB; places {len(places)} coolers {len(coolers)}",
      file=sys.stderr)
