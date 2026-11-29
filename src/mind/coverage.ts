// ============================================================================
// mind/coverage.ts: WHAT OF A LAWN IS CUT, as the mind keeps track of it (stream F, 2026-11-28).
//
// E's grass knows what is cut, blade by blade (a 10 cm grid, LawnPatch). The mind needs to ask it a different way,
// thousands of times while it plans ("where is the nearest grass still to cut?", "how much uncut lies ahead this
// way?"), so it keeps its own coarser copy: a 0.2 m grid over the lawn, each cell on the lawn or not, cut or not,
// marked by every blade that passes over it (any mower: the companion's, or the one you push: companion.ts `swept`).
// It is a guide for the planner, not the game's grass: the game's own grass still says when a lawn is done.
// ============================================================================
import type { LawnOutline } from '../game/contracts';
import { onLawn } from './mowPlan';

/** The grid's cell (metres). */
export const COVER_CELL = 0.2;

export class CoverGrid {
  readonly x0: number; readonly z0: number; readonly nx: number; readonly nz: number;
  /** 1 on the lawn */
  readonly on: Uint8Array;
  /** 1 cut */
  readonly cut: Uint8Array;
  /** cells on the lawn, and how many of them are cut */
  readonly total: number;
  cutCount = 0;

  constructor(readonly outline: LawnOutline) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of outline.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    this.x0 = x0; this.z0 = z0;
    this.nx = Math.max(1, Math.ceil((x1 - x0) / COVER_CELL)); this.nz = Math.max(1, Math.ceil((z1 - z0) / COVER_CELL));
    this.on = new Uint8Array(this.nx * this.nz); this.cut = new Uint8Array(this.nx * this.nz);
    let total = 0;
    for (let i = 0; i < this.nx; i++) for (let j = 0; j < this.nz; j++) {
      if (onLawn(this.cx(i * this.nz + j), this.cz(i * this.nz + j), outline)) { this.on[i * this.nz + j] = 1; total++; }
    }
    this.total = total;
  }

  /** A cell's middle (world). */
  cx(k: number): number { return this.x0 + (Math.floor(k / this.nz) + 0.5) * COVER_CELL; }
  cz(k: number): number { return this.z0 + ((k % this.nz) + 0.5) * COVER_CELL; }
  /** The cell at (x, z), or -1 off the grid. */
  at(x: number, z: number): number {
    const i = Math.floor((x - this.x0) / COVER_CELL), j = Math.floor((z - this.z0) / COVER_CELL);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : i * this.nz + j;
  }
  /** On the lawn here? */
  lawnAt(x: number, z: number): boolean { const k = this.at(x, z); return k >= 0 && this.on[k] === 1; }

  get share(): number { return this.total ? this.cutCount / this.total : 1; }

  /**
   * A blade `width` wide swept from (x0, z0) to (x1, z1): the lawn cells whose middles it passed over are cut (into
   * `into`: this grid's own, or a planner's copy). Returns how many cells were newly cut.
   */
  sweep(x0: number, z0: number, x1: number, z1: number, width: number, into: Uint8Array = this.cut): number {
    // (a cell counts as cut only when the blade passed over all of it, near enough: its middle well inside the
    //  blade's reach, so no thin unmown strip hides between two passes that each just touched it)
    const c = COVER_CELL, r = Math.max(0.05, width / 2 - c * 0.15);
    const i0 = Math.max(0, Math.floor((Math.min(x0, x1) - r - this.x0) / c)), i1 = Math.min(this.nx - 1, Math.floor((Math.max(x0, x1) + r - this.x0) / c));
    const j0 = Math.max(0, Math.floor((Math.min(z0, z1) - r - this.z0) / c)), j1 = Math.min(this.nz - 1, Math.floor((Math.max(z0, z1) + r - this.z0) / c));
    const dx = x1 - x0, dz = z1 - z0, l = dx * dx + dz * dz, r2 = r * r;
    let got = 0;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = i * this.nz + j;
      if (!this.on[k] || into[k]) continue;
      const px = this.x0 + (i + 0.5) * c, pz = this.z0 + (j + 0.5) * c;
      let t = l > 0 ? ((px - x0) * dx + (pz - z0) * dz) / l : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x0 + dx * t - px, ez = z0 + dz * t - pz;
      if (ex * ex + ez * ez <= r2) { into[k] = 1; got++; }
    }
    if (into === this.cut) this.cutCount += got;
    return got;
  }

  /** All grown back (a new week). */
  reset(): void { this.cut.fill(0); this.cutCount = 0; }

  /** The cell's area (m²), for the mowing skill's count. */
  static get cellArea(): number { return COVER_CELL * COVER_CELL; }
}
