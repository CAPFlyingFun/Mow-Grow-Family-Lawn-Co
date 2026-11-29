// ============================================================================
// mind/rig.ts: THE PERSON AND THE PUSH MOWER AS ONE RIG (stream F, 2026-11-28).
//
// WHY: on Joshua's iPhone (v0.10.6-0.10.7) Kimberly, mowing by herself, got stuck in fence lines and walked into the
// house. At each stripe's end her mind turned the mower on the spot and swung her body round it (`put`), straight
// across a fence; and going from one lawn piece to the next she walked in a straight line, through whatever stood in
// the way. Joshua's answer (2026-11-28): "it appears the body swings around into stuff and it should be more
// realistic and think of it like a truck 🛻 and trailer".
//
// SO THE PERSON AND THE MOWER MOVE TOGETHER, AS A VEHICLE DOES:
//   - THE AI'S RIG (planned by hybridAStar.ts): like a car whose back axle is the person and whose front is the mower,
//     REACH (1.1 m) ahead of them, the way their body faces. It goes forward or backward (pulling the mower back), and
//     turns no tighter than `turnRadius` (measured at the person). Every move it makes is one a real person pushing a
//     real mower could make: no spinning on the spot, no body swung through a fence. Where a wall is right behind the
//     mower (mowing along the house or a fence), the person steps out to one side and pushes at an angle (THE HITCH,
//     up to 50°: `rigHitch`), as anyone does; that is the trailer's hitch angle of Joshua's truck and trailer.
//   - THE PLAYED PERSON'S MOWER (`rigStep`, for crew.ts): the trailer. The person walks and turns as the stick says;
//     the mower trails their turn: its way swings round toward the way their body faces no faster than its wheels can
//     roll it round (its turning radius) plus a little twist of the handle, and never more than HITCH (50°) off their
//     body's way. So it no longer snaps round with their body.
//
// THE WORLD'S WAYS: `yaw` is the game's (a body's yaw: 0 faces +z, the way forward is (sin yaw, cos yaw)). Inside the
// planner a heading `a` is the maths one (forward is (cos a, sin a)); `yawOf` and `headingOf` turn one into the other.
// ============================================================================

/** How far ahead of the one pushing it a mower's middle rolls (mowers/model.ts HANDLE_REACH, crew.ts PUSH_REACH). */
export const REACH = 1.1;
/** How wide a person is, round their middle (streetWalls.ts BODY): the rig's back circle. */
export const PERSON_R = 0.3;
/** Where their hands hold the handle: this far ahead of their middle (the "hitch" of the played person's rig). */
export const HANDS = 0.45;
/** The most the mower's way may be off the body's way, for the played person's rig (Joshua: truck and trailer). */
export const HITCH = (50 * Math.PI) / 180;
/** How fast the handle can twist the mower round with no rolling at all (radians a second): a little, not a spin. */
export const TWIST = 0.5;

/** The maths heading (forward (cos a, sin a)) of a game yaw (forward (sin yaw, cos yaw)), and back. */
export const headingOf = (yaw: number): number => wrap(Math.PI / 2 - yaw);
export const yawOf = (a: number): number => wrap(Math.PI / 2 - a);

/** THE RIG'S SIZE for one mower: how tight it turns and the deck's footprint (circles that cover its box). */
export interface RigShape {
  /** The tightest turn the person (the rig's back) makes, metres. GAME TUNING. */
  readonly turnRadius: number;
  /** The mower's cut width, metres. */
  readonly cutWidth: number;
  /** The deck's box: half its length (along the way it faces) and half its width. */
  readonly halfL: number;
  readonly halfW: number;
  /** The deck as circles along its middle line (each `deckR` round, at these distances ahead of the mower's middle). */
  readonly deckOffs: readonly number[];
  readonly deckR: number;
}

/**
 * THE RIG FOR A MOWER OF THIS CUT WIDTH. The deck is a little wider than its cut (the wheels and the deck's lip) and
 * about as long; covered by three circles along it (a box checked as circles is a touch bigger at its corners, so the
 * planner always keeps it off what it checks). A self-propelled one turns a little wider (its drive pulls it on).
 * GAME TUNING: `turnRadius` 1.2 m for a hand push mower (Joshua's brief said "~1.5 m for a walk-behind, tune it":
 * at 1.5 m the U-turns on the 1.2 m headland always needed a back-up; 1.2 m is a person walking a tight curve).
 */
export function rigShape(cutWidth: number, selfPropelled = false): RigShape {
  const halfW = cutWidth / 2 + 0.035, halfL = Math.max(0.25, cutWidth * 0.4 + 0.15);
  const n = 3, seg = (2 * halfL) / n;
  const deckOffs = Array.from({ length: n }, (_, i) => -halfL + seg * (i + 0.5));
  return { turnRadius: selfPropelled ? 1.5 : 1.2, cutWidth, halfL, halfW, deckOffs, deckR: Math.hypot(halfW, seg / 2) };
}

