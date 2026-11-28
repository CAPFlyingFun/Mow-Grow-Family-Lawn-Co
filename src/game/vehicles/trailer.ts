// ============================================================================
// trailer.ts: THE TRAILER (Phase 2, 2026-11-28: DEVELOPMENT_PLAN.md B, "then trailers (load the mower up a ramp)").
//
// THE LOOK: a 6 x 12 foot landscaper's utility trailer (the deck 1.83 m wide, 3.66 m long), from shapes: a steel frame
// with a wooden plank deck, a top rail along each side on short uprights, a fender over each tyre, an A-frame tongue to
// the coupler with its jack stand, tail lights, and the RAMP GATE at the back (it folds down to the ground to roll a mower
// up, and up again to travel). One axle, two tyres. 4 draws.
//
// THE HITCH, kinematic (no physics engine): its coupler sits on the pickup's ball (pickup.ts `hitchPoint`), and its axle
// is dragged behind like a wheelbarrow pulled by its handles: each frame the axle moves straight toward where the ball
// now is, staying the tongue's length (HITCH_LENGTH) away. That is the exact curve a real trailer's wheels follow going
// forward (a "tractrix"): on a turn it cuts the corner a little and straightens out behind the truck afterward, by itself.
// Backing up, a trailer folds toward the truck (a jackknife): the hitch angle is held within MAX_HITCH so it never folds
// through the truck. It pitches so the coupler stays on the ball, and rolls with the ground under its tyres.
//
// LOADING (`load`): at the ramp's foot (`rampFoot`), a mower (pushed: the game lets go of it first; ridden: its driver
// gets off first) is carried: the ramp comes down, the mower rolls to the ramp's foot, up it (tipped back along it) and
// forward onto the deck to its place (the front first, then behind it), and the ramp goes up again. Unloading is the
// same backward, the last one loaded first, and it is set down on the ground beyond the ramp (its `setDown`). While on
// the trailer a mower is a child of the trailer (it goes where the trailer goes for free) and says `carried`.
// ============================================================================
import * as THREE from 'three';
import { MOWER_MATERIAL, Parts, wheelGeometry } from '../mowers/parts';
import { wheel } from '../mowers/riders';
import type { MowerModel, Roller } from '../mowers/model';
import { RidingMower } from '../mowers/riding';

// ---- TUNE HERE -----------------------------------------------------------------------------------------------------
/** From the axle to the coupler (metres): the deck's front is 2.1 m ahead of the axle, the tongue 1.1 m more. */
export const HITCH_LENGTH = 3.2;
/** The most the trailer turns from the truck (radians: 80 degrees), so it can never fold through it backing up. */
export const MAX_HITCH = 1.4;
/** The deck: its top over the ground, its back and front ahead of the axle, its width inside the rails (metres). */
export const DECK_Y = 0.55;
export const DECK_BACK = -1.55;
export const DECK_FRONT = 2.1;
export const DECK_WIDTH = 1.8;
/** The ramp gate: its length, and how fast it folds (a share a second). */
export const RAMP_LENGTH = 1.5;
export const RAMP_RATE = 0.9;
/** Loading: within this far of the ramp's foot (metres); the room between things on the deck; the rolling speed (m/s). */
export const LOAD_REACH = 1.6;
export const GAP = 0.12;
export const ROLL_SPEED = 1.1;
/** The coupler's height over the ground with the trailer level (the pickup's ball is 0.5 m up). */
const COUPLER_Y = 0.5;
const WHEEL_R = 0.33, WHEEL_X = 1.06;
// --------------------------------------------------------------------------------------------------------------------

/** Something a trailer can carry: a mower (pushed or ridden) and its size; set down on the ground when it rolls off. */
export interface Cargo {
  readonly root: THREE.Object3D;
  /** Its length and width (metres), for its place on the deck. */
  readonly length: number;
  readonly width: number;
  /** On a trailer (it is the trailer's child then: the game does not move it itself). */
  carried: boolean;
  /** The way it faces now (world), so it turns smoothly to face up the ramp. */
  readonly yaw: number;
  /** Rolled off: set it down here on the ground (world), facing `yaw`. */
  setDown(x: number, z: number, yaw: number): void;
}

