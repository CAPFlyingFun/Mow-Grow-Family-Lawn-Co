// ============================================================================
// riding.ts: DRIVING A RIDDEN MOWER (Phase 2, 2026-11-28: DEVELOPMENT_PLAN.md B, "Riding mowers driven").
//
// `RidingMower` wraps a MowerModel whose kind is ridden (model.ts `ride`) and is the contract's `Driven`: the game hands
// it the MOVE stick each frame (`drive(dt, steer, throttle)`), it moves, its wheels roll, its controls move with the stick,
// and its deck says what it swept (`sweep()`) for the lawn's cut. Two ways to steer, as the real machines:
//
//   CAR STEERING (lawn tractor, batwing): the stick's sideways is the steering wheel. The front wheels turn toward it
//     (at most MAX_STEER, a little less the faster it goes), not at once but at STEER_RATE, and back to straight when
//     the stick lets go. It turns round the point beside its back axle (a bicycle model: turning rate = speed x
//     tan(steer) / wheelbase), so it cannot turn standing still, as a real tractor can't.
//   LEVERS (zero-turns, Cloud Nine, stand-on): each drive tyre has its own lever. The stick is mixed into the two: up
//     pushes both forward, sideways pushes one forward and pulls the other back, so with the stick only sideways IT
//     SPINS ON THE SPOT, as a zero-turn does. Each side's speed follows its lever after a short hydraulic lag (HYDRO_LAG),
//     and the spin is held to MAX_SPIN (a real one turns right round in about 2.5 s).
//
// Speeds: up to the mower's top speed now (its kind, engine upgrades worked in), back up at REVERSE_SHARE of it.
// SLOPES: the tires upgrade's `slopeLimitDeg` (upgrades.ts) is how steep it will climb or cross: past it, it will not go
// further up that way (the wheels slip: `tooSteep` says so for a notice), but it can always turn away or back down.
// It SITS ON THE GROUND: each frame its pitch and roll follow the ground under its wheels (`tick`).
// Keeping off houses and trees is the game's (`blocked`, a test the integrator hands in: D's lots' obstacles).
//
// `RobotMower` (the robot) drives itself along a path (F's MowPlan `path`): no seat, no stick.
// ============================================================================
import * as THREE from 'three';
import type { Driven, XZ } from '../contracts';
import type { MowerModel, RideParts, RideSpec } from './model';
import { SEAT_BACK, SEAT_TOP } from './riders';

// ---- TUNE HERE (starting points for Joshua's phone) ----------------------------------------------------------------
/** Car steering: the front wheels' full lock (radians: 35 degrees), and how fast they get there (radians a second). */
export const MAX_STEER = 0.61;
export const STEER_RATE = 1.6;
/** ...and at full speed only this share of the lock (steady at speed, tight when slow). */
export const STEER_AT_SPEED = 0.55;
/** Speeding up and slowing down (m/s each second): the throttle, the brake (stick the other way), coasting. */
export const ACCEL = 1.6;
export const BRAKE = 4;
export const COAST = 1.8;
/** Backing up: this share of the top speed. */
export const REVERSE_SHARE = 0.45;
/** Levers: how the sideways stick is mixed into them, the hydraulics' lag (seconds), the fastest spin (radians a s). */
export const LEVER_TURN_MIX = 0.6;
export const HYDRO_LAG = 0.25;
export const MAX_SPIN = 2.5;
/** How far each lever swings forward at full (radians), and the steering wheel turns at full lock: RideSpec `lock`. */
export const LEVER_SWING = 0.32;
/** The batwing's wings fold up this far (radians) when folded (1). */
export const WING_FOLD = 1.45;
// --------------------------------------------------------------------------------------------------------------------

/** A spot the game says can't be driven into (a house, a fence, a tree's trunk). */
export type Blocked = (x: number, z: number) => boolean;

/** What the deck swept since the last `sweep()`: from (x0, z0) to (x1, z1), this wide (the lawn's `cut`). */
export interface Sweep { x0: number; z0: number; x1: number; z1: number; width: number }

