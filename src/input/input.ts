// ============================================================================
// input.ts: EVERYTHING THE PLAYER DOES, gathered into a few numbers each frame
// (the same idea as GDM's input/controls.ts):
//
//   stick       the move stick: x right, y forward, each -1..1 (the touch stick
//               bottom left, or W A S D / the arrows; Shift pushes it all the way)
//   look        how far the view was dragged since last frame (pixels): one
//               finger or the mouse, anywhere on the 3D view
//   zoom        how far to zoom since last frame (+ out, - in): two fingers
//               pinching, or the mouse wheel
//   vertical    the ▲ ▼ buttons, or Space / E and C / Q (+1 up, -1 down): the
//               free camera only
//   shift       a Shift key is down (the free camera: 4x faster)
//
// The game calls take() once a frame: it reads and clears the drag and zoom.
// ============================================================================

export interface Frame {
  stickX: number; stickY: number;
  lookX: number; lookY: number;
  zoom: number;
  vertical: number;
  shift: boolean;
}

/** How far the keyboard pushes the stick: a walk to a jog (Shift: all the way, a sprint). */
const KEY_PUSH = 0.6;

export class Input {
  private readonly keys = new Set<string>();
  private touchStickX = 0;
  private touchStickY = 0;
  private lookX = 0;
  private lookY = 0;
  private zoom = 0;
  private vertical = 0;

  constructor(view: HTMLElement) {
    // ---- keyboard ----
    addEventListener('keydown', (e) => { this.keys.add(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    // ---- the 3D view: one finger (or the mouse) drags the look; two fingers pinch to zoom ----
    const fingers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    view.addEventListener('pointerdown', (e) => {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      view.setPointerCapture(e.pointerId);
      if (fingers.size === 2) pinch = spread();
    });
    const lift = (e: PointerEvent) => { fingers.delete(e.pointerId); if (fingers.size < 2) pinch = 0; };
    view.addEventListener('pointerup', lift);
    view.addEventListener('pointercancel', lift);
    view.addEventListener('pointermove', (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      if (fingers.size >= 2) {
        // two fingers: the change in their spread is a zoom (apart = closer in)
        f.x = e.clientX; f.y = e.clientY;
        const now = spread();
        if (pinch > 0) this.zoom -= (now - pinch) / 220;
        pinch = now;
        return;
      }
      this.lookX += e.clientX - f.x;
      this.lookY += e.clientY - f.y;
      f.x = e.clientX; f.y = e.clientY;
    });
    view.addEventListener('wheel', (e) => { this.zoom += Math.sign(e.deltaY) * 0.12; }, { passive: true });

    // ---- the touch stick (bottom left) ----
    const stickEl = document.getElementById('stick')!, knob = document.getElementById('knob')!;
    let stickId = -1;
    const moveStick = (e: PointerEvent) => {
      const r = stickEl.getBoundingClientRect(), R = r.width / 2;
      let x = (e.clientX - (r.left + R)) / R, y = (e.clientY - (r.top + R)) / R;
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      this.touchStickX = x; this.touchStickY = -y;
      knob.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`;
    };
    stickEl.addEventListener('pointerdown', (e) => { stickId = e.pointerId; stickEl.setPointerCapture(e.pointerId); moveStick(e); });
    stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) moveStick(e); });
    const release = (e: PointerEvent) => {
      if (e.pointerId !== stickId) return;
      stickId = -1; this.touchStickX = 0; this.touchStickY = 0; knob.style.transform = '';
    };
    stickEl.addEventListener('pointerup', release);
    stickEl.addEventListener('pointercancel', release);

    // ---- ▲ ▼ (the free camera) ----
    const hold = (id: string, v: number) => {
      const b = document.getElementById(id);
      if (!b) return;
      b.addEventListener('pointerdown', (e) => { this.vertical = v; b.classList.add('held'); b.setPointerCapture(e.pointerId); });
      const up = () => { if (this.vertical === v) this.vertical = 0; b.classList.remove('held'); };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
    };
    hold('upBtn', 1);
    hold('downBtn', -1);
  }

  /** Is this key down now? */
  has(code: string): boolean { return this.keys.has(code); }

  /** This frame's numbers (the drag and zoom since last frame are handed over and cleared). */
  take(): Frame {
    const k = this.keys;
    const shift = k.has('ShiftLeft') || k.has('ShiftRight');
    let kx = 0, ky = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) ky += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) ky -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) kx += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) kx -= 1;
    let stickX = this.touchStickX, stickY = this.touchStickY;
    if (kx || ky) {
      const len = Math.hypot(kx, ky), push = shift ? 1 : KEY_PUSH;
      stickX = (kx / len) * push; stickY = (ky / len) * push;
    }
    let vertical = this.vertical;
    if (k.has('Space') || k.has('KeyE')) vertical += 1;
    if (k.has('KeyC') || k.has('KeyQ')) vertical -= 1;
    const f: Frame = { stickX, stickY, lookX: this.lookX, lookY: this.lookY, zoom: this.zoom, vertical, shift };
    this.lookX = 0; this.lookY = 0; this.zoom = 0;
    return f;
  }
}
