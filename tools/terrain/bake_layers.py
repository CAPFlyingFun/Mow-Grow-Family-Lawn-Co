#!/usr/bin/env python3
# =============================================================================
# bake_layers.py: makes the three terrain layers the viewer draws, nested like
# picture frames (sharpest in the middle):
#
#   1. public/terrain/wailua-1m/   1 m     3.5 km square   NOAA lidar (data/lidar/wailua/), with
#                                                           the island's own heights where the
#                                                           lidar has none, blended over 40 m
#                                                           so there is no step at the join
#   2. public/terrain/region.png   13.7 m  14 km square    GDM's island heights (Beyond Extinction's DEM)
#   3. public/terrain/island.png   109 m   the whole 56 km GDM's overview.png, copied as-is
#   and the sea's shoreline pictures (coast.png, coast-wailua.png) and its ripples (water_normal.png)
#
# All three: Terrarium colours (height = R*256 + G + B/256 - 32768), metres above the sea.
#
# THE ISLET off Wailua (Joshua, 2026-11-27: "leave that terrain alone"): the lidar sees open sea
# there, but the island's heights have a 40 m dome. The dome is kept: where the old island is land
# east of x = 23000 and the lidar says sea, the old height wins.
#
# Run from the repo: python3 tools/terrain/bake_layers.py <path to GDM's Game/public/island>
# Needs numpy, scipy, Pillow.
# =============================================================================
import json, os, sys, shutil
import numpy as np
from PIL import Image
from scipy import ndimage as nd

GDM = sys.argv[1] if len(sys.argv) > 1 else '../gdm/Game/public/island'
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public/terrain')
TOTAL, GRID0, PX = 56000.0, -28000.0, 56000.0 / 4096   # the island: 56 km, 4097 px across at 13.67 m