/** What `load` / `unload` did: done (it rolls now), or not and why (to show the player). */
export type LoadOutcome = { ok: true; text: string } | { ok: false; text: string };

/** The tow vehicle's side of the hitch (the pickup). */
export interface Tow { readonly yaw: number; hitchPoint(out: { x: number; y: number; z: number }): { x: number; y: number; z: number }; towing: boolean }

/** One move of a load or an unload: from a spot to a spot (trailer frame), tipped back by `tilt` on the ramp. */
interface Leg { from: THREE.Vector3; to: THREE.Vector3; tiltFrom: number; tiltTo: number; seconds: number }

export class Trailer {
  readonly root = new THREE.Group();
  /** The middle of its axle on the ground (world), and the way it points. */
  x = 0; z = 0; yaw = 0;
  /** What it is hitched to (null: standing on its jack). */
  tow: Tow | null = null;
  /** What it carries, front first, each with its place (z of its middle on the deck). */
  readonly cargo: Array<{ c: Cargo; at: number }> = [];
  private ramp = 0;
  private rampTo = 0;
  private readonly rampObj: THREE.Object3D;
  private readonly wheels: Roller[] = [];
  /** The load or unload going on: the thing, its legs, which leg, how far into it. */
  private job: { c: Cargo; legs: Leg[]; leg: number; t: number; unload: boolean; turn: number; done?: () => void } | null = null;
  private readonly ball = { x: 0, y: 0, z: 0 };
  private readonly v = new THREE.Vector3();

  constructor(private readonly ground: (x: number, z: number) => number) {
    this.root.rotation.order = 'YXZ';
    const geo = wheelGeometry(WHEEL_R, 0.2, '#141618', '#9aa1a8', '#5b6168');
    for (const sx of [-1, 1]) this.wheels.push(wheel(this.root, geo, sx * WHEEL_X, WHEEL_R, 0, WHEEL_R));
    this.root.add(new THREE.Mesh(frameGeometry(), MOWER_MATERIAL));
    // the ramp gate, hinged at the deck's back edge (it is drawn reaching back from its hinge: turned round x to fold)
    const ramp = new THREE.Mesh(rampGeometry(), MOWER_MATERIAL);
    ramp.position.set(0, DECK_Y, DECK_BACK);
    this.root.add(ramp);
    this.rampObj = ramp;
    this.placeRamp();
  }

  /** The hitch angle now: how far the trailer is turned from the truck (radians, + the truck turned toward +x of it). */
  get hitchAngle(): number { return this.tow ? wrap(this.tow.yaw - this.yaw) : 0; }
  /** A load or unload is going on. */
  get busy(): boolean { return this.job !== null; }
  /** The ramp is all the way down. */
  get rampDown(): boolean { return this.ramp >= 1; }

  /** Stand it somewhere (parked, a saved game): its axle at (x, z), pointing `yaw`. */
  setPose(x: number, z: number, yaw: number): void {
    this.x = x; this.z = z; this.yaw = yaw;
    this.settle(null);
  }

  /** Its coupler (world), where a pickup's ball must be to hitch it. */
  coupler(out: { x: number; z: number }): { x: number; z: number } {
    out.x = this.x + Math.sin(this.yaw) * HITCH_LENGTH;
    out.z = this.z + Math.cos(this.yaw) * HITCH_LENGTH;
    return out;
  }

  /** Can this truck hitch it now (its ball within a metre of the coupler)? */
  canHitch(t: Tow): boolean {
    const c = this.coupler({ x: 0, z: 0 });
    t.hitchPoint(this.ball);
    return Math.hypot(this.ball.x - c.x, this.ball.z - c.z) < 1;
  }

  hitchTo(t: Tow): void { this.tow = t; t.towing = true; this.follow(); }
  unhitch(): void { if (this.tow) this.tow.towing = false; this.tow = null; this.settle(null); }

