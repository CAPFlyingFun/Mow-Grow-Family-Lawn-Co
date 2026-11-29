// ============================================================================
// yards.ts: EACH LOT'S YARD LAID OUT: where the house stands, the driveway, and the real shape of its lawns.
//
// A lot is a rectangle beside the road (street.ts). This file works in the lot's OWN metres (x across its front, z
// toward the road, 0 at its middle), then turns everything into world metres at the end. To keep the sums simple it
// always lays the yard out with the driveway on the lot's +x side, and mirrors the whole yard (x -> -x) for a lot whose
// driveway is on the other side (`ds`, the "driveway side").
//
// WHAT GOES WHERE (seen from the road, driveway on the right):
//
//        back fence (or hedge)
//     +---------------------------------+
//     |  back lawn     (kidney bed)     |
//     |       (tree)                    |
//     |   +-----------------+           |
//     |   |      house      |  side     |       the HOUSE: its body, plus a front porch or deck (cottage, beach
//     |...|.....(cut).......|..strip....|       house, the couple's home, the church's steps) or a back lanai and
//     |   |                 |   |drive- |       a carport over the driveway (family homes)
//     |   +--+   door  +----+   | way   |
//     |  bed  \__[ ]__/  bed    |       |       BEDS: curved, either side of the door's steps, bulging into the lawn
//     |  front lawn  []         |       |       STONES: stepping stones from the steps to the road (each a hole)
//     |       (tree)  []        |       |
//     +-------------------------+-------+
//      verge          [mailbox]  verge           (the road)
//
// THE LAWNS: a FRONT lawn and a BACK lawn, split across the house's middle (the "cut"), each one ring of points that
// runs round the lawn's edge, tracing the house's walls, the beds' curves and the driveway, with HOLES for what
// stands inside it: stepping stones, kidney beds, a tree's mulch ring. The house is part of each lawn's outline, not
// a hole, so the two lawns meet only along the cut, and nothing is left between the house and the drive that a mower
// couldn't get into. Outlines go round clockwise seen from above (north up), holes the other way.
//
// WHAT A MOWER MUST NOT GO THROUGH (`obstacles`, circles): the house's walls (circles every 0.8 m along them), the
// porch or lanai, carport posts, fences and hedges, tree trunks, the mailbox.
//
// Trees themselves are stream E's (GDM's island plants): this file leaves each one a mulch ring in the lawn and a
// trunk to keep off, and lists where they go (`trees`).
// ============================================================================
import type { LawnOutline, Lot, LotKind } from '../../game/contracts';
import { Rng } from './rng';
import { area, circle, edgeDistance, inside, kidney, lawnProblems, square, wound, type P2, type Pts } from './rings';
import { lotToWorld, VERGE, type LotFrame } from './street';
import type { Owner } from './names';

/** How far a lawn's edge keeps from things (metres). */
const PAD_HOUSE = 0.3;   // (round the house and porch: a drip line, nothing a mower gets into)
const PAD_DRIVE = 0.4;   // (from the driveway's edge)
const FRONT_EDGE = 0.3;  // (from the lot's front, where the verge starts)
const DRIVE_W = 3.2;     // (one car's driveway)
const DRIVE_EDGE = 0.6;  // (between the driveway and the lot's side)
const SIDE_MIN = 2.6;    // (the house keeps at least this far from the lot's other side: a side strip to mow)
const DRIVE_GAP = 2.0;   // (and this far from the driveway, unless its carport is over the drive)

/** A rectangle in the lot's own metres. */
export interface Box { x0: number; x1: number; z0: number; z1: number }

/** What the house is, for houses.ts to build (all in the lot's own metres, laid out driveway-on-+x: see `mirror`). */
export interface HouseSpec {
  readonly style: 'cottage' | 'beach' | 'family' | 'home' | 'church' | 'pavilion';
  /** The main body (walls), the porch or deck in front (or the church's steps), the lanai behind, the carport. */
  readonly body: Box;
  readonly porch: Box | null;
  readonly lanai: Box | null;
  readonly carport: Box | null;
  /** The front door's x (on the body's front wall, or the porch's), and how far its steps run out. */
  readonly doorX: number;
  readonly steps: number;
  /** How high the floor is above the ground (a plantation cottage stands on posts), and the walls above that. */
  readonly floor: number;
  readonly wallH: number;
  /** Paint (sRGB hex). */
  readonly wall: string;
  readonly roof: string;
  readonly trim: string;
  readonly door: string;
  /** -1 when the yard is mirrored (its driveway on the lot's -x side): houses.ts flips the house to match. */
  readonly mirror: 1 | -1;
}

