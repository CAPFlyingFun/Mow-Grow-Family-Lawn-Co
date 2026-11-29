// ============================================================================
// mind/testPng.ts: TOP-DOWN PICTURES OF THE MOWING, for the tests (node only: never part of the game). Joshua,
// 2026-11-28: "can do like a top down view and render maybe the paths/trails to see how it works".
//
// A tiny painter (filled shapes and lines on a grid of pixels) and a tiny PNG writer: a PNG is a signature, a header
// (IHDR: the size, 8-bit RGBA), the pixels row by row (each row starting with filter 0, "as is") squeezed with zlib's
// deflate (IDAT), and an end (IEND); each piece carries a CRC-32 check of itself.
// ============================================================================

// (node's own modules: this file is only ever bundled for node, so `require` is there)
declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type RGB = readonly [number, number, number];

/** A picture of the world from above: `ppm` pixels a metre, world (x0, z0) at the top-left, z growing down. */
export class TopDown {
  readonly w: number; readonly h: number;
  readonly px: Uint8Array;
  constructor(readonly x0: number, readonly z0: number, x1: number, z1: number, readonly ppm = 20, bg: RGB = [235, 232, 222]) {
    this.w = Math.ceil((x1 - x0) * ppm); this.h = Math.ceil((z1 - z0) * ppm);
    this.px = new Uint8Array(this.w * this.h * 4);
    for (let i = 0; i < this.w * this.h; i++) { this.px[i * 4] = bg[0]; this.px[i * 4 + 1] = bg[1]; this.px[i * 4 + 2] = bg[2]; this.px[i * 4 + 3] = 255; }
  }
  private set(i: number, j: number, c: RGB, a = 1): void {
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return;
    const k = (j * this.w + i) * 4;
    this.px[k] = this.px[k] * (1 - a) + c[0] * a; this.px[k + 1] = this.px[k + 1] * (1 - a) + c[1] * a; this.px[k + 2] = this.px[k + 2] * (1 - a) + c[2] * a;
  }
  /** Each pixel whose middle `inside` says yes, in the box (world), coloured. */
  fillWhere(x0: number, z0: number, x1: number, z1: number, inside: (x: number, z: number) => boolean, c: RGB, a = 1): void {
    const i0 = Math.max(0, Math.floor((x0 - this.x0) * this.ppm)), i1 = Math.min(this.w - 1, Math.ceil((x1 - this.x0) * this.ppm));
    const j0 = Math.max(0, Math.floor((z0 - this.z0) * this.ppm)), j1 = Math.min(this.h - 1, Math.ceil((z1 - this.z0) * this.ppm));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = this.x0 + (i + 0.5) / this.ppm, z = this.z0 + (j + 0.5) / this.ppm;
      if (inside(x, z)) this.set(i, j, c, a);
    }
  }
  poly(p: ReadonlyArray<readonly [number, number]>, c: RGB, a = 1): void {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    this.fillWhere(x0, z0, x1, z1, (x, z) => inside(p, x, z), c, a);
  }
  disc(x: number, z: number, r: number, c: RGB, a = 1): void {
    this.fillWhere(x - r, z - r, x + r, z + r, (px, pz) => (px - x) ** 2 + (pz - z) ** 2 <= r * r, c, a);
  }
  /** A line `width` metres wide (at least a pixel). */
  line(ax: number, az: number, bx: number, bz: number, width: number, c: RGB, a = 1): void {
    const r = Math.max(0.5 / this.ppm, width / 2);
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d * this.ppm));
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
      const i = Math.round((x - this.x0) * this.ppm - 0.5), j = Math.round((z - this.z0) * this.ppm - 0.5), rp = Math.max(0, Math.round(r * this.ppm - 0.5));
      for (let di = -rp; di <= rp; di++) for (let dj = -rp; dj <= rp; dj++) if (di * di + dj * dj <= rp * rp + 0.5) this.set(i + di, j + dj, c, a);
    }
  }
  ring(p: ReadonlyArray<readonly [number, number]>, width: number, c: RGB): void {
    for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; this.line(p[i][0], p[i][1], q[0], q[1], width, c); }
  }
  /** Write it as a PNG file. */
  save(path: string): void {
    const zlib = require('zlib'), fs = require('fs');
    const raw = new Uint8Array((this.w * 4 + 1) * this.h);
    for (let j = 0; j < this.h; j++) { raw[j * (this.w * 4 + 1)] = 0; raw.set(this.px.subarray(j * this.w * 4, (j + 1) * this.w * 4), j * (this.w * 4 + 1) + 1); }
    const ihdr = new Uint8Array(13);
    const dv = new DataView(ihdr.buffer);
    dv.setUint32(0, this.w); dv.setUint32(4, this.h);
    ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(zlib.deflateSync(raw, { level: 9 }))), chunk('IEND', new Uint8Array(0))];
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => { all.set(p, at); return at + p.length; }, 0);
    fs.writeFileSync(path, all);
  }
}

function inside(p: ReadonlyArray<readonly [number, number]>, x: number, z: number): boolean {
  let ins = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}

let crcTable: Uint32Array | null = null;
function crc32(b: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
