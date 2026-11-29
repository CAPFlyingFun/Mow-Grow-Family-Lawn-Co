// ============================================================================
// frame.ts: WHERE THE HOME STANDS: its own metres (layout.ts: x along the front wall, z from it to the back) in the
// island's (stream D's house body, turned the way its lot faces).
//
// THE WALLS' OUTER FACES ARE D's BODY (yards.ts `house.body`): the layout's wall lines are WALL_INSET in from it, so
// the house's own 0,0 is the body's front corner on its local -x side, moved in by that much both ways. Its +z runs
// from the front wall to the back (away from the street), its +x along the front wall: a TURN of the island's metres,
// never a mirror, whichever side D put the driveway (so a yaw in the house is a yaw in the world plus `yaw`).
//
// Everything that must be exact (walls, the door, the floor) is worked out with these sums, never with three.js's
// world matrices: main.ts draws the world moved back by a floating origin, so a matrix read between frames is off.
// ============================================================================
import type { LotDetail } from '../lots/yards';
import { lotToWorld } from '../lots/street';
import { WALL_INSET } from './layout';

export class HomeFrame {
  /** The turn: a facing `f` in the house is `f + yaw` in the world. */
  readonly yaw: number;
  /** The house's own 0,0 in the world, and its floor's height. */
  readonly ox: number;
  readonly oz: number;
  readonly floorY: number;
  /** The layout's size this frame was made for (the wall lines' box), and D's body's (its outer faces). */
  readonly bodyW: number;
  readonly bodyD: number;
  private readonly ux: number;
  private readonly uz: number;
  private readonly vx: number;
  private readonly vz: number;

  constructor(lot: LotDetail, floorY: number) {
    const b = lot.house!.body, f = lot.frame;
    // (+z of the house: away from the street, the lot's front turned right round; +x: square to it, a turn not a mirror)
    this.yaw = f.yaw + Math.PI;
    this.vx = Math.sin(this.yaw); this.vz = Math.cos(this.yaw);
    this.ux = Math.cos(this.yaw); this.uz = -Math.sin(this.yaw);
    // (the body's corners, measured along both: the house's 0,0 at the least of each, moved in to the walls' lines)
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]]) {
      const [wx, wz] = lotToWorld(f, x * lot.ds, z);
      const u = wx * this.ux + wz * this.uz, v = wx * this.vx + wz * this.vz;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    this.bodyW = u1 - u0; this.bodyD = v1 - v0;
    const su = u0 + WALL_INSET, sv = v0 + WALL_INSET;
    this.ox = su * this.ux + sv * this.vx;
    this.oz = su * this.uz + sv * this.vz;
    this.floorY = floorY;
  }

  /** A world spot in the house's metres. */
  toLocal(x: number, z: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
    const dx = x - this.ox, dz = z - this.oz;
    out.x = dx * this.ux + dz * this.uz;
    out.z = dx * this.vx + dz * this.vz;
    return out;
  }

  /** A spot in the house's metres in the world. */
  toWorld(x: number, z: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
    const wx = this.ox + x * this.ux + z * this.vx, wz = this.oz + x * this.uz + z * this.vz;
    out.x = wx; out.z = wz;
    return out;
  }

  /** A step (a direction) in the house's metres from a world one. */
  stepToLocal(x: number, z: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
    out.x = x * this.ux + z * this.uz;
    out.z = x * this.vx + z * this.vz;
    return out;
  }
}