/** What can't be walked or pushed into: the planner only ever asks this (the integrator's walls, or lotWalls.ts). */
export interface WallQuery {
  /** Is a circle of radius r at (x, z) touching or inside anything solid? */
  blocked(x: number, z: number, r: number): boolean;
  /** A flower bed or a tree's mulch ring: the mower keeps its middle off it if it can (soft: a cost, not a wall). */
  avoid?(x: number, z: number): boolean;
}

/** Nothing anywhere (a test's open field, or before the integrator hands in the street's walls). */
export const OPEN: WallQuery = { blocked: () => false };

/**
 * THE HITCH: how far round the person stands from straight behind the mower (radians, + to the mower's left). The rig
 * moves as if the person were straight behind (the planner's "back axle", REACH behind the mower's middle); where a
 * wall is in the way of that spot, they step out to one side and push at an angle, as anyone mowing along a house
 * wall or a fence does (the truck-and-trailer's hitch angle, never more than HITCH). The person then stands at
 * mower - REACH * (the way (a + hitch)), facing the mower.
 */
const HITCH_TRIES = [0, 10, -10, 20, -20, 30, -30, 40, -40, 50, -50].map((d) => (d * Math.PI) / 180);

/**
 * CAN THE RIG BE HERE? The planner's back axle at (px, pz), facing maths heading `a`: the mower's middle is REACH
 * ahead. Returns the hitch the person needs to stand clear (0 if straight behind is clear; `prefer`'s side first),
 * or NaN if the deck itself touches something or the person fits nowhere round it.
 */
export function rigHitch(w: WallQuery, s: RigShape, px: number, pz: number, a: number, prefer = 0): number {
  const c = Math.cos(a), sn = Math.sin(a);
  for (const off of s.deckOffs) {
    const d = REACH + off;
    if (w.blocked(px + c * d, pz + sn * d, s.deckR)) return NaN;
  }
  if (!w.blocked(px, pz, PERSON_R)) return 0;
  const mx = px + c * REACH, mz = pz + sn * REACH;
  const flip = prefer < 0 ? -1 : 1;
  for (let i = 1; i < HITCH_TRIES.length; i++) {
    const h = HITCH_TRIES[i] * flip;
    if (!w.blocked(mx - Math.cos(a + h) * REACH, mz - Math.sin(a + h) * REACH, PERSON_R)) return h;
  }
  return NaN;
}

/** Is the rig blocked here (no hitch lets the person stand clear, or the deck touches)? */
export function rigBlocked(w: WallQuery, s: RigShape, px: number, pz: number, a: number): boolean {
  return Number.isNaN(rigHitch(w, s, px, pz, a));
}

/** How fast the hitch eases in and out along a way (radians a metre): stepping out to the side over a stride or two. */
const HITCH_RATE = 0.9;

/**
 * THE HITCH ALONG A WAY: at each spot the least the person must step out (rig.ts `rigHitch`, keeping to the same side
 * as the spot before), then eased: begun a little before it is needed and let go a little after (no faster than
 * HITCH_RATE), wherever the eased spot is still clear. `h0`, `h1`: the hitch at the way's two ends (a run's).
 */
export function settleHitch(w: WallQuery, s: RigShape, path: { x: number; z: number; a: number; h: number }[], h0 = 0, h1 = 0): void {
  const n = path.length;
  if (!n) return;
  let prev = h0;
  for (const p of path) {
    const h = rigHitch(w, s, p.x, p.z, p.a, prev);
    p.h = Number.isNaN(h) ? prev : h;
    prev = p.h;
  }
  // (no flicking from side to side: each spot takes the biggest step-out needed within half a metre either side of it,
  //  where that is clear)
  const need = path.map((p) => p.h);
  for (let i = 0; i < n; i++) {
    let big = need[i];
    for (let j = Math.max(0, i - 5); j <= Math.min(n - 1, i + 5); j++) if (Math.abs(need[j]) > Math.abs(big) && (!big || Math.sign(need[j]) === Math.sign(big))) big = need[j];
    if (big !== need[i]) {
      const [x, z] = personAt(path[i].x, path[i].z, path[i].a, big);
      if (!w.blocked(x, z, PERSON_R)) path[i].h = big;
    }
  }
  // (the ends keep the hitch the way before and after them had, if it is clear there: no jump where they join)
  const keep = (p: { x: number; z: number; a: number; h: number }, h: number): void => {
    if (!h || p.h === h) return;
    const [x, z] = personAt(p.x, p.z, p.a, h);
    if (!w.blocked(x, z, PERSON_R)) p.h = h;
  };
  keep(path[0], h0); keep(path[n - 1], h1);
  const ease = (i: number, j: number): void => {
    const q = path[j], p = path[i];
    if (!q.h || Math.abs(q.h) <= Math.abs(p.h) || (p.h && Math.sign(p.h) !== Math.sign(q.h))) return;
    const ds = Math.hypot(p.x - q.x, p.z - q.z) + 1e-3;
    const cand = q.h - Math.sign(q.h) * HITCH_RATE * ds;
    // (eased down toward straight behind, never past it to the other side)
    if (Math.sign(cand) !== Math.sign(q.h) || Math.abs(cand) <= Math.abs(p.h)) return;
    const [x, z] = personAt(p.x, p.z, p.a, cand);
    if (!w.blocked(x, z, PERSON_R)) p.h = cand;
  };
  for (let i = 1; i < n; i++) ease(i, i - 1);
  for (let i = n - 2; i >= 0; i--) ease(i, i + 1);
}

