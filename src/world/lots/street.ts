// ============================================================================
// street.ts: WHERE THE FIRST NEIGHBOURHOOD STREET GOES, found from the ground's heights alone.
//
// THE STREET is a road some 220 m long, straight or gently curved, with lots down both sides:
//   the couple's side   their own home first (the end nearest the water), then 7 houses
//   the other side      the beach park first, then 5 houses, then the church and its big community lawn at the far end
// The beach houses take the lots nearest the water, cottages and family homes further in (as on the real coast).
//
// FINDING THE BEST PLACE (no map, no hand-placing: only `ground(x, z)`, so it works on any ground and gives the
// same street every time). The couple's home lot is fixed: the home spot (main.ts `home_lot`, where they start) is
// in its front lawn. Round it, every way the road could run is tried: 72 headings (every 5°) x straight or bent a
// little either way x the home on the road's left or right = 432 streets. Each is scored the way game.ts's
// `flattest()` scores a lawn (Joshua: "automatically find locations with minimal elevation changes"):
//   flat lots      each lot tilted less than 6 % (the plane that best fits 49 heights over it), and as few bumps
//                  (ditches, mounds: the ground's strays from that plane) as can be
//   dry            every lot and the whole road above 1.5 m (no beach, no water, no low wet ground)
//   a level road   no stretch steeper than 6 %, along or across
//   home nearest   the couple's lot nearer the water than any other lot (the brief: "the one nearest the water")
//   no overlaps    lots on the inside of a bend must not run into each other
// A rule broken costs a lot of score, so the winner breaks none if any street can; the rest is flatness. The water
// is found once, on a 5 m grid 1.2 km across round the home (`WaterMap`: the ground at or below 0.3 m), and how far each spot is
// from it is worked out for the whole grid at once (a "chamfer distance transform": two sweeps over the grid, each
// cell taking its neighbours' distance plus the step), so each street's lots just look theirs up.
//
// It costs about 150,000 ground readings, once, when the game opens (every street first judged roughly, 9 heights a
// lot; the best 24 again closely, 49 a lot): some tens of milliseconds.
// ============================================================================
import type { LotKind } from '../../game/contracts';
import { Rng } from './rng';
import type { P2 } from './rings';

/** How the road is laid out across (metres from its centre line). */
export const ROAD_HALF = 3;       // (6 m of asphalt: a two-way neighbourhood street)
export const VERGE = 1.5;         // (grass verge each side, where the mailboxes stand)
/** Each lot's front edge is this far from the road's centre line. */
export const FRONT_OFFSET = ROAD_HALF + VERGE;
/** Between neighbouring lots (their fence line). */
const LOT_GAP = 0.8;
/** The road runs on this far past its first and last lots. */
const START = 6, END = 8;
/** The far side's lots start this much further along (so the couple's lot, not the park, is the one nearest the water). */
const OTHER_DELAY = 12;
/** The rules (the brief): dry ground, and slopes under 6 %. */
export const MIN_HEIGHT = 1.5;
export const MAX_SLOPE = 0.06;
/** Where the couple stand at the start (the home spot), in their lot's own metres: front lawn, away from the driveway. */
export const HOME_SPOT_LOCAL = { x: -4.5, fromFront: 2.5 };

/** One lot's place, before its yard is laid out (yards.ts). */
export interface LotFrame {
  readonly kind: LotKind;
  readonly width: number;   // (along the road)
  readonly depth: number;   // (back from the road)
  /** Which side of the road (+1 its right, -1 its left, going along it), and how far along (its middle). */
  readonly side: 1 | -1;
  readonly s: number;
  /** Its middle, and the way its front faces (toward the road: a body's yaw, 0 facing +z). */
  readonly cx: number;
  readonly cz: number;
  readonly yaw: number;
}

export interface StreetPlan {
  /** The road's centre line, a point every 2 m from its start (the water end) to its end. */
  readonly centre: P2[];
  /** The way the road runs at each of those points (yaw). */
  readonly heading: number[];
  readonly length: number;
  readonly lots: LotFrame[];
  /** Rules this street still breaks (empty when it breaks none), and its flatness score (lower is flatter). */
  readonly problems: string[];
  readonly score: number;
}

/** A lot's own metres (x across its front, z toward the road) to world metres. */
export function lotToWorld(f: { cx: number; cz: number; yaw: number }, lx: number, lz: number): [number, number] {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
  return [f.cx + lx * c + lz * s, f.cz - lx * s + lz * c];
}

