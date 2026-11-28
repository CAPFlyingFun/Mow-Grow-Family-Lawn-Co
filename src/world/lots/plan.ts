// ============================================================================
// plan.ts: THE WHOLE NEIGHBOURHOOD WORKED OUT, before anything is drawn: the street (street.ts), who lives on each
// lot, which side its driveway is, its fence, its paint, and its yard (yards.ts).
//
// Plain numbers only (no three.js): neighbourhood.ts draws what this decides, and the node test checks it.
//
// WHO GOES WHERE: the couple's own lot is the street's first (street.ts puts it nearest the water). Today's three
// neighbours (names.ts FIRST_NEIGHBOURS) take the three houses nearest it, so the first customers are still next
// door; everyone else is shuffled from the seed.
// FENCES: each boundary between two lots gets ONE fence, from the lot further along the street (it fences the side
// toward the street's start, so the first lot fences its open end too); the last lot on each side fences both its
// sides, and every lot its back. (Some have none: an open yard, as many island yards are.)
// PAINT: from names.ts's island palette, never the same walls as the house before it on that side. The couple's home
// is plantation white with a green tin roof; the church white with a red one.
// ============================================================================
import { Rng } from './rng';
import { planStreet, HOME_SPOT_LOCAL, lotToWorld, type StreetPlan } from './street';
import { layoutYard, type LotDetail, type YardOrder } from './yards';
import { CHURCH_OWNER, DOORS, FIRST_NEIGHBOURS, HOME_OWNER, OTHER_OWNERS, PARK_OWNER, ROOFS, TRIMS, WALLS, type Owner } from './names';

/** The home lot spot (public/terrain/terrain.json `places.home_lot`): Wailua, near the water. */
export const HOME_LOT = { x: 21902, z: -41 } as const;

export interface NeighbourhoodPlan {
  readonly street: StreetPlan;
  readonly lots: readonly LotDetail[];
  /** Where the couple start (the home lot spot, on their own front lawn), and where their mower is best parked (the
   *  end of their driveway, facing the street). */
  readonly home: { readonly spawn: { x: number; z: number }; readonly mower: { x: number; z: number; yaw: number } };
}

export function planNeighbourhood(ground: (x: number, z: number) => number, seed: number, home: { x: number; z: number } = HOME_LOT): NeighbourhoodPlan {
  const street = planStreet(ground, home, seed);
  const rng = new Rng(seed).fork(2);
  const frames = street.lots;
  // ---- who lives where ----
  const homeFrame = frames[0];
  const houses = frames.map((f, i) => ({ f, i })).filter(({ f }) => f.kind !== 'home' && f.kind !== 'church' && f.kind !== 'park')
    .sort((a, b) => Math.hypot(a.f.cx - homeFrame.cx, a.f.cz - homeFrame.cz) - Math.hypot(b.f.cx - homeFrame.cx, b.f.cz - homeFrame.cz));
  const others = rng.shuffle(OTHER_OWNERS);
  const owners: Owner[] = frames.map((f) => (f.kind === 'home' ? HOME_OWNER : f.kind === 'church' ? CHURCH_OWNER : f.kind === 'park' ? PARK_OWNER : HOME_OWNER));
  houses.forEach(({ i }, k) => { owners[i] = k < FIRST_NEIGHBOURS.length ? FIRST_NEIGHBOURS[k] : others[k - FIRST_NEIGHBOURS.length]; });
  // ---- each side's last lot (it fences both sides) ----
  const ends = new Set<number>();
  for (const side of [1, -1]) {
    const on = frames.map((f, i) => ({ f, i })).filter(({ f }) => f.side === side).sort((a, b) => a.f.s - b.f.s);
    if (on.length) ends.add(on[on.length - 1].i);
  }
  // ---- each lot's yard ----
  let lastWall: Record<number, string> = {};
  const lots = frames.map((f, i): LotDetail => {
    const r = rng.fork(100 + i);
    // (which of the lot's own sides, -x or +x, faces back toward the street's start: the road's way there is its heading)
    const k = Math.min(street.heading.length - 1, Math.max(0, Math.round(f.s / 2)));
    const h = street.heading[k];
    const plusXGoesOn = Math.cos(f.yaw) * Math.sin(h) - Math.sin(f.yaw) * Math.cos(h) > 0; // (lot's +x along the road's way)
    const both = ends.has(i);
    const fence: YardOrder['fence'] = f.kind === 'home' ? 'wood' : f.kind === 'church' ? 'hedge' : f.kind === 'park' ? 'none'
      : r.chance(0.5) ? 'wood' : r.chance(0.7) ? 'hedge' : 'none';
    let wall = r.pick(WALLS);
    if (wall === lastWall[f.side]) wall = WALLS[(WALLS.indexOf(wall) + 3) % WALLS.length];
    lastWall = { ...lastWall, [f.side]: wall };
    const order: YardOrder = {
      frame: f, owner: owners[i],
      ds: f.kind === 'home' ? 1 : r.chance(0.5) ? 1 : -1,
      fence, fenceLeft: both || plusXGoesOn, fenceRight: both || !plusXGoesOn,
      wall: f.kind === 'home' || f.kind === 'church' ? '#f4f1e8' : wall,
      roof: f.kind === 'home' ? '#3f6b4c' : f.kind === 'church' ? '#9b3b33' : r.pick(ROOFS),
      trim: f.kind === 'home' || f.kind === 'church' ? '#ffffff' : r.pick(TRIMS),
      door: r.pick(DOORS),
      fenceColor: r.pick(['#f2efe6', '#8a6a4a', '#9c7b56', '#f4f1e8']),
      mailboxColor: r.pick(['#2b2f33', '#f2efe6', '#2f5640', '#9b3b33', '#355a78']),
      keepClear: f.kind === 'home' ? [[home.x, home.z]] : [],
    };
    return layoutYard(order, r);
  });
  // ---- the couple's start and their mower ----
  const h = lots[0], d = h.drive!;
  const [mx, mz] = lotToWorld(h.frame, ((d.x0 + d.x1) / 2) * h.ds, d.z0 + 1.5);
  const spot = lotToWorld(h.frame, HOME_SPOT_LOCAL.x, h.frame.depth / 2 - HOME_SPOT_LOCAL.fromFront);
  return { street, lots, home: { spawn: { x: spot[0], z: spot[1] }, mower: { x: mx, z: mz, yaw: h.frame.yaw } } };
}
