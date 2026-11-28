// ============================================================================
// rider.ts: SITTING KIMBERLY OR MARK ON SOMETHING THEY DRIVE (a riding mower, the pickup), their hands on its controls.
//
// Made from GDM's own pieces, used as GDM uses them:
//   SITTING   GDM's bodies sit down onto a seat behind them (`sitFor(seconds, open)`, asked each frame to stay seated,
//             as GDM's home minds keep a body on a sofa: homeMindBody.ts `sitFor(SIT_AHEAD, true)`), their hips coming to
//             rest `seatFor().top` over their floor and `seatFor().back` behind where they stood. So the body is stood on
//             the machine's footboards, facing ahead, exactly that far in front of the seat (riding.ts
//             `floorLocal`), and sat down: the cushion comes under their hips, their feet stay on the footboards.
//             Their floor is the footboards, not the island: `setGround(null)` while they ride (GDM: "a flat floor at
//             her root's height"), the island's ground handed back when they step off.
//   STANDING  the stand-on: they stand on its platform, no sitting.
//   HANDS     each hand reaches for its grip on the steering wheel or its lever and closes round it, as game.ts grip()
//             holds a push mower's handle (GDM's `gripPose`, `reach` the first time, `moveReach` as it moves, `hold` the
//             bar). A steering wheel's grips are at ten and two on its rim, turning with it; a lever's grip moves with
//             the lever.
//
// GETTING ON AND OFF (`phase`): 'on' (a short step up from beside it onto the footboards, then sitting down), 'riding',
// 'off' (hands let go, standing up, a step down beside it), 'done'. The game holds the body where `pose` says each frame
// (player.ts: the wiring in the report adds `hold(who, pose)`), so the camera follows them on it.
// ============================================================================
import * as THREE from 'three';
import type { GripShape } from '@charb/actor/handGrip';
import type { Driven } from '../contracts';
import type { Hand, HeroineBody } from '../../../vendor/gdm/src/core/contracts';
import type { RideSpec } from './model';
import { floorLocal } from './riding';

/** Something a body can sit on and drive: the contract's Driven, its seat and controls (RidingMower, the pickup). */
export interface Rideable extends Driven {
  readonly spec: RideSpec;
  /** The steering wheel's spinning part, or the two levers (left first), as the model turns them. */
  readonly controls: { readonly wheel?: THREE.Object3D; readonly levers?: readonly [THREE.Object3D, THREE.Object3D] };
}

/** Where the body is to be held this frame: its feet (world metres, y their floor) and its yaw. */
export interface RidePose { x: number; y: number; z: number; yaw: number }

export type RidePhase = 'on' | 'riding' | 'off' | 'done';

/** Seconds for the step up onto the footboards (and down again). */
const STEP_SECONDS = 0.4;
/** How long each frame's sit is asked for (seconds): a little more than a frame, so letting go stands them up soon. */
const SIT_HOLD = 0.5;
/** Getting off waits at most this long for them to stand up (seconds) before stepping down. */
const STAND_WAIT = 2;
/** The steering wheel's grips: this far round from its top (radians: ten and two). */
const TEN_TWO = Math.PI / 3;

export class Rider {
  phase: RidePhase = 'on';
  /** Where the game holds the body this frame (see the header). */
  readonly pose: RidePose = { x: 0, y: 0, z: 0, yaw: 0 };
  private t = 0;
  /** (getting off: when the step down began, once they had stood up) */
  private stepT = 0;
  private gripping = false;
  private readonly door = { x: 0, z: 0 };
  private readonly from = { x: 0, y: 0, z: 0 };
  private readonly floor: { x: number; y: number; z: number };
  private readonly v = new THREE.Vector3();
  private readonly poses = { left: new THREE.Matrix4(), right: new THREE.Matrix4() };
  private readonly at = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly palm = new THREE.Vector3();
  private readonly wrapTo = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  constructor(
    readonly who: string,
    private readonly body: HeroineBody,
    readonly ride: Rideable,
    private readonly ground: (x: number, z: number) => number,
  ) {
    // their feet's spot on it, from their own seat (GDM `seatFor`): each body sits its own distance back
    this.floor = floorLocal(ride.spec, body.seatFor?.());
    // (they start from where they stand: beside it, on the ground)
    const r = body.root.position;
    this.from.x = r.x; this.from.y = r.y; this.from.z = r.z;
    body.setGround?.(null);
    this.place();
  }

  /** They want off: hands let go, they stand up, then step down beside it. */
  getOff(): void {
    if (this.phase === 'off' || this.phase === 'done') return;
    this.release();
    this.phase = 'off';
    this.t = 0;
  }

  /** They are seated (or standing on the platform) with their hands on the controls: the stick drives it now. */
  get driving(): boolean { return this.phase === 'riding'; }

