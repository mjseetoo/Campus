#!/usr/bin/env python3
"""Fetch USGS 3DEP LiDAR (Entwine Point Tiles on the public AWS bucket) for the map bounds.

Writes data/raw/lidar_<dataset>.npz with x, z (local metres, same frame as build_world.py), y (elevation, m)
and cls (ASPRS class). Only nodes intersecting the bounds are fetched, down to --depth.

Usage: python3 -I tools/fetch_lidar.py NC_HurricaneFlorence_10_2020 [--depth 10]
Needs: numpy, laspy, lazrs.
"""
import argparse, io, json, math, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import laspy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAT0, LON0 = 35.6074, -77.3665
BBOX = (35.5925, -77.3770, 35.6230, -77.3540)  # S W N E
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
R = 6378137.0
BASE = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public"

def merc(lon, lat):
    return lon * math.pi / 180 * R, math.log(math.tan(math.pi / 4 + lat * math.pi / 360)) * R

def get(url, tries=4):
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "campus-sim-bake/1.0"}), timeout=90).read()
        except Exception as e:
            if k == tries - 1: raise
            time.sleep(2 * (k + 1))

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("dataset"); ap.add_argument("--depth", type=int, default=10)
    a = ap.parse_args()
    ept = json.loads(get(f"{BASE}/{a.dataset}/ept.json"))
    b = ept["bounds"]
    S, W, N, E = BBOX
    x0, y0 = merc(W, S); x1, y1 = merc(E, N)
    def cube(key):
        d, x, y, z = map(int, key.split("-")); w = (b[3] - b[0]) / 2 ** d
        return d, b[0] + x * w, b[1] + y * w, w
    def hit(key):
        d, cx, cy, w = cube(key)
        return d <= a.depth and not (cx > x1 or cx + w < x0 or cy > y1 or cy + w < y0)
    hier, todo = {}, ["0-0-0-0"]
    while todo:   # load only the hierarchy pages whose cubes overlap our bounds
        k = todo.pop(); page = json.loads(get(f"{BASE}/{a.dataset}/ept-hierarchy/{k}.json"))
        for kk, v in page.items():
            if not hit(kk): continue
            hier[kk] = v
            if v == -1 and kk != k: todo.append(kk)
        print(f"  hierarchy page {k}: {len(hier)} nodes so far", file=sys.stderr)
    keys = []
    for key, n in hier.items():
        if n <= 0: continue
        d, cx, cy, w = cube(key)
        if d > a.depth: continue
        if cx > x1 or cx + w < x0 or cy > y1 or cy + w < y0: continue
        keys.append(key)
    print(f"{len(keys)} nodes to fetch", file=sys.stderr)
    def fetch(key):
        las = laspy.read(io.BytesIO(get(f"{BASE}/{a.dataset}/ept-data/{key}.laz")))
        X, Y = np.asarray(las.x), np.asarray(las.y)
        m = (X >= x0) & (X <= x1) & (Y >= y0) & (Y <= y1)
        return X[m], Y[m], np.asarray(las.z)[m].astype(np.float32), np.asarray(las.classification)[m].astype(np.uint8), np.asarray(las.return_number)[m].astype(np.uint8)
    out = [[], [], [], [], []]
    with ThreadPoolExecutor(8) as ex:
        for i, r in enumerate(ex.map(fetch, keys)):
            for j in range(5): out[j].append(r[j])
            if i % 50 == 0: print(f"  {i}/{len(keys)}", file=sys.stderr)
    X, Y, Z, C, RN = [np.concatenate(o) for o in out]
    lon = X / R * 180 / math.pi
    lat = (2 * np.arctan(np.exp(Y / R)) - math.pi / 2) * 180 / math.pi
    lx = ((lon - LON0) * KX).astype(np.float32); lz = (-(lat - LAT0) * KZ).astype(np.float32)
    dst = os.path.join(ROOT, "data", "raw", f"lidar_{a.dataset}.npz")
    np.savez_compressed(dst, x=lx, z=lz, y=Z, cls=C, ret=RN)
    print(f"{len(X)} points -> {dst}; classes {np.unique(C, return_counts=True)}", file=sys.stderr)

if __name__ == "__main__":
    main()