/** A fence or hedge, world metres, end to end. */
export interface Fence { readonly a: P2; readonly b: P2; readonly kind: 'wood' | 'hedge'; readonly color: string }

/** A small plant in a bed (drawn as a low shrub or a flower clump): world metres, its size and colour. */
export interface Plant { readonly x: number; readonly z: number; readonly size: number; readonly color: string; readonly tall: boolean; readonly flower: boolean }

/** A tree's spot (for stream E): its trunk, and the mulch ring left round it in the lawn. */
export interface TreeSpot { readonly x: number; readonly z: number; readonly ring: number; readonly trunk: number }

/** A lot as the game sees it (contracts.ts `Lot`) plus what this stream needs to draw it. */
export interface LotDetail extends Lot {
  /** Where its trees go (stream E plants them; asked for in contracts.ts as `trees`). */
  readonly trees: readonly TreeSpot[];
  /** Its place by the road (street.ts) and which side its driveway is (+1 the lot's +x, -1 its -x). */
  readonly frame: LotFrame;
  readonly ds: 1 | -1;
  readonly house: HouseSpec | null;
  /** The driveway (lot metres, driveway-on-+x layout: mirror with `ds`), from the road's edge in. */
  readonly drive: Box | null;
  /** Ground drawn as soil (beds, tree rings) and as stone (stepping stones), world rings. */
  readonly soil: readonly Pts[];
  readonly mulch: readonly Pts[];
  readonly stones: readonly Pts[];
  readonly plants: readonly Plant[];
  readonly fences: readonly Fence[];
  readonly mailbox: { readonly x: number; readonly z: number; readonly yaw: number; readonly color: string } | null;
  /** What is wrong with its lawns, if anything (rings.ts `lawnProblems`): empty when all is well. */
  readonly problems: readonly string[];
  /**
   * WHERE NOTHING MAY GROW (world, closed rings; v0.10.4): the house's body, porch, lanai, carport, the front door's
   * steps and the driveway, each 0.4 m bigger all round. Joshua's iPhone, 2026-11-28: "plants on the stairs?" (E's
   * plants kept off only circles of 1 m or more, and the steps had none: a clump planted by a lawn's corner landed on
   * them). E's planting keeps off these (grass/demo.ts `keepOff`).
   */
  readonly keepClear: readonly Pts[];
  /**
   * WHAT NOBODY WALKS THROUGH, AS WHOLE SHAPES (world, closed quads; v0.10.8): the house's body (and the carport's
   * storage closet). Joshua's iPhone, 2026-11-28: Kimberly "stuck in the house now, and walked through the garage".
   * (v0.10.8 made the porch, lanai and carport solid too, only because nobody could stand on them yet; since v0.11 they
   * are walked on: world/lots/floors.ts gives their floor heights, `rails` their railings. The couple's own home has
   * no solid body at all: it is `hollow`.)
   */
  readonly solids: readonly Pts[];
  /**
   * WHAT STOPS SOMEONE WALKING, AS CIRCLES (v0.11, the home stream; Joshua, 2026-11-28: "I wasn't able to walk up or
   * down the stairs and access the house"): `obstacles` less the circles round the porch, the deck and the lanai (they
   * are walked on now: their rails stop you instead, `rails`), and, for the couple's own home (`hollow`), less the
   * circles round its body too (its walls, with the front door in them, are the home's own: world/home). Mowers still
   * keep off all of `obstacles`.
   */
  readonly walkObstacles: ReadonlyArray<{ readonly x: number; readonly z: number; readonly r: number }>;
  /**
   * RAILS (world, end to end; v0.11): the porch's and deck's railings (broken where the steps come up) and the steps'
   * sides, so the porch is reached only up its steps, and the steps only from their foot (stepped onto from the side
   * halfway up, the floor would jump under you).
   */
  readonly rails: ReadonlyArray<{ readonly a: P2; readonly b: P2 }>;
  /** The couple's own home: its body is hollow, with rooms inside (world/home): no solid body, no body circles. */
  readonly hollow: boolean;
}

/** What a lot is to be (from neighbourhood.ts). */
export interface YardOrder {
  readonly frame: LotFrame;
  readonly owner: Owner;
  /** Driveway side (+1 the lot's +x). */
  readonly ds: 1 | -1;
  /** Fence: what kind, and on which of the lot's sides (its own -x, +x; the back always has one, unless 'none'). */
  readonly fence: 'wood' | 'hedge' | 'none';
  readonly fenceLeft: boolean;
  readonly fenceRight: boolean;
  /** A wooden fence's paint (white, or the wood left natural). */
  readonly fenceColor: string;
  /** Paint chosen for it. */
  readonly wall: string;
  readonly roof: string;
  readonly trim: string;
  readonly door: string;
  readonly mailboxColor: string;
  /** Spots (world) to keep clear of trees and beds: where the couple start, say. */
  readonly keepClear: readonly P2[];
}