  /**
   * Each frame, AFTER the machine has moved and BEFORE the body is updated: where they are held (`pose`), the sit kept up,
   * their hands on the controls. Answers the phase.
   */
  update(dt: number): RidePhase {
    this.t += dt;
    const sits = this.ride.spec.stance === 'sit';
    switch (this.phase) {
      case 'on': {
        // a step up from where they stood onto the footboards (eased, with a little lift), then sitting down
        this.place();
        const k = Math.min(1, this.t / STEP_SECONDS), e = k * k * (3 - 2 * k);
        this.pose.x = this.from.x + (this.pose.x - this.from.x) * e;
        this.pose.z = this.from.z + (this.pose.z - this.from.z) * e;
        this.pose.y = this.from.y + (this.pose.y - this.from.y) * e + Math.sin(k * Math.PI) * 0.08;
        if (k >= 1) { this.phase = 'riding'; this.t = 0; }
        break;
      }
      case 'riding':
        this.place();
        if (sits) this.body.sitFor?.(SIT_HOLD, true);
        this.grip();
        break;
      case 'off': {
        this.place();
        // standing up first (as long as GDM's sit takes, at most STAND_WAIT), then a step down beside it
        const seated = sits ? (this.body.sitShare?.() ?? 0) : 0;
        if (seated > 0.01 && this.t < STAND_WAIT) { this.from.x = this.pose.x; this.from.y = this.pose.y; this.from.z = this.pose.z; this.stepT = this.t; break; }
        const k = Math.min(1, (this.t - this.stepT) / STEP_SECONDS), e = k * k * (3 - 2 * k);
        const door = this.door;
        this.ride.doorSpot(door);
        const gy = this.ground(door.x, door.z);
        this.pose.x = this.from.x + (door.x - this.from.x) * e;
        this.pose.z = this.from.z + (door.z - this.from.z) * e;
        this.pose.y = this.from.y + (gy - this.from.y) * e + Math.sin(k * Math.PI) * 0.06;
        if (k >= 1) {
          this.phase = 'done';
          this.body.setGround?.(this.ground); // (the island under their feet again)
        }
        break;
      }
      case 'done': break;
    }
    return this.phase;
  }

  /** Their feet's spot on the machine now (world): its root's whole turn (yaw, pitch, roll) applied to the floor spot. */
  private place(): void {
    const root = this.ride.root;
    root.updateMatrixWorld(true);
    this.v.set(this.floor.x, this.floor.y, this.floor.z).applyMatrix4(root.matrixWorld);
    this.pose.x = this.v.x; this.pose.y = this.v.y; this.pose.z = this.v.z;
    this.pose.yaw = this.ride.yaw;
  }

  /**
   * THEIR HANDS ON THE CONTROLS (as game.ts `grip()` holds a push mower's handle). Each grip: its middle, its axis (the
   * way the bar runs), the way from the palm to the bar, the way the fingers go round, in the control's own frame, then
   * into the world by the control's own matrix (so a turning wheel or a swinging lever carries the hands with it).
   */
  private grip(): void {
    const hands = this.body.hands;
    if (!hands) return;
    const c = this.ride.controls, spec = this.ride.spec;
    this.ride.root.updateMatrixWorld(true);
    const first = !this.gripping;
    for (const hand of ['left', 'right'] as Hand[]) {
      if (hands.hasGun(hand)) continue;
      const sx = hand === 'left' ? 1 : -1;
      let obj: THREE.Object3D | undefined, radius = 0.017, half = 0.05;
      if (spec.steering === 'wheel' && c.wheel && spec.wheel) {
        // ten and two on the rim: its top is the wheel's own -y, the driver's left its +x (riders.ts steeringWheel)
        obj = c.wheel;
        const r = spec.wheel.radius, s = Math.sin(TEN_TWO), co = Math.cos(TEN_TWO);
        this.at.set(sx * r * s, -r * co, 0);
        this.axis.set(co, sx * s, 0);                        // (along the rim there, toward +x as the push grips' axis)
        this.palm.set(-sx * s * 0.75, co * 0.75, -0.65);     // (from the palm in to the rim: inward and away from them)
        this.wrapTo.set(0, 0, -1);                           // (fingers round the rim's far side)
        radius = spec.wheel.rim; half = 0.05;
      } else if (spec.steering === 'levers' && c.levers && spec.levers) {
        // each lever's grip, across in front of them: the push mower's grip (model.ts BASE_GRIP: palms from above)
        obj = hand === 'left' ? c.levers[0] : c.levers[1];
        const L = spec.levers;
        this.at.set(sx * L.grip[0], L.grip[1] - L.pivot[0], L.grip[2] - L.pivot[1]);
        this.axis.set(1, 0, 0);
        this.palm.set(0, -0.7, -0.7);
        this.wrapTo.crossVectors(this.palm, this.axis);
        radius = L.radius; half = L.half;
      }
      if (!obj) continue;
      const m = obj.matrixWorld;
      this.a.copy(this.at).addScaledVector(this.axis, -half).applyMatrix4(m);
      this.b.copy(this.at).addScaledVector(this.axis, half).applyMatrix4(m);
      this.at.applyMatrix4(m);
      this.axis.transformDirection(m);
      this.palm.normalize().transformDirection(m);
      this.wrapTo.transformDirection(m);
      const pose = this.poses[hand];
      hands.gripPose(hand, this.at, this.axis, this.palm, this.wrapTo, radius, pose);
      const shape: GripShape = { kind: 'cylinder', a: [this.a.x, this.a.y, this.a.z], b: [this.b.x, this.b.y, this.b.z], radius };
      // (stayUp: their body does not bend down to reach: the controls are within reach as they sit)
      if (first) { hands.reach(hand, pose, undefined, true); hands.hold(hand, shape); }
      else { hands.moveReach(hand, pose); hands.hold(hand, shape, true); }
    }
    this.gripping = true;
  }

  /** Hands off the controls, back to their own pose. */
  private release(): void {
    const hands = this.body.hands;
    if (hands && this.gripping) for (const hand of ['left', 'right'] as Hand[]) { hands.hold(hand, null); hands.reach(hand, null); }
    this.gripping = false;
  }

  /** Taken off at once (swapped away, a saved game, the shop): hands free, the ground back, done. */
  abandon(): void {
    this.release();
    this.body.setGround?.(this.ground);
    this.phase = 'done';
  }
}
