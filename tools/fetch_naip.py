#!/usr/bin/env python3
"""Fetch USDA NAIP aerial imagery (USGS National Map image service) for the map bounds, in tiles, and stitch
it into data/raw/naip.png in the same local-metre frame as the world (x east, z south; row 0 = north edge).

Usage: python3 -I tools/fetch_naip.py [metres_per_pixel=0.6]
Needs: numpy, Pillow.
"""
import io, json, math, os, sys, time, urllib.parse, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAT0, LON0 = 35.6074, -77.3665
BBOX = (35.5925, -77.3770, 35.6230, -77.3540)  # S W N E
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
SVC = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage"

def get(url, tries=4):
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "campus-sim-bake/1.0"}), timeout=120).read()
        except Exception:
            if k == tries - 1: raise
            time.sleep(3 * (k + 1))

def main():
    mpp = float(sys.argv[1]) if len(sys.argv) > 1 else 0.6
    S, W, N, E = BBOX
    Wm, Hm = (E - W) * KX, (N - S) * KZ
    PW, PH = round(Wm / mpp), round(Hm / mpp)
    T = 2000
    out = np.zeros((PH, PW, 3), np.uint8)
    for ty in range(0, PH, T):
        for tx in range(0, PW, T):
            tw, th = min(T, PW - tx), min(T, PH - ty)
            lon0 = W + tx * mpp / KX; lon1 = W + (tx + tw) * mpp / KX
            lat1 = N - ty * mpp / KZ; lat0 = N - (ty + th) * mpp / KZ
            q = dict(bbox=f"{lon0},{lat0},{lon1},{lat1}", bboxSR=4326, imageSR=4326, size=f"{tw},{th}", format="jpg",
                     compression="JPEG", compressionQuality=92, interpolation="RSP_BilinearInterpolation", f="image")
            img = Image.open(io.BytesIO(get(SVC + "?" + urllib.parse.urlencode(q)))).convert("RGB")
            if img.size != (tw, th): img = img.resize((tw, th), Image.BILINEAR)
            out[ty:ty + th, tx:tx + tw] = np.asarray(img)
            print(f"tile {tx},{ty} {img.size}", file=sys.stderr)
    dst = os.path.join(ROOT, "data", "raw", "naip.png")
    Image.fromarray(out).save(dst)
    json.dump({"mpp": mpp, "width": PW, "height": PH, "bbox": BBOX}, open(dst + ".json", "w"))
    print(f"{PW}x{PH} -> {dst}", file=sys.stderr)

if __name__ == "__main__":
    main()
