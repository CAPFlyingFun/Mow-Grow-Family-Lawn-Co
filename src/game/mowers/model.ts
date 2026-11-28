// ============================================================================
// model.ts: ONE MOWER IN THE WORLD: its 3D model, rolling, its blade and engine, its handle's grips, its cord.
//
// This is today's `Mower` class (src/game/mower.ts) grown to fit every walk-behind mower, with the same shape, so
// game.ts can use it as it uses that one:
//   root           the 3D model (add it to the world once)
//   place(...)     set it down at (x, z) facing yaw: its wheels (and the reel mower's reel) turn by how far it rolled
//   handleSpot()   where the one pushing it stands: HANDLE_REACH behind its middle
//   kind           its numbers NOW, upgrades worked in (upgrades.ts `MowerStats`: cutWidth, topPace, effort,
//                  pregnantUntilWeek... the fields game.ts reads from today's `kind`); changed in place when upgraded
//   pushedBy, lastX, lastZ, x, z, yaw    as today
// and what is new:
//   grip           where this model's handle grips are (each model has its own; same idea as today's GRIP)
//   tick(dt)       once a frame: while it is pushed its engine runs (a little shake) and its blade spins
//   setSocket()    the corded mower: plug it in at a socket (by the house) and its cord trails from there to the handle;
//                  `clampToCord` keeps it within the cord's reach
//
// Its parts are made in builders.ts; each rigid part is one merged mesh (parts.ts), so a mower is about 7 draws.
// ============================================================================
import * as THREE from 'three';
import type { OwnedMower } from '../contracts';
import { MOWER_MATERIAL } from './parts';
import type { MowerStats } from './upgrades';

/** How far ahead of the one pushing it the mower's middle rolls (metres): as today (mower.ts HANDLE_REACH). */
export const HANDLE_REACH = 1.1;

/**
 * A model's two grips, in its own frame: the middle of each (the left hand's at +x: the side on their left as they push
 * it), how wide each grip is (half), how thick (radius), how their palms come onto it and which way their fingers go
 * round. game.ts's `grip()` reads exactly these (today's `GRIP` in mower.ts).
 */
export interface GripSpec {
  readonly y: number;
  readonly z: number;
  readonly x: number;
  readonly half: number;
  readonly radius: number;
  readonly palm: readonly [number, number, number];
  readonly wrap: number;
}

/**
 * THE GRIP EVERY WALK-BEHIND STARTS FROM: today's reel mower's (mower.ts GRIP), which was tried in the preview on
 * 2026-11-28 as the way GDM's hands reach the grips with their wrists least twisted and their arms not falling short.
 * Every new handle is built to put its grips on these same spots (1.05 m up, 0.78 m behind the mower's middle, 0.2 m
 * either side), so the arms that reach the reel mower's grips reach every mower's.
 */
export const BASE_GRIP: GripSpec = { y: 1.05, z: -0.78, x: 0.2, half: 0.06, radius: 0.018, palm: [0, -0.7, -0.7], wrap: 1 };

/** A part that turns as it rolls: a wheel, or the reel mower's reel (geared up: `gear` turns per wheel turn). */
export interface Roller { readonly obj: THREE.Object3D; readonly radius: number; readonly gear: number }

/** What a builder (builders.ts) hands the model. */
export interface ModelParts {
  readonly root: THREE.Group;
  readonly rollers: readonly Roller[];
  /** The blade (spins round y while running), if it has one under a deck. */
  readonly blade?: THREE.Object3D;
  /** The engine (shakes a little while running). */
  readonly engine?: THREE.Object3D;
  readonly grip: GripSpec;
  /** The corded mower: where its cord comes off the handle (own frame). */
  readonly cordPlug?: readonly [number, number, number];
}

/** How fast the blade is drawn spinning (radians a second: far slower than a real blade, which would only flicker). */
const BLADE_SPIN = 38;
/** The engine's shake: how far (metres) and how quickly (radians a second). */
const SHAKE = 0.0016;
const SHAKE_RATE = 83;
/** The cord's points (a line lying on the ground from the socket, then up to the plug). */
const CORD_POINTS = 40;
const CORD_MATERIAL = new THREE.LineBasicMaterial({ color: '#ff7a1a' });

export class MowerModel {
  readonly root: THREE.Group;
  readonly grip: GripSpec;
  /** Where it is, and which way it faces (its +z, as a body's yaw). */
  x = 0; z = 0; yaw = 0;
  /** Who is pushing it ('' nobody). */
  pushedBy = '';
  /** Where its blade was last frame (to cut what it swept). */
  lastX = 0; lastZ = 0;
  /** Its engine / motor runs (and its blade spins): on while pushed, unless set otherwise. */
  runningOverride: boolean | null = null;
  private groundY = 0;
  private time = 0;
  private readonly rollers: readonly Roller[];
  private readonly blade?: THREE.Object3D;
  private readonly engine?: THREE.Object3D;
  private readonly engineHome = new THREE.Vector3();
  private readonly cordPlug?: readonly [number, number, number];
  private socket: { x: number; y: number; z: number } | null = null;
  private cord: THREE.Line | null = null;

  constructor(
    /** Which owned mower this is (its uid; the record is swapped for the new one when it is upgraded), and its numbers now. */
    public owned: OwnedMower,
    readonly kind: MowerStats,
    parts: ModelParts,
    /** The ground's height anywhere (for the cord lying on it). */
    private readonly ground: (x: number, z: number) => number,
  ) {
    this.root = parts.root;
    this.rollers = parts.rollers;
    this.blade = parts.blade;
    this.engine = parts.engine;
    if (this.engine) this.engineHome.copy(this.engine.position);
    this.grip = parts.grip;
    this.cordPlug = parts.cordPlug;
  }

