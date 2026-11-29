// ============================================================================
// mind/follow.ts: FOLLOWING A MOWING PLAN, frame by frame. Pure sums: given where the mower is and where the one
// mowing stands, which way to walk (a pushed mower) or how to steer (a ridden one) so the MOWER goes along the plan's
// path (mowPlan.ts), and how far along it they have got.
//
// WHY THE MOWER, NOT THE PERSON: the blade is on the mower, 1.1 m ahead of whoever pushes it (game.ts HANDLE_REACH),
// so the stripes are neat only if the mower's middle runs along them. The mower is steered toward a "carrot" a little
// way ahead of it on the path (pure pursuit, as robot lawn mowers and tractors' autosteer do), and at the stripe ends
// it is turned on the spot onto the next stripe (`pushMove`), the way a person turns a push mower round.
//
// v0.10.8 (2026-11-28): A PUSHED MOWER NO LONGER USES THIS. Turning it on the spot and stepping the person round it
// (`pushMove`, `put`) swung Kimberly across fence lines on Joshua's iPhone; pushed mowers now go as one rig with the
// person (rig.ts, mowJob.ts). A RIDDEN one still follows the plan this way (`rideStick`); `pushMove` is kept for
// reference and the old tests.
//
// ALREADY CUT: points of the path the mower (anyone's) has passed over are marked done (`markSwept`), and skipped, so
// a lawn Mark started while you played him, or one you mowed a bit of, is finished from where it stands, not from the
// beginning again (Joshua: "Mark finishes the lawn he started").
// ============================================================================
import type { XZ } from '../game/contracts';
import type { LawnPlan } from './mowPlan';

/** Where along a plan someone is. Kept through a swap, so switching back finds them carrying on. */
export interface FollowState {
  readonly plan: LawnPlan;
  /** the next point of the path to reach */
  index: number;
  /** 1 for each point already cut */
  readonly done: Uint8Array;
  /** the points, bucketed by metre square (for `markSwept`) */
  readonly grid: Map<number, number[]>;
  /** turning the mower on the spot now (pushMove) */
  pivoting: boolean;
}

// ---- GAME TUNING ----
/** A point counts as reached within this of the mower's middle (metres); a sharp corner within the second. */
const REACHED = 0.35, REACHED_CORNER = 0.1;
/** The carrot is this far ahead of the mower along the path: a pushed mower, a ridden one (metres). */
const LOOK_PUSHED = 0.6, LOOK_RIDDEN = 1.4;
/** A point the mower is this close to sideways and already past (along the path) counts as reached too. */
const PASSED_SIDEWAYS = 0.5;

/** A new follow of a plan. */
export function startFollowing(plan: LawnPlan): FollowState {
  const grid = new Map<number, number[]>();
  plan.path.forEach((p, i) => {
    const k = key(Math.floor(p.x), Math.floor(p.z));
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(i);
  });
  return { plan, index: 0, done: new Uint8Array(plan.path.length), grid, pivoting: false };
}

/** Share of the path's points done or passed (0..1). */
export function progress(s: FollowState): number {
  const n = s.plan.path.length;
  if (!n) return 1;
  let d = 0;
  for (let i = 0; i < n; i++) if (i < s.index || s.done[i]) d++;
  return d / n;
}

/** Finished: every point reached or already cut. */
export function finished(s: FollowState): boolean {
  skipDone(s);
  return s.index >= s.plan.path.length;
}

/** A blade `width` wide swept from (x0, z0) to (x1, z1): the plan's points it went over are done. */
export function markSwept(s: FollowState, x0: number, z0: number, x1: number, z1: number, width: number): void {
  const r = width * 0.45;
  const gx0 = Math.floor(Math.min(x0, x1) - r), gx1 = Math.floor(Math.max(x0, x1) + r);
  const gz0 = Math.floor(Math.min(z0, z1) - r), gz1 = Math.floor(Math.max(z0, z1) + r);
  const pts = s.plan.path;
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const list = s.grid.get(key(gx, gz));
    if (!list) continue;
    for (const i of list) if (!s.done[i] && segDist(pts[i].x, pts[i].z, x0, z0, x1, z1) <= r) s.done[i] = 1;
  }
}

