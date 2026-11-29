// ============================================================================
// mind/lotWalls.ts: THE STREET'S WALLS FOR THE RIG PLANNER, from D's lots (stream F, 2026-11-28).
//
// The planner asks only `blocked(x, z, r)` (rig.ts WallQuery). This makes one from what D's street already lists
// (world/lots/yards.ts LotDetail), as solid as the integrator's own walls are being made (streetWalls.ts, v0.10.8:
// fences blocking again, the porch, lanai and garage solid):
//   - every lot's `obstacles` circles (the house's walls every 0.8 m, posts, trunks, the mailbox), the fence and
//     hedge posts among them;
//   - each fence or hedge as a thick line too (no slipping between two posts);
//   - the house's body, porch, lanai and carport (the garage) as solid boxes;
//   - soft: the flower beds and the trees' mulch rings (the mower keeps its middle off them if it can).
// Anything else the integrator wants solid can be added with walls.ts `bothWalls`.
// ============================================================================
import type { LotDetail, Box } from '../world/lots/yards';
import { lotToWorld } from '../world/lots/street';
import { ShapeWalls, type Circle, type Poly, type Segment } from './walls';

export interface LotWallOptions {
  /** the carport (the garage) solid (default true: Kimberly walked through the garage on Joshua's iPhone, v0.10.7) */
  readonly carportSolid?: boolean;
  /** beds and mulch rings kept off (soft) (default true) */
  readonly avoidBeds?: boolean;
}

/** The walls of these lots, for the rig planner (and the test pictures: `ShapeWalls.shapes`). */
export function lotWalls(lots: readonly LotDetail[], o: LotWallOptions = {}): ShapeWalls {
  const circles: Circle[] = [], segments: Segment[] = [], polygons: Poly[] = [], avoid: Poly[] = [];
  for (const lot of lots) {
    for (const c of lot.obstacles) circles.push({ x: c.x, z: c.z, r: c.r });
    for (const f of lot.fences ?? []) segments.push({ ax: f.a[0], az: f.a[1], bx: f.b[0], bz: f.b[1], half: f.kind === 'hedge' ? 0.4 : 0.08 });
    const h = lot.house;
    if (h) {
      const box = (b: Box | null): void => {
        if (!b) return;
        const W = (x: number, z: number) => lotToWorld(lot.frame, x * lot.ds, z);
        polygons.push([W(b.x0, b.z0), W(b.x1, b.z0), W(b.x1, b.z1), W(b.x0, b.z1)]);
      };
      box(h.body); box(h.porch); box(h.lanai);
      if (o.carportSolid ?? true) box(h.carport);
    }
    if (o.avoidBeds ?? true) for (const r of [...lot.soil, ...lot.mulch]) avoid.push(r);
  }
  return new ShapeWalls({ circles, segments, polygons, avoid });
}