/** Where the person really stands for a planner pose with this hitch: [x, z, the maths way they face]. */
export function personAt(px: number, pz: number, a: number, hitch: number): [number, number, number] {
  if (!hitch) return [px, pz, a];
  const mx = px + Math.cos(a) * REACH, mz = pz + Math.sin(a) * REACH;
  return [mx - Math.cos(a + hitch) * REACH, mz - Math.sin(a + hitch) * REACH, a + hitch];
}

// =================================================================================== THE PLAYED PERSON'S MOWER

/** The played person's mower as the trailer: where it is and the way it faces (kept by crew.ts between frames). */
export interface RigState {
  /** the mower's middle and its yaw (the game's) */
  mx: number; mz: number; myaw: number;
  /** where their hands were last frame (to tell how far the mower rolled) */
  jx: number; jz: number;
  started: boolean;
}

export function newRigState(): RigState { return { mx: 0, mz: 0, myaw: 0, jx: 0, jz: 0, started: false }; }

/**
 * TAKING HOLD of a mower that faces `mowerYaw` (after a handover the companion may have left it turned a little from
 * their body): the rig starts from the mower's own way (within the hitch), so it doesn't snap round on the first frame.
 * Without this, `rigStep` starts the mower straight ahead of them.
 */
export function rigStart(st: RigState, px: number, pz: number, bodyYaw: number, mowerYaw: number): void {
  st.started = true;
  st.myaw = wrap(bodyYaw + clamp(wrap(mowerYaw - bodyYaw), -HITCH, HITCH));
  st.jx = px + Math.sin(bodyYaw) * HANDS; st.jz = pz + Math.cos(bodyYaw) * HANDS;
}

/**
 * ONE FRAME OF THE PLAYED PERSON'S MOWER (Joshua's truck and trailer, 2026-11-28). The person is at (px, pz) facing
 * `bodyYaw`; their hands hold the handle HANDS ahead of them. The mower's way swings toward their body's way no faster
 * than (how far the handle moved) / turnRadius (its wheels rolling it round), plus TWIST a second (the handle twisted),
 * and never more than HITCH off it (turned that far, it is pulled round with them). Its middle is then REACH - HANDS
 * ahead of their hands, the way it faces. With the mower straight ahead it is exactly where crew.ts put it before.
 *
 * `walls` (optional): if the mower would swing into something, it keeps its old way this frame (as a real one would
 * stop against it); `bumped` says so, for a sound or a notice.
 */
export function rigStep(st: RigState, px: number, pz: number, bodyYaw: number, dt: number, turnRadius = 1.2, walls?: WallQuery, deckR = 0.3): { x: number; z: number; yaw: number; bumped: boolean } {
  const jx = px + Math.sin(bodyYaw) * HANDS, jz = pz + Math.cos(bodyYaw) * HANDS;
  if (!st.started) {
    st.started = true; st.myaw = bodyYaw; st.jx = jx; st.jz = jz;
  }
  const rolled = Math.hypot(jx - st.jx, jz - st.jz);
  st.jx = jx; st.jz = jz;
  const most = rolled / Math.max(0.3, turnRadius) + TWIST * dt;
  let off = wrap(bodyYaw - st.myaw);
  let yaw = wrap(st.myaw + clamp(off, -most, most));
  // (never further round than the hitch allows: past it, pulled round with the body)
  off = wrap(yaw - bodyYaw);
  if (off > HITCH) yaw = wrap(bodyYaw + HITCH); else if (off < -HITCH) yaw = wrap(bodyYaw - HITCH);
  const L = REACH - HANDS;
  let x = jx + Math.sin(yaw) * L, z = jz + Math.cos(yaw) * L;
  let bumped = false;
  if (walls && walls.blocked(x, z, deckR)) {
    // (into something: try the old way first; if that is blocked too, it goes where it is pushed anyway: the person's
    //  own walls stop them a moment later)
    const ox = jx + Math.sin(st.myaw) * L, oz = jz + Math.cos(st.myaw) * L;
    if (!walls.blocked(ox, oz, deckR) && Math.abs(wrap(st.myaw - bodyYaw)) <= HITCH) { yaw = st.myaw; x = ox; z = oz; }
    bumped = true;
  }
  st.myaw = yaw; st.mx = x; st.mz = z;
  return { x, z, yaw, bumped };
}

// =================================================================================== small sums

export function wrap(a: number): number {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function clamp(v: number, lo: number, hi: number): number { return v < lo ? lo : v > hi ? hi : v; }
