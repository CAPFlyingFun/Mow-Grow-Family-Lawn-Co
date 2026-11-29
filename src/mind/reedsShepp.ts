// ============================================================================
// mind/reedsShepp.ts: THE SHORTEST WAYS FOR A VEHICLE THAT CAN BACK UP (Reeds and Shepp, 1990), for the rig's last
// stretch to where it is going (hybridAStar.ts tries one of these from each place it reaches near the goal: when one
// is clear of walls, the search is done at once, landing exactly on the goal, facing exactly the right way).
//
// A Reeds-Shepp way is a few pieces, each a turn at the tightest radius (L left, R right) or a straight (S), each
// driven forward or backward. Every shortest way is one of 48 "words"; this has the two families a mower's turns
// mostly need (from OMPL's ReedsSheppStateSpace, the same sums):
//   C S C   turn, straight, turn  (L S L, L S R, R S L, R S R, each forward or back: going round a bed, to a stripe)
//   C C C   three turns, the middle one the other way round and the other way (a three-point turn: L R L, R L R)
// Each is worked out once from the start, and again "flipped" (time-flipped: driven backward; reflected: left for
// right; and, for C C C, the way back), so the eight versions of each are all tried.
//
// Lengths are measured in turning radii until `rsWays` scales them to metres. Headings are the maths ones (rig.ts).
// ============================================================================

/** One piece of a way: k = 1 a left turn, -1 a right turn, 0 straight; len its length (radii), negative backward. */
export interface RsPiece { readonly k: -1 | 0 | 1; readonly len: number }
export interface RsWay { readonly pieces: readonly RsPiece[]; /** total length, metres */ readonly metres: number; /** metres driven backward */ readonly back: number; readonly switches: number }

const ZERO = 1e-9;

function mod2pi(x: number): number {
  let v = x % (2 * Math.PI);
  if (v < -Math.PI) v += 2 * Math.PI; else if (v > Math.PI) v -= 2 * Math.PI;
  return v;
}

type Tuv = [number, number, number] | null;

function LpSpLp(x: number, y: number, phi: number): Tuv {
  const xi = x - Math.sin(phi), eta = y - 1 + Math.cos(phi);
  const u = Math.hypot(xi, eta), t = Math.atan2(eta, xi);
  if (t >= -ZERO) { const v = mod2pi(phi - t); if (v >= -ZERO) return [t, u, v]; }
  return null;
}

function LpSpRp(x: number, y: number, phi: number): Tuv {
  const xi = x + Math.sin(phi), eta = y - 1 - Math.cos(phi);
  const u1 = xi * xi + eta * eta, t1 = Math.atan2(eta, xi);
  if (u1 >= 4) {
    const u = Math.sqrt(u1 - 4), theta = Math.atan2(2, u);
    const t = mod2pi(t1 + theta), v = mod2pi(t - phi);
    if (t >= -ZERO && v >= -ZERO) return [t, u, v];
  }
  return null;
}

function LpRmL(x: number, y: number, phi: number): Tuv {
  const xi = x - Math.sin(phi), eta = y - 1 + Math.cos(phi);
  const u1 = Math.hypot(xi, eta), theta = Math.atan2(eta, xi);
  if (u1 <= 4) {
    const u = -2 * Math.asin(0.25 * u1);
    const t = mod2pi(theta + 0.5 * u + Math.PI), v = mod2pi(phi - t + u);
    if (t >= -ZERO && u <= ZERO) return [t, u, v];
  }
  return null;
}

/**
 * ALL THE WAYS (of these families) from the rig at (x0, z0) facing a0 to (x1, z1) facing a1, turning radius R; each
 * with its length, how much of it is backward, and how many times it changes between forward and back.
 */