export class RidingMower implements Driven {
  readonly root: THREE.Object3D;
  readonly spec: RideSpec;
  x = 0; z = 0; yaw = 0;
  /** m/s along its way (back is negative). */
  speed = 0;
  /** Its turning now (radians a second, + toward +x). */
  turnRate = 0;
  /** It was asked to climb (or cross) past its slope limit this frame. */
  tooSteep = false;
  /** The game's test for what it can't drive into (null: nothing). */
  blocked: Blocked | null = null;
  /** Someone is driving it (its engine runs). */
  driven = false;
  /** It is on a trailer (vehicles/trailer.ts carries it): it does not move or settle by itself then. */
  carried = false;
  /** The seat (local to root): where the hips rest, or (stand-on) the platform under the feet. */
  readonly seat: { readonly x: number; readonly y: number; readonly z: number };
  private steerAngle = 0;
  /** The levers' commands now (-1 back .. 1 forward), after the hydraulics' lag, left (+x) and right. */
  private leverL = 0;
  private leverR = 0;
  private readonly parts: RideParts;
  private pitch = 0;
  private roll = 0;
  private fold = 0;
  private foldTo = 0;
  private readonly lastDeck = { x: 0, z: 0 };
  private readonly out: Sweep = { x0: 0, z0: 0, x1: 0, z1: 0, width: 0 };

  constructor(readonly model: MowerModel, private readonly ground: (x: number, z: number) => number) {
    if (!model.ride) throw new Error(`riding.ts: the ${model.kind.name} is not ridden`);
    this.parts = model.ride;
    this.spec = model.ride.spec;
    this.root = model.root;
    // (turned first round y, then tipped: so pitch and roll are about its own, turned axes)
    this.root.rotation.order = 'YXZ';
    const [sx, sy, sz] = this.spec.seat;
    this.seat = { x: sx, y: sy, z: sz };
    this.x = model.x; this.z = model.z; this.yaw = model.yaw;
    this.deckCentre(this.lastDeck);
  }

  /** Its steering wheel or levers, as the model turns them (rider.ts puts the hands on them). */
  get controls(): { readonly wheel?: THREE.Object3D; readonly levers?: readonly [THREE.Object3D, THREE.Object3D] } {
    return { wheel: this.parts.wheel, levers: this.parts.levers };
  }

  /** Its top speed now (m/s: the kind's, engine upgrades in). */
  get topSpeed(): number { return this.model.kind.topSpeed; }

  /** Put it somewhere at once (parked, taken off a trailer, a saved game): standing still, its deck's sweep restarted. */
  setPose(x: number, z: number, yaw: number): void {
    this.x = x; this.z = z; this.yaw = yaw;
    this.speed = 0; this.turnRate = 0;
    this.leverL = this.leverR = 0;
    this.model.place(x, z, yaw, this.ground(x, z));
    this.settle(1);
    this.deckCentre(this.lastDeck);
  }

  /** Where you get on and off (world): beside it, on its left (RideSpec `door`). */
  doorSpot(out: { x: number; z: number }): void {
    const [dx, dz] = this.spec.door;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    out.x = this.x + dx * c + dz * s;
    out.z = this.z - dx * s + dz * c;
  }

  /**
   * THE STICK, each frame it is driven: `steer` -1 left .. 1 right, `throttle` -1 back .. 1 forward. (The stick's up is
   * ahead of the machine, whatever the camera: you drive it as you sit on it.)
   */
  drive(dt: number, steer: number, throttle: number): void {
    this.driven = true;
    steer = clamp(steer, -1, 1); throttle = clamp(throttle, -1, 1);
    const top = this.topSpeed;
    let v: number, w: number;
    if (this.spec.steering === 'wheel') {
      // the front wheels go toward the stick (less lock at speed), at STEER_RATE
      const share = 1 - (1 - STEER_AT_SPEED) * Math.min(1, Math.abs(this.speed) / Math.max(0.1, top));
      this.steerAngle = approach(this.steerAngle, steer * MAX_STEER * share, STEER_RATE * dt);
      // speed: toward the throttle's, quicker when braking (the stick against the way it goes) than speeding up
      const want = throttle >= 0 ? throttle * top : throttle * top * REVERSE_SHARE;
      const rate = throttle === 0 ? COAST : Math.sign(want - this.speed) !== Math.sign(this.speed) && this.speed !== 0 ? BRAKE : ACCEL;
      this.speed = approach(this.speed, want, rate * dt);
      v = this.speed;
      // (a bicycle: turning round the point beside the back axle; steering right turns toward -x: yaw goes down)
      w = -v * Math.tan(this.steerAngle) / this.spec.wheelbase;
    } else {
      // the two levers: the stick mixed into them (backing up is slower: REVERSE_SHARE of the throttle, but the turning
      // part is the same both ways, so the stick only sideways spins it exactly on the spot), after the hydraulics' lag
      const common = throttle < 0 ? throttle * REVERSE_SHARE : throttle, mix = steer * LEVER_TURN_MIX;
      const wantL = clamp(common + mix, -1, 1), wantR = clamp(common - mix, -1, 1);
      const k = 1 - Math.exp(-dt / HYDRO_LAG);
      this.leverL += (wantL - this.leverL) * k;
      this.leverR += (wantR - this.leverR) * k;
      const vl = this.leverL * top, vr = this.leverR * top;
      v = (vl + vr) / 2;
      // (the left tyre faster than the right turns it toward the right, -x: yaw goes down)
      w = clamp((vr - vl) / this.spec.track, -MAX_SPIN, MAX_SPIN);
      this.speed = v;
    }
    this.move(dt, v, w);
  }