  /** Is its engine running (and its blade spinning)? */
  get running(): boolean { return this.runningOverride ?? this.pushedBy !== ''; }

  /** Set it down at (x, z) facing `yaw`, on the ground there (as today's Mower.place). */
  place(x: number, z: number, yaw: number, groundY: number): void {
    const rolled = Math.hypot(x - this.x, z - this.z);
    // (rolling forward or back: the wheels turn that way; a jump of more than 2 m is a move, not a roll)
    const way = Math.sin(this.yaw) * (x - this.x) + Math.cos(this.yaw) * (z - this.z) >= 0 ? 1 : -1;
    if (rolled < 2) for (const r of this.rollers) r.obj.rotation.x += (way * rolled * r.gear) / r.radius;
    this.x = x; this.z = z; this.yaw = yaw; this.groundY = groundY;
    this.root.position.set(x, groundY, z);
    this.root.rotation.set(0, yaw, 0);
    if (this.socket) this.layCord();
  }

  /** Where the one pushing it stands (behind its handle, on the ground), in world metres. */
  handleSpot(out: { x: number; z: number }): { x: number; z: number } {
    out.x = this.x - Math.sin(this.yaw) * HANDLE_REACH;
    out.z = this.z - Math.cos(this.yaw) * HANDLE_REACH;
    return out;
  }

  /** Once a frame: the blade spins and the engine shakes while it runs. */
  tick(dt: number): void {
    this.time += dt;
    const on = this.running;
    if (this.blade && on) this.blade.rotation.y += BLADE_SPIN * dt;
    if (this.engine) {
      const t = this.time * SHAKE_RATE;
      const k = on ? SHAKE : 0;
      this.engine.position.set(
        this.engineHome.x + Math.sin(t) * k,
        this.engineHome.y + Math.sin(t * 1.37 + 1) * k * 0.6,
        this.engineHome.z + Math.sin(t * 0.83 + 2) * k * 0.5,
      );
      this.engine.rotation.z = on ? Math.sin(t * 1.11) * 0.006 : 0;
    }
  }

  // ---- the corded mower's cord ----

  /** Plug it in at a socket (world metres; y the socket's height), or unplug it (null). Only for a mower with a cord. */
  setSocket(socket: { x: number; y: number; z: number } | null): void {
    if (!this.cordPlug) return;
    this.socket = socket;
    if (socket && !this.cord) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CORD_POINTS * 3), 3));
      this.cord = new THREE.Line(g, CORD_MATERIAL);
      // (its points are worked out each move, anywhere round the mower: never skipped as off-screen)
      this.cord.frustumCulled = false;
      this.root.add(this.cord);
    }
    if (this.cord) this.cord.visible = !!socket;
    if (socket) this.layCord();
  }

  /** It has a cord (the corded electric). */
  get hasCord(): boolean { return !!this.cordPlug; }

  /**
   * Keep a spot within the cord's reach of the socket (move `p` back toward it if it is further): game.ts calls this on
   * where the mower would roll to, before `place`. Answers whether the cord is pulled tight.
   */
  clampToCord(p: { x: number; z: number }): boolean {
    if (!this.socket) return false;
    const dx = p.x - this.socket.x, dz = p.z - this.socket.z;
    const d = Math.hypot(dx, dz), max = this.kind.cordLength;
    if (d <= max) return false;
    p.x = this.socket.x + (dx / d) * max;
    p.z = this.socket.z + (dz / d) * max;
    return true;
  }

  /**
   * THE CORD: from the socket down to the ground, along the ground (following its height) to under the handle, then up
   * to the plug. Its points are in the mower's own frame (it is a child of `root`, so it moves with it for free), and
   * written into the same buffer each time (no new objects each frame).
   */
  private layCord(): void {
    if (!this.cord || !this.socket || !this.cordPlug) return;
    const pos = this.cord.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // (a world spot into the mower's frame: undo its position, then its turn)
    const put = (i: number, wx: number, wy: number, wz: number) => {
      const dx = wx - this.x, dz = wz - this.z;
      a[i * 3] = dx * cos - dz * sin;
      a[i * 3 + 1] = wy - this.groundY;
      a[i * 3 + 2] = dx * sin + dz * cos;
    };
    const [px, py, pz] = this.cordPlug;
    // (the plug, and the foot of the handle under it, in world metres)
    const plugX = this.x + px * cos + pz * sin, plugZ = this.z - px * sin + pz * cos;
    const s = this.socket;
    put(0, s.x, s.y, s.z);
    const last = CORD_POINTS - 1, along = last - 2;
    for (let i = 1; i <= along; i++) {
      const t = i / along;
      const wx = s.x + (plugX - s.x) * t, wz = s.z + (plugZ - s.z) * t;
      put(i, wx, this.ground(wx, wz) + 0.02, wz);
    }
    // (up the handle to the plug: half way, then the plug)
    put(last - 1, plugX, this.groundY + py * 0.5, plugZ);
    put(last, plugX, this.groundY + py, plugZ);
    pos.needsUpdate = true;
  }

  /** Let go of its geometry (when it goes back in the shed for good, or is sold). The shared material stays. */
  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
        o.geometry.dispose();
        if (o.material !== MOWER_MATERIAL && o.material !== CORD_MATERIAL) (o.material as THREE.Material).dispose();
      }
    });
  }
}
