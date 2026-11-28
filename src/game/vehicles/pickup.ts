// ============================================================================
// pickup.ts: THE PICKUP TRUCK (Phase 2, 2026-11-28: DEVELOPMENT_PLAN.md B, "then the pickup truck"): its model and its
// driving, the contract's `Driven` (and rider.ts's `Rideable`, so Kimberly or Mark sits in the driver's seat with their
// hands on the wheel, as on the lawn tractor).
//
// THE LOOK: a used mid-size pickup, island-blue (Joshua's favourite colour), from shapes like the mowers: a cab with two
// doors, a long hood, a 6-foot bed with its tailgate, chrome-ish bumpers, a hitch ball at the back for the trailer,
// headlights and tail lights, tinted glass (one see-through mesh), a bench seat and a dash inside, and a steering wheel
// that turns. Real sizes: about 5.4 m long, 1.9 m wide, 3.2 m between the axles, 30" tyres. Left-hand drive (US): the
// driver sits on the left (+x), gets in by the left door.
//
// THE DRIVING, "light-sim" (DEVELOPMENT_PLAN.md B: "a touch of Truck Driving Simulator", not a simulator): a bicycle
// model (turning round the point beside the back axle), the steering wheel turning toward the stick at STEER_RATE and
// back to straight, less lock the faster it goes (steady on the highway, tight in a driveway); speeding up and braking
// at a truck's pace (slower with the trailer on); drag that grows with speed, so it tops out by itself; the body leans a
// little out of turns and squats or dips as it speeds up or brakes (that is most of the "feel"). OFF THE ROAD (C's
// `RoadNetwork.onRoad`, handed in as `onRoad`), on grass and dirt, it is held to OFF_ROAD_TOP.
// ============================================================================
import * as THREE from 'three';
import { GLASS_MATERIAL, MOWER_MATERIAL, Parts, wheelGeometry } from '../mowers/parts';
import type { RideSpec, Roller } from '../mowers/model';
import { steeringWheel, wheel } from '../mowers/riders';
import type { Rideable } from '../mowers/rider';

// ---- TUNE HERE (starting points for Joshua's phone) ----------------------------------------------------------------
/** Top speed (m/s: 27 is about 60 mph, Kūhiō Hwy's fastest), backing up, and off the road. */
export const TOP_SPEED = 27;
export const REVERSE_TOP = 6;
export const OFF_ROAD_TOP = 9;
/** Speeding up (m/s each second at a standstill: less as it goes faster), braking, rolling to a stop by itself. */
export const ACCEL = 3.2;
export const BRAKE = 8;
export const ROLL_DRAG = 0.5;
/** With the trailer on (and a mower on it): this share of the speeding up. */
export const TOWING_ACCEL = 0.7;
/** The front wheels' full lock (radians: 34 degrees), how fast the wheel gets there, and the lock left at top speed. */
export const MAX_STEER = 0.6;
export const STEER_RATE = 1.3;
export const STEER_AT_TOP = 0.12;
/** The steering wheel turns this far at full lock (radians each way: a real one turns about 1.5 times). */
export const WHEEL_LOCK = 3;
/** The body's lean out of a turn (radians per m/s² sideways) and its squat / dip (per m/s² ahead). */
export const LEAN = 0.012;
export const SQUAT = 0.008;
// --------------------------------------------------------------------------------------------------------------------

const BLUE = '#2f6fa8', DARK = '#1f2226', BLACK = '#141618', CHROME = '#c9ced3', GREY = '#5b6168', SEAT = '#3a3530';
/** The axles: front and back of the machine's middle (metres), the wheels' radius and track. */
const FZ = 1.6, RZ = -1.6, WR = 0.38, WX = 0.8;
/** The hitch ball behind the back bumper (local), where the trailer's coupler sits. */
export const HITCH: readonly [number, number, number] = [0, 0.5, -2.98];

export class Pickup implements Rideable {
  readonly root = new THREE.Group();
  readonly spec: RideSpec;
  x = 0; z = 0; yaw = 0; speed = 0;
  readonly seat: { readonly x: number; readonly y: number; readonly z: number };
  /** Is (x, z) on a road (C's network)? Unset: everywhere counts as road. */
  onRoad: ((x: number, z: number) => boolean) | null = null;
  /** A spot it can't drive into (a house, a tree), from the game. */
  blocked: ((x: number, z: number) => boolean) | null = null;
  /** A trailer is hitched on (it speeds up more slowly). */
  towing = false;
  /** Someone drives it this frame (its engine runs), or auto-travel does. */
  driven = false;
  private steerAngle = 0;
  private lean = 0;
  private squat = 0;
  private lastSpeed = 0;
  private readonly front: Roller[] = [];
  private readonly wheels: Roller[] = [];
  private readonly wheelSpin: THREE.Object3D;
  private readonly body: THREE.Object3D;
  private readonly hitchV = new THREE.Vector3();