  /**
   * Put it straight behind the truck at once (a saved game, the end of an auto-travel that jumped a long way: its axle
   * dragged that far would not lie where a real one would).
   */
  snapBehind(): void {
    if (!this.tow) return;
    this.tow.hitchPoint(this.ball);
    this.yaw = this.tow.yaw;
    this.x = this.ball.x - Math.sin(this.yaw) * HITCH_LENGTH;
    this.z = this.ball.z - Math.cos(this.yaw) * HITCH_LENGTH;
    this.settle(this.ball);
  }

  /**
   * THE HITCH, each frame after the truck has moved (see the header): the axle pulled toward the ball, the tongue's
   * length behind it; the hitch angle held within MAX_HITCH; then sat on the ground.
   */
  follow(): void {
    if (!this.tow) return;
    const b = this.tow.hitchPoint(this.ball);
    let yaw = Math.atan2(b.x - this.x, b.z - this.z);
    const angle = wrap(this.tow.yaw - yaw);
    if (Math.abs(angle) > MAX_HITCH) yaw = this.tow.yaw - Math.sign(angle) * MAX_HITCH;
    const nx = b.x - Math.sin(yaw) * HITCH_LENGTH, nz = b.z - Math.cos(yaw) * HITCH_LENGTH;
    // the tyres roll by how far the axle went along the way it points
    const rolled = (nx - this.x) * Math.sin(yaw) + (nz - this.z) * Math.cos(yaw);
    if (Math.abs(rolled) < 20) for (const r of this.wheels) r.obj.rotation.x += rolled / r.radius;
    this.x = nx; this.z = nz; this.yaw = yaw;
    this.settle(b);
  }

  /** The ramp down (to load) or up (to travel); it folds over a second or so. */
  lowerRamp(down: boolean): void { this.rampTo = down ? 1 : 0; }

  /** The ramp's foot on the ground (world): where a mower must be to be loaded. */
  rampFoot(out: { x: number; z: number }): { x: number; z: number } {
    const back = -DECK_BACK + rampRun();
    out.x = this.x - Math.sin(this.yaw) * back;
    out.z = this.z - Math.cos(this.yaw) * back;
    return out;
  }

  /** Is (x, z) at the ramp's foot (LOAD MOWER can be asked here)? */
  atRamp(x: number, z: number): boolean {
    const f = this.rampFoot({ x: 0, z: 0 });
    return Math.hypot(x - f.x, z - f.z) < LOAD_REACH;
  }

  /** Is there room on the deck for something this long (metres)? */
  roomFor(length: number): boolean { return this.nextPlace(length) !== null; }

  /**
   * LOAD IT: it rolls to the ramp's foot, up the ramp and onto the deck to its place (see the header). `done` is told
   * once it is on. Not while another load or unload goes on, nor without room.
   */
  load(c: Cargo, done?: () => void): LoadOutcome {
    if (this.job) return { ok: false, text: 'Wait: the trailer is busy.' };
    if (c.carried) return { ok: false, text: 'It is already on.' };
    // (a 72" zero-turn or the batwing is wider than a 6 x 12's deck: they need a bigger trailer, later)
    if (c.width > DECK_WIDTH + 0.05) return { ok: false, text: 'Too wide for this trailer: that one needs a bigger trailer.' };
    const at = this.nextPlace(c.length);
    if (at === null) return { ok: false, text: 'No room left on the trailer.' };
    // (into the trailer's frame: from where it stands now, it goes where the trailer goes)
    this.root.updateMatrixWorld(true);
    const start = this.root.worldToLocal(c.root.getWorldPosition(new THREE.Vector3()));
    start.y = 0;
    this.root.add(c.root);
    c.carried = true;
    this.cargo.push({ c, at });
    const foot = new THREE.Vector3(0, 0, DECK_BACK - rampRun()), top = new THREE.Vector3(0, DECK_Y, DECK_BACK);
    const place = new THREE.Vector3(0, DECK_Y, at), tilt = -rampAngle();
    this.job = {
      c, unload: false, leg: 0, t: 0, done, turn: wrap(c.yaw - this.yaw),
      legs: [
        { from: start, to: foot, tiltFrom: 0, tiltTo: 0, seconds: Math.max(0.3, start.distanceTo(foot) / ROLL_SPEED) },
        { from: foot, to: top, tiltFrom: tilt, tiltTo: tilt, seconds: RAMP_LENGTH / ROLL_SPEED },
        { from: top, to: place, tiltFrom: 0, tiltTo: 0, seconds: Math.max(0.3, top.distanceTo(place) / ROLL_SPEED) },
      ],
    };
    this.rampTo = 1;
    return { ok: true, text: '🛻 Rolling it up onto the trailer…' };
  }

