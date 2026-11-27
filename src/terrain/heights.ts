// ============================================================================
// heights.ts: THE GROUND'S HEIGHTS, read from the baked terrain pictures.
//
// The terrain comes as Terrarium PNGs (the same as GDM and Beyond Extinction):
// each pixel's colour is a height, metres above the sea:
//     height = R * 256 + G + B / 256 - 32768
//
// A HeightGrid is one square of heights (a picture) laid on the world: where
// its corner is, how many metres a pixel covers. Three are nested like frames
// (public/terrain/terrain.json, made by tools/terrain/bake_layers.py):
//   detail  1 m     Wailua, 3.5 km (NOAA lidar), 16 tiles of 875 m
//   region  13.7 m  14 km round Wailua
//   island  109 m   the whole 56 km island
// heightAt() asks the sharpest one that covers the spot.
//
// World: GDM's island metres. (0, 0) is the island grid's centre, +x east,
// +z south (three.js: y is up, so a spot is (x, height, z)).
// ============================================================================
import type { Download } from '../core/download';
import type { OceanPictures } from '../world/ocean';

/** One square of heights on the world. */
export class HeightGrid {
  constructor(
    /** heights, row by row from the north-west corner (row = z, column = x) */
    readonly data: Float32Array,
    /** pixels across (and down: every grid is square) */
    readonly pixels: number,
    /** the world spot of pixel (0, 0) */
    readonly x0: number,
    readonly z0: number,
    /** metres from one pixel to the next */
    readonly step: number,
  ) {}

  /** How far it reaches (its last pixel), in world metres. */
  get x1() { return this.x0 + (this.pixels - 1) * this.step; }
  get z1() { return this.z0 + (this.pixels - 1) * this.step; }

  /** Is the spot on this grid? */
  covers(x: number, z: number) {
    return x >= this.x0 && x <= this.x1 && z >= this.z0 && z <= this.z1;
  }

  /** The height at a world spot, blended between the four pixels round it (bilinear). Clamped at the edges. */
  at(x: number, z: number): number {
    const n = this.pixels - 1;
    const fx = Math.min(Math.max((x - this.x0) / this.step, 0), n);
    const fz = Math.min(Math.max((z - this.z0) / this.step, 0), n);
    const i = Math.min(Math.floor(fx), n - 1), j = Math.min(Math.floor(fz), n - 1);
    const u = fx - i, v = fz - j;
    const d = this.data, w = this.pixels, k = j * w + i;
    const top = d[k] * (1 - u) + d[k + 1] * u;
    const bottom = d[k + w] * (1 - u) + d[k + w + 1] * u;
    return top * (1 - v) + bottom * v;
  }
}

/** Turn a Terrarium picture's colours into heights. */
export function terrariumHeights(bmp: ImageBitmap): { data: Float32Array; pixels: number } {
  const w = bmp.width, h = bmp.height; // (read before close(): a closed picture says it is 0 x 0)
  const canvas = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0);
  const px = ctx.getImageData(0, 0, w, h).data;
  bmp.close();
  const data = new Float32Array(w * h);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) data[i] = px[p] * 256 + px[p + 1] + px[p + 2] / 256 - 32768;
  return { data, pixels: w };
}

/** terrain.json, as bake_layers.py writes it. */
export interface TerrainInfo {
  /** every file's size in bytes (for the loading screen) */
  bytes: Record<string, number>;
  places: Record<string, [number, number]>;
  layers: {
    island: { file: string; x0: number; z0: number; pixels: number; metres_per_pixel: number };
    region: { file: string; x0: number; z0: number; pixels: number; metres_per_pixel: number };
    detail: { x0: number; z0: number; size_m: number; tile_m: number; tile_pixels: number; lidar_percent: number;
              tiles: { file: string; x0: number; z0: number }[] };
    coast: { island: string; island_size_m: number; detail: string; detail_box: [number, number, number]; ripples: string };
  };
}

/** All of the island's heights, sharpest first. */
export class IslandHeights {
  detailOn = true; // (the 🔍 button: off shows the old ~13.7 m ground there instead)
  constructor(readonly island: HeightGrid, readonly region: HeightGrid, readonly detail: HeightGrid[],
              readonly detailBox: { x0: number; z0: number; x1: number; z1: number }) {}

  /** The ground's height at a world spot, from the sharpest grid that has it. */
  heightAt(x: number, z: number): number {
    if (this.detailOn) for (const g of this.detail) if (g.covers(x, z)) return g.at(x, z);
    if (this.region.covers(x, z)) return this.region.at(x, z);
    return this.island.at(x, z);
  }
  /** Which grid that was, for the readout. */
  layerAt(x: number, z: number): string {
    if (this.detailOn && this.detail.some((g) => g.covers(x, z))) return '1 m lidar';
    return this.region.covers(x, z) ? '13.7 m' : '109 m';
  }
}

/** Load everything in terrain.json: the heights, and the sea's pictures. `dl` counts the bytes as they come. */
export async function loadIsland(base: string, dl: Download): Promise<{ heights: IslandHeights; info: TerrainInfo; sea: OceanPictures }> {
  const info = (await (await fetch(`${base}terrain/terrain.json`)).json()) as TerrainInfo;
  const L = info.layers, C = L.coast;
  const files = [L.island.file, L.region.file, ...L.detail.tiles.map((t) => t.file), C.island, C.detail, C.ripples];
  for (const f of files) dl.expect(info.bytes[f] ?? 0);
  const get = (f: string) => dl.bitmap(`${base}terrain/${f}`);
  // (the heights decoded as each arrives; the sea's pictures kept as pictures)
  const [isl, reg, tiles, coast, coastDetail, ripples] = await Promise.all([
    get(L.island.file).then(terrariumHeights),
    get(L.region.file).then(terrariumHeights),
    Promise.all(L.detail.tiles.map((t) => get(t.file).then(terrariumHeights))),
    get(C.island), get(C.detail), get(C.ripples),
  ]);
  const island = new HeightGrid(isl.data, isl.pixels, L.island.x0, L.island.z0, L.island.metres_per_pixel);
  const region = new HeightGrid(reg.data, reg.pixels, L.region.x0, L.region.z0, L.region.metres_per_pixel);
  const detail = tiles.map((t, i) => new HeightGrid(t.data, t.pixels, L.detail.tiles[i].x0, L.detail.tiles[i].z0, 1));
  const d = L.detail;
  return {
    heights: new IslandHeights(island, region, detail, { x0: d.x0, z0: d.z0, x1: d.x0 + d.size_m, z1: d.z0 + d.size_m }),
    info,
    sea: { coast, islandSize: C.island_size_m, coastDetail, detailBox: C.detail_box, ripples },
  };
}