/** Skip past points already done. */
function skipDone(s: FollowState): void {
  const n = s.plan.path.length;
  while (s.index < n && s.done[s.index]) s.index++;
}

/**
 * Move the index on past what the mower has reached: within REACHED of the point, or its middle projected past the
 * point along the way the path comes into it (and not far off it sideways).
 */
function advance(s: FollowState, mx: number, mz: number): void {
  const pts = s.plan.path, n = pts.length;
  for (;;) {
    skipDone(s);
    if (s.index >= n) return;
    const p = pts[s.index];
    const dx = mx - p.x, dz = mz - p.z;
    // (a corner, a stripe's end, must be reached right into: turned at from 0.35 m short, the next stripe would start
    //  that far off its line)
    const r = sharp(pts, s.index) ? REACHED_CORNER : REACHED;
    if (dx * dx + dz * dz < r * r) { s.index++; continue; }
    if (s.index > 0) {
      const q = pts[s.index - 1];
      const tx = p.x - q.x, tz = p.z - q.z, tl = Math.hypot(tx, tz);
      if (tl > 1e-6) {
        const along = (dx * tx + dz * tz) / tl, side = Math.abs(dx * tz - dz * tx) / tl;
        if (along > 0 && side < PASSED_SIDEWAYS) { s.index++; continue; }
      }
    }
    return;
  }
}

/**
 * THE CARROT: the point `look` metres further along the path from where the mower is on it (its middle projected onto
 * the piece of path it is on), stopping at the next sharp corner (a stripe's end, a lap's corner): those are mown right
 * into, then turned at. Returns the index of the path point the carrot is on or before.
 */
function carrot(s: FollowState, mx: number, mz: number, look: number, out: { x: number; z: number }): number {
  const pts = s.plan.path, n = pts.length;
  const b = pts[s.index];
  let fromX = b.x, fromZ = b.z, left = look;
  if (s.index > 0) {
    const a = pts[s.index - 1];
    const ex = b.x - a.x, ez = b.z - a.z, el = ex * ex + ez * ez;
    let t = el > 0 ? ((mx - a.x) * ex + (mz - a.z) * ez) / el : 1;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    fromX = a.x + ex * t; fromZ = a.z + ez * t;
    const toB = Math.hypot(b.x - fromX, b.z - fromZ);
    if (toB >= left) { out.x = fromX + ((b.x - fromX) * left) / toB; out.z = fromZ + ((b.z - fromZ) * left) / toB; return s.index; }
    left -= toB;
    fromX = b.x; fromZ = b.z;
  } else { out.x = b.x; out.z = b.z; return 0; }
  for (let j = s.index; j < n - 1; j++) {
    if (sharp(pts, j)) { out.x = pts[j].x; out.z = pts[j].z; return j; }
    const c = pts[j + 1];
    const d = Math.hypot(c.x - fromX, c.z - fromZ);
    if (d >= left) { out.x = fromX + ((c.x - fromX) * left) / d; out.z = fromZ + ((c.z - fromZ) * left) / d; return j + 1; }
    left -= d; fromX = c.x; fromZ = c.z;
  }
  out.x = pts[n - 1].x; out.z = pts[n - 1].z;
  return n - 1;
}

function sharp(pts: readonly XZ[], j: number): boolean {
  if (j <= 0 || j >= pts.length - 1) return false;
  const a = pts[j - 1], b = pts[j], c = pts[j + 1];
  const ux = b.x - a.x, uz = b.z - a.z, vx = c.x - b.x, vz = c.z - b.z;
  const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
  if (lu < 1e-6 || lv < 1e-6) return false;
  return (ux * vx + uz * vz) / (lu * lv) < 0.5;
}

const scratch = { x: 0, z: 0 };