  constructor(private readonly ground: (x: number, z: number) => number) {
    this.root.rotation.order = 'YXZ';
    const geo = wheelGeometry(WR, 0.26, BLACK, GREY, CHROME);
    for (const sx of [-1, 1]) {
      const f = wheel(this.root, geo, sx * WX, WR, FZ, WR);
      this.front.push(f);
      this.wheels.push(f, wheel(this.root, geo, sx * WX, WR, RZ, WR));
    }
    // (the body is its own group so it can lean and squat on its springs while the wheels stay on the ground)
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.body.add(new THREE.Mesh(bodyGeometry(), MOWER_MATERIAL));
    const glass = new THREE.Mesh(glassGeometry(), GLASS_MATERIAL);
    glass.renderOrder = 2;
    this.body.add(glass);
    const hips: [number, number, number] = [0.4, 1.02, 0.1];
    this.spec = {
      steering: 'wheel', stance: 'sit', seat: hips,
      wheel: { centre: [0.4, 1.3, 0.62], radius: 0.19, rim: 0.017, tilt: 0.42, lock: WHEEL_LOCK },
      door: [1.45, 0.25], wheelbase: FZ - RZ, track: WX * 2, deckZ: 0, deckWidth: 0, length: 5.45, width: 1.9,
    };
    this.seat = { x: hips[0], y: hips[1], z: hips[2] };
    this.wheelSpin = steeringWheel(this.body, this.spec, DARK, BLACK);
  }

  get controls(): { readonly wheel?: THREE.Object3D } { return { wheel: this.wheelSpin }; }

  /** Put it somewhere at once, standing still (parked at home, a saved game, the end of an auto-travel). */
  setPose(x: number, z: number, yaw: number): void {
    this.x = x; this.z = z; this.yaw = yaw; this.speed = 0;
    this.settle(1, 0, 0);
  }

  doorSpot(out: { x: number; z: number }): void {
    const [dx, dz] = this.spec.door, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    out.x = this.x + dx * c + dz * s;
    out.z = this.z - dx * s + dz * c;
  }

  /** The hitch ball (world), where a trailer's coupler goes (trailer.ts follows it). */
  hitchPoint(out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    this.root.updateMatrixWorld(true);
    this.hitchV.set(HITCH[0], HITCH[1], HITCH[2]).applyMatrix4(this.root.matrixWorld);
    out.x = this.hitchV.x; out.y = this.hitchV.y; out.z = this.hitchV.z;
    return out;
  }

  /** The stick, each frame it is driven: `steer` -1 left .. 1 right, `throttle` -1 back / brake .. 1 forward. */
  drive(dt: number, steer: number, throttle: number): void {
    this.driven = true;
    steer = Math.max(-1, Math.min(1, steer)); throttle = Math.max(-1, Math.min(1, throttle));
    const off = this.onRoad ? !this.onRoad(this.x, this.z) : false;
    const top = off ? OFF_ROAD_TOP : TOP_SPEED;
    // the wheel toward the stick: less lock the faster (steady on the highway), back to straight when let go
    const atSpeed = Math.min(1, Math.abs(this.speed) / TOP_SPEED);
    const lock = MAX_STEER * (1 - (1 - STEER_AT_TOP) * atSpeed);
    this.steerAngle = approach(this.steerAngle, steer * lock, STEER_RATE * dt * (steer === 0 ? 1.5 : 1));
    // the throttle: forward speeds up (less hard near the top, slower towing); back brakes, then reverses once stopped
    const accel = ACCEL * (this.towing ? TOWING_ACCEL : 1);
    if (throttle > 0) {
      if (this.speed < 0) this.speed = Math.min(0, this.speed + BRAKE * throttle * dt);
      else this.speed += accel * throttle * (1 - this.speed / top) * dt;
    } else if (throttle < 0) {
      if (this.speed > 0.05) this.speed = Math.max(0, this.speed + BRAKE * throttle * dt);
      else this.speed = Math.max(-REVERSE_TOP, this.speed + accel * 0.6 * throttle * dt);
    }
    this.step(dt, top, throttle === 0);
  }

