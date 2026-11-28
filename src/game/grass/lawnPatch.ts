// ============================================================================
// lawnPatch.ts: ONE YARD'S LAWN OF ANY SHAPE: its cells, cutting them, growing them back by game time, and how neat
// the stripes are. (What it looks like is grass.ts's job: this file only keeps the numbers and says which cells changed.)
//
// It grew out of lawn.ts (the first three rectangle lawns) and keeps its ideas:
//   CELLS     the lawn is cut into square cells (lawnShape.ts CELL, 0.5 m), one tuft of grass each; only the cells whose
//             middle is on the lawn (inside the outline, outside its holes) are kept, so a lawn can be any shape
//   CUT       a mower's blade passing over a cell's middle cuts it to stubble and gives it a STRIPE (light or dark by
//             which way the mower went: real lawns show their mowing stripes so)
//   REGROW    by GAME hours now, not real seconds: a cut cell is long again after GROW_HOURS (a week: GAME_DESIGN.md 5,
//             Joshua 2026-11-28 "Lawns need mowing weekly"); it counts as cut until it is half grown back
//
// NEW: STRIPE SCORE (0..1), for the quality stars (GAME_DESIGN.md 5: "coverage, neatness, stripes, speed and care"). Kept
// cheap, from two things counted while mowing:
//   PARALLEL  every bit of newly cut grass votes for the way the mower was going (as a line: there and back count the
//             same). All going the same way scores 1; wandering every way scores near 0. (Each vote is a "doubled
//             angle": turned to (cos 2a, sin 2a), so a pass going east and the next coming back west add up instead of
//             cancelling; the length of their sum over their count is how much they agree.)
//   EVEN      a cell gone over by three or more separate passes means passes piled on each other (wasted, uneven);
//             real stripes overlap the last pass a little, so two is fine.
// Cells within EDGE_CELLS of the lawn's edge do not vote: the lap round the edge and the turns at each end of a stripe
// go another way by nature, and a careful mower should not lose stars for them.
// ============================================================================
import type { LawnOutline, LawnPatch } from '../contracts';
import { CELL, distToRing, fromGrid, gridFrame, inOutline, inRing, outlineArea, toGrid, type GridFrame } from './lawnShape';

/** Game hours for a cut cell to grow back long (a week: GAME_DESIGN.md 5). */
export const GROW_HOURS = 168;
/** A cell counts as cut while it is less than this share grown back (as lawn.ts: half way). */
export const CUT_UNTIL = 0.5;
/** Cells this close to the lawn's edge (in cells) are left out of the stripe score (the edge lap, the turns). */
const EDGE_CELLS = 2;
/** A pass ends when the mower turns more than this far off its way (radians, 25 degrees), or jumps. */
const NEW_PASS_TURN = Math.cos(2 * (25 * Math.PI) / 180);
const NEW_PASS_JUMP = 1;

/** Told when cells change, so they can be drawn again (grass.ts). */
export interface PatchView {
  cellChanged(patch: Patch, k: number): void;
}

export class Patch implements LawnPatch {
  readonly area: number;
  readonly frame: GridFrame;
  /** How many lawn cells. */
  readonly n: number;
  /** Each lawn cell's place on the grid (row * cols + col), and the other way (-1: not lawn). */
  readonly cellGrid: Int32Array;
  readonly gridCell: Int32Array;
  /** Each lawn cell's middle (world metres) and the ground's height there. */
  readonly wx: Float64Array;
  readonly wz: Float64Array;
  readonly groundY: Float32Array;
  /** Each cell's growth: 0 just cut (stubble) .. 1 long. */
  readonly growth: Float32Array;
  /** Each cell's stripe: +1 light, -1 dark, 0 never cut. */
  readonly stripe: Int8Array;
  /** Near the edge (left out of the stripe score). */
  private readonly edge: Uint8Array;
  /** How many separate passes went over each cell this mowing, and the last one's number. */
  private readonly passes: Uint8Array;
  private readonly lastPass: Int32Array;
  /** The lawn's box in world metres (for a quick "is it near?"). */
  readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number;
  /** The square metres one cell stands for (so the cells add up to the true area). */
  private readonly perCell: number;
  private cutCount = 0;
  // ---- the stripe score's tallies (reset when a fresh mowing starts) ----
  private dirC = 0; private dirS = 0; private dirW = 0;
  private scored = 0; private piled = 0;
  private pass = 0;
  private passC = 1; private passS = 0;
  private endX = NaN; private endZ = NaN;
  /** A mowing is under way (its tallies kept); over once the lawn has grown back (under 5 % still cut). */
  private mowing = false;
  /** Something grew since grass.ts last redrew every cell (it redraws them a few hundred a frame). */
  growing = false;
  /** Whose drawing hears of changes (grass.ts sets it). */
  view: PatchView | null = null;
  /** Grass.ts's own bookkeeping: which tuft each cell is drawn as now (-1: none), and its own number for this lawn. */
  readonly slot: Int32Array;
  drawId = -1;

