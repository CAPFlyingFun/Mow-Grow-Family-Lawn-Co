// ============================================================================
// streetWalls.ts: WHAT THE COUPLE BUMP INTO ON THE STREET (v0.9.2). Joshua's v0.9.0 preview showed Kimberly walking
// straight through a house: D's street lists, for every lot, the circles a mower must not go through (`obstacles`:
// the house's walls as circles every 0.8 m, carport posts, fence and hedge posts, tree trunks, the mailbox). The same
// circles stop the couple, through GDM's `Walls` (vendor/gdm/src/input/playerMotion.ts): a step that would end inside
// one ends at its edge instead, so they slide round a trunk or along a wall rather than stopping dead.
//
// Cheap on the phone: the circles are kept in a grid of 4 m cells, so a step only looks at the few cells round it.
//
// v0.11 (the home stream; Joshua, 2026-11-28: "I wasn't able to walk up or down the stairs and access the house"):
// porches, decks, steps, lanais and carports are WALKED ON now (world/lots/floors.ts gives their floor heights), so
// they are no longer whole solids: D's `walkObstacles` (its circles less the porch's and lanai's) and `solids` (the
// house's body only, and a carport's closet) stop the couple, and D's `rails` (the porch's railings, broken where the
// steps come up, and the steps' sides) keep them on the steps. The couple's own home has no solid body: its walls and
// its front door are the home's own (world/home: `then`, below, chains them on after these).
// ============================================================================
import type { Walls } from '../../vendor/gdm/src/input/playerMotion';
import type { GroundPoint } from '../../vendor/gdm/src/world/collision';
import type { Lot } from './contracts';

/** What of a lot this needs (D's LotDetail has all of it; a plain contract Lot falls back to its obstacles and solids). */
type WalledLot = Lot & {
  readonly walkObstacles?: Lot['obstacles'];
  readonly rails?: ReadonlyArray<{ readonly a: readonly [number, number]; readonly b: readonly [number, number] }>;
};
/** How thick a rail is, half of it (metres): a body stops BODY plus this from its line. */
const RAIL_HALF = 0.04;

/** How wide a person is (metres, round their middle): they stop this far from a wall's circle. */
const BODY = 0.3;
/** The grid's cell (metres). */
const CELL = 4;

export class StreetWalls implements Walls {
  private readonly cells = new Map<string, { x: number; z: number; r: number }[]>();
  /** The house's body, porch, lanai and carport as whole shapes (D's `solids`), each with its edges' outward normals. */
  private readonly solids: { pts: ReadonlyArray<readonly [number, number]>; n: [number, number][]; x0: number; x1: number; z0: number; z1: number }[] = [];

  /** The rails (D's `rails`), each filed in every cell it passes near. */
  private readonly railCells = new Map<string, { ax: number; az: number; bx: number; bz: number }[]>();
  /** Walls asked after these (the home's: world/home), or null. */
  then: Walls | null = null;