  /** UNLOAD the last one loaded: back down the ramp, set down on the ground beyond it. `done` is told with it. */
  unload(done?: (c: Cargo) => void): LoadOutcome {
    if (this.job) return { ok: false, text: 'Wait: the trailer is busy.' };
    const last = this.cargo.pop();
    if (!last) return { ok: false, text: 'Nothing on the trailer.' };
    const c = last.c;
    const place = new THREE.Vector3(0, DECK_Y, last.at), top = new THREE.Vector3(0, DECK_Y, DECK_BACK);
    const foot = new THREE.Vector3(0, 0, DECK_BACK - rampRun()), off = new THREE.Vector3(0, 0, DECK_BACK - rampRun() - 0.4 - c.length / 2);
    const tilt = -rampAngle();
    this.job = {
      c, unload: true, leg: 0, t: 0, done: done ? () => done(c) : undefined, turn: 0,
      legs: [
        { from: place, to: top, tiltFrom: 0, tiltTo: 0, seconds: Math.max(0.3, place.distanceTo(top) / ROLL_SPEED) },
        { from: top, to: foot, tiltFrom: tilt, tiltTo: tilt, seconds: RAMP_LENGTH / ROLL_SPEED },
        { from: foot, to: off, tiltFrom: 0, tiltTo: 0, seconds: Math.max(0.3, foot.distanceTo(off) / ROLL_SPEED) },
      ],
    };
    this.rampTo = 1;
    return { ok: true, text: '🛻 Rolling it off the trailer…' };
  }

  /** Each frame: the ramp folds, a load or unload rolls on. (Call after `follow`.) */
  tick(dt: number): void {
    this.ramp = approach(this.ramp, this.rampTo, RAMP_RATE * dt);
    this.placeRamp();
    const j = this.job;
    if (!j || this.ramp < 1) return; // (the ramp comes all the way down first)
    j.t += dt;
    const leg = j.legs[j.leg];
    const k = Math.min(1, j.t / leg.seconds);
    const r = j.c.root;
    r.position.lerpVectors(leg.from, leg.to, k);
    // (the first leg of a load also turns it from the way it faced to face up the ramp)
    const turn = !j.unload && j.leg === 0 ? j.turn * (1 - k) : 0;
    r.rotation.order = 'YXZ';
    r.rotation.set(leg.tiltFrom + (leg.tiltTo - leg.tiltFrom) * k, turn, 0);
    if (k < 1) return;
    j.leg++; j.t = 0;
    if (j.leg < j.legs.length) return;
    // done: loaded, it stays on the deck (level); unloaded, it goes back into the world, set down where it stopped
    this.job = null;
    if (j.unload) {
      this.root.updateMatrixWorld(true);
      r.getWorldPosition(this.v);
      const world = this.root.parent;
      j.c.carried = false;
      if (world) world.add(r); else r.removeFromParent();
      r.rotation.set(0, 0, 0);
      j.c.setDown(this.v.x, this.v.z, this.yaw);
    } else r.rotation.set(0, 0, 0);
    // (the ramp goes back up once nothing is waiting)
    this.rampTo = 0;
    j.done?.();
  }

  // ---- inside ----

  /** The next place on the deck for something this long: front first, each behind the last (null: no room). */
  private nextPlace(length: number): number | null {
    let front = DECK_FRONT - GAP;
    for (const p of this.cargo) front = Math.min(front, p.at - p.c.length / 2 - GAP);
    const at = front - length / 2;
    return at - length / 2 >= DECK_BACK - 0.05 ? at : null;
  }

  private placeRamp(): void {
    // up: standing upright off the back (its far end up); down: sloping back to the ground (rampAngle below level)
    const up = Math.PI / 2, down = -rampAngle();
    const e = this.ramp * this.ramp * (3 - 2 * this.ramp);
    this.rampObj.rotation.x = up + (down - up) * e;
  }

