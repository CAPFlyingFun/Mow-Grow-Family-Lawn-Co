// ============================================================================
// mower.ts: THE MOWERS. For now the first one: the old reel push mower the couple start with (free, in the shed).
//
// A reel mower is a spinning cylinder of curved blades between two wheels, pushed by a long T handle. Its model is
// made here from simple shapes (no files to download). Its own frame: +z is the way it is pushed, x across it, y up;
// its handle reaches back towards the one pushing it (-z).
//
// PUSHED: main.ts keeps it in front of whoever is pushing it (HANDLE_REACH ahead of them, turned their way); its wheels
// and reel turn by how far it rolled, and its blade cuts a strip `cutWidth` wide (lawn.ts `cut`).
// LEFT: it stays where it was let go, on the ground.
// Each mower's numbers come from its kind (MOWERS: the list Joshua and Claude made, 2026-11-27; more kinds come with the
// shop). Only what the reel mower needs is here yet.
// ============================================================================
import * as THREE from 'three';

export interface MowerKind {
  readonly id: string;
  readonly name: string;
  /** Price new ($): 0 for the free reel mower. */
  readonly price: number;
  /** The width it cuts (metres). */
  readonly cutWidth: number;
  /** The fastest pace it can be pushed at (GDM's paces: 1 walk, 2 jog, 3 run, 4 sprint). */
  readonly topPace: number;
  /** How much harder than walking it is to push (to their vitals: a share more effort). */
  readonly effort: number;
  /** Pushed mowers: from how far along (weeks) Kimberly stops using it (Joshua: push mowers off around 20 weeks). */
  readonly pregnantUntilWeek: number;
}

/** The mowers (the first; the rest of the list comes with the shop). */
export const MOWERS: Record<string, MowerKind> = {
  reel: { id: 'reel', name: 'Reel push mower', price: 0, cutWidth: 0.45, topPace: 2, effort: 1.6, pregnantUntilWeek: 20 },
};

/** How far ahead of the one pushing it the mower's middle rolls (metres). */
export const HANDLE_REACH = 1.1;
/** Its two grips, in its own frame: the middle of each (left hand's at +x: the side on their left as they push it), and
 *  how thick they are. Their hands hold these (game/game.ts). */
export const GRIP = { y: 1.05, z: -0.78, x: 0.2, half: 0.06, radius: 0.018,
  // (how their palms come onto the grips, and which way their fingers go round: tried in the preview, 2026-11-28, as
  //  the way GDM's hands reach them with their wrists least twisted and their arms not falling short)
  palm: [0, -0.7, -0.7], wrap: 1 };
const WHEEL_R = 0.13;
const REEL_R = 0.09;

export class Mower {
  readonly root = new THREE.Group();
  private readonly wheels: THREE.Object3D[] = [];
  private readonly reel = new THREE.Group();
  /** Where it is, and which way it faces (its +z, as a body's yaw). */
  x = 0; z = 0; yaw = 0;
  /** Who is pushing it ('' nobody). */
  pushedBy = '';
  /** Where its blade was last frame (to cut what it swept). */
  lastX = 0; lastZ = 0;

