#!/usr/bin/env python3
# =============================================================================
# fetch_lidar.py: turns NOAA's 1 m lidar of Kaua'i into Mow & Grow heightmap tiles.
#
# Runs on GitHub's servers (.github/workflows/fetch-lidar.yml), because they can
# reach NOAA's public storage and our own workspace can't.
#
# THE DATA: "2013 USACE NCMP Topobathy Lidar DEM (LMSL): Kauai, HI" (NOAA dataset 9335).
#   1 m bare-earth heights (ground and sea floor, trees and buildings removed),
#   metres above Local Mean Sea Level, latitude/longitude (NAD83 PA11, EPSG:6322).
#   Public bucket: s3://noaa-nos-coastal-lidar-pds/dem/USACE_Kauai_HI_LMSL_DEM_2013_9335/
#
# WHAT IT MAKES (data/lidar/<area>/; tools/terrain/bake_layers.py turns it into public/terrain/):
#   tiles/c<col>_r<row>.png  1 m heights, one tile per square of the 64 x 64 island grid
#                            (875 m, so 876 x 876 pixels: neighbours share their edge
#                            pixels so the ground meshes join with no gaps). Terrarium
#                            colours, the same as GDM and Beyond Extinction:
#                            height = R*256 + G + B/256 - 32768
#   coverage.png             white where the lidar has real data, black where it has none
#                            (the coastal survey doesn't reach far inland; the game falls
#                            back to the island's normal ~13.7 m heights there)
#   preview.png              a shaded top-down picture of what was fetched
#   manifest.json            where it all is, in world metres and lat/lon
# and tools/lidar/report.md: what was found in NOAA's folder.
#
# THE WORLD MAPPING (from GDM's public/island/kauai/manifest.json): the 56 km island
# square is straight lines of longitude/latitude, so world x and z turn into lon/lat
# with simple proportions. No map projection needed.
# =============================================================================
import json, os, subprocess, sys, math
import numpy as np
import rasterio
from rasterio.warp import reproject, Resampling, transform_bounds
from rasterio.transform import from_bounds
from PIL import Image

BUCKET = 'noaa-nos-coastal-lidar-pds'
PREFIX = 'dem/USACE_Kauai_HI_LMSL_DEM_2013_9335/'
# GDM's island square (manifest.json "bbox")
LONMIN, LONMAX, LATMIN, LATMAX = -159.81139, -159.26861, 21.80252, 22.30748
TOTAL_M = 56000.0
GRID0 = -28000.0  # where the island grid starts (west / north edge)

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
req = json.load(open(os.path.join(ROOT, 'tools/lidar/request.json')))
mode = os.environ.get('MODE') or req.get('mode', 'fetch')
area = req.get('area', 'wailua')
box = req['box']
TILE = float(req.get('tile_m', 875))

def lon_of(x): return LONMIN + (x / TOTAL_M + 0.5) * (LONMAX - LONMIN)
def lat_of(z): return LATMAX - (z / TOTAL_M + 0.5) * (LATMAX - LATMIN)

report = ['# Lidar fetch report', '', f'Area **{area}**, mode **{mode}**', '']

# ---- 1. What's in NOAA's folder ---------------------------------------------------------------
ls = subprocess.run(['aws', 's3', 'ls', '--no-sign-request', '--recursive', f's3://{BUCKET}/{PREFIX}'],
                    capture_output=True, text=True)
if ls.returncode != 0:
    print(ls.stderr); sys.exit('Could not list the NOAA folder')
rows = [l.split(None, 3) for l in ls.stdout.splitlines() if l.strip()]
files = [(r[3], int(r[2])) for r in rows if len(r) == 4]
tifs = [f for f in files if f[0].lower().endswith(('.tif', '.tiff'))]
report += [f'{len(files)} files in `{PREFIX}`, {len(tifs)} GeoTIFFs, '
           f'{sum(s for _, s in tifs) / 1e9:.2f} GB of GeoTIFFs in all.', '',
           'Other files:', ''] + [f'- `{n}` ({s / 1e6:.2f} MB)' for n, s in files if not n.lower().endswith(('.tif', '.tiff'))][:40] + ['']

os.environ['AWS_NO_SIGN_REQUEST'] = 'YES'
os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
def vsi(key): return f'/vsis3/{BUCKET}/{key}'

# The box we want, in lon/lat
W, E = lon_of(box['x0']), lon_of(box['x1'])
N, S = lat_of(box['z0']), lat_of(box['z1'])
report += [f'Wanted box: world x {box["x0"]}..{box["x1"]}, z {box["z0"]}..{box["z1"]} '
           f'= lon {W:.5f}..{E:.5f}, lat {S:.5f}..{N:.5f}', '']

# ---- 2. Which tiles touch the box (reads each file's header only, not its pixels) --------------
hits = []
crs_seen = set()
for i, (key, size) in enumerate(tifs):
    try:
        with rasterio.open(vsi(key)) as src:
            crs_seen.add(str(src.crs))
            b = transform_bounds(src.crs, 'EPSG:4326', *src.bounds) if src.crs and not src.crs.is_geographic else tuple(src.bounds)
            if b[0] < E and b[2] > W and b[1] < N and b[3] > S:
                hits.append((key, size, src.res, src.crs.to_string() if src.crs else '?', src.nodata))
    except Exception as e:
        report.append(f'- could not open `{key}`: {e}')
    if i % 50 == 0: print(f'headers {i}/{len(tifs)}, {len(hits)} in the box', flush=True)