def read(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(np.float64)
    return (a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768).astype(np.float32)
def write(h, path):
    v = np.clip(h.astype(np.float64) + 32768.0, 0, 65535.99)
    r = np.floor(v / 256); g = np.floor(v - r * 256); b = np.floor((v - r * 256 - g) * 256)
    Image.fromarray(np.stack([r, g, b], -1).astype(np.uint8)).save(path, optimize=True)

# ---- the whole island at 13.67 m, from GDM's 8 x 8 tiles (each 513 px, sharing edges) ----
big = np.zeros((4097, 4097), np.float32)
for c, cl in enumerate('ABCDEFGH'):
    for r in range(8):
        big[r * 512:r * 512 + 513, c * 512:c * 512 + 513] = read(f'{GDM}/kauai/height/{cl}/{cl}{r + 1}.png')
def old_at(x, z):
    """The island's height at world metres (bilinear)."""
    return nd.map_coordinates(big, [(z - GRID0) / PX, (x - GRID0) / PX], order=1, mode='nearest').astype(np.float32)

layers = {}
# ---- 3. the whole island (copied) ----
os.makedirs(OUT, exist_ok=True)
shutil.copy(f'{GDM}/kauai/overview.png', f'{OUT}/island.png')
layers['island'] = dict(file='island.png', x0=GRID0, z0=GRID0, size_m=TOTAL, pixels=513, metres_per_pixel=TOTAL / 512,
                        source='GDM Game/public/island/kauai/overview.png (Beyond Extinction DEM, AWS Terrain Tiles z14)')
# ---- 2. the 14 km region round Wailua, at the island's own pixels (no resampling) ----
rx0, rz0, rsize = 14875.0, -7000.0, 14000.0
i0, j0 = int(round((rx0 - GRID0) / PX)), int(round((rz0 - GRID0) / PX))
n = int(round(rsize / PX)) + 1
region = big[j0:j0 + n, i0:i0 + n]
write(region, f'{OUT}/region.png')
layers['region'] = dict(file='region.png', x0=GRID0 + i0 * PX, z0=GRID0 + j0 * PX, size_m=(n - 1) * PX, pixels=n,
                        metres_per_pixel=PX, source='GDM Game/public/island/kauai/height (8 x 8 tiles)')
# ---- 1. Wailua at 1 m: the lidar, the island where it has none, the islet kept ----
L = os.path.join(ROOT, 'data/lidar/wailua')
m = json.load(open(f'{L}/manifest.json')); box = m['world']['box']
W, H = int(box['x1'] - box['x0']), int(box['z1'] - box['z0'])
lid = np.zeros((H + 1, W + 1), np.float32)
for t in m['tiles']:
    e = read(f'{L}/{t["file"]}'); y, x = int(t['z0'] - box['z0']), int(t['x0'] - box['x0'])
    hh, ww = min(e.shape[0], H + 1 - y), min(e.shape[1], W + 1 - x)
    lid[y:y + hh, x:x + ww] = e[:hh, :ww]
cov = np.zeros((H + 1, W + 1), bool); cov[:H, :W] = np.asarray(Image.open(f'{L}/coverage.png')) > 0
cov[H, :] = cov[H - 1, :]; cov[:, W] = cov[:, W - 1]
zz, xx = np.mgrid[0:H + 1, 0:W + 1]
old = old_at(xx + box['x0'], zz + box['z0'])
w = np.clip(nd.distance_transform_edt(cov) / 40.0, 0, 1)            # 0 at the lidar's edge .. 1 at 40 m in
# (the box's own outer edge blends too, so the 1 m patch meets the region layer with no step)
edge = np.minimum.reduce([xx, zz, W - xx, H - zz]).astype(np.float32)
w = w * np.clip(edge / 40.0, 0, 1)
final = w * lid + (1 - w) * old
islet = (old > 0.3) & (xx + box['x0'] > 23000) & (final < old)
final[islet] = old[islet]
os.makedirs(f'{OUT}/wailua-1m', exist_ok=True)
T = int(m['tile_m']); tiles = []
for ty in range(H // T):
    for tx in range(W // T):
        name = f'c{int((box["x0"] + tx * T - GRID0) / T)}_r{int((box["z0"] + ty * T - GRID0) / T)}.png'
        write(final[ty * T:ty * T + T + 1, tx * T:tx * T + T + 1], f'{OUT}/wailua-1m/{name}')
        tiles.append(dict(file=f'wailua-1m/{name}', x0=box['x0'] + tx * T, z0=box['z0'] + ty * T))
layers['detail'] = dict(x0=box['x0'], z0=box['z0'], size_m=float(W), tile_m=T, tile_pixels=T + 1, metres_per_pixel=1.0,
                        tiles=tiles, lidar_percent=m['coverage_percent'],
                        source='NOAA 2013 USACE 1 m lidar (data/lidar/wailua/), the island where it has none, blended over 40 m')
# ---- the sea's shoreline pictures (for src/world/ocean.ts, the same idea as GDM's coast_mask.png) ----
# Each pixel holds the ground's height near the sea, -8..+2 m as 0..255, so the sea knows where the land is and how
# deep it is (reef teal, surf at the beach). Two: the whole island at 27 m a pixel (with the 1 m Wailua patched in),
# and Wailua alone at 2 m a pixel (the 1 m lidar's own shoreline, sharp up close).
def coast(h): return Image.fromarray(np.clip((h + 8.0) / 10.0 * 255.0 + 0.5, 0, 255).astype(np.uint8), 'L')
whole = big.copy()
bi0, bj0 = int(round((box['x0'] - GRID0) / PX)), int(round((box['z0'] - GRID0) / PX))
bn = int(round(W / PX))
sub = nd.zoom(final, (bn + 1) / final.shape[0], order=1)[:bn + 1, :bn + 1]
whole[bj0:bj0 + sub.shape[0], bi0:bi0 + sub.shape[1]] = sub
coast(nd.zoom(whole, 2048 / 4097, order=1)).save(f'{OUT}/coast.png', optimize=True)
coast(final[::2, ::2][:W // 2, :W // 2]).save(f'{OUT}/coast-wailua.png', optimize=True)
shutil.copy(f'{GDM}/textures/water_normal.png', f'{OUT}/water_normal.png')
layers['coast'] = dict(island='coast.png', island_size_m=TOTAL, detail='coast-wailua.png', detail_box=[box['x0'], box['z0'], float(W)],
                       encoding='ground metres = -8 + value / 255 * 10', ripples='water_normal.png', ripples_from='GDM Game/public/island/textures (Beyond Extinction)')
# every file's size, so the loading screen knows how much there is to fetch
sizes = {f: os.path.getsize(f'{OUT}/{f}') for f in ['island.png', 'region.png', 'coast.png', 'coast-wailua.png', 'water_normal.png'] + [t['file'] for t in tiles]}
json.dump(dict(bytes=sizes, encoding='terrarium RGB: elev_m = R*256 + G + B/256 - 32768', world='GDM island metres: +x east, +z south',
               sea_level=0, places=dict(home_lot=[21902, -41], gdm_arrival=[21290, 1288]), layers=layers),
          open(f'{OUT}/terrain.json', 'w'), indent=1)
print('done:', {k: v.get('pixels', v.get('tile_pixels')) for k, v in layers.items()}, 'islet cells kept', int(islet.sum()))
