// ============================================================================
// mind/mowPlan.ts: THE MOWING PLANNER. Given a lawn (its outline, with holes for beds, paths and the rings round
// trees) and the mower's cut width, it works out the way to mow it the way a proud lawn-care family would:
//
//   1. LAPS ROUND THE OUTER EDGE FIRST (Joshua's plan, stream F: "a perimeter lap first"): two to four laps, enough
//      room at each end of the stripes to turn the mower round on grass that is already cut (the "headland").
//   2. A LAP ROUND EACH HOLE (beds, tree rings), so the stripes can stop neatly at them.
//   3. STRIPES ALONG THE LAWN'S LONG SIDE ("stripes along the long side ... turning at the ends"), each pass beside the
//      last with a little overlap (E's stripeScore likes "each pass overlapping the last a little"), back and forth.
//      Stripes cut by a hole carry on past it; the pieces are mown cell by cell (nearest first, a jump across a hole
//      costing more), so they mow one side of a bed in neat runs before going round to the other.
//   4. DIAGONALS FOR VARIETY ON ALTERNATE WEEKS ("diagonals for variety"): odd weeks the stripes turn 45 degrees, as
//      real crews alternate their pattern so the grass does not lean one way.
//
// It is PURE: plain numbers in, plain numbers out, no three.js, no game. The couple's companion (companion.ts) follows
// it now; later the same planner drives staff and robot mowers (DEVELOPMENT_PLAN.md F).
//
// THE SHAPES: a ring is points round a shape (src/game/contracts.ts `Ring`, world x and z). The outer ring is made
// to go anticlockwise and each hole clockwise (in x, z), so "to the left of each edge" is always INTO the lawn; that
// one rule lets the same offset push the outer edge in and the holes out.
// ============================================================================
import type { LawnOutline, MowArea, MowPlan, Ring, XZ } from '../game/contracts';

/** What the planner was asked for, besides the lawn. */
export interface PlanOptions {
  /** The mower's cut width, metres (contracts `MowerKindSpec.cutWidth`, with its blade upgrades). */
  readonly cutWidth: number;
  /** The week number (the game clock's day / 7): odd weeks mow on the diagonal. */
  readonly week?: number;
  /** Where the mower is now: the first lap starts at the edge nearest it. */
  readonly start?: XZ;
  /** Share of the cut width each pass overlaps the last (0.08: a little, as real mowing). */
  readonly overlap?: number;
  /** Points on the path at most this far apart, metres (the contract: "a point every half metre or so"). */
  readonly step?: number;
  /**
   * The headland the laps must leave at the stripes' ends (metres from the lawn's edge to where a stripe ends). The
   * rig (rig.ts, 2026-11-28) wants about 1.45 m: at a stripe's start the person stands REACH behind the mower, so the
   * stripe must end far enough in for them to stand there clear of the fence. Left out: the old 1.2 m rule.
   */
  readonly headland?: number;
  /** Each stripe moved up to this far sideways at random (metres): a less practised hand (the mowing skill). */
  readonly jitter?: number;
  /** The jitter's dice (the same seed, the same stripes). */
  readonly seed?: number;
}

/** The plan, with what the companion and the tests want to know besides the contract's three numbers. */
export interface LawnPlan extends MowPlan {
  readonly lotId: string;
  /** The cut width it was made for. */
  readonly cutWidth: number;
  /** The index in `path` where the stripes begin (before it: the laps round the edge and the holes). */
  readonly stripesFrom: number;
  /** How many laps round the outer edge. */
  readonly laps: number;
  /** How long the whole path is, metres. */
  readonly metres: number;
  /** Diagonal this week. */
  readonly diagonal: boolean;
  /**
   * The same path as its pieces, in order, without the joins between them: each lap (closed: its first point again at
   * its end), each lap round a hole, each stripe (its two ends). The rig planner (mowJob.ts) drives these and works
   * out its own way from each to the next (hybridAStar.ts), round what is in the way.
   */
  readonly pieces: readonly (readonly XZ[])[];
}