export function rsWays(x0: number, z0: number, a0: number, x1: number, z1: number, a1: number, R: number): RsWay[] {
  // (the goal in the start's own frame, in radii)
  const dx = x1 - x0, dz = z1 - z0, c = Math.cos(a0), s = Math.sin(a0);
  const x = (dx * c + dz * s) / R, y = (-dx * s + dz * c) / R, phi = mod2pi(a1 - a0);
  const out: RsWay[] = [];
  const add = (r: Tuv, ks: readonly (-1 | 0 | 1)[], flip: boolean, rev = false): void => {
    if (!r) return;
    let [t, u, v] = r;
    if (rev) [t, v] = [v, t];
    const sg = flip ? -1 : 1;
    const pieces: RsPiece[] = [{ k: ks[0], len: sg * t }, { k: ks[1], len: sg * u }, { k: ks[2], len: sg * v }].filter((p) => Math.abs(p.len) > 1e-7);
    let metres = 0, back = 0, switches = 0, last = 0;
    for (const p of pieces) {
      metres += Math.abs(p.len) * R;
      if (p.len < 0) back += -p.len * R;
      const d = Math.sign(p.len);
      if (last && d !== last) switches++;
      last = d;
    }
    out.push({ pieces, metres, back, switches });
  };
  const L = 1 as const, Rt = -1 as const, S = 0 as const;
  // C S C
  add(LpSpLp(x, y, phi), [L, S, L], false);
  add(LpSpLp(-x, y, -phi), [L, S, L], true);
  add(LpSpLp(x, -y, -phi), [Rt, S, Rt], false);
  add(LpSpLp(-x, -y, phi), [Rt, S, Rt], true);
  add(LpSpRp(x, y, phi), [L, S, Rt], false);
  add(LpSpRp(-x, y, -phi), [L, S, Rt], true);
  add(LpSpRp(x, -y, -phi), [Rt, S, L], false);
  add(LpSpRp(-x, -y, phi), [Rt, S, L], true);
  // C C C (and the same, driven the way back)
  add(LpRmL(x, y, phi), [L, Rt, L], false);
  add(LpRmL(-x, y, -phi), [L, Rt, L], true);
  add(LpRmL(x, -y, -phi), [Rt, L, Rt], false);
  add(LpRmL(-x, -y, phi), [Rt, L, Rt], true);
  const xb = x * Math.cos(phi) + y * Math.sin(phi), yb = x * Math.sin(phi) - y * Math.cos(phi);
  add(LpRmL(xb, yb, phi), [L, Rt, L], false, true);
  add(LpRmL(-xb, yb, -phi), [L, Rt, L], true, true);
  add(LpRmL(xb, -yb, -phi), [Rt, L, Rt], false, true);
  add(LpRmL(-xb, -yb, phi), [Rt, L, Rt], true, true);
  return out;
}

/**
 * DRIVE A WAY: the rig's spots along it, every `step` metres (and its very end), each [x, z, heading, dir] with dir
 * 1 forward, -1 backward. `each` is called for every spot (return false to stop early: a wall hit).
 */
export function driveWay(x0: number, z0: number, a0: number, pieces: readonly RsPiece[], R: number, step: number,
  each: (x: number, z: number, a: number, dir: number) => boolean): boolean {
  let x = x0, z = z0, a = a0;
  for (const p of pieces) {
    const total = Math.abs(p.len) * R, dir = p.len < 0 ? -1 : 1;
    const n = Math.max(1, Math.ceil(total / step));
    const sx = x, sz = z, sa = a;
    for (let i = 1; i <= n; i++) {
      const d = (dir * total * i) / n; // (metres along, signed)
      const q = arcFrom(sx, sz, sa, p.k / R, d);
      if (!each(q[0], q[1], q[2], dir)) return false;
      if (i === n) { x = q[0]; z = q[1]; a = q[2]; }
    }
  }
  return true;
}

/** One answer of `arcFrom`, reused (the phone budget: no garbage made in the planner's tightest loops). */
const ARC: [number, number, number] = [0, 0, 0];

/**
 * Where a rig gets to from (x, z) facing a, going `d` metres (negative: backward) on curvature `k` (1/m, + left).
 * The answer is SHARED (written over by the next call): read it at once.
 */
export function arcFrom(x: number, z: number, a: number, k: number, d: number): [number, number, number] {
  if (Math.abs(k) < 1e-9) { ARC[0] = x + Math.cos(a) * d; ARC[1] = z + Math.sin(a) * d; ARC[2] = a; return ARC; }
  const a2 = a + k * d;
  ARC[0] = x + (Math.sin(a2) - Math.sin(a)) / k; ARC[1] = z - (Math.cos(a2) - Math.cos(a)) / k; ARC[2] = a2;
  return ARC;
}