report += [f'Map systems seen: {", ".join(sorted(crs_seen)) or "none"}', '',
           f'**{len(hits)} tiles touch the box** ({sum(h[1] for h in hits) / 1e6:.1f} MB):', ''] + \
          [f'- `{k.split("/")[-1]}` · {r[0]:.3g} x {r[1]:.3g} · {c} · nodata {nd}' for k, _, r, c, nd in hits[:60]] + ['']

if mode != 'fetch' or not hits:
    if not hits: report.append('Nothing to fetch: no lidar tile touches the box.')
    open(os.path.join(ROOT, 'tools/lidar/report.md'), 'w').write('\n'.join(report) + '\n')
    print('\n'.join(report)); sys.exit(0)

# ---- 3. One 1 m grid over the box, filled from every tile that touches it ----------------------
width = int(round((box['x1'] - box['x0'])))   # 1 pixel = 1 m
height = int(round((box['z1'] - box['z0'])))
dst_t = from_bounds(W, S, E, N, width, height)
heights = np.full((height, width), np.nan, np.float32)
for key, *_ in hits:
    with rasterio.open(vsi(key)) as src:
        part = np.full((height, width), np.nan, np.float32)
        reproject(source=rasterio.band(src, 1), destination=part, src_transform=src.transform, src_crs=src.crs,
                  src_nodata=src.nodata, dst_transform=dst_t, dst_crs='EPSG:6322', dst_nodata=np.nan,
                  resampling=Resampling.bilinear)
        fill = np.isnan(heights) & ~np.isnan(part)
        heights[fill] = part[fill]
    print('read', key.split('/')[-1], flush=True)
valid = ~np.isnan(heights)
cov = float(valid.mean() * 100)
report += [f'Filled: {cov:.1f}% of the box has 1 m lidar.',
           f'Heights there: {np.nanmin(heights):.2f} .. {np.nanmax(heights):.2f} m.', '']

# ---- 4. Write the tiles, coverage, preview and manifest -----------------------------------------
out = os.path.join(ROOT, 'data/lidar', area)  # (raw: kept out of public/, the game ships the baked layers)
os.makedirs(os.path.join(out, 'tiles'), exist_ok=True)
def terrarium(h):
    v = np.clip(np.nan_to_num(h, nan=0.0) + 32768.0, 0, 65535.99)
    r = np.floor(v / 256); g = np.floor(v - r * 256); b = np.floor((v - r * 256 - g) * 256)
    return np.stack([r, g, b], -1).astype(np.uint8)
T = int(TILE)
tiles = []
for tz in range(int(round(height / TILE))):
    for tx in range(int(round(width / TILE))):
        # tile + 1 shared edge pixel (clamped at the box's far edges)
        y0, x0 = tz * T, tx * T
        h = heights[y0:min(y0 + T + 1, height), x0:min(x0 + T + 1, width)]
        if h.shape != (T + 1, T + 1):
            h = np.pad(h, ((0, T + 1 - h.shape[0]), (0, T + 1 - h.shape[1])), mode='edge')
        col = int(round((box['x0'] + x0 - GRID0) / TILE)); row = int(round((box['z0'] + y0 - GRID0) / TILE))
        name = f'c{col}_r{row}.png'
        Image.fromarray(terrarium(h)).save(os.path.join(out, 'tiles', name), optimize=True)
        tiles.append(dict(file=f'tiles/{name}', col=col, row=row,
                          x0=box['x0'] + x0, z0=box['z0'] + y0, covered=round(float((~np.isnan(h)).mean() * 100), 1)))
Image.fromarray((valid * 255).astype(np.uint8)).save(os.path.join(out, 'coverage.png'), optimize=True)
# preview: hillshade, sea blue, no-data grey
hs = np.nan_to_num(heights, nan=0.0)
gy, gx = np.gradient(hs)
shade = np.clip(0.6 + (-gx + gy) * 0.35, 0, 1)
land = np.clip(hs / 60, 0, 1)
rgb = np.stack([90 + 120 * land, 150 + 60 * land, 80 + 80 * land], -1) * shade[..., None]
rgb = np.where((hs <= 0)[..., None], np.array([70, 140, 200]) * (0.7 + 0.3 * shade[..., None]), rgb)
rgb = np.where(valid[..., None], rgb, np.array([128, 128, 128]))
Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).resize((width // 2, height // 2), Image.LANCZOS).save(os.path.join(out, 'preview.png'))
json.dump(dict(
    source='NOAA 2013 USACE NCMP Topobathy Lidar DEM (LMSL): Kauai, HI (dataset 9335), bare earth, 1 m',
    bucket=f's3://{BUCKET}/{PREFIX}', vertical='metres above Local Mean Sea Level',
    encoding='terrarium RGB: elev_m = R*256 + G + B/256 - 32768 (0 where coverage.png is black)',
    world=dict(box=box, origin='GDM island grid centre, +x east, +z south', metres_per_pixel=1.0),
    lonlat=dict(west=W, east=E, south=S, north=N), tile_m=TILE, tile_pixels=T + 1, coverage_percent=round(cov, 1),
    tiles=tiles, from_tiles=[h[0] for h in hits]), open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
open(os.path.join(ROOT, 'tools/lidar/report.md'), 'w').write('\n'.join(report) + '\n')
print('\n'.join(report))