// ---- GAME TUNING (first numbers: to watch on Joshua's phone) ----
/** The first lap's middle is this share of the cut width in from the edge (a little under half: it hugs the edge). */
const EDGE_IN = 0.45;
/** The headland should be at least this wide (metres) so a pushed mower (its handle 1.1 m ahead) can turn on it. */
const HEADLAND = 1.2;
/** Stripe pieces shorter than this (metres) are left to the laps round them. */
const SHORTEST_STRIPE = 0.25;
/** In the ordering of stripe pieces, a jump that has to go round a hole or the lawn's edge counts this many metres extra. */
const DETOUR_COST = 12;

/** A path planned for a lawn (the contract's MowPlan, with more: `LawnPlan`). */
export function planMowing(area: MowArea, o: PlanOptions): LawnPlan {
  const w = Math.max(0.1, o.cutWidth);
  const overlap = o.overlap ?? 0.08;
  const spacing = w * (1 - overlap);
  const step = o.step ?? 0.5;
  const outer = orient(area.outline.outer, true);
  const holes = area.outline.holes.map((h) => orient(h, false)).filter((h) => h.length >= 3);
  const diagonal = ((o.week ?? 0) % 2 + 2) % 2 === 1;

  // ---- the stripe way: along the long side of the smallest box round the lawn (turned 45 degrees on odd weeks) ----
  let angle = longSideAngle(outer);
  if (diagonal) angle += Math.PI / 4;
  const dir = { x: Math.cos(angle), z: Math.sin(angle) };

  // ---- 1. the laps round the outer edge: as many as the headland needs, fewer if the lawn is too small for them ----
  const wantLaps = o.headland !== undefined
    ? Math.min(5, Math.max(2, Math.ceil((o.headland - w * EDGE_IN) / spacing) + 1))
    : Math.min(4, Math.max(2, Math.ceil(HEADLAND / spacing)));
  const pieces: Pt[][] = [];
  const laps: Pt[][] = [];
  for (let k = 0; k < wantLaps; k++) {
    const lap = offsetRing(outer, w * EDGE_IN + k * spacing);
    if (!lap) break;
    laps.push(lap);
  }
  // (a lawn too small for even one lap: one lap on its middle line is all it gets)
  if (!laps.length) laps.push(outer.map((p) => ({ ...p })));
  // ---- 2. a lap round each hole (two for a narrow mower, so it can turn by the beds too) ----
  const holeLapsEach = spacing < 0.6 ? 2 : 1;
  const holeLaps: Pt[][][] = holes.map((h) => {
    const rings: Pt[][] = [];
    for (let k = 0; k < holeLapsEach; k++) {
      const r = offsetRing(h, w * EDGE_IN + k * spacing);
      if (r) rings.push(r);
    }
    return rings;
  });
  // The stripes fill what is inside the last lap and outside the holes' last laps: those rings bound them.
  const innerOuter = laps[laps.length - 1];
  const innerHoles = holeLaps.map((rs, i) => rs[rs.length - 1] ?? holes[i].map((p) => ({ ...p })));
  const bounds: Pt[][] = [innerOuter, ...innerHoles];

  const path: Pt[] = [];
  let at: Pt = o.start ? { x: o.start.x, z: o.start.z } : { ...outer[0] };
  // laps, outermost first, each starting at its point nearest where the last one ended
  for (const lap of laps) {
    const r = startNearest(lap, at);
    appendLoop(path, r);
    pieces.push([...r, r[0]]);
    at = r[0];
  }
  // round each hole, nearest first (going to it round the others: `connect`)
  const holeOrder = holeLaps.map((rs, i) => i).filter((i) => holeLaps[i].length);
  while (holeOrder.length) {
    let best = 0, bestD = Infinity;
    for (let j = 0; j < holeOrder.length; j++) {
      const d = dist(nearestOnRing(holeLaps[holeOrder[j]][0], at), at);
      if (d < bestD) { bestD = d; best = j; }
    }
    const i = holeOrder.splice(best, 1)[0];
    // (the outer one of its laps first, then in toward the bed)
    for (const ring of [...holeLaps[i]].reverse()) {
      const r = startNearest(ring, at);
      appendAll(path, connect(at, r[0], bounds, i + 1));
      appendLoop(path, r);
      pieces.push([...r, r[0]]);
      at = r[0];
    }
  }
  const stripesFromRaw = path.length;

  // ---- 3. the stripes: lines along `dir`, one spacing apart across the lawn, cut into pieces by the bounds ----
  const across = { x: -dir.z, z: dir.x };
  let vMin = Infinity, vMax = -Infinity;
  for (const p of innerOuter) { const v = p.x * across.x + p.z * across.z; vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); }
  // (the lines evenly spaced, never wider apart than `spacing`, the last lap covering each side)
  const n = Math.max(0, Math.ceil((vMax - vMin) / spacing) - 1);
  const gap = (vMax - vMin) / (n + 1);
  const bits: { a: Pt; b: Pt; line: number }[] = [];
  let seed = (o.seed ?? 1) >>> 0 || 1;
  const rand = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const jitter = o.jitter ?? 0;
  for (let k = 1; k <= n; k++) {
    const v = Math.min(vMax - 0.05, Math.max(vMin + 0.05, vMin + k * gap + (jitter ? (rand() * 2 - 1) * jitter : 0)));
    for (const [u0, u1] of scanline(bounds, dir, across, v)) {
      if (u1 - u0 < SHORTEST_STRIPE) continue;
      bits.push({ a: fromUV(u0, v, dir, across), b: fromUV(u1, v, dir, across), line: k });
    }
  }
  // the pieces in order: from where the mower is, the nearest end of the nearest piece; a piece that needs a detour
  // round a hole (or out round the lawn's edge) counts DETOUR_COST more, so each side of a bed is mown in one run
  const left = bits.slice();
  let passes = 0;
  while (left.length) {
    let best = 0, bestD = Infinity, bestFlip = false;
    for (let j = 0; j < left.length; j++) {
      const pc = left[j];
      for (const flip of [false, true]) {
        const s = flip ? pc.b : pc.a;
        let d = dist(at, s);
        if (d > gap * 1.6 && blocked(at, s, bounds)) d += DETOUR_COST;
        if (d < bestD) { bestD = d; best = j; bestFlip = flip; }
      }
    }
    const pc = left.splice(best, 1)[0];
    const s = bestFlip ? pc.b : pc.a, e = bestFlip ? pc.a : pc.b;
    appendAll(path, connect(at, s, bounds, -1));
    path.push(s, e);
    pieces.push([s, e]);
    at = e;
    passes++;
  }

  // ---- the path, a point every `step` metres (the corners kept) ----
  const fine: Pt[] = [];
  let stripesFrom = 0;
  for (let i = 0; i < path.length; i++) {
    if (i === stripesFromRaw) stripesFrom = fine.length;
    const p = path[i];
    const last = fine[fine.length - 1];
    if (last) {
      const d = dist(last, p);
      if (d < 1e-6) continue;
      const cuts = Math.ceil(d / step);
      for (let c = 1; c < cuts; c++) fine.push({ x: last.x + (p.x - last.x) * (c / cuts), z: last.z + (p.z - last.z) * (c / cuts) });
    }
    fine.push({ x: p.x, z: p.z });
  }
  if (stripesFromRaw >= path.length) stripesFrom = fine.length;
  let metres = 0;
  for (let i = 1; i < fine.length; i++) metres += dist(fine[i - 1], fine[i]);
  return {
    lotId: area.lotId, path: fine, stripeYaw: Math.atan2(dir.x, dir.z), passes, cutWidth: w, stripesFrom,
    laps: laps.length, metres, diagonal, pieces,
  };
}