/** What goes where along each side, before the search (sizes rolled from the seed). */
interface Slot { kind: LotKind; width: number; depth: number; side: 'home' | 'other' }
function slots(rng: Rng): Slot[] {
  // 12 houses: 4 beach houses, 4 plantation cottages, 4 family homes (GAME_DESIGN.md 4's mix)
  const size = (kind: LotKind): Slot => {
    switch (kind) {
      case 'beach': return { kind, width: rng.range(21, 23), depth: 28, side: 'home' };
      case 'cottage': return { kind, width: rng.range(18, 20), depth: rng.range(26, 28), side: 'home' };
      default: return { kind, width: rng.range(23, 25), depth: rng.range(30, 32), side: 'home' };
    }
  };
  // the beach houses nearest the water: they take the first two places on each side, the rest come mixed
  const inland = rng.shuffle<LotKind>(['cottage', 'cottage', 'cottage', 'cottage', 'family', 'family', 'family', 'family']);
  const homeSide: Slot[] = [{ kind: 'home', width: 22, depth: 30, side: 'home' }, size('beach'), size('beach')];
  const otherSide: Slot[] = [{ kind: 'park', width: 30, depth: 24, side: 'other' }, { ...size('beach'), side: 'other' }, { ...size('beach'), side: 'other' }];
  for (let i = 0; i < 5; i++) homeSide.push(size(inland[i]));
  for (let i = 5; i < 8; i++) otherSide.push({ ...size(inland[i]), side: 'other' });
  otherSide.push({ kind: 'church', width: 44, depth: 40, side: 'other' });
  return [...homeSide, ...otherSide];
}

/**
 * HOW FAR FROM THE WATER, on a grid round the home: each cell's distance (metres) to the nearest cell whose ground
 * is at or below 0.3 m (the sea, the river, a pond). Cells off the grid read as the nearest edge cell.
 */
export class WaterMap {
  private readonly d: Float32Array;
  private readonly n: number;
  constructor(ground: (x: number, z: number) => number, readonly x0: number, readonly z0: number, readonly size: number, readonly step: number) {
    const n = (this.n = Math.round(size / step) + 1);
    const d = (this.d = new Float32Array(n * n));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) d[j * n + i] = ground(x0 + i * step, z0 + j * step) <= 0.3 ? 0 : 1e9;
    // (two sweeps: top-left to bottom-right, then back; each cell keeps the least of its own and a neighbour's + the step)
    const o = step, g = step * Math.SQRT2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + o);
      if (j > 0) {
        v = Math.min(v, d[k - n] + o);
        if (i > 0) v = Math.min(v, d[k - n - 1] + g);
        if (i < n - 1) v = Math.min(v, d[k - n + 1] + g);
      }
      d[k] = v;
    }
    for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) {
      const k = j * n + i;
      let v = d[k];
      if (i < n - 1) v = Math.min(v, d[k + 1] + o);
      if (j < n - 1) {
        v = Math.min(v, d[k + n] + o);
        if (i < n - 1) v = Math.min(v, d[k + n + 1] + g);
        if (i > 0) v = Math.min(v, d[k + n - 1] + g);
      }
      d[k] = v;
    }
  }
  /** Metres from (x, z) to the nearest water (to the grid's step). */
  at(x: number, z: number): number {
    const i = Math.min(this.n - 1, Math.max(0, Math.round((x - this.x0) / this.step)));
    const j = Math.min(this.n - 1, Math.max(0, Math.round((z - this.z0) / this.step)));
    return this.d[j * this.n + i];
  }
}

/** One street tried: its points and its lots. */
interface Tried { centre: P2[]; heading: number[]; lots: LotFrame[]; length: number; bend: number }

