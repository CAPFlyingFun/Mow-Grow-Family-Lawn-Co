// ============================================================================
// floors.ts: WHAT YOU STAND ON THAT IS NOT THE GROUND: porches, decks, steps, lanais, carports, and the floor inside
// the couple's own home (v0.11, the home stream; Joshua, 2026-11-28: "I wasn't able to walk up or down the stairs and
// access the house").
//
// `StreetFloors.floorAt(x, z)` gives the height of the floor at a spot, or null where there is none (then it is the
// ground). The player (player/player.ts `floorAt`) stands on it instead of the ground where it gives a height, so:
//   PORCHES AND DECKS   flat at the house's floor height (houses.ts: `high + spec.floor`)
//   STEPS               a RAMP from the porch's floor at their top to the ground at their foot, so walking up them is
//                       smooth (no jolts); the ramp's foot is the ground there itself, so it joins it with no step
//   A FAMILY HOME       its door steps (a ramp off its slab), its back LANAI (its slab's top) and its CARPORT (its slab)
//   THE CHURCH          its broad front steps (a ramp the porch's width)
//   THE HOME, INSIDE    its floor, wall to wall (only the home is hollow: yards.ts `hollow`)
// Where the floors are walked onto is up to the rails (yards.ts `rails`: railings, the steps' sides) and the walls.
//
// THE HEIGHTS are the ones the houses are drawn at: `houseLevel` reads the ground under a house just as
// neighbourhood.ts does (its corners and middle, body and porch, lanai and carport: lowest and highest), and the floor
// is `high + spec.floor` there. neighbourhood.ts uses `houseLevel` too, so the two can never disagree.
// ============================================================================
import type { LotDetail, Box } from './yards';
import { lotToWorld } from './street';
import { worldToLot } from './yards';

/** A house's ground and floor: the lowest and highest ground under it, and its floor's height (world metres). */
export interface HouseLevel {
  readonly low: number;
  readonly high: number;
  readonly floorY: number;
}

/** THE GROUND UNDER A HOUSE (as neighbourhood.ts reads it, and draws the house on it). Null: the lot has no house. */
export function houseLevel(lot: LotDetail, ground: (x: number, z: number) => number): HouseLevel | null {
  const spec = lot.house;
  if (!spec) return null;
  let low = Infinity, high = -Infinity;
  const boxes = [spec.body, spec.porch, spec.lanai, spec.carport].filter((b): b is Box => b !== null);
  for (const b of boxes) for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]]) {
    const [x, z] = lotToWorld(lot.frame, (b.x0 + (b.x1 - b.x0) * u) * lot.ds, b.z0 + (b.z1 - b.z0) * v);
    const g = ground(x, z);
    low = Math.min(low, g); high = Math.max(high, g);
  }
  return { low, high, floorY: high + spec.floor };
}

/** One floor of a lot, in the lot's own metres (driveway-on-+x): flat at `y`, or a ramp from `y` at z0 down to the ground at z1. */
interface Floor { readonly box: Box; readonly y: number; readonly ramp: boolean }

/** A lot's floors, and a circle round them for a quick first test. */
interface LotFloors { readonly lot: LotDetail; readonly floors: readonly Floor[]; readonly cx: number; readonly cz: number; readonly r: number }

/**
 * THE FLOORS OF A LOT (lot metres): see the top. Exported for the self-test.
 */
export function lotFloors(lot: LotDetail, level: HouseLevel): Floor[] {
  const s = lot.house;
  if (!s) return [];
  const fy = level.floorY, b = s.body, out: Floor[] = [];
  if (lot.hollow) out.push({ box: b, y: fy, ramp: false });
  switch (s.style) {
    case 'cottage': case 'home': case 'beach':
      if (s.porch) {
        out.push({ box: s.porch, y: fy, ramp: false });
        // (houses.ts porch(): its steps STEP_HALF either side of the door, `steps` out from its front; a ramp down them)
        out.push({ box: { x0: s.doorX - 0.85, x1: s.doorX + 0.85, z0: s.porch.z1, z1: s.porch.z1 + s.steps }, y: fy, ramp: true });
      }
      break;
    case 'family':
      // (its door steps off the slab; its lanai's slab, its top at fy - 0.08; its carport's slab at high + 0.06)
      out.push({ box: { x0: s.doorX - 0.9, x1: s.doorX + 0.9, z0: b.z1, z1: b.z1 + s.steps }, y: fy, ramp: true });
      if (s.lanai) out.push({ box: s.lanai, y: fy - 0.08, ramp: false });
      if (s.carport) out.push({ box: s.carport, y: level.high + 0.06, ramp: false });
      break;
    case 'church':
      // (its broad front steps, from the body's front wall to past the porch's front)
      if (s.porch) out.push({ box: { x0: s.porch.x0, x1: s.porch.x1, z0: b.z1, z1: s.porch.z1 + 0.15 }, y: fy, ramp: true });
      break;
    case 'pavilion':
      break;
  }
  return out;
}

export class StreetFloors {
  private readonly lots: LotFloors[] = [];

  constructor(lots: readonly LotDetail[], private readonly ground: (x: number, z: number) => number) {
    for (const lot of lots) {
      const level = houseLevel(lot, ground);
      if (!level) continue;
      const floors = lotFloors(lot, level);
      if (!floors.length) continue;
      // (a circle round every floor of it, world metres: most spots are far from every lot's floors)
      let r = 0;
      for (const f of floors) for (const [x, z] of [[f.box.x0, f.box.z0], [f.box.x1, f.box.z1], [f.box.x0, f.box.z1], [f.box.x1, f.box.z0]]) r = Math.max(r, Math.hypot(x, z));
      this.lots.push({ lot, floors, cx: lot.frame.cx, cz: lot.frame.cz, r: r + 0.5 });
    }
  }

  /** The floor's height at (x, z), world metres, or null where you stand on the ground. */
  floorAt(x: number, z: number): number | null {
    for (const l of this.lots) {
      const dx = x - l.cx, dz = z - l.cz;
      if (dx * dx + dz * dz > l.r * l.r) continue;
      const [lx, lz] = worldToLot(l.lot.frame, l.lot.ds, x, z);
      let best: number | null = null;
      for (const f of l.floors) {
        const b = f.box;
        if (lx < b.x0 || lx > b.x1 || lz < b.z0 || lz > b.z1) continue;
        let y = f.y;
        if (f.ramp) {
          // (down the steps: the porch's floor at their top, the ground itself at their foot)
          const t = Math.min(1, Math.max(0, (lz - b.z0) / Math.max(1e-6, b.z1 - b.z0)));
          y = f.y + (this.ground(x, z) - f.y) * t;
        }
        best = best === null ? y : Math.max(best, y);
      }
      if (best !== null) return Math.max(best, this.ground(x, z));
    }
    return null;
  }
}