// ================================================================================================= the shapes' sums

/** A point we can change (the contract's XZ is read-only). */
interface Pt { x: number; z: number }

/** Twice the signed area of a ring in (x, z): positive when it goes anticlockwise (x to the right, z up). */
export function signedArea2(r: ArrayLike<Pt> | Ring): number {
  let a = 0;
  const n = r.length;
  for (let i = 0; i < n; i++) {
    const p = at2(r, i), q = at2(r, (i + 1) % n);
    a += p.x * q.z - q.x * p.z;
  }
  return a;
}

/** A lawn's own area, square metres (outer less holes). */
export function lawnArea(outline: LawnOutline): number {
  let a = Math.abs(signedArea2(outline.outer)) / 2;
  for (const h of outline.holes) a -= Math.abs(signedArea2(h)) / 2;
  return a;
}

function at2(r: ArrayLike<Pt> | Ring, i: number): Pt {
  const p = (r as ArrayLike<unknown>)[i] as Pt | readonly [number, number];
  return Array.isArray(p) ? { x: (p as readonly number[])[0], z: (p as readonly number[])[1] } : (p as Pt);
}

/** A ring as points, turned to go anticlockwise (`ccw`) or clockwise. */
function orient(r: Ring, ccw: boolean): Pt[] {
  const pts = r.map(([x, z]) => ({ x, z }));
  // (a ring given closed, its last point the first again: the repeat dropped)
  if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) < 1e-9) pts.pop();
  if ((signedArea2(pts) > 0) !== ccw) pts.reverse();
  return pts;
}