  constructor(readonly lotId: string, readonly outline: LawnOutline, ground: (x: number, z: number) => number) {
    this.area = outlineArea(outline);
    const f = (this.frame = gridFrame(outline));
    this.gridCell = new Int32Array(f.cols * f.rows).fill(-1);
    // which cells are lawn: each one's middle tested against the outline
    const list: number[] = [], p = { x: 0, z: 0 };
    for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
      fromGrid(f, c + 0.5, r + 0.5, p);
      if (inOutline(outline, p.x, p.z)) { this.gridCell[r * f.cols + c] = list.length; list.push(r * f.cols + c); }
    }
    const n = (this.n = list.length);
    this.cellGrid = Int32Array.from(list);
    this.wx = new Float64Array(n); this.wz = new Float64Array(n); this.groundY = new Float32Array(n);
    this.growth = new Float32Array(n).fill(1);
    this.stripe = new Int8Array(n);
    this.edge = new Uint8Array(n);
    this.passes = new Uint8Array(n);
    this.lastPass = new Int32Array(n).fill(-1);
    this.slot = new Int32Array(n).fill(-1);
    this.perCell = n > 0 ? this.area / n : CELL * CELL;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let k = 0; k < n; k++) {
      const g = this.cellGrid[k], c = g % f.cols, r = (g / f.cols) | 0;
      fromGrid(f, c + 0.5, r + 0.5, p);
      this.wx[k] = p.x; this.wz[k] = p.z; this.groundY[k] = ground(p.x, p.z);
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
      // (near the edge: a cell EDGE_CELLS round it is not lawn)
      let nearEdge = false;
      for (let dr = -EDGE_CELLS; dr <= EDGE_CELLS && !nearEdge; dr++) for (let dc = -EDGE_CELLS; dc <= EDGE_CELLS; dc++) {
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= f.cols || rr >= f.rows || this.gridCell[rr * f.cols + cc] < 0) { nearEdge = true; break; }
      }
      this.edge[k] = nearEdge ? 1 : 0;
    }
    this.minX = minX - CELL; this.maxX = maxX + CELL; this.minZ = minZ - CELL; this.maxZ = maxZ + CELL;
  }

  /** Is this spot on the lawn (with `margin` metres round it)? */
  contains(x: number, z: number, margin = 0): boolean {
    if (x < this.minX - margin || x > this.maxX + margin || z < this.minZ - margin || z > this.maxZ + margin) return false;
    const o = this.outline;
    if (!inRing(o.outer, x, z) && !(margin > 0 && distToRing(o.outer, x, z) <= margin)) return false;
    for (const h of o.holes) if (inRing(h, x, z) && !(margin > 0 && distToRing(h, x, z) <= margin)) return false;
    return true;
  }

  /** Share of the lawn cut now (0..1). */
  get cutShare(): number { return this.n ? this.cutCount / this.n : 0; }

  /** How even the stripes are (0..1), from this mowing (see the top). Nothing cut yet: 0. */
  get stripeScore(): number {
    if (this.dirW <= 0 || this.scored <= 0) return 0;
    const parallel = Math.hypot(this.dirC, this.dirS) / this.dirW;
    const even = Math.max(0, 1 - (2 * this.piled) / this.scored);
    return Math.max(0, Math.min(1, 0.7 * parallel + 0.3 * even));
  }

  /**
   * CUT what a blade `width` metres wide swept, from (x0, z0) to (x1, z1) this frame: returns the square metres newly
   * cut (grass that was long enough to count as uncut).
   */
  cut(x0: number, z0: number, x1: number, z1: number, width: number): number {
    if (this.n === 0) return 0;
    const f = this.frame, a = { x: 0, z: 0 }, b = { x: 0, z: 0 };
    toGrid(f, x0, z0, a);
    toGrid(f, x1, z1, b);
    // (in cells from here on: a cell is cut when its middle is within half the blade's width plus a quarter cell of the
    //  line swept, as lawn.ts: else a blade narrower than a cell, running between two middles, would cut neither)
    const half = (width / 2 + CELL / 4) / CELL;
    const minC = Math.max(0, Math.floor(Math.min(a.x, b.x) - half));
    const maxC = Math.min(f.cols - 1, Math.floor(Math.max(a.x, b.x) + half));
    const minR = Math.max(0, Math.floor(Math.min(a.z, b.z) - half));
    const maxR = Math.min(f.rows - 1, Math.floor(Math.max(a.z, b.z) + half));
    if (minC > maxC || minR > maxR) { this.noteEnd(x1, z1); return 0; }
    const sx = b.x - a.x, sz = b.z - a.z, len2 = sx * sx + sz * sz;
    // which way it went: the stripe (as lawn.ts: its sign along the grid's way it went most), and the pass
    const way = (Math.abs(sz) >= Math.abs(sx) ? sz : sx) >= 0 ? 1 : -1;
    let c2 = this.passC, s2 = this.passS;
    if (len2 > 1e-6) {
      const len = Math.sqrt(len2), ca = sx / len, sa = sz / len;
      c2 = ca * ca - sa * sa; s2 = 2 * ca * sa; // (the doubled angle: cos 2a, sin 2a)
      const jumped = !(Math.hypot(x0 - this.endX, z0 - this.endZ) <= NEW_PASS_JUMP);
      if (jumped || c2 * this.passC + s2 * this.passS < NEW_PASS_TURN) { this.pass++; this.passC = c2; this.passS = s2; }
      else {
        // (the pass's way follows a gentle curve, so a long slightly bent stripe stays one pass)
        const mc = this.passC * 0.8 + c2 * 0.2, ms = this.passS * 0.8 + s2 * 0.2, ml = Math.hypot(mc, ms) || 1;
        this.passC = mc / ml; this.passS = ms / ml;
      }
    }
    let newly = 0, voted = 0;
    for (let r = minR; r <= maxR; r++) for (let c = minC; c <= maxC; c++) {
      const k = this.gridCell[r * f.cols + c];
      if (k < 0) continue;
      const px = c + 0.5, pz = r + 0.5;
      let t = len2 > 1e-8 ? ((px - a.x) * sx + (pz - a.z) * sz) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = px - (a.x + sx * t), dz = pz - (a.z + sz * t);
      if (dx * dx + dz * dz > half * half) continue;
      if (this.growth[k] >= CUT_UNTIL) {
        // (the first long grass cut on a grown lawn starts a fresh mowing: the last one's tallies are forgotten)
        if (!this.mowing) { this.resetScore(); this.mowing = true; }
        newly++;
        if (!this.edge[k]) voted++;
      }
      // (a separate pass over this cell: counted, for EVEN)
      if (this.lastPass[k] !== this.pass) {
        this.lastPass[k] = this.pass;
        if (this.passes[k] < 255) this.passes[k]++;
        if (!this.edge[k]) {
          if (this.passes[k] === 1) this.scored++;
          else if (this.passes[k] === 3) this.piled++;
        }
      }
      if (this.growth[k] > 0.02 || this.stripe[k] !== way) {
        this.growth[k] = 0;
        this.stripe[k] = way;
        this.view?.cellChanged(this, k);
      }
    }
    if (voted > 0) { this.dirC += c2 * voted; this.dirS += s2 * voted; this.dirW += voted; }
    this.cutCount += newly;
    this.noteEnd(x1, z1);
    return newly * this.perCell;
  }

  /** Where the blade was last (to tell one pass from a jump to the next). */
  private noteEnd(x: number, z: number): void { this.endX = x; this.endZ = z; }

  private resetScore(): void {
    this.dirC = this.dirS = this.dirW = 0;
    this.scored = this.piled = 0;
    this.passes.fill(0);
    this.lastPass.fill(-1);
  }

  /** Grow for `hours` game hours (cut cells creep back up; past CUT_UNTIL they count as long again). */
  grow(hours: number): void {
    if (!(hours > 0) || this.n === 0) return;
    const by = hours / GROW_HOURS;
    let any = false;
    for (let k = 0; k < this.n; k++) {
      const g = this.growth[k];
      if (g >= 1) continue;
      const ng = g + by >= 1 ? 1 : g + by;
      if (g < CUT_UNTIL && ng >= CUT_UNTIL) this.cutCount--;
      this.growth[k] = ng;
      any = true;
    }
    if (any) this.growing = true;
    if (this.mowing && this.cutCount < 0.05 * this.n) this.mowing = false;
  }

  /**
   * As if last mown `hours` game hours ago (a saved game): every cell grown that far, in straight stripes two cells
   * wide (about a push mower's width) along the grid's long way, and its stripe score as a neat job's.
   */
  mownAgo(hours: number): void {
    const g = Math.max(0, Math.min(1, hours / GROW_HOURS)), cols = this.frame.cols;
    this.resetScore();
    this.cutCount = 0;
    for (let k = 0; k < this.n; k++) {
      this.growth[k] = g;
      const row = (this.cellGrid[k] / cols) | 0;
      this.stripe[k] = g >= 1 ? 0 : (row >> 1) % 2 ? 1 : -1;
      if (g < CUT_UNTIL) this.cutCount++;
    }
    if (g < CUT_UNTIL) { this.dirC = this.dirW = 1; this.scored = 1; }
    this.mowing = g < CUT_UNTIL;
    for (let k = 0; k < this.n; k++) this.view?.cellChanged(this, k);
    this.growing = g < 1;
  }

  /** Long all over, never cut (a new customer's lawn). */
  overgrow(): void {
    this.growth.fill(1);
    this.stripe.fill(0);
    this.cutCount = 0;
    this.resetScore();
    this.mowing = false;
    for (let k = 0; k < this.n; k++) this.view?.cellChanged(this, k);
  }
}
