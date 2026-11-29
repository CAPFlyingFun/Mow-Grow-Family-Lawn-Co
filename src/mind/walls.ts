// ============================================================================
// mind/walls.ts: WHAT IS SOLID, AS SHAPES, ASKED QUICKLY (stream F, 2026-11-28). The rig planner only asks
// `blocked(x, z, r)` (rig.ts WallQuery); this answers it from plain shapes:
//   circles    D's lots' `obstacles` (the house's walls as circles every 0.8 m, posts, trunks, the mailbox)
//   segments   fence and hedge lines, as thick lines (so there is no gap between two posts to slip through)
//   polygons   solid areas: the house's body, the porch, the lanai, the garage / carport
//   avoid      soft: flower beds and trees' mulch rings (the mower keeps its middle off them if it can)
//
// FAST ON A PHONE: every shape is filed in a grid of 2 m cells, in every cell within its reach plus the largest
// circle ever asked about (MAX_ASK), so a question only reads the one cell it lands in. A hybrid A* plan asks this a
// few tens of thousands of times; each answer is a handful of sums.
//
// `distance` (the exact distance to the nearest solid thing) is for the tests: they check the person and the deck's
// real box against it, not the planner's circles.
// ============================================================================
import type { WallQuery } from './rig';

export interface Circle { readonly x: number; readonly z: number; readonly r: number }
export interface Segment { readonly ax: number; readonly az: number; readonly bx: number; readonly bz: number; readonly half: number }
export type Poly = ReadonlyArray<readonly [number, number]>;

export interface WallShapes {
  readonly circles?: readonly Circle[];
  readonly segments?: readonly Segment[];
  readonly polygons?: readonly Poly[];
  readonly avoid?: readonly Poly[];
}

/** The grid's cell (metres), and the biggest circle anyone asks about (the deck's circles and a person are ~0.3). */
const CELL = 2;
const MAX_ASK = 0.8;

type Shape = { k: 0; c: Circle } | { k: 1; s: Segment } | { k: 2; p: Poly; x0: number; x1: number; z0: number; z1: number };

export class ShapeWalls implements WallQuery {
  private readonly cells = new Map<number, Shape[]>();
  private readonly soft = new Map<number, Shape[]>();
  /** Everything, for drawing the test pictures. */
  readonly shapes: WallShapes;

  constructor(s: WallShapes) {
    this.shapes = s;
    for (const c of s.circles ?? []) this.file(this.cells, { k: 0, c }, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r);
    for (const g of s.segments ?? []) {
      this.file(this.cells, { k: 1, s: g }, Math.min(g.ax, g.bx) - g.half, Math.min(g.az, g.bz) - g.half, Math.max(g.ax, g.bx) + g.half, Math.max(g.az, g.bz) + g.half);
    }
    for (const p of s.polygons ?? []) this.filePoly(this.cells, p);
    for (const p of s.avoid ?? []) this.filePoly(this.soft, p);
  }

  private filePoly(into: Map<number, Shape[]>, p: Poly): void {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    this.file(into, { k: 2, p, x0, x1, z0, z1 }, x0, z0, x1, z1);
  }

  private file(into: Map<number, Shape[]>, sh: Shape, x0: number, z0: number, x1: number, z1: number): void {
    for (let cx = Math.floor((x0 - MAX_ASK) / CELL); cx <= Math.floor((x1 + MAX_ASK) / CELL); cx++) {
      for (let cz = Math.floor((z0 - MAX_ASK) / CELL); cz <= Math.floor((z1 + MAX_ASK) / CELL); cz++) {
        const k = key(cx, cz);
        let list = into.get(k);
        if (!list) into.set(k, (list = []));
        list.push(sh);
      }
    }
  }

  blocked(x: number, z: number, r: number): boolean {
    const list = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const sh of list) if (shapeDist(sh, x, z) < r) return true;
    return false;
  }

  avoid(x: number, z: number): boolean {
    const list = this.soft.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const sh of list) if (sh.k === 2 && x >= sh.x0 && x <= sh.x1 && z >= sh.z0 && z <= sh.z1 && inPoly(sh.p, x, z)) return true;
    return false;
  }

  /** The exact distance from (x, z) to the nearest solid thing (negative inside one), up to MAX_ASK (tests). */
  distance(x: number, z: number): number {
    const list = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    let best = MAX_ASK;
    if (list) for (const sh of list) best = Math.min(best, shapeDist(sh, x, z));
    return best;
  }
}

/** Two walls as one (the street's, and a test's own extra). */
export function bothWalls(a: WallQuery, b: WallQuery): WallQuery {
  return {
    blocked: (x, z, r) => a.blocked(x, z, r) || b.blocked(x, z, r),
    avoid: (x, z) => !!a.avoid?.(x, z) || !!b.avoid?.(x, z),
  };
}

function shapeDist(sh: Shape, x: number, z: number): number {
  if (sh.k === 0) return Math.hypot(x - sh.c.x, z - sh.c.z) - sh.c.r;
  if (sh.k === 1) { const g = sh.s; return segDist(x, z, g.ax, g.az, g.bx, g.bz) - g.half; }
  // (a polygon: how far to its edge, negative inside)
  if (x < sh.x0 - MAX_ASK || x > sh.x1 + MAX_ASK || z < sh.z0 - MAX_ASK || z > sh.z1 + MAX_ASK) return MAX_ASK;
  const p = sh.p;
  let d = Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) d = Math.min(d, segDist(x, z, p[j][0], p[j][1], p[i][0], p[i][1]));
  return inPoly(p, x, z) ? -d : d;
}

export function segDist(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): number {
  const dx = x1 - x0, dz = z1 - z0, l = dx * dx + dz * dz;
  let t = l > 0 ? ((px - x0) * dx + (pz - z0) * dz) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x0 + dx * t - px, z0 + dz * t - pz);
}

export function inPoly(p: Poly, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function key(cx: number, cz: number): number { return (cx + 50000) * 100003 + (cz + 50000); }