/**
 * A ring moved `d` metres to the LEFT of each edge (into the lawn: see the header), corners mitred; null if it would
 * turn inside out or shrink to nothing (the lawn too narrow for that lap).
 */
function offsetRing(r: Pt[], d: number): Pt[] | null {
  const n = r.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = r[(i + n - 1) % n], c = r[i], q = r[(i + 1) % n];
    const n1 = leftNormal(p, c), n2 = leftNormal(c, q);
    // (the mitre: where the two moved edges meet; very sharp corners capped, so a spike does not shoot off)
    const denom = Math.max(0.35, 1 + n1.x * n2.x + n1.z * n2.z);
    out.push({ x: c.x + (d * (n1.x + n2.x)) / denom, z: c.z + (d * (n1.z + n2.z)) / denom });
  }
  // (still the same way round, each edge still pointing the way it did, and not too small to walk)
  const a0 = signedArea2(r), a1 = signedArea2(out);
  if (Math.sign(a0) !== Math.sign(a1) || Math.abs(a1) < 0.5) return null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = r[j].x - r[i].x, ez = r[j].z - r[i].z, fx = out[j].x - out[i].x, fz = out[j].z - out[i].z;
    if (ex * fx + ez * fz < 0) return null;
  }
  return out;
}

function leftNormal(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
  return { x: -dz / l, z: dx / l };
}

/** The angle (radians from +x toward +z) of the long side of the smallest box that fits round the ring. */
export function longSideAngle(r: ArrayLike<Pt>): number {
  const hull = convexHull(Array.from(r));
  let bestArea = Infinity, bestAngle = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b.z - a.z, b.x - a.x);
    const ux = Math.cos(ang), uz = Math.sin(ang);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of hull) {
      const u = p.x * ux + p.z * uz, v = -p.x * uz + p.z * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < bestArea - 1e-9) { bestArea = area; bestAngle = u1 - u0 >= v1 - v0 ? ang : ang + Math.PI / 2; }
  }
  return bestAngle;
}

function convexHull(pts: Pt[]): Pt[] {
  const p = pts.slice().sort((a, b) => a.x - b.x || a.z - b.z);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt): number => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower: Pt[] = [], upper: Pt[] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Where the line v = `v` (across the stripes) is inside the bounds: pieces [u0, u1] along `dir` (even-odd rule). */
function scanline(bounds: Pt[][], dir: Pt, across: Pt, v: number): [number, number][] {
  const us: number[] = [];
  for (const ring of bounds) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      const va = a.x * across.x + a.z * across.z, vb = b.x * across.x + b.z * across.z;
      if ((va < v) === (vb < v)) continue;
      const t = (v - va) / (vb - va);
      const ua = a.x * dir.x + a.z * dir.z, ub = b.x * dir.x + b.z * dir.z;
      us.push(ua + (ub - ua) * t);
    }
  }
  us.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < us.length; i += 2) out.push([us[i], us[i + 1]]);
  return out;
}

