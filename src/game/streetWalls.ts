// ============================================================================
// streetWalls.ts: WHAT THE COUPLE BUMP INTO ON THE STREET (v0.9.2). Joshua's v0.9.0 preview showed Kimberly walking
// straight through a house: D's street lists, for every lot, the circles a mower must not go through (`obstacles`:
// the house's walls as circles every 0.8 m, carport posts, fence and hedge posts, tree trunks, the mailbox). The same
// circles stop the couple, through GDM's `Walls` (vendor/gdm/src/input/playerMotion.ts): a step that would end inside
// one ends at its edge instead, so they slide round a trunk or along a wall rather than stopping dead.
//
// Cheap on the phone: the circles are kept in a grid of 4 m cells, so a step only looks at the few cells round it.
// ============================================================================
import type { Walls } from '../../vendor/gdm/src/input/playerMotion';
import type { GroundPoint } from '../../vendor/gdm/src/world/collision';
import type { Lot } from './contracts';

/** How wide a person is (metres, round their middle): they stop this far from a wall's circle. */
const BODY = 0.3;
/** The grid's cell (metres). */
const CELL = 4;

export class StreetWalls implements Walls {
  private readonly cells = new Map<string, { x: number; z: number; r: number }[]>();

  constructor(lots: readonly Lot[]) {
    for (const lot of lots) for (const o of lot.obstacles) {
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
  }

  move(x: number, z: number, stepX: number, stepZ: number, out: GroundPoint): GroundPoint {
    let nx = x + stepX, nz = z + stepZ;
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
    out.x = nx; out.z = nz;
    return out;
  }
}