/** Lay one street out: from its start, heading `h0`, bending by `bend` radians a metre, the home on side `homeSide`. */
function layout(list: Slot[], h0: number, bend: number, homeSide: 1 | -1, home: { x: number; z: number }): Tried {
  // how far along each lot comes
  const along: number[] = [];
  let cursorHome = START, cursorOther = START + OTHER_DELAY;
  for (const sl of list) {
    if (sl.side === 'home') { along.push(cursorHome + sl.width / 2); cursorHome += sl.width + LOT_GAP; }
    else { along.push(cursorOther + sl.width / 2); cursorOther += sl.width + LOT_GAP; }
  }
  const length = Math.max(cursorHome, cursorOther) - LOT_GAP + END;
  // the centre line from (0, 0), a point every 2 m (each step taken at the heading half-way along it)
  const STEP = 2, count = Math.ceil(length / STEP) + 1;
  const cx: number[] = [0], cz: number[] = [0], hd: number[] = [h0];
  for (let i = 1; i < count; i++) {
    const hm = h0 + bend * (i - 0.5) * STEP;
    cx.push(cx[i - 1] + Math.sin(hm) * STEP);
    cz.push(cz[i - 1] + Math.cos(hm) * STEP);
    hd.push(h0 + bend * i * STEP);
  }
  const at = (s: number) => {
    const f = Math.min(count - 1.0001, Math.max(0, s / STEP)), i = Math.floor(f), u = f - i;
    return { x: cx[i] + (cx[i + 1] - cx[i]) * u, z: cz[i] + (cz[i + 1] - cz[i]) * u, h: h0 + bend * s };
  };
  // each lot: beside the road at its place, its front to the road
  const lots: LotFrame[] = list.map((sl, k) => {
    const side = (sl.side === 'home' ? homeSide : -homeSide) as 1 | -1;
    const p = at(along[k]);
    const nh = p.h + side * Math.PI / 2; // (straight out from the road, to this side)
    const off = FRONT_OFFSET + sl.depth / 2;
    return { kind: sl.kind, width: sl.width, depth: sl.depth, side, s: along[k], cx: p.x + Math.sin(nh) * off, cz: p.z + Math.cos(nh) * off, yaw: Math.atan2(-Math.sin(nh), -Math.cos(nh)) }; // (facing back the other way: nh + 180°, kept within ±180°)
  });
  // moved so that the home spot (in the home lot's front lawn) is right on the home lot spot
  const h = lots[0], spot = lotToWorld(h, HOME_SPOT_LOCAL.x, h.depth / 2 - HOME_SPOT_LOCAL.fromFront);
  const dx = home.x - spot[0], dz = home.z - spot[1];
  return {
    centre: cx.map((x, i) => [x + dx, cz[i] + dz] as P2),
    heading: hd,
    lots: lots.map((l) => ({ ...l, cx: l.cx + dx, cz: l.cz + dz })),
    length, bend,
  };
}

/** Do two lots (rectangles on the ground) overlap? (Separating axes: if any edge's direction keeps them apart, no.) */
function lotsOverlap(a: LotFrame, b: LotFrame): boolean {
  const corners = (f: LotFrame) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => lotToWorld(f, u * f.width / 2, v * f.depth / 2));
  const pa = corners(a), pb = corners(b);
  for (const f of [a, b]) for (const ax of [[Math.cos(f.yaw), -Math.sin(f.yaw)], [Math.sin(f.yaw), Math.cos(f.yaw)]]) {
    const proj = (ps: [number, number][]) => ps.map(([x, z]) => x * ax[0] + z * ax[1]);
    const ra = proj(pa), rb = proj(pb);
    if (Math.max(...ra) <= Math.min(...rb) + 1e-6 || Math.max(...rb) <= Math.min(...ra) + 1e-6) return false;
  }
  return true;
}

/**
 * HOW A PIECE OF GROUND LIES: the flat plane that best fits heights taken on a grid over it (least squares), giving
 * its TILT (the plane's slope: what makes a lot "on a hill") and its BUMPS (how far the ground strays above and below
 * that plane: a ditch, a mound). The two are kept apart because the 1 m lidar shows every little ditch and berm: a
 * lot can be dead level and still have a 0.5 m drainage ditch across it, which a house on posts and a lawn don't mind,
 * but a 6 % tilt they do.
 */
function lie(f: LotFrame, ground: (x: number, z: number) => number, N: number): { low: number; tilt: number; bumps: number } {
  const hs: number[] = [], xs: number[] = [], zs: number[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const lx = (i / N - 0.5) * f.width, lz = (j / N - 0.5) * f.depth;
    const [x, z] = lotToWorld(f, lx, lz);
    hs.push(ground(x, z)); xs.push(lx); zs.push(lz);
  }
  // (on an even grid round the middle the sums of x, z and x*z are 0, so the fit is three simple sums)
  let sh = 0, sxx = 0, szz = 0, sxh = 0, szh = 0;
  for (let k = 0; k < hs.length; k++) { sh += hs[k]; sxx += xs[k] * xs[k]; szz += zs[k] * zs[k]; sxh += xs[k] * hs[k]; szh += zs[k] * hs[k]; }
  const a = sh / hs.length, b = sxh / sxx, c = szh / szz;
  let lo = Infinity, hi = -Infinity, low = Infinity;
  for (let k = 0; k < hs.length; k++) {
    const r = hs[k] - (a + b * xs[k] + c * zs[k]);
    lo = Math.min(lo, r); hi = Math.max(hi, r); low = Math.min(low, hs[k]);
  }
  return { low, tilt: Math.hypot(b, c), bumps: hi - lo };
}