  constructor(lots: readonly WalledLot[]) {
    for (const lot of lots) for (const o of lot.walkObstacles ?? lot.obstacles) {
      // (fences and hedge rows block again, v0.10.8: Joshua, 2026-11-28, "Add collision back to the fence"; what got
      //  her caught in them was her mind swinging her round the mower, which is being made a proper rig now)
      // (each circle filed in every cell its reach touches, so a step looks in one cell's list only)
      const reach = o.r + BODY;
      for (let cx = Math.floor((o.x - reach) / CELL); cx <= Math.floor((o.x + reach) / CELL); cx++) {
        for (let cz = Math.floor((o.z - reach) / CELL); cz <= Math.floor((o.z + reach) / CELL); cz++) {
          const k = `${cx},${cz}`;
          let list = this.cells.get(k);
          if (!list) this.cells.set(k, (list = []));
          list.push(o);
        }
      }
    }
    for (const lot of lots) for (const r of lot.rails ?? []) {
      const seg = { ax: r.a[0], az: r.a[1], bx: r.b[0], bz: r.b[1] }, reach = BODY + RAIL_HALF;
      for (let cx = Math.floor((Math.min(seg.ax, seg.bx) - reach) / CELL); cx <= Math.floor((Math.max(seg.ax, seg.bx) + reach) / CELL); cx++) {
        for (let cz = Math.floor((Math.min(seg.az, seg.bz) - reach) / CELL); cz <= Math.floor((Math.max(seg.az, seg.bz) + reach) / CELL); cz++) {
          const k = `${cx},${cz}`;
          let list = this.railCells.get(k);
          if (!list) this.railCells.set(k, (list = []));
          list.push(seg);
        }
      }
    }
    for (const lot of lots) for (const pts of lot.solids ?? []) {
      // (each edge's outward normal: the ring may turn either way, so the side away from its middle)
      let cx = 0, cz = 0;
      for (const p of pts) { cx += p[0] / pts.length; cz += p[1] / pts.length; }
      const n: [number, number][] = pts.map((a, i) => {
        const b = pts[(i + 1) % pts.length], ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez) || 1;
        let nx = ez / l, nz = -ex / l;
        if ((a[0] - cx) * nx + (a[1] - cz) * nz < 0) { nx = -nx; nz = -nz; }
        return [nx, nz];
      });
      const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
      this.solids.push({ pts, n, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
    }
  }

  /** How far, and which way, (x, z) must go to be BODY clear of this convex shape; null when it already is. */
  private penetration(sd: StreetWalls['solids'][number], x: number, z: number): [number, number] | null {
    let best = Infinity, bx = 0, bz = 0;
    for (let i = 0; i < sd.pts.length; i++) {
      const [ax, az] = sd.pts[i], [nx, nz] = sd.n[i];
      const d = (x - ax) * nx + (z - az) * nz; // (how far out past this edge)
      if (d >= BODY) return null;              // (clear of one edge of a convex shape: clear of it)
      const push = BODY - d;
      if (push < best) { best = push; bx = nx * push; bz = nz * push; }
    }
    return [bx, bz];
  }

  move(x: number, z: number, stepX: number, stepZ: number, out: GroundPoint): GroundPoint {
    this.moveStreet(x, z, stepX, stepZ, out);
    // (then the home's walls and front door, from where the step began to where the street let it go)
    if (this.then) this.then.move(x, z, out.x - x, out.z - z, out);
    return out;
  }

  /** The street's own: circles, solids, rails. */
  private moveStreet(x: number, z: number, stepX: number, stepZ: number, out: GroundPoint): GroundPoint {
    let nx = x + stepX, nz = z + stepZ;
    // the house's solid parts first: out to the nearest edge, BODY clear of it (not if the step began inside: let
    // them walk out, as with the circles below)
    for (const sd of this.solids) {
      if (nx < sd.x0 - BODY || nx > sd.x1 + BODY || nz < sd.z0 - BODY || nz > sd.z1 + BODY) continue;
      const pen = this.penetration(sd, nx, nz);
      if (!pen) continue;
      // (already inside the house where the step began: nothing of it holds them, its walls included, so they can
      //  always walk out)
      if (this.penetration(sd, x, z)) { out.x = nx; out.z = nz; return out; }
      nx += pen[0]; nz += pen[1];
    }
    const list = this.cells.get(`${Math.floor(nx / CELL)},${Math.floor(nz / CELL)}`);
    if (list) {
      // twice round: pushed out of one circle can land in its neighbour along a wall (circles 0.8 m apart overlap)
      for (let pass = 0; pass < 2; pass++) {
        for (const o of list) {
          const dx = nx - o.x, dz = nz - o.z, min = o.r + BODY, d2 = dx * dx + dz * dz;
          if (d2 >= min * min) continue;
          // (ALREADY IN IT where the step began: let them walk out, never hold them there. v0.10.6, Joshua's iPhone:
          //  Kimberly stuck in a fence line; set down inside one by their mind's turn of the mower, every step out
          //  was pushed back in)
          const sx = x - o.x, sz = z - o.z;
          if (sx * sx + sz * sz < min * min && d2 >= sx * sx + sz * sz - 1e-6) continue;
          const d = Math.sqrt(d2);
          if (d < 1e-4) { nx = x; nz = z; continue; } // (dead centre: stay where they were)
          // out to the circle's edge, straight away from its middle: the step's sideways part is kept, so they slide
          nx = o.x + (dx / d) * min;
          nz = o.z + (dz / d) * min;
        }
      }
    }
    // the rails (v0.11): out to RAIL_HALF + BODY from each one's line, the step's sideways part kept (they slide along
    // it); one they already stood in where the step began lets them walk out (as the circles above)
    const rails = this.railCells.get(`${Math.floor(nx / CELL)},${Math.floor(nz / CELL)}`);
    if (rails) {
      const min = BODY + RAIL_HALF;
      for (let pass = 0; pass < 2; pass++) {
        for (const r of rails) {
          const near = closest(r, nx, nz), dx = nx - near[0], dz = nz - near[1], d2 = dx * dx + dz * dz;
          if (d2 >= min * min) continue;
          const was = closest(r, x, z), sx = x - was[0], sz = z - was[1];
          if (sx * sx + sz * sz < min * min && d2 >= sx * sx + sz * sz - 1e-6) continue;
          const d = Math.sqrt(d2);
          if (d < 1e-4) { nx = x; nz = z; continue; }
          nx = near[0] + (dx / d) * min;
          nz = near[1] + (dz / d) * min;
        }
      }
    }
    out.x = nx; out.z = nz;
    return out;
  }
}

/** The nearest point of a rail to (x, z). */
function closest(r: { ax: number; az: number; bx: number; bz: number }, x: number, z: number): [number, number] {
  const ex = r.bx - r.ax, ez = r.bz - r.az, len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - r.ax) * ex + (z - r.az) * ez) / len2)) : 0;
  return [r.ax + ex * t, r.az + ez * t];
}