  /** Each frame, driven or not: not driven it rolls to a stop; the wheels, controls, engine and its lean on the ground. */
  tick(dt: number): void {
    if (this.carried) { this.model.runningOverride = false; this.model.tick(dt); this.driven = false; return; }
    if (!this.driven) {
      // nobody on it: it coasts to a stop, its levers come back to neutral, its wheels straighten
      this.speed = approach(this.speed, 0, BRAKE * dt);
      this.leverL = approach(this.leverL, 0, dt * 4); this.leverR = approach(this.leverR, 0, dt * 4);
      this.steerAngle = approach(this.steerAngle, 0, STEER_RATE * dt);
      if (this.speed !== 0) this.move(dt, this.speed, -this.speed * Math.tan(this.steerAngle) / this.spec.wheelbase);
    }
    this.model.runningOverride = this.driven;
    this.model.tick(dt);
    this.settle(dt);
    this.animate(dt);
    this.driven = false; // (it must be driven again next frame to stay driven)
  }

  /** The middle of its deck (world), where it cuts. */
  deckCentre(out: { x: number; z: number }): { x: number; z: number } {
    out.x = this.x + Math.sin(this.yaw) * this.spec.deckZ;
    out.z = this.z + Math.cos(this.yaw) * this.spec.deckZ;
    return out;
  }

  /** The deck's cutting line across, its two ends (world): A on its left (+x), B on its right. */
  deckLine(outA: { x: number; z: number }, outB: { x: number; z: number }): void {
    this.deckCentre(outA);
    const half = this.model.kind.cutWidth / 2, c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    outB.x = outA.x - c * half; outB.z = outA.z + s * half;
    outA.x += c * half; outA.z -= s * half;
  }

  /**
   * WHAT THE DECK SWEPT since the last call (the game cuts each lawn under it with this): from where its deck's middle
   * was to where it is, as wide as its cut (the kind's, blades upgrades in). The same object each time.
   */
  sweep(): Sweep {
    const o = this.out;
    o.x0 = this.lastDeck.x; o.z0 = this.lastDeck.z;
    this.deckCentre(this.lastDeck);
    o.x1 = this.lastDeck.x; o.z1 = this.lastDeck.z;
    o.width = this.model.kind.cutWidth;
    return o;
  }

  /** The batwing's wings: up to travel (true) or down to mow (false); they swing there over a second or so. */
  foldWings(up: boolean): void { this.foldTo = up ? 1 : 0; }
  get wingsFolded(): boolean { return this.fold > 0.99; }

  /** What it carries on a trailer (vehicles/trailer.ts `Cargo`): its size, and setting it down where it rolls off. */
  get length(): number { return this.spec.length; }
  get width(): number { return this.spec.width; }

  // ---- inside ----