function fromUV(u: number, v: number, dir: Pt, across: Pt): Pt {
  return { x: u * dir.x + v * across.x, z: u * dir.z + v * across.z };
}

/** A loop's points, turned to start at its point nearest `p`. */
function startNearest(r: Pt[], p: Pt): Pt[] {
  let best = 0, bd = Infinity;
  for (let i = 0; i < r.length; i++) { const d = dist(r[i], p); if (d < bd) { bd = d; best = i; } }
  return r.slice(best).concat(r.slice(0, best));
}

function nearestOnRing(r: Pt[], p: Pt): Pt {
  let best = r[0], bd = Infinity;
  for (const q of r) { const d = dist(q, p); if (d < bd) { bd = d; best = q; } }
  return best;
}

/** Round the loop and back to its start. */
function appendLoop(path: Pt[], r: Pt[]): void {
  for (const p of r) path.push(p);
  path.push(r[0]);
}

function appendAll(path: Pt[], pts: Pt[]): void { for (const p of pts) path.push(p); }

/** Does the straight way from a to b cross any of the bounds (a hole's lap, or out past the outer lap)? */
function blocked(a: Pt, b: Pt, bounds: Pt[][], skip = -2): boolean {
  for (let k = 0; k < bounds.length; k++) if (k !== skip && crossesRing(a, b, bounds[k])) return true;
  return false;
}

function crossesRing(a: Pt, b: Pt, r: Pt[]): boolean {
  const n = r.length;
  for (let i = 0; i < n; i++) if (segmentsCross(a, b, r[i], r[(i + 1) % n])) return true;
  return false;
}

function segmentsCross(p1: Pt, p2: Pt, p3: Pt, p4: Pt): boolean {
  const d = (p2.x - p1.x) * (p4.z - p3.z) - (p2.z - p1.z) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-12) return false;
  const t = ((p3.x - p1.x) * (p4.z - p3.z) - (p3.z - p1.z) * (p4.x - p3.x)) / d;
  const u = ((p3.x - p1.x) * (p2.z - p1.z) - (p3.z - p1.z) * (p2.x - p1.x)) / d;
  // (touching at the very ends does not count: a stripe ends ON its bound)
  return t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6;
}

/**
 * THE WAY FROM a TO b without mowing through a bed: straight if nothing is in the way, else along the first ring it
 * would cross (the hole's lap, or the outer lap), the shorter way round, to the point on it nearest b. `skip`: a
 * bound the way may cross (the hole being gone round). The points between a and b (not a itself; b included).
 */
function connect(a: Pt, b: Pt, bounds: Pt[][], skip: number): Pt[] {
  let hit = -1;
  for (let k = 0; k < bounds.length; k++) if (k !== skip && crossesRing(a, b, bounds[k])) { hit = k; break; }
  if (hit < 0) return [b];
  const r = bounds[hit];
  const ia = nearestIndex(r, a), ib = nearestIndex(r, b);
  const n = r.length;
  const fwd: Pt[] = [], back: Pt[] = [];
  for (let i = ia; ; i = (i + 1) % n) { fwd.push(r[i]); if (i === ib) break; }
  for (let i = ia; ; i = (i + n - 1) % n) { back.push(r[i]); if (i === ib) break; }
  const len = (pts: Pt[]): number => { let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; };
  const way = len(fwd) <= len(back) ? fwd : back;
  return [...way, b];
}

function nearestIndex(r: Pt[], p: Pt): number {
  let best = 0, bd = Infinity;
  for (let i = 0; i < r.length; i++) { const d = dist(r[i], p); if (d < bd) { bd = d; best = i; } }
  return best;
}

function dist(a: Pt, b: Pt): number { return Math.hypot(a.x - b.x, a.z - b.z); }

/** Is (x, z) inside a ring (even-odd)? For the tests and the companion. */
export function insideRing(x: number, z: number, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Is (x, z) on the lawn (inside the outer ring and in no hole)? */
export function onLawn(x: number, z: number, o: LawnOutline): boolean {
  if (!insideRing(x, z, o.outer)) return false;
  for (const h of o.holes) if (insideRing(x, z, h)) return false;
  return true;
}