/** Score a street (lower is better) and say which rules it breaks. */
function judge(t: Tried, ground: (x: number, z: number) => number, water: WaterMap, N: number): { score: number; problems: string[] } {
  let score = 0;
  const problems: string[] = [];
  const BROKEN = 1000;
  // the lots: dry, not tilted, and as smooth as can be
  t.lots.forEach((f, k) => {
    const g = lie(f, ground, N);
    score += g.bumps + g.tilt * 20;
    if (g.low < MIN_HEIGHT) { score += BROKEN + (MIN_HEIGHT - g.low) * 100; problems.push(`lot ${k} (${f.kind}) dips to ${g.low.toFixed(2)} m`); }
    if (g.tilt > MAX_SLOPE) { score += BROKEN + (g.tilt - MAX_SLOPE) * 1000; problems.push(`lot ${k} (${f.kind}) tilts ${(g.tilt * 100).toFixed(1)} %`); }
  });
  // the road: every 4 m, its middle and both verges' outer edges; its slope along is taken over 8 m (two readings
  // apart, so a ditch it crosses counts as a bump, not a hill), across from verge to verge
  const mids: number[] = [];
  let roadLow = Infinity, roadSteep = 0;
  for (let i = 0; i < t.centre.length; i += 2) {
    const [x, z] = t.centre[i], h = t.heading[i];
    const nx = Math.cos(h) * FRONT_OFFSET, nz = -Math.sin(h) * FRONT_OFFSET;
    const mid = ground(x, z), l = ground(x - nx, z - nz), r = ground(x + nx, z + nz);
    roadLow = Math.min(roadLow, mid, l, r);
    roadSteep = Math.max(roadSteep, Math.abs(l - r) / (2 * FRONT_OFFSET));
    mids.push(mid);
  }
  let roadBumps = 0;
  for (let i = 2; i < mids.length - 2; i++) {
    roadSteep = Math.max(roadSteep, Math.abs(mids[i + 2] - mids[i - 2]) / 16);
    roadBumps += Math.abs(mids[i] - (mids[i - 2] + mids[i - 1] + mids[i + 1] + mids[i + 2]) / 4); // (how far each reading strays from those round it)
  }
  score += roadBumps * 0.5;
  if (roadLow < MIN_HEIGHT) { score += BROKEN + (MIN_HEIGHT - roadLow) * 100; problems.push(`the road dips to ${roadLow.toFixed(2)} m`); }
  if (roadSteep > MAX_SLOPE) { score += BROKEN + (roadSteep - MAX_SLOPE) * 1000; problems.push(`the road has a ${(roadSteep * 100).toFixed(1)} % slope`); }
  // the couple's lot nearest the water
  const homeWet = water.at(t.lots[0].cx, t.lots[0].cz);
  t.lots.forEach((f, k) => {
    if (k > 0 && water.at(f.cx, f.cz) <= homeWet) { score += BROKEN; problems.push(`lot ${k} (${f.kind}) is nearer the water than the home`); }
  });
  // lots side by side must not overlap (the inside of a bend)
  for (let a = 0; a < t.lots.length; a++) for (let b = a + 1; b < t.lots.length; b++) {
    const A = t.lots[a], B = t.lots[b];
    if (A.side === B.side && Math.abs(A.s - B.s) < (A.width + B.width) && lotsOverlap(A, B)) { score += BROKEN; problems.push(`lots ${a} and ${b} overlap`); }
  }
  return { score, problems };
}

/**
 * FIND THE STREET: the best of every way it could run from the couple's home (see the top). Deterministic: the same
 * ground and seed give the same street.
 */
export function planStreet(ground: (x: number, z: number) => number, home: { x: number; z: number }, seed: number): StreetPlan {
  const list = slots(new Rng(seed).fork(1));
  const water = new WaterMap(ground, home.x - 600, home.z - 600, 1200, 5);
  // (first every street roughly, 9 heights a lot; then the best few again closely, 49 a lot: the same winner, far
  //  fewer ground readings)
  const tried: Array<Tried & { score: number }> = [];
  // (the bends: straight, or bending 1° every 21 m either way: about 10° over the whole street, "gently curved")
  for (const bend of [0, 1 / 1200, -1 / 1200]) for (const homeSide of [1, -1] as const) for (let deg = 0; deg < 360; deg += 5) {
    const t = layout(list, (deg * Math.PI) / 180, bend, homeSide, home);
    tried.push({ ...t, score: judge(t, ground, water, 2).score + Math.abs(bend) * 1200 * 0.3 }); // (a straight street wins a tie)
  }
  tried.sort((a, b) => a.score - b.score);
  let best: (Tried & { score: number; problems: string[] }) | null = null;
  for (const t of tried.slice(0, 24)) {
    const j = judge(t, ground, water, 6);
    const score = j.score + Math.abs(t.bend) * 1200 * 0.3;
    if (!best || score < best.score) best = { ...t, score, problems: j.problems };
  }
  const b = best!;
  return { centre: b.centre, heading: b.heading, length: b.length, lots: b.lots, problems: b.problems, score: b.score };
}