  /** Each frame, driven or not: it rolls to a stop with nobody on the pedal; it sits on its springs; the wheels turn. */
  tick(dt: number): void {
    if (!this.driven) {
      this.steerAngle = approach(this.steerAngle, 0, STEER_RATE * dt);
      if (this.speed !== 0) this.step(dt, TOP_SPEED, true);
      else this.settle(dt, 0, 0);
    }
    this.driven = false;
  }

  /**
   * Auto-travel moves it (travel.ts): put it at (x, z) facing `yaw`, having gone at `speed`, the wheels rolled by how far
   * it went and steered by how fast it turned (so it looks driven).
   */
  autoPose(dt: number, x: number, z: number, yaw: number, speed: number): void {
    const moved = Math.hypot(x - this.x, z - this.z);
    const turn = wrap(yaw - this.yaw);
    if (moved > 1e-4 && moved < 50) this.steerAngle = Math.max(-MAX_STEER, Math.min(MAX_STEER, -Math.atan(turn * this.spec.wheelbase / moved)));
    if (moved < 50) for (const r of this.wheels) r.obj.rotation.x += moved / r.radius;
    this.x = x; this.z = z; this.yaw = yaw; this.speed = speed;
    this.driven = true;
    this.settle(dt, 0, 0);
  }

  // ---- inside ----

  /** Drag, then move (the bicycle), then settle on the ground. */
  private step(dt: number, top: number, coasting: boolean): void {
    // (rolling drag with the foot off the pedals (the throttle's own curve tops it out otherwise); past the top, off the
    //  road say, it slows down to it hard)
    const over = Math.abs(this.speed) > top;
    const drag = (coasting || over ? ROLL_DRAG : 0) * Math.sign(this.speed) * (over ? 4 : 1);
    if (Math.abs(this.speed) <= Math.abs(drag * dt)) this.speed = 0; else this.speed -= drag * dt;
    const w = -this.speed * Math.tan(this.steerAngle) / this.spec.wheelbase;
    const yaw = this.yaw + w * dt;
    const nx = this.x + Math.sin(yaw) * this.speed * dt, nz = this.z + Math.cos(yaw) * this.speed * dt;
    if (this.blocked && this.blocked(nx, nz)) { this.speed = 0; this.settle(dt, 0, 0); return; }
    for (const r of this.wheels) r.obj.rotation.x += (this.speed * dt) / r.radius;
    this.x = nx; this.z = nz; this.yaw = yaw;
    // (sideways and ahead accelerations, for the body's lean and squat)
    const side = this.speed * w, ahead = (this.speed - this.lastSpeed) / Math.max(dt, 1e-3);
    this.lastSpeed = this.speed;
    this.settle(dt, side, ahead);
  }

  /** On the ground under its four wheels (pitch, roll), the body leaning on its springs, the front wheels and the wheel. */
  private settle(dt: number, side: number, ahead: number): void {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const L = this.spec.wheelbase / 2;
    const gF = this.ground(this.x + s * L, this.z + c * L), gB = this.ground(this.x - s * L, this.z - c * L);
    const gL = this.ground(this.x + c * WX, this.z - s * WX), gR = this.ground(this.x - c * WX, this.z + s * WX);
    this.root.position.set(this.x, (gF + gB + gL + gR) / 4, this.z);
    this.root.rotation.set(-Math.atan2(gF - gB, 2 * L), this.yaw, Math.atan2(gL - gR, 2 * WX));
    // the body on its springs: out of a turn (turning toward -x leans it toward +x), squatting as it speeds up
    const k = 1 - Math.exp(-dt * 5);
    this.lean += (Math.max(-0.06, Math.min(0.06, side * LEAN)) - this.lean) * k;
    this.squat += (Math.max(-0.04, Math.min(0.04, ahead * SQUAT)) - this.squat) * k;
    // (a turn round z by a negative angle tips its top toward +x; round x by a negative angle lifts its nose)
    this.body.rotation.set(-this.squat, 0, this.lean);
    for (const r of this.front) r.obj.rotation.y = -this.steerAngle;
    this.wheelSpin.rotation.z = -(this.steerAngle / MAX_STEER) * WHEEL_LOCK;
  }
}

