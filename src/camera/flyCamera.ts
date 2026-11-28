// ============================================================================
// flyCamera.ts: THE FREE CAMERA (🎥), to look round the island on your own.
//
//   Phone:     the stick moves; drag to look; ▲ ▼ go up and down.
//   Computer:  W A S D (or the arrows) move; drag the mouse to look;
//              Space / E up, C / Q down; the mouse wheel changes speed;
//              hold Shift to go 4x faster.
//   🧍 Walk:   your eyes stay 1.7 m over the ground, at a walking pace (or the
//              speed you picked, if slower).
//
// It never goes under the ground (1.5 m above it at the least). Its numbers
// come from input/input.ts, as the player's do.
// Facing: yaw 0 looks north (-z), yaw +90° looks west; pitch up is +.
// ============================================================================
import * as THREE from 'three';
import type { Frame } from '../input/input';

export class FlyCamera {
  readonly pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  /** metres a second */
  speed = 15;
  walk = false;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  /** Stand at a spot and look at another. */
  lookFrom(from: THREE.Vector3, at: THREE.Vector3) {
    this.pos.copy(from);
    const d = at.clone().sub(from);
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  }

  /** Move for one frame. `ground` gives the ground's height at a spot. */
  update(dt: number, f: Frame, ground: (x: number, z: number) => number) {
    this.yaw -= f.lookX * 0.0045;
    this.pitch = THREE.MathUtils.clamp(this.pitch - f.lookY * 0.0045, -1.5, 1.5);
    if (f.zoom) this.speed = THREE.MathUtils.clamp(this.speed * (f.zoom > 0 ? 0.85 : 1.18), 1, 2000);
    const v = (this.walk ? Math.min(this.speed, 6) : this.speed) * (f.shift ? 4 : 1) * dt;
    // (the stick's push, whole: the free camera has no paces)
    const len = Math.hypot(f.stickX, f.stickY), fwd = len ? f.stickY / len * Math.min(1, len * 1.4) : 0, side = len ? f.stickX / len * Math.min(1, len * 1.4) : 0;
    const sx = Math.sin(this.yaw), cz = Math.cos(this.yaw);
    this.pos.x += (-sx * fwd + cz * side) * v;
    this.pos.z += (-cz * fwd - sx * side) * v;
    const g = ground(this.pos.x, this.pos.z);
    if (this.walk) this.pos.y = g + 1.7;
    else this.pos.y = Math.max(this.pos.y + f.vertical * v, g + 1.5);
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