/** Bed plants' colours: greens, a red ti plant, and flowers (hibiscus red, plumeria white and yellow, bougainvillea pink). */
const GREENS = ['#3f7a35', '#4d8a3a', '#2f6a2c', '#5c9440'];
const FLOWERS = ['#d8384a', '#f4f0e2', '#f2c84b', '#d9568f', '#8a2a4a'];

/**
 * LAY OUT ONE LOT'S YARD (see the top). `ground` is only used to sit the stones and plants on (drawing does the rest).
 */
export function layoutYard(order: YardOrder, rng: Rng): LotDetail {
  const f = order.frame, W = f.width, D = f.depth, ds = order.ds;
  const kind = f.kind;
  // (the lawn's edge in from the lot's sides and back: further in where a hedge stands, which is 0.7 m thick)
  const m = order.fence === 'hedge' ? 1.0 : 0.5;
  const front = D / 2 - FRONT_EDGE;
  // ---- the driveway (none at the park) ----
  const hasDrive = kind !== 'park';
  const driveW = kind === 'church' ? 9 : DRIVE_W; // (the church's is a small car park)
  const xb = W / 2 - DRIVE_EDGE, xa = xb - driveW;
  // ---- the house: how big, how far back ----
  const spec = houseSize(kind, rng);
  const rightLimit = spec.carport ? xa : xa - DRIVE_GAP;
  const leftLimit = -W / 2 + SIDE_MIN;
  const bw = Math.min(spec.w, rightLimit - leftLimit);
  const hx1 = spec.carport ? xa : hasDrive ? leftLimit + (rightLimit - leftLimit + bw) / 2 : bw / 2;
  const hx0 = hx1 - bw;
  const porchFront = D / 2 - spec.setback;            // (the front of the porch, or of the body when it has none)
  const zf = porchFront - spec.porch;                 // (the body's front wall)
  const zb = zf - spec.d;                             // (its back wall)
  const zCut = (zf + zb) / 2;                         // (where the front lawn ends and the back lawn begins)
  // the porch: the house's full width, or (the church's steps) narrower, round the door
  const doorX = kind === 'church' || kind === 'park' ? (hx0 + hx1) / 2 : hx0 + bw * (spec.carport ? 0.35 : 0.5);
  const px0 = spec.porchW ? doorX - spec.porchW / 2 : hx0, px1 = spec.porchW ? doorX + spec.porchW / 2 : hx1;
  const lanai: Box | null = spec.lanai ? { x0: hx0, x1: hx0 + bw * 0.6, z0: zb - spec.lanai, z1: zb } : null;
  const carport: Box | null = spec.carport ? { x0: xa, x1: xb, z0: zb, z1: zf } : null;
  // the driveway runs from the road's edge to the carport, or to a parking pad beside the house
  const zEnd = carport ? zf : kind === 'church' ? D / 2 - 14 : Math.min(zf - spec.d * 0.35, front - 6);
  const drive: Box | null = hasDrive ? { x0: xa, x1: xb, z0: zEnd, z1: D / 2 + VERGE } : null;

  // ---- the front lawn's inner edge along the house front: the beds' curves and the door's steps (right to left) ----
  const base = zf + spec.porch + PAD_HOUSE; // (just in front of the porch, or of the body if it has none)
  const wallLine = zf + PAD_HOUSE;           // (just in front of the body's front wall)
  const bulge = Math.min(1.6, (front - base) * 0.22);
  const hr = hx1 + PAD_HOUSE, hl = hx0 - PAD_HOUSE;
  const land = kind === 'church' ? 1.6 : 0.9; // (half the steps' landing width)
  const soilLocal: Pts[] = [];
  const frontEdge: Pts = [];
  if (kind !== 'park') {
    const xr = carport ? xa - PAD_DRIVE : hr;
    if (px1 < hx1) {
      // (a porch narrower than the house, as the church's steps: a bed along the wall each side of it first)
      frontEdge.push([xr, wallLine]);
      bedCurve(frontEdge, soilLocal, xr, px1 + PAD_HOUSE, wallLine, zf, bulge, rng);
      frontEdge.push([px1 + PAD_HOUSE, base]);
    } else frontEdge.push([xr, base]);
    bedCurve(frontEdge, soilLocal, frontEdge[frontEdge.length - 1][0], doorX + land, base, zf + spec.porch, bulge, rng);
    frontEdge.push([doorX + land, base + spec.steps], [doorX - land, base + spec.steps], [doorX - land, base]);
    bedCurve(frontEdge, soilLocal, doorX - land, px0 > hx0 ? px0 - PAD_HOUSE : hl, base, zf + spec.porch, bulge, rng);
    if (px0 > hx0) {
      frontEdge.push([px0 - PAD_HOUSE, wallLine]);
      bedCurve(frontEdge, soilLocal, px0 - PAD_HOUSE, hl, wallLine, zf, bulge, rng);
    }
  }

  // ---- the two lawns' outlines (lot metres, driveway-on-+x) ----
  let frontRing: Pts, backRing: Pts;
  const L = -W / 2 + m, R = W / 2 - m, B = -D / 2 + m;
  if (kind === 'park') {
    // (no house, no driveway: one lawn, the pavilion a hole in it)
    frontRing = [[L, B], [R, B], [R, front], [L, front]];
    backRing = [];
  } else if (carport) {
    // FAMILY HOME: the driveway runs into the carport, so the front lawn's right edge follows the drive to the house
    frontRing = [[L, zCut], [L, front], [xa - PAD_DRIVE, front], ...frontEdge, [hl, zCut]];
    const lx1 = lanai!.x1 + PAD_HOUSE, lz = lanai!.z0 - PAD_HOUSE;
    backRing = [[L, zCut], [hl, zCut], [hl, lz], [lx1, lz], [lx1, zb - PAD_HOUSE], [R, zb - PAD_HOUSE], [R, B], [L, B]];
  } else {
    // THE REST: the drive ends at a parking pad beside the house; the lawn goes round both
    const back = zb - PAD_HOUSE, dz = zEnd - PAD_DRIVE, dx = xa - PAD_DRIVE;
    const sideFront: Pts = dz > zCut ? [[dx, front], [dx, dz], [R, dz], [R, zCut], [hr, zCut]] : [[dx, front], [dx, zCut], [hr, zCut]];
    const sideBack: Pts = dz > zCut ? [[hr, zCut], [R, zCut]] : [[hr, zCut], [dx, zCut], [dx, dz], [R, dz]];
    frontRing = [[L, zCut], [L, front], ...sideFront, ...frontEdge, [hl, zCut]];
    backRing = [[L, zCut], [hl, zCut], [hl, back], [hr, back], ...sideBack, [R, B], [L, B]];
  }
  dedupe(frontRing); dedupe(backRing);

  // ---- holes: stepping stones, kidney beds, trees' mulch rings ----
  const frontHoles: Pts[] = [], backHoles: Pts[] = [];
  const mulchLocal: Pts[] = [], bedLocal: Pts[] = [];
  const trees: { x: number; z: number; ring: number }[] = [];
  const clearLocal = order.keepClear.map(([x, z]) => worldToLot(f, ds, x, z));
  const stonesLocal: Pts[] = [];
  // stepping stones (the church's: big square pavers), from the steps to the road, wandering a little
  const pavers = kind === 'church';
  const size = pavers ? 1.1 : 0.55, gap = pavers ? 1.35 : 0.9;
  const pathFrom = kind === 'park' ? spec.bodyAt!.z1 + PAD_HOUSE + 0.8 : base + spec.steps + (pavers ? 1.0 : 0.75);
  // (the park's picnic pavilion: a hole near the back of its one lawn, its slab; the stones lead to it)
  if (kind === 'park') { const p = spec.bodyAt!; frontHoles.push(boxRing({ x0: p.x0 - PAD_HOUSE, x1: p.x1 + PAD_HOUSE, z0: p.z0 - PAD_HOUSE, z1: p.z1 + PAD_HOUSE })); }
  for (let z = pathFrom; z < front - (pavers ? 1.0 : 0.75); z += gap) {
    const st = square(doorX + (pavers ? 0 : rng.range(-0.12, 0.12)), z, size, pavers ? 0 : rng.range(-0.25, 0.25));
    frontHoles.push(st); stonesLocal.push(st);
  }
  /** Does this ring sit in `ring` with `pad` metres to spare from its edge and from every hole (and clear spots)? */
  const fits = (r: Pts, ring: Pts, holes: Pts[], pad: number, cx: number, cz: number, clear: number): boolean => {
    if (!r.every(([x, z]) => inside(ring, x, z) && edgeDistance(ring, x, z) >= pad)) return false;
    for (const h of holes) {
      if (r.some(([x, z]) => inside(h, x, z) || edgeDistance(h, x, z) < pad)) return false;
      if (h.some(([x, z]) => inside(r, x, z))) return false;
    }
    return clearLocal.every(([x, z]) => Math.hypot(x - cx, z - cz) >= clear);
  };
  /** Try up to 40 spots for a shape in a lawn; keep the first that fits. */
  const place = (ring: Pts, holes: Pts[], make: (x: number, z: number) => Pts, pad: number, clear: number, region: Box): Pts | null => {
    for (let t = 0; t < 40; t++) {
      const x = rng.range(region.x0, region.x1), z = rng.range(region.z0, region.z1);
      const r = make(x, z);
      if (fits(r, ring, holes, pad, x, z, clear)) { holes.push(r); return r; }
    }
    return null;
  };
  const backArea: Box = { x0: L, x1: R, z0: B, z1: zb };
  const frontArea: Box = { x0: L, x1: R, z0: kind === 'park' ? B : base, z1: front };
  const counts = kind === 'park' ? { frontTrees: 4, backTrees: 0, beds: 2 } :
    kind === 'church' ? { frontTrees: 3, backTrees: 2, beds: 2 } :
    { frontTrees: rng.chance(0.6) ? 1 : 0, backTrees: rng.int(1, 2), beds: rng.chance(0.75) ? 1 : 0 };
  const tree = (ring: Pts, holes: Pts[], region: Box) => {
    const rr = rng.range(0.8, 1.1);
    const r = place(ring, holes, (x, z) => circle(x, z, rr, 12), 0.9, rr + 2.5, region);
    if (r) { mulchLocal.push(r); const c = centroid(r); trees.push({ x: c[0], z: c[1], ring: rr }); }
  };
  for (let i = 0; i < counts.frontTrees; i++) tree(frontRing, frontHoles, frontArea);
  for (let i = 0; i < counts.backTrees; i++) tree(backRing.length ? backRing : frontRing, backRing.length ? backHoles : frontHoles, backRing.length ? backArea : frontArea);
  for (let i = 0; i < counts.beds; i++) {
    const a = rng.range(1.2, 2.2), b = rng.range(0.8, 1.3), turn = rng.range(0, Math.PI), pinch = rng.range(0.15, 0.35);
    const make = (x: number, z: number) => kidney(x, z, a, b, turn, pinch, 16);
    const r = backRing.length ? place(backRing, backHoles, make, 0.8, a + 2, backArea) : place(frontRing, frontHoles, make, 0.8, a + 2, frontArea);
    if (r) bedLocal.push(r);
  }

  // ---- to world metres (mirrored for a driveway on the -x side) ----
  const W2 = (p: readonly [number, number]): [number, number] => lotToWorld(f, p[0] * ds, p[1]);
  const toWorld = (r: Pts): Pts => r.map(W2);
  const lawns: LawnOutline[] = [];
  const problems: string[] = [];
  for (const [ring, holes, name] of [[frontRing, frontHoles, 'front'], [backRing, backHoles, 'back']] as const) {
    if (!ring.length) continue;
    const outer = wound(toWorld(ring), true);
    const hs = holes.map((h) => wound(toWorld(h), false));
    lawns.push({ outer, holes: hs });
    for (const p of lawnProblems(outer, hs)) problems.push(`${name} lawn: ${p}`);
  }
  const lawnArea = lawns.reduce((s, l) => s + area(l.outer) - l.holes.reduce((t, h) => t + area(h), 0), 0);

  // ---- what to keep off ----
  const obstacles: { x: number; z: number; r: number }[] = [];
  /** (the circles walked through since v0.11: the porch's, the lanai's, and the hollow home's body's) */
  const walkedOn = new Set<{ x: number; z: number; r: number }>();
  const wallCircles = (b: Box, walked = false) => {
    const from = obstacles.length;
    // (circles of 0.5 m, their middles 0.25 m in from the wall, at most 0.8 m apart: a wall a mower can't slip through)
    const x0 = b.x0 + 0.25, x1 = b.x1 - 0.25, z0 = b.z0 + 0.25, z1 = b.z1 - 0.25;
    const edge = (ax: number, az: number, bx: number, bz: number) => {
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.8));
      for (let i = 0; i < n; i++) { const [x, z] = W2([ax + (bx - ax) * i / n, az + (bz - az) * i / n]); obstacles.push({ x, z, r: 0.5 }); }
    };
    edge(x0, z0, x1, z0); edge(x1, z0, x1, z1); edge(x1, z1, x0, z1); edge(x0, z1, x0, z0);
    if (walked) for (let i = from; i < obstacles.length; i++) walkedOn.add(obstacles[i]);
  };
  const hollow = kind === 'home';
  const body: Box = spec.bodyAt ?? { x0: hx0, x1: hx1, z0: zb, z1: zf };
  if (kind !== 'park') wallCircles(body, hollow);
  const porch: Box | null = spec.porch > 0 && kind !== 'park' ? { x0: px0, x1: px1, z0: zf, z1: zf + spec.porch } : null;
  if (porch) wallCircles(porch, true);
  if (lanai) wallCircles(lanai, true);
  if (carport) for (const z of [carport.z0 + 0.3, (carport.z0 + carport.z1) / 2, carport.z1 - 0.3]) {
    const [x, y] = W2([carport.x1 - 0.2, z]); obstacles.push({ x, z: y, r: 0.2 });
  }
  if (kind === 'park') for (const [x, z] of [[body.x0 + 0.2, body.z0 + 0.2], [body.x1 - 0.2, body.z0 + 0.2], [body.x0 + 0.2, body.z1 - 0.2], [body.x1 - 0.2, body.z1 - 0.2]]) {
    const [wx, wz] = W2([x, z]); obstacles.push({ x: wx, z: wz, r: 0.2 });
  }
  const treeSpots: TreeSpot[] = trees.map((t) => { const [x, z] = W2([t.x, t.z]); return { x, z, ring: t.ring, trunk: 0.3 }; });
  for (const t of treeSpots) obstacles.push({ x: t.x, z: t.z, r: t.trunk });
  // fences: the back, and the sides asked for (the lot's own -x, +x: swapped when mirrored), stopping short of the front
  const fences: Fence[] = [];
  if (order.fence !== 'none') {
    const kindF = order.fence, inset = kindF === 'hedge' ? 0.45 : 0.1, stop = D / 2 - 3;
    const leftOn = ds > 0 ? order.fenceLeft : order.fenceRight, rightOn = ds > 0 ? order.fenceRight : order.fenceLeft;
    const lines: Array<[[number, number], [number, number]]> = [[[-W / 2 + inset, -D / 2 + inset], [W / 2 - inset, -D / 2 + inset]]];
    if (leftOn) lines.push([[-W / 2 + inset, -D / 2 + inset], [-W / 2 + inset, stop]]);
    if (rightOn) lines.push([[W / 2 - inset, -D / 2 + inset], [W / 2 - inset, stop]]);
    for (const [a, b] of lines) {
      fences.push({ a: W2(a), b: W2(b), kind: kindF, color: order.fenceColor });
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (kindF === 'hedge' ? 0.6 : 0.5));
      for (let i = 0; i <= n; i++) { const [x, z] = W2([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]); obstacles.push({ x, z, r: kindF === 'hedge' ? 0.45 : 0.25 }); }
    }
  }
  // the mailbox, on the verge beside the driveway's mouth
  let mailbox: LotDetail['mailbox'] = null;
  if (hasDrive && kind !== 'church') {
    const [x, z] = W2([xa - 0.7, D / 2 + 0.75]);
    mailbox = { x, z, yaw: f.yaw, color: order.mailboxColor };
    obstacles.push({ x, z, r: 0.15 });
  }
  // plants in the beds along the house (not in the kidney beds' middles only: all soil)
  const plants: Plant[] = [];
  for (const bed of [...soilLocal, ...bedLocal]) {
    const a = area(bed), n = Math.min(14, Math.max(1, Math.round(a * 0.9)));
    let xmin = Infinity, xmax = -Infinity, zmin = Infinity, zmax = -Infinity;
    for (const [x, z] of bed) { xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
    for (let k = 0, tries = 0; k < n && tries < n * 8; tries++) {
      const x = rng.range(xmin, xmax), z = rng.range(zmin, zmax);
      if (!inside(bed, x, z) || edgeDistance(bed, x, z) < 0.25) continue;
      const flower = rng.chance(0.35), [wx, wz] = W2([x, z]);
      plants.push({ x: wx, z: wz, size: rng.range(0.35, 0.7), color: flower ? rng.pick(FLOWERS) : rng.pick(GREENS), tall: !flower && rng.chance(0.3), flower });
      k++;
    }
  }
  // where nothing may grow: the house's parts, the door's steps and the driveway, each KEEP_CLEAR bigger all round
  const KEEP_CLEAR = 0.4;
  const clearBoxes: Box[] = [];
  if (kind !== 'park') {
    clearBoxes.push(body);
    if (porch) clearBoxes.push(porch);
    if (lanai) clearBoxes.push(lanai);
    if (carport) clearBoxes.push(carport);
    const stepsFrom = zf + spec.porch;
    clearBoxes.push({ x0: doorX - land, x1: doorX + land, z0: stepsFrom, z1: stepsFrom + PAD_HOUSE + spec.steps });
  } else clearBoxes.push(body);
  if (drive) clearBoxes.push(drive);
  // what nobody walks through as whole shapes: the body (not the hollow home's), the carport's storage closet
  // (houses.ts: across its back, 1.8 m deep), the park's pavilion
  const closet: Box | null = carport ? { x0: carport.x0, x1: carport.x1 - 0.4, z0: carport.z0, z1: carport.z0 + 1.8 } : null;
  const solids: Pts[] = (kind !== 'park' ? [hollow ? null : body, closet] : [body])
    .filter((b): b is Box => !!b)
    .map((b) => toWorld([[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]]));
  // THE RAILS (v0.11): where houses.ts draws railings and the steps' sides (lot metres first, then the world)
  const railsLocal: Array<[P2, P2]> = [];
  const STEP_HALF = 0.85, RAIL_GAP = 0.9;
  if (porch && kind !== 'church') {
    // (houses.ts porch(): the front railing at p.z1 - 0.07 broken RAIL_GAP either side of the door, the sides at
    //  p.x0 + 0.07 and p.x1 - 0.07; the steps STEP_HALF either side of the door, spec.steps out from the porch's front)
    const zr = porch.z1 - 0.07;
    if (doorX - RAIL_GAP > porch.x0 + 0.3) railsLocal.push([[porch.x0 + 0.1, zr], [doorX - RAIL_GAP, zr]]);
    if (doorX + RAIL_GAP < porch.x1 - 0.3) railsLocal.push([[doorX + RAIL_GAP, zr], [porch.x1 - 0.1, zr]]);
    railsLocal.push([[porch.x0 + 0.07, porch.z0], [porch.x0 + 0.07, zr]], [[porch.x1 - 0.07, porch.z0], [porch.x1 - 0.07, zr]]);
    for (const sx of [-1, 1]) railsLocal.push([[doorX + sx * STEP_HALF, porch.z1], [doorX + sx * STEP_HALF, porch.z1 + spec.steps]]);
  } else if (porch && kind === 'church') {
    // (the church's "porch" is its broad front steps, the porch's width: their two sides)
    for (const x of [porch.x0, porch.x1]) railsLocal.push([[x, porch.z0], [x, porch.z1 + 0.15]]);
  } else if (kind === 'family') {
    // (a family home's door steps, off its slab: houses.ts steps doorX +- 0.9, spec.steps out)
    for (const sx of [-1, 1]) railsLocal.push([[doorX + sx * 0.9, body.z1], [doorX + sx * 0.9, body.z1 + spec.steps]]);
  }
  const rails = railsLocal.map(([a, b]) => ({ a: W2(a) as P2, b: W2(b) as P2 }));
  // what stops someone walking, as circles: all but those walked on now, and the lanai's posts (houses.ts postsRound,
  // its back edge every 2.6 m or less, 0.14 m posts)
  const walkObstacles = obstacles.filter((o) => !walkedOn.has(o));
  if (lanai) {
    const n = Math.max(1, Math.ceil((lanai.x1 - lanai.x0 - 0.14) / 2.6));
    for (let i = 0; i <= n; i++) {
      const [x, z] = W2([lanai.x0 + 0.07 + ((lanai.x1 - lanai.x0 - 0.14) * i) / n, lanai.z0 + 0.07]);
      walkObstacles.push({ x, z, r: 0.1 });
    }
  }
  const keepClear: Pts[] = clearBoxes.map((b) => {
    const x0 = b.x0 - KEEP_CLEAR, x1 = b.x1 + KEEP_CLEAR, z0 = b.z0 - KEEP_CLEAR, z1 = b.z1 + KEEP_CLEAR;
    return toWorld([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
  });
  // where you arrive: the driveway's mouth at the road (the park: the middle of its front)
  const [ex, ez] = W2([hasDrive ? (xa + xb) / 2 : 0, D / 2 + VERGE]);

  const house: HouseSpec = {
    style: spec.style, body, porch, lanai, carport, doorX, steps: spec.steps, floor: spec.floor, wallH: spec.wallH,
    wall: order.wall, roof: order.roof, trim: order.trim, door: order.door, mirror: ds,
  };
  return {
    id: order.owner.id, kind, owner: order.owner.name,
    center: { x: f.cx, z: f.cz }, frontYaw: f.yaw, entry: { x: ex, z: ez },
    lawns, lawnArea, obstacles, trees: treeSpots,
    frame: f, ds, house, drive,
    soil: [...soilLocal, ...bedLocal].map(toWorld), mulch: mulchLocal.map(toWorld), stones: stonesLocal.map(toWorld),
    plants, fences, mailbox, problems, keepClear, solids, walkObstacles, rails, hollow,
  };
}

/** Each kind's house: sizes rolled from the seed (metres). */
interface Size {
  style: HouseSpec['style']; w: number; d: number; setback: number; porch: number; porchW: number; steps: number;
  lanai: number; carport: boolean; floor: number; wallH: number; bodyAt?: Box;
}
function houseSize(kind: LotKind, rng: Rng): Size {
  switch (kind) {
    // the couple's home: a plantation cottage with a full front lanai, on posts (until GDM's world/home replaces it)
    case 'home': return { style: 'home', w: 10, d: 9, setback: 10, porch: 2.4, porchW: 0, steps: 1.0, lanai: 0, carport: false, floor: 0.8, wallH: 2.8 };
    case 'cottage': return { style: 'cottage', w: rng.range(7.5, 9), d: rng.range(8, 9), setback: rng.range(7.5, 8.5), porch: 2.2, porchW: 0, steps: 0.9, lanai: 0, carport: false, floor: 0.9, wallH: 2.7 };
    case 'beach': return { style: 'beach', w: rng.range(10, 12), d: rng.range(8.5, 9.5), setback: rng.range(7.5, 8.5), porch: 2.6, porchW: 0, steps: 2.2, lanai: 0, carport: false, floor: 1.6, wallH: 2.8 };
    case 'family': return { style: 'family', w: rng.range(11, 13), d: rng.range(9.5, 11), setback: rng.range(8, 9), porch: 0, porchW: 0, steps: 0.6, lanai: 3, carport: true, floor: 0.25, wallH: 2.7 };
    case 'church': return { style: 'church', w: 10, d: 18, setback: 14, porch: 2.0, porchW: 5, steps: 1.2, lanai: 0, carport: false, floor: 0.45, wallH: 4.5 };
    // the beach park's picnic pavilion: a slab with a roof on posts, near the back of the lawn
    default: return { style: 'pavilion', w: 8, d: 6, setback: 0, porch: 0, porchW: 0, steps: 0, lanai: 0, carport: false, floor: 0.15, wallH: 2.6, bodyAt: { x0: -4, x1: 4, z0: -9, z1: -3 } };
  }
}

/**
 * A CURVED BED along the house front, from x `x0` to `x1` (either way round), bulging out from `base` by up to `bulge`:
 * its edge is added to `edge` (the lawn's outline), and its soil (back to the house's wall line `wallZ`) to `soil`.
 * The curve is a sine hump with a gentle wave on it (rolled per bed), so no two beds are quite the same.
 */
function bedCurve(edge: Pts, soil: Pts[], x0: number, x1: number, base: number, wallZ: number, bulge: number, rng: Rng): void {
  const span = Math.abs(x1 - x0);
  if (span < 1.4 || bulge < 0.3) { edge.push([x1, base]); return; }
  const n = Math.max(4, Math.round(span / 0.7)), b = bulge * rng.range(0.7, 1), wave = rng.range(0, Math.PI * 2);
  const curve: Pts = [];
  for (let i = 1; i < n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t;
    // (a full hump, quick to rise from each end so the bed runs the length of the wall, with a gentle wave on top)
    const z = base + b * Math.pow(Math.sin(Math.PI * t), 0.3) * (0.75 + 0.25 * Math.cos(3 * Math.PI * t + wave));
    curve.push([x, z]);
  }
  edge.push(...curve, [x1, base]);
  soil.push([[x0, wallZ], ...curve, [x1, wallZ]]);
}

/** A box as a ring. */
function boxRing(b: Box): Pts { return [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]]; }

/** A ring's middle (its points' average: near enough for a circle). */
function centroid(r: Pts): [number, number] {
  let x = 0, z = 0;
  for (const p of r) { x += p[0]; z += p[1]; }
  return [x / r.length, z / r.length];
}

/** Drop points that repeat the one before (a zero-length edge). */
function dedupe(r: Pts): void {
  for (let i = r.length - 1; i >= 0 && r.length > 0; i--) {
    const p = r[i], q = r[(i + 1) % r.length];
    if (r.length > 1 && Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6) r.splice(i, 1);
  }
}

/** A world spot in a lot's own metres (driveway-on-+x layout). */
export function worldToLot(f: LotFrame, ds: 1 | -1, x: number, z: number): [number, number] {
  const dx = x - f.cx, dz = z - f.cz, c = Math.cos(f.yaw), s = Math.sin(f.yaw);
  return [(dx * c - dz * s) * ds, dx * s + dz * c];
}
