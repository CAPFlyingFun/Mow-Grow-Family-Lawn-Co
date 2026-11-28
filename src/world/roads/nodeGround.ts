// ============================================================================
// nodeGround.ts: THE REAL GROUND, READ IN NODE (for roadsCheck.ts only: never part of the game).
//
// The game reads the terrain pictures with the browser (heights.ts). The check runs in node, which has no pictures,
// so this reads the PNG files itself: a PNG is a header, then its pixels squeezed with "deflate" (node's zlib
// unsqueezes them), each row first "filtered" (stored as its difference from the pixel to the left, or above...,
// which squeezes better); undoing the filter gives the colours, and the Terrarium colours give the heights, as
// heights.ts does. Then the same HeightGrid and IslandHeights as the game, so the check's ground is the game's.
// ============================================================================
import { HeightGrid, IslandHeights, type TerrainInfo } from '../../terrain/heights';

// (node's own modules: this file is only ever bundled for node, so `require` is there)
declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Read an 8-bit RGB or RGBA PNG's pixels. */
function readPng(path: string): { w: number; h: number; ch: number; px: Uint8Array } {
  const fs = require('fs'), zlib = require('zlib');
  const buf: Uint8Array = fs.readFileSync(path);
  const u32 = (o: number) => ((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0;
  let o = 8, w = 0, h = 0, ch = 3;
  const parts: Uint8Array[] = [];
  while (o < buf.length) {
    const len = u32(o), type = String.fromCharCode(buf[o + 4], buf[o + 5], buf[o + 6], buf[o + 7]);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      w = u32(o + 8); h = u32(o + 12);
      if (data[8] !== 8) throw new Error(`${path}: not 8-bit`);
      ch = data[9] === 2 ? 3 : data[9] === 6 ? 4 : 0;
      if (!ch || data[12] !== 0) throw new Error(`${path}: only plain RGB/RGBA PNGs`);
    } else if (type === 'IDAT') parts.push(data);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  const all = new Uint8Array(parts.reduce((n, q) => n + q.length, 0));
  parts.reduce((at, q) => { all.set(q, at); return at + q.length; }, 0);
  const raw: Uint8Array = zlib.inflateSync(all);
  const stride = w * ch, px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[dst + x - ch] : 0, b = y > 0 ? px[dst - stride + x] : 0, c = x >= ch && y > 0 ? px[dst - stride + x - ch] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[dst + x] = v & 255;
    }
  }
  return { w, h, ch, px };
}

function heights(path: string): { data: Float32Array; pixels: number } {
  const { w, h, ch, px } = readPng(path);
  const data = new Float32Array(w * h);
  for (let i = 0, p = 0; i < data.length; i++, p += ch) data[i] = px[p] * 256 + px[p + 1] + px[p + 2] / 256 - 32768;
  return { data, pixels: w };
}

/** The island's heights from public/terrain (the repo's own files), as main.ts gets them, and its `ground`. */
export function loadNodeGround(root: string): { heights: IslandHeights; info: TerrainInfo; ground: (x: number, z: number) => number } {
  const fs = require('fs');
  const dir = `${root}/public/terrain/`;
  const info = JSON.parse(fs.readFileSync(`${dir}terrain.json`, 'utf8')) as TerrainInfo;
  const L = info.layers;
  const isl = heights(dir + L.island.file), reg = heights(dir + L.region.file);
  const island = new HeightGrid(isl.data, isl.pixels, L.island.x0, L.island.z0, L.island.metres_per_pixel);
  const region = new HeightGrid(reg.data, reg.pixels, L.region.x0, L.region.z0, L.region.metres_per_pixel);
  const detail = L.detail.tiles.map((t) => { const d = heights(dir + t.file); return new HeightGrid(d.data, d.pixels, t.x0, t.z0, 1); });
  const d = L.detail;
  const H = new IslandHeights(island, region, detail, { x0: d.x0, z0: d.z0, x1: d.x0 + d.size_m, z1: d.z0 + d.size_m });
  // (the same ground main.ts hands every stream: never below the sea's level)
  return { heights: H, info, ground: (x, z) => Math.max(0, H.heightAt(x, z)) };
}