/** What the one pushing does this frame: walk this way, or pivot the mower on the spot to this yaw. */
export type PushMove = { readonly kind: 'walk'; readonly heading: number } | { readonly kind: 'pivot'; readonly yaw: number };

/** Pivot when the mower must turn more than this to face where it goes next; stop once within PIVOT_UNTIL. */
const PIVOT_FROM = 50 * Math.PI / 180, PIVOT_UNTIL = 8 * Math.PI / 180;

/**
 * A PUSHED MOWER: what the one pushing does now (null when the plan is finished). `mower` is its middle and the way
 * it faces (their body's way: game.ts places it HANDLE_REACH ahead of them, turned their way).
 *
 * WALKING: they go the way the mower must go to reach the carrot; their body turns that way a moment later and the
 * mower, out in front, comes onto the line. PIVOTING: at a stripe's end (or a sharp corner of a lap) the next way is
 * far round from the way the mower faces, and a mower 1.1 m out in front cannot turn round in the 0.4 m to the next
 * stripe by walking; so, as anyone mowing does (the handle pressed down, the mower turned on its back wheels), the
 * mower turns on the spot and they step round it (companion.ts moves them round it: `CompanionPerson.put`).
 */
export function pushMove(s: FollowState, mower: { x: number; z: number; yaw: number }): PushMove | null {
  advance(s, mower.x, mower.z);
  if (s.index >= s.plan.path.length) { s.pivoting = false; return null; }
  const j = carrot(s, mower.x, mower.z, LOOK_PUSHED, scratch);
  const want = wayTo(s, j, mower);
  const off = Math.abs(wrap(want - mower.yaw));
  if (s.pivoting ? off > PIVOT_UNTIL : off > PIVOT_FROM) { s.pivoting = true; return { kind: 'pivot', yaw: want }; }
  s.pivoting = false;
  return { kind: 'walk', heading: want };
}

/**
 * A RIDDEN MOWER (contracts `Driven`): the stick, `steer` -1 left .. 1 right and `throttle` -1 back .. 1 forward, to
 * keep it on the plan; null when the plan is finished. Slows for turns; a carrot behind it turns it on the spot (a
 * zero-turn spins, a tractor makes a tight loop).
 */
export function rideStick(s: FollowState, mower: { x: number; z: number; yaw: number }): { steer: number; throttle: number } | null {
  advance(s, mower.x, mower.z);
  if (s.index >= s.plan.path.length) return null;
  const j = carrot(s, mower.x, mower.z, LOOK_RIDDEN, scratch);
  const want = wayTo(s, j, mower);
  const off = wrap(want - mower.yaw);
  // (turning toward +x is a right turn when facing +z: yaw grows to the right)
  const steer = Math.max(-1, Math.min(1, off * 2));
  const throttle = Math.abs(off) < 0.35 ? 1 : Math.abs(off) < 1.2 ? 0.5 : 0.2;
  return { steer, throttle };
}

/** The way from the mower to the carrot; right on top of it (a corner reached), the way the path goes on from there. */
function wayTo(s: FollowState, j: number, mower: XZ): number {
  if (Math.hypot(scratch.x - mower.x, scratch.z - mower.z) > 0.08) return Math.atan2(scratch.x - mower.x, scratch.z - mower.z);
  const pts = s.plan.path, a = pts[j], b = pts[Math.min(pts.length - 1, j + 1)];
  return a === b ? Math.atan2(scratch.x - mower.x, scratch.z - mower.z) : Math.atan2(b.x - a.x, b.z - a.z);
}

function wrap(a: number): number {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function key(gx: number, gz: number): number { return (gx + 50000) * 100003 + (gz + 50000); }

function segDist(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): number {
  const dx = x1 - x0, dz = z1 - z0, l = dx * dx + dz * dz;
  let t = l > 0 ? ((px - x0) * dx + (pz - z0) * dz) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x0 + dx * t - px, z0 + dz * t - pz);
}