  /** On the ground: at the axle, its roll from the ground under its tyres, its pitch so the coupler is at `ball`. */
  private settle(ball: { y: number } | null): void {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const gL = this.ground(this.x + c * WHEEL_X, this.z - s * WHEEL_X), gR = this.ground(this.x - c * WHEEL_X, this.z + s * WHEEL_X);
    const g = (gL + gR) / 2;
    // (unhitched, its jack holds the coupler at its usual height over the ground there)
    const cy = ball ? ball.y : this.ground(this.x + s * HITCH_LENGTH, this.z + c * HITCH_LENGTH) + COUPLER_Y;
    const pitch = -Math.atan2(cy - g - COUPLER_Y, HITCH_LENGTH);
    this.root.position.set(this.x, g, this.z);
    this.root.rotation.set(pitch, this.yaw, Math.atan2(gL - gR, 2 * WHEEL_X));
  }
}

/** The ramp's slope down to the ground from the deck (radians below level), and how far back it reaches. */
function rampAngle(): number { return Math.asin(Math.min(0.95, DECK_Y / RAMP_LENGTH)); }
function rampRun(): number { return Math.cos(rampAngle()) * RAMP_LENGTH; }

// ------------------------------------------------------------------------------------------------- cargo adapters

/**
 * A MowerModel (pushed) or a RidingMower as cargo: its size measured from its own model (lying level, facing +z), set
 * down by placing it where it rolled off.
 */
export function mowerCargo(m: MowerModel | RidingMower, ground: (x: number, z: number) => number): Cargo {
  if (m instanceof RidingMower) {
    const r = m;
    return {
      root: r.root, length: r.spec.length, width: r.spec.width,
      get carried() { return r.carried; },
      set carried(v: boolean) { r.carried = v; },
      get yaw() { return r.yaw; },
      setDown(x, z, yaw) { r.setPose(x, z, yaw); },
    };
  }
  const mm = m;
  const size = localSize(mm.root);
  return {
    root: mm.root, length: size.length, width: size.width,
    get carried() { return mm.carried; },
    set carried(v: boolean) { mm.carried = v; },
    get yaw() { return mm.yaw; },
    setDown(x, z, yaw) {
      // (MowerModel.place turns it round y only: its tilt from the ramp is put back first)
      mm.root.rotation.set(0, 0, 0);
      mm.x = x; mm.z = z; // (a set-down is a move, not a roll: its wheels are not turned for it)
      mm.place(x, z, yaw, ground(x, z));
      mm.lastX = x; mm.lastZ = z;
    },
  };
}

/** A model's length (along z) and width (along x), measured lying level at the origin. */
function localSize(root: THREE.Object3D): { length: number; width: number } {
  const pos = root.position.clone(), rot = root.rotation.clone(), parent = root.parent;
  root.removeFromParent();
  root.position.set(0, 0, 0); root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  root.position.copy(pos); root.rotation.copy(rot);
  parent?.add(root);
  root.updateMatrixWorld(true);
  return { length: box.max.z - box.min.z, width: box.max.x - box.min.x };
}

// ------------------------------------------------------------------------------------------------------ the model

