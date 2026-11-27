// ============================================================================
// flyCamera.ts: A FREE CAMERA to look round the island.
//
//   Phone:     the stick (bottom left) moves; drag anywhere else to look;
//              ▲ ▼ (bottom right) go up and down.
//   Computer:  W A S D (or the arrows) move; drag the mouse to look;
//              Space / E up, C / Q down; the mouse wheel changes speed;
//              hold Shift to go 4x faster.
//   🧍 Walk:   your eyes stay 1.7 m over the ground, at a walking pace
//              (or the speed you picked, if slower), so you can judge the
//              ground as a person standing on it.
//
// It never goes under the ground (1.5 m above it at the least).
// Facing: yaw 0 looks north (-z), yaw +90° looks west; pitch up is +.
// ============================================================================
import * as THREE from 'three';

export class FlyCamera {
  readonly pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  /** metres a second */
  speed = 15;
  walk = false;

  private keys = new Set<string>();
  private stick = new THREE.Vector2();   // -1..1: x right, y forward
  private vertical = 0;                  // the ▲ ▼ buttons: +1 up, -1 down

  constructor(private readonly camera: THREE.PerspectiveCamera, canvas: HTMLElement) {
    // ---- keyboard ----
    addEventListener('keydown', (e) => this.keys.add(e.code));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    // ---- look: drag on the 3D view (mouse or a finger) ----
    const drags = new Map<number, { x: number; y: number }>();
    canvas.addEventListener('pointerdown', (e) => { drags.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
    const end = (e: PointerEvent) => drags.delete(e.pointerId);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointermove', (e) => {
      const d = drags.get(e.pointerId);
      if (!d) return;
      this.yaw -= (e.clientX - d.x) * 0.0045;
      this.pitch = THREE.MathUtils.clamp(this.pitch - (e.clientY - d.y) * 0.0045, -1.5, 1.5);
      d.x = e.clientX; d.y = e.clientY;
    });
    canvas.addEventListener('wheel', (e) => { this.speed = THREE.MathUtils.clamp(this.speed * (e.deltaY > 0 ? 0.85 : 1.18), 1, 2000); }, { passive: true });
    // ---- the touch stick ----
    const stickEl = document.getElementById('stick')!, knob = document.getElementById('knob')!;
    let stickId = -1;
    const moveStick = (e: PointerEvent) => {
      const r = stickEl.getBoundingClientRect(), R = r.width / 2;
      let x = (e.clientX - (r.left + R)) / R, y = (e.clientY - (r.top + R)) / R;
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      this.stick.set(x, -y);
      knob.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`;
    };
    stickEl.addEventListener('pointerdown', (e) => { stickId = e.pointerId; stickEl.setPointerCapture(e.pointerId); moveStick(e); });
    stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
    const release = (e: PointerEvent) => {
      if (e.pointerId !== stickId) return;
      stickId = -1; this.stick.set(0, 0); knob.style.transform = '';
    };
    stickEl.addEventListener('pointerup', release);
    stickEl.addEventListener('pointercancel', release);
    // ---- ▲ ▼ ----
    const hold = (id: string, v: number) => {
      const b = document.getElementById(id)!;
      b.addEventListener('pointerdown', (e) => { this.vertical = v; b.classList.add('held'); b.setPointerCapture(e.pointerId); });
      const up = () => { if (this.vertical === v) this.vertical = 0; b.classList.remove('held'); };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
    };
    hold('upBtn', 1);
    hold('downBtn', -1);
  }

  /** Stand at a spot and look at another. */
  lookFrom(from: THREE.Vector3, at: THREE.Vector3) {
    this.pos.copy(from);
    const d = at.clone().sub(from);
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  }

  /** Move for one frame. `ground` gives the ground's height at a spot. */
  update(dt: number, ground: (x: number, z: number) => number) {
    const k = this.keys;
    let fwd = this.stick.y, side = this.stick.x, up = this.vertical;
    if (k.has('KeyW') || k.has('ArrowUp')) fwd += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) fwd -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) side += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) side -= 1;
    if (k.has('Space') || k.has('KeyE')) up += 1;
    if (k.has('KeyC') || k.has('KeyQ')) up -= 1;
    const fast = k.has('ShiftLeft') || k.has('ShiftRight') ? 4 : 1;
    const v = (this.walk ? Math.min(this.speed, 6) : this.speed) * fast * dt;
    // forward along the ground (where you look, level), and to the side
    const sx = Math.sin(this.yaw), cz = Math.cos(this.yaw);
    this.pos.x += (-sx * fwd + cz * side) * v;
    this.pos.z += (-cz * fwd - sx * side) * v;
    const g = ground(this.pos.x, this.pos.z);
    if (this.walk) this.pos.y = g + 1.7;
    else this.pos.y = Math.max(this.pos.y + up * v, g + 1.5);
    // aim the camera
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