  /** Move by speed v (m/s) and turning w (radians a second) for dt, unless the slope or the game's `blocked` say no. */
  private move(dt: number, v: number, w: number): void {
    this.tooSteep = false;
    const yaw = this.yaw + w * dt;
    let nx = this.x + Math.sin(yaw) * v * dt, nz = this.z + Math.cos(yaw) * v * dt;
    // too steep that way: no further UP (it can still turn and come down)
    if (v !== 0 && this.climbTooSteep(nx, nz)) { nx = this.x; nz = this.z; this.tooSteep = true; this.speed *= 0.5; }
    if (this.blocked && (nx !== this.x || nz !== this.z) && this.blocked(nx, nz)) { nx = this.x; nz = this.z; this.speed = 0; }
    this.turnRate = w;
    // the wheels roll: each side by how far it went (a zero-turn spinning rolls them opposite ways)
    const moved = (nx - this.x) * Math.sin(yaw) + (nz - this.z) * Math.cos(yaw);
    const half = this.spec.track / 2;
    // (turning toward -x, w < 0, the left side (+x) goes further: it is on the outside of the turn)
    const dl = moved - w * dt * half, dr = moved + w * dt * half;
    for (const r of this.parts.leftWheels) r.obj.rotation.x += dl / r.radius;
    for (const r of this.parts.rightWheels) r.obj.rotation.x += dr / r.radius;
    this.x = nx; this.z = nz; this.yaw = yaw;
    this.model.place(nx, nz, yaw, this.ground(nx, nz));
  }

  /** Would going to (nx, nz) climb (up or across) past its slope limit? Going down or onto gentler ground is always fine. */
  private climbTooSteep(nx: number, nz: number): boolean {
    const limit = Math.tan((this.model.kind.slopeLimitDeg * Math.PI) / 180);
    const d = Math.hypot(nx - this.x, nz - this.z);
    if (d < 1e-6) return false;
    // (the slope ahead over half its wheelbase, measured from here: up past the limit is too steep)
    const L = Math.max(0.5, this.spec.wheelbase / 2);
    const ux = (nx - this.x) / d, uz = (nz - this.z) / d;
    const g0 = this.ground(this.x, this.z);
    const up = (this.ground(this.x + ux * L, this.z + uz * L) - g0) / L;
    if (up > limit) return true;
    // (across: tipping sideways, a little more is allowed than up; only when it would get worse)
    const side = Math.abs(this.ground(this.x - uz * L, this.z + ux * L) - this.ground(this.x + uz * L, this.z - ux * L)) / (2 * L);
    const sideNext = Math.abs(this.ground(nx - uz * L, nz + ux * L) - this.ground(nx + uz * L, nz - ux * L)) / (2 * L);
    return sideNext > limit * 1.25 && sideNext > side;
  }

  /** Its lean: pitch and roll eased toward the ground under its wheels (a heavy machine settles, it does not jitter). */
  private settle(dt: number): void {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const L = this.spec.wheelbase / 2, T = this.spec.track / 2;
    const gF = this.ground(this.x + s * L, this.z + c * L), gB = this.ground(this.x - s * L, this.z - c * L);
    const gL = this.ground(this.x + c * T, this.z - s * T), gR = this.ground(this.x - c * T, this.z + s * T);
    // (nose up when its front is higher: a turn round x by a negative angle lifts +z; its left up: round z, positive)
    const pitch = -Math.atan2(gF - gB, 2 * L), roll = Math.atan2(gL - gR, 2 * T);
    const k = 1 - Math.exp(-dt * 12);
    this.pitch += (pitch - this.pitch) * k;
    this.roll += (roll - this.roll) * k;
    this.root.position.y = (gF + gB + gL + gR) / 4;
    this.root.rotation.set(this.pitch, this.yaw, this.roll);
  }

  /** The front wheels steer, the casters trail, the steering wheel and the levers move, the batwing's wings fold. */
  private animate(dt: number): void {
    const p = this.parts;
    // (steering right, a positive angle, turns the wheels toward -x: round y, negative)
    for (const o of p.steerPivots) o.rotation.y = -this.steerAngle;
    // (casters trail behind their pivots: each wheel turns to point the way its own spot on the machine is going: ahead
    //  at `speed`, and sideways as it turns, faster the further ahead of the middle it is: spinning on the spot, across)
    for (const o of p.casters) {
      const vz = this.speed, vx = this.turnRate * o.position.z;
      if (Math.abs(vz) + Math.abs(vx) < 0.05) continue;
      o.rotation.y += wrap(Math.atan2(vx, vz) - o.rotation.y) * (1 - Math.exp(-dt * 6));
    }
    if (p.wheel && this.spec.wheel) p.wheel.rotation.z = -(this.steerAngle / MAX_STEER) * this.spec.wheel.lock;
    if (p.levers) { p.levers[0].rotation.x = this.leverL * LEVER_SWING; p.levers[1].rotation.x = this.leverR * LEVER_SWING; }
    if (p.wings) {
      this.fold = approach(this.fold, this.foldTo, dt * 0.8);
      p.wings[0].rotation.z = this.fold * WING_FOLD;   // (the left wing (+x) folds up: round z, positive)
      p.wings[1].rotation.z = -this.fold * WING_FOLD;
    }
  }
}