/** The frame, the deck, the rails, the fenders, the tongue, coupler and jack: one mesh. Its axle at the origin. */
function frameGeometry(): THREE.BufferGeometry {
  const STEEL = '#3a3f45', GALV = '#9aa1a8', WOOD = '#9b7a55', BLACK = '#141618';
  const p = new Parts();
  const len = DECK_FRONT - DECK_BACK, mid = (DECK_FRONT + DECK_BACK) / 2, half = DECK_WIDTH / 2;
  // the frame: two side channels, cross members, the axle under them
  for (const sx of [-1, 1]) p.box(0.08, 0.12, len, STEEL, sx * (half + 0.04), DECK_Y - 0.1, mid);
  for (let k = 0; k <= 5; k++) p.box(DECK_WIDTH, 0.06, 0.06, STEEL, 0, DECK_Y - 0.12, DECK_BACK + 0.1 + k * (len - 0.2) / 5);
  p.cyl(0.04, WHEEL_X * 2 - 0.1, STEEL, 0, WHEEL_R, 0, 'x', 8);
  for (const sx of [-1, 1]) p.box(0.06, DECK_Y - WHEEL_R - 0.05, 0.6, STEEL, sx * (half - 0.1), (DECK_Y + WHEEL_R) / 2 - 0.05, 0);
  // the deck: planks along it, a hair apart
  const planks = 9, w = DECK_WIDTH / planks;
  for (let i = 0; i < planks; i++) p.box(w - 0.012, 0.04, len, i % 2 ? WOOD : '#a48260', -half + w * (i + 0.5), DECK_Y - 0.02, mid);
  // the side rails: a top tube on uprights, and the fenders over the tyres (outside the rails)
  for (const sx of [-1, 1]) {
    p.box(0.05, 0.05, len, GALV, sx * (half + 0.04), DECK_Y + 0.42, mid);
    for (let k = 0; k <= 4; k++) p.box(0.04, 0.42, 0.04, GALV, sx * (half + 0.04), DECK_Y + 0.21, DECK_BACK + k * len / 4);
    p.box(0.3, 0.03, 0.85, GALV, sx * WHEEL_X, WHEEL_R * 2 + 0.06, 0);
    p.box(0.03, 0.18, 0.85, GALV, sx * (WHEEL_X + 0.15), WHEEL_R * 2 - 0.03, 0);
    p.box(0.1, 0.06, 0.04, '#c8241c', sx * (half - 0.05), DECK_Y - 0.06, DECK_BACK - 0.03);   // the tail lights
  }
  // the front rail across, the A-frame tongue to the coupler, the coupler and its jack stand (wound up when hitched)
  p.box(DECK_WIDTH + 0.08, 0.05, 0.05, GALV, 0, DECK_Y + 0.42, DECK_FRONT);
  for (const sx of [-1, 1]) p.bar([sx * (half + 0.04), DECK_Y - 0.1, DECK_FRONT], [0, COUPLER_Y - 0.02, HITCH_LENGTH - 0.25], 0.04, STEEL);
  p.box(0.1, 0.1, 0.32, STEEL, 0, COUPLER_Y, HITCH_LENGTH - 0.12);
  p.ball(0.06, STEEL, 0, COUPLER_Y, HITCH_LENGTH, 1, 0.8, 1.2, 10);
  p.cyl(0.03, 0.55, BLACK, 0.12, COUPLER_Y - 0.05, HITCH_LENGTH - 0.6, 'y', 8);
  p.cyl(0.05, 0.03, BLACK, 0.12, COUPLER_Y + 0.25, HITCH_LENGTH - 0.6, 'x', 8);
  // the safety chains (two loops to the truck)
  for (const sx of [-1, 1]) p.bar([sx * 0.06, COUPLER_Y - 0.05, HITCH_LENGTH - 0.3], [sx * 0.1, COUPLER_Y - 0.12, HITCH_LENGTH + 0.02], 0.008, GALV, 5);
  return p.build();
}

/** The ramp gate in its own frame: its hinge at the origin, reaching back (-z) RAMP_LENGTH, as wide as the deck. */
function rampGeometry(): THREE.BufferGeometry {
  const GALV = '#9aa1a8', MESH = '#6f767d';
  const p = new Parts();
  const half = DECK_WIDTH / 2 - 0.02, L = RAMP_LENGTH;
  for (const sx of [-1, 1]) p.box(0.05, 0.05, L, GALV, sx * half, 0.025, -L / 2);
  p.box(DECK_WIDTH - 0.04, 0.05, 0.05, GALV, 0, 0.025, -L + 0.025);
  p.cyl(0.03, DECK_WIDTH - 0.04, GALV, 0, 0.02, 0, 'x', 8);
  // the expanded-metal face: slats across (a mower's tyres grip them going up)
  for (let k = 1; k < 12; k++) p.box(DECK_WIDTH - 0.1, 0.02, 0.05, MESH, 0, 0.03, -k * L / 12);
  return p.build();
}

function approach(v: number, to: number, step: number): number { return v < to ? Math.min(to, v + step) : Math.max(to, v - step); }
function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