  constructor(readonly kind: MowerKind) {
    const green = new THREE.MeshLambertMaterial({ color: '#2f8a3a' });
    const black = new THREE.MeshLambertMaterial({ color: '#1b1d20' });
    const steel = new THREE.MeshLambertMaterial({ color: '#b9c0c6' });
    const grip = new THREE.MeshLambertMaterial({ color: '#d33a2c' });
    const half = kind.cutWidth / 2;
    // the two wheels (with green hubs), on one axle
    for (const side of [-1, 1]) {
      const w = new THREE.Group();
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.05, 20), black);
      tyre.rotation.z = Math.PI / 2;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R * 0.55, WHEEL_R * 0.55, 0.055, 12), green);
      hub.rotation.z = Math.PI / 2;
      // (spokes, so the wheel is seen to turn)
      for (let k = 0; k < 3; k++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.056, WHEEL_R * 1.7, 0.02), steel);
        spoke.rotation.x = (k * Math.PI) / 3;
        w.add(spoke);
      }
      w.add(tyre, hub);
      w.position.set(side * (half + 0.05), WHEEL_R, 0);
      this.wheels.push(w);
      this.root.add(w);
    }
    // the reel: five curved blades round a shaft, low and just ahead of the axle
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, kind.cutWidth, 8), steel);
    shaft.rotation.z = Math.PI / 2;
    this.reel.add(shaft);
    for (let k = 0; k < 5; k++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(kind.cutWidth, 0.008, 0.035), steel);
      const a = (k / 5) * Math.PI * 2;
      blade.position.set(0, Math.sin(a) * REEL_R, Math.cos(a) * REEL_R);
      blade.rotation.x = -a + 0.35; // (a little twist: the blades sweep across, as a real reel's helix)
      this.reel.add(blade);
    }
    this.reel.position.set(0, REEL_R + 0.02, 0.04);
    this.root.add(this.reel);
    // the side plates and the bed knife the reel cuts against
    for (const side of [-1, 1]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.16, 0.26), green);
      plate.position.set(side * (half + 0.01), 0.13, 0.02);
      this.root.add(plate);
    }
    const knife = new THREE.Mesh(new THREE.BoxGeometry(kind.cutWidth, 0.01, 0.06), steel);
    knife.position.set(0, 0.03, -0.03);
    this.root.add(knife);
    // the handle: two bars from the axle back and up to a T with red grips, at a pushing height
    const handleTop = new THREE.Vector3(0, GRIP.y, GRIP.z);
    for (const side of [-1, 1]) {
      const from = new THREE.Vector3(side * (half - 0.02), WHEEL_R + 0.02, 0);
      const to = new THREE.Vector3(side * 0.12, 0.68, -0.5);
      this.root.add(bar(from, to, steel));
      this.root.add(bar(to, new THREE.Vector3(0, 0.72, -0.52), steel));
    }
    this.root.add(bar(new THREE.Vector3(0, 0.72, -0.52), handleTop, steel));
    const cross = bar(new THREE.Vector3(-0.24, handleTop.y, handleTop.z), new THREE.Vector3(0.24, handleTop.y, handleTop.z), steel);
    this.root.add(cross);
    for (const side of [-1, 1]) {
      const g = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 10), grip);
      g.rotation.z = Math.PI / 2;
      g.position.set(side * GRIP.x, handleTop.y, handleTop.z);
      this.root.add(g);
    }
  }

  /** Set it down at (x, z) facing `yaw`, on the ground there. */
  place(x: number, z: number, yaw: number, groundY: number): void {
    const rolled = Math.hypot(x - this.x, z - this.z);
    // (rolling forward or back: the wheels and the reel turn that way; the reel spins faster, geared up)
    const way = Math.sin(this.yaw) * (x - this.x) + Math.cos(this.yaw) * (z - this.z) >= 0 ? 1 : -1;
    if (rolled < 2) {
      for (const w of this.wheels) w.rotation.x += (way * rolled) / WHEEL_R;
      this.reel.rotation.x += (way * rolled * 3.5) / WHEEL_R;
    }
    this.x = x; this.z = z; this.yaw = yaw;
    this.root.position.set(x, groundY, z);
    this.root.rotation.set(0, yaw, 0);
  }

  /** Where the one pushing it stands (behind its handle, on the ground), in world metres. */
  handleSpot(out: { x: number; z: number }): { x: number; z: number } {
    out.x = this.x - Math.sin(this.yaw) * HANDLE_REACH;
    out.z = this.z - Math.cos(this.yaw) * HANDLE_REACH;
    return out;
  }
}

/** A round steel bar from `a` to `b`. */
function bar(a: THREE.Vector3, b: THREE.Vector3, mat: THREE.Material): THREE.Mesh {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, len, 8), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