/**
 * WHERE A BODY'S FEET GO ON IT (local to root): sitting, SEAT_BACK ahead of where the hips rest and SEAT_TOP under them
 * (GDM's sit: riders.ts builds the footboards there); standing (stand-on), the platform spot itself. `seatFor` is the
 * body's own (GDM `seatFor()`: its top and back), when it has one.
 */
export function floorLocal(spec: RideSpec, seatFor?: { top: number; back: number }): { x: number; y: number; z: number } {
  const [x, y, z] = spec.seat;
  if (spec.stance === 'stand') return { x, y, z };
  const top = seatFor?.top ?? SEAT_TOP, back = seatFor?.back ?? SEAT_BACK;
  return { x, y: y - top, z: z + back };
}

// ---------------------------------------------------------------------------------------------------- the robot

/**
 * THE ROBOT MOWER, mowing by itself: it follows a path (F's mowing planner's `MowPlan.path`, or any points) at its own
 * speed, turning toward each next point, cutting as it goes (`sweep()`, as a ridden one). No seat: nobody rides it.
 */
export class RobotMower {
  x = 0; z = 0; yaw = 0; speed = 0;
  private path: readonly XZ[] = [];
  private next = 0;
  private readonly last = { x: 0, z: 0 };
  private readonly out: Sweep = { x0: 0, z0: 0, x1: 0, z1: 0, width: 0 };
  /** Turning, radians a second (a robot turns on the spot at the end of each stripe). */
  static readonly TURN = 2.2;

  constructor(readonly model: MowerModel, private readonly ground: (x: number, z: number) => number) {
    this.x = model.x; this.z = model.z; this.yaw = model.yaw;
    this.last.x = this.x; this.last.z = this.z;
  }

  /** Mow along these points (from the first), or stop (empty). */
  follow(path: readonly XZ[]): void { this.path = path; this.next = 0; }
  /** It has a path and has not finished it. */
  get busy(): boolean { return this.next < this.path.length; }
  /** How far along its path it is (0..1). */
  get progress(): number { return this.path.length ? this.next / this.path.length : 0; }

  tick(dt: number): void {
    this.model.runningOverride = this.busy;
    if (this.busy) {
      const p = this.path[this.next];
      const dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz);
      if (d < 0.15) this.next++;
      else {
        const want = Math.atan2(dx, dz), turn = wrap(want - this.yaw);
        const step = RobotMower.TURN * dt;
        this.yaw += Math.abs(turn) <= step ? turn : Math.sign(turn) * step;
        // (it drives on only once it faces nearly the right way: a robot turns on the spot)
        this.speed = Math.abs(turn) < 0.3 ? this.model.kind.topSpeed : 0;
        const go = Math.min(d, this.speed * dt);
        this.x += Math.sin(this.yaw) * go; this.z += Math.cos(this.yaw) * go;
      }
    } else this.speed = 0;
    this.model.place(this.x, this.z, this.yaw, this.ground(this.x, this.z));
    this.model.tick(dt);
  }

  /** What it swept since the last call (as RidingMower.sweep). */
  sweep(): Sweep {
    const o = this.out;
    o.x0 = this.last.x; o.z0 = this.last.z; o.x1 = this.x; o.z1 = this.z;
    this.last.x = this.x; this.last.z = this.z;
    o.width = this.model.kind.cutWidth;
    return o;
  }
}

function clamp(v: number, a: number, b: number): number { return v < a ? a : v > b ? b : v; }
function approach(v: number, to: number, step: number): number { return v < to ? Math.min(to, v + step) : Math.max(to, v - step); }
function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