/** The truck's body (everything but the wheels and the glass), its own frame: +z ahead, the driver on +x. */
function bodyGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  // the frame and the underside
  for (const sx of [-1, 1]) p.box(0.1, 0.18, 5.2, BLACK, sx * 0.45, 0.48, -0.15);
  // the hood and the front: wings over the front wheels, the grille, the headlights, the bumper
  p.box(1.84, 0.5, 1.5, BLUE, 0, 0.92, 1.78);
  p.box(1.7, 0.08, 1.45, BLUE, 0, 1.2, 1.76, 0.06);
  p.box(1.5, 0.36, 0.05, DARK, 0, 0.9, 2.55);
  for (let k = 0; k < 3; k++) p.box(1.4, 0.03, 0.06, CHROME, 0, 0.8 + k * 0.1, 2.57);
  for (const sx of [-1, 1]) {
    p.box(0.28, 0.14, 0.05, '#fff6d8', sx * 0.72, 1.0, 2.56);
    p.box(0.1, 0.05, 0.05, '#ffb000', sx * 0.84, 0.86, 2.56);
  }
  p.box(1.94, 0.2, 0.16, CHROME, 0, 0.58, 2.6);
  // the cab: its lower body, the pillars and roof (the glass fills between them: glassGeometry), the doors' lines and handles
  p.box(1.84, 0.62, 1.55, BLUE, 0, 0.98, 0.3);
  p.box(1.76, 0.07, 1.25, BLUE, 0, 1.97, 0.18);
  for (const sx of [-1, 1]) {
    p.bar([sx * 0.88, 1.28, 1.06], [sx * 0.84, 1.95, 0.72], 0.04, BLUE);    // the A pillars
    p.box(0.06, 0.68, 0.12, BLUE, sx * 0.88, 1.62, -0.45);                  // the B/C pillar
    p.box(0.02, 0.6, 0.01, DARK, sx * 0.925, 0.98, -0.05);                  // the door's back edge
    p.box(0.03, 0.03, 0.14, CHROME, sx * 0.93, 1.2, -0.15);                 // its handle
    p.box(0.05, 0.12, 0.16, DARK, sx * 0.97, 1.36, 0.95);                   // the mirror
  }
  p.box(1.8, 0.08, 0.1, BLUE, 0, 1.3, 1.06);                                 // under the windscreen
  // inside: the bench seat (its cushion's top at the driver's hips), its back, the dash, the floor
  p.box(1.5, 0.14, 0.55, SEAT, 0, 0.95, 0.12);
  p.box(1.5, 0.6, 0.14, SEAT, 0, 1.3, -0.25, -0.12);
  p.box(1.7, 0.25, 0.35, DARK, 0, 1.15, 0.85);
  p.box(1.7, 0.04, 1.0, BLACK, 0, 0.5, 0.5);
  // the bed: its floor, sides, front, tailgate; the wheel arches, the tail lights, the back bumper and the hitch
  p.box(1.6, 0.06, 2.35, BLACK, 0, 0.82, -1.68);
  for (const sx of [-1, 1]) {
    p.box(0.12, 0.42, 2.4, BLUE, sx * 0.86, 1.03, -1.68);
    p.box(0.04, 0.04, 2.4, DARK, sx * 0.86, 1.25, -1.68);
    p.box(0.08, 0.26, 0.08, '#c8241c', sx * 0.86, 1.06, -2.86);
    p.cyl(WR + 0.06, 0.2, BLUE, sx * WX, WR, RZ, 'x', 14);                 // (the arch over the back tyre)
    p.cyl(WR + 0.06, 0.2, BLUE, sx * WX, WR, FZ, 'x', 14);                 // (and the front one's)
  }
  p.box(1.7, 0.42, 0.1, BLUE, 0, 1.03, -0.47);
  p.box(1.62, 0.42, 0.06, BLUE, 0, 1.03, -2.86);
  p.box(0.4, 0.04, 0.02, CHROME, 0, 1.18, -2.9);
  p.box(1.9, 0.16, 0.16, CHROME, 0, 0.6, -2.92);
  // the hitch: the receiver, the ball mount and the ball (HITCH)
  p.box(0.08, 0.08, 0.25, DARK, 0, 0.47, -2.9);
  p.cyl(0.026, 0.06, CHROME, HITCH[0], HITCH[1] - 0.02, HITCH[2], 'y', 10);
  p.ball(0.03, CHROME, HITCH[0], HITCH[1] + 0.02, HITCH[2]);
  return p.build();
}

/** The windows: windscreen, side windows, back window, as one see-through mesh. */
function glassGeometry(): THREE.BufferGeometry {
  const p = new Parts();
  p.box(1.66, 0.75, 0.02, '#ffffff', 0, 1.62, 0.9, -0.48);
  for (const sx of [-1, 1]) p.box(0.02, 0.62, 1.15, '#ffffff', sx * 0.88, 1.62, 0.25);
  p.box(1.6, 0.5, 0.02, '#ffffff', 0, 1.62, -0.48);
  return p.build();
}

function approach(v: number, to: number, step: number): number { return v < to ? Math.min(to, v + step) : Math.max(to, v - step); }
function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
