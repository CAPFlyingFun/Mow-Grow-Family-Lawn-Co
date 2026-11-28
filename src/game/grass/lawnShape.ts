// ============================================================================
// lawnShape.ts: THE SHAPE OF A LAWN, worked out in plain numbers (no drawing here, so it can be checked on its own).
//
// A yard's lawn comes from the lots stream (contracts.ts `LawnOutline`) as an OUTER RING of points with HOLES in it
// (a flower bed, a path, a tree's ring, the house). Grass is grown on a grid of square CELLS (CELL metres a side, one
// tuft each, as lawn.ts always did). A cell is lawn when its MIDDLE is inside the outer ring and outside every hole.
//
// THE GRID IS TURNED TO THE LAWN: its x runs along the outline's longest edge (`gridFrame`), so a lawn along a street
// that runs at an angle still has its cells square to its edges (a ragged staircase edge is less ragged, and straight
// mowing stripes along the long side fall along whole rows of cells).
//
//   ringArea / outlineArea     square metres (the shoelace sum), holes taken off
//   inRing / inOutline         is a spot inside (the even-odd rule: count the edges a line to the east crosses)
//   distToRing / nearestOnRing how far a spot is from a ring's edge, and the nearest spot on it
//   gridFrame                  the grid's turn and its corner, from the outline
// ============================================================================
import type { LawnOutline, Ring } from '../contracts';

/** Each cell is this many metres a side (one tuft each: lawn.ts's CELL, kept so the grass looks as it did). */
export const CELL = 0.5;

/** A ring's area in square metres (always positive, whichever way round it goes). */
export function ringArea(ring: Ring): number {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

/** The lawn's own area: the outer ring less its holes. */
export function outlineArea(o: LawnOutline): number {
  let a = ringArea(o.outer);
  for (const h of o.holes) a -= ringArea(h);
  return Math.max(0, a);
}

/** Is (x, z) inside the ring? (A line from it going east crosses the edge an odd number of times.) */
export function inRing(ring: Ring, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Is (x, z) on the lawn: inside the outer ring, outside every hole? */
export function inOutline(o: LawnOutline, x: number, z: number): boolean {
  if (!inRing(o.outer, x, z)) return false;
  for (const h of o.holes) if (inRing(h, x, z)) return false;
  return true;
}

/** The nearest spot on the ring's edge to (x, z), written to `out`; returns the distance to it. */
export function nearestOnRing(ring: Ring, x: number, z: number, out?: { x: number; z: number }): number {
  let best = Infinity, bx = x, bz = z;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const ex = b[0] - a[0], ez = b[1] - a[1], len2 = ex * ex + ez * ez;
    let t = len2 > 1e-12 ? ((x - a[0]) * ex + (z - a[1]) * ez) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a[0] + ex * t, pz = a[1] + ez * t, d2 = (x - px) ** 2 + (z - pz) ** 2;
    if (d2 < best) { best = d2; bx = px; bz = pz; }
  }
  if (out) { out.x = bx; out.z = bz; }
  return Math.sqrt(best);
}

/** How far (x, z) is from the ring's edge (metres). */
export function distToRing(ring: Ring, x: number, z: number): number { return nearestOnRing(ring, x, z); }

/**
 * THE GRID'S FRAME: `ux` is the way its x (columns) runs, along the outline's longest edge; `uz` square to it (rows).
 * (ox, oz) is the grid's corner, in world metres; `cols` x `rows` cells cover the whole outer ring.
 * A world spot's place on the grid: gx = ((x-ox)*ux.x + (z-oz)*ux.z) / CELL, gz likewise with uz.
 */
export interface GridFrame {
  readonly ux: { readonly x: number; readonly z: number };
  readonly uz: { readonly x: number; readonly z: number };
  readonly ox: number;
  readonly oz: number;
  readonly cols: number;
  readonly rows: number;
}

export function gridFrame(o: LawnOutline): GridFrame {
  // (the longest edge gives the turn: yards are mostly rectangles, and their long side is the way to stripe them)
  let ax = 1, az = 0, longest = -1;
  const r = o.outer;
  for (let i = 0, n = r.length; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n], ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez);
    if (l > longest) { longest = l; ax = ex / (l || 1); az = ez / (l || 1); }
  }
  // (pointing roughly east or south, so two lawns along one street get their grids turned the same way)
  if (ax < 0 || (Math.abs(ax) < 1e-9 && az < 0)) { ax = -ax; az = -az; }
  const ux = { x: ax, z: az }, uz = { x: -az, z: ax };
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of r) {
    const lx = p[0] * ux.x + p[1] * ux.z, lz = p[0] * uz.x + p[1] * uz.z;
    if (lx < minX) minX = lx; if (lx > maxX) maxX = lx;
    if (lz < minZ) minZ = lz; if (lz > maxZ) maxZ = lz;
  }
  const cols = Math.max(1, Math.ceil((maxX - minX) / CELL - 1e-6));
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / CELL - 1e-6));
  // the corner (local minX, minZ) back in world metres
  return { ux, uz, ox: minX * ux.x + minZ * uz.x, oz: minX * ux.z + minZ * uz.z, cols, rows };
}

/** A spot's place on the grid (in cells, not rounded). */
export function toGrid(f: GridFrame, x: number, z: number, out: { x: number; z: number }): void {
  const dx = x - f.ox, dz = z - f.oz;
  out.x = (dx * f.ux.x + dz * f.ux.z) / CELL;
  out.z = (dx * f.uz.x + dz * f.uz.z) / CELL;
}

/** A place on the grid (in cells) back to world metres. */
export function fromGrid(f: GridFrame, gx: number, gz: number, out: { x: number; z: number }): void {
  out.x = f.ox + (gx * f.ux.x + gz * f.uz.x) * CELL;
  out.z = f.oz + (gx * f.ux.z + gz * f.uz.z) * CELL;
}
