// ============================================================================
// door.ts: THE HOME'S FRONT DOOR, a door on hinges with a handle each side, that LOCKS ITSELF once it is shut.
//
// THE DOOR ITSELF (`Door`) is COPIED from GDM's `Game/src/world/door.ts` (commit c34921a; GDM, Joshua 2026-11-18: "the
// hand would naturally reach out and grab the door handle to twist"): its sizes (DOOR), its frame, its panel on a hinge
// at the frame's -x side opening toward +z (the PULL side) up to DOOR.mostOpen, a LEVER on the pull side and a round
// KNOB on the push side that twist as it is opened, `sideOf`, `keepOut` (the panel, wherever it has swung to, and the
// frame's posts are solid), `faceYaw`, `handFor` and `handlePoint`, the latch (`latchWithin`) and the swing shut
// (`swingShut`). ADAPTED for Mow & Grow (2026-11-28):
//   - its look: the house's own paint (stream D's door colour and trim) and a little window, instead of GDM's dark
//     metal with glowing strips (a plantation cottage); its frame is drawn by the home's shell (shell.ts), and the
//     panel, the lever and the knob are each ONE mesh (three draws, not GDM's thirteen: the phone's budget).
//   - its sums are done in the HOUSE'S OWN METRES (the frame the door stands in, home.ts), never three.js's world
//     matrices: Mow & Grow draws the world moved back by a floating origin (main.ts), so a world matrix read between
//     frames is off by that much. (`toRoot`, `toHinge` below, from the door's own place and angle.)
//   - GDM's DoorUse (walking her to the handle, her hand on it, her elbow's spring, the rail round the hinge) is not
//     used: JOSHUA, 2026-11-28, "just an interact button to open the door, will automatically lock behind you". So
//     `FrontDoor` below opens it at a tap (the handle twists, the door swings open by itself), and once whoever opened it
//     is through, it swings shut (GDM's own swing shut, stopping against anyone in its way), LATCHES, and LOCKS.
//
// THE LOCK RULES (FrontDoor; Joshua's, 2026-11-28; self-tested in selftest.ts):
//   - shut, it is locked. OPEN DOOR from OUTSIDE opens it only for someone holding the HOUSE KEY 🔑 (their 🎒, the
//     inventory); without it: "Locked 🔒 (you need the house key 🔑 from your 🎒)", and it stays shut.
//   - from INSIDE it opens with the key too; without one it still opens (a door's inside latch turns by hand: nobody is
//     ever shut in) and says so. (An open question for Joshua: the report.)
//   - opened, it stays open while anyone stands in its swing, and until whoever opened it has gone through (or walked
//     off, or a while has passed); then it swings shut, latches and locks: "Locked behind you 🔒".
// ============================================================================
import * as THREE from 'three';

/** GAME TUNING (metres, radians, seconds): GDM's DOOR, and the FrontDoor's own at the end. */
export const DOOR = Object.freeze({
  /** The doorway: its width (the panel's), its height, the panel's thickness, the frame's posts. */
  width: 0.9,
  tall: 2.05,
  thick: 0.045,
  post: 0.07,
  /** The handles: how far from the hinge (across the panel), how high, how far out from the face. */
  handleAcross: 0.8,
  handleHigh: 1.0,
  handleOut: 0.055,
  /** The lever: its length (it points back toward the hinge), its thickness; the knob's radius. */
  leverLong: 0.12,
  leverRadius: 0.011,
  knobRadius: 0.028,
  /** How far the lever goes down, and the knob turns, when twisted (radians), and how long that takes. */
  leverDown: Math.PI / 4,
  knobTurn: (70 * Math.PI) / 180,
  twistSeconds: 0.35,
  /** As far as it opens (the stop), radians: 100 degrees. */
  mostOpen: (100 * Math.PI) / 180,
  /** Shut within this (radians), let go: it latches. */
  latchWithin: (1.5 * Math.PI) / 180,
  /** Let go, it swings shut on its own: this fast (a time constant, seconds). */
  swingShut: 0.45,
  /** How wide a body is, for the door to keep it out (its middle to its side, metres). */
  bodyRadius: 0.24,
  // ---- Mow & Grow's FrontDoor (new) ----
  /** How near the door's middle the prompt shows (metres, either side). */
  near: 1.3,
  /** Opened at a tap, it swings this far open (a little short of its stop), in about `openSeconds`. */
  openTo: (92 * Math.PI) / 180,
  openSeconds: 0.9,
  /** Whoever opened it is "through" once this far past the door's line on the other side (metres). */
  throughBy: 0.55,
  /** ...or this far from the door (walked off along the porch), or it has stood open this long (seconds). */
  walkedOff: 3.2,
  openLongest: 9,
  /** Nobody may be nearer the hinge than this (inside its swing) for it to start shutting (metres). */
  swingClear: 1.25,
});

export type DoorSide = 'pull' | 'push';

const v1 = new THREE.Vector3();

/** A Lambert mesh of boxes, each its own colour (vertex colours: one draw for the lot). */
function paintedBoxes(parts: Array<{ w: number; h: number; d: number; x: number; y: number; z: number; color: string; round?: boolean }>, material: THREE.Material): THREE.Mesh {
  const geos: THREE.BufferGeometry[] = [];
  for (const p of parts) {
    const g = p.round ? new THREE.SphereGeometry(p.w / 2, 12, 8) : new THREE.BoxGeometry(p.w, p.h, p.d);
    if (p.round) g.scale(1, 1, p.d / p.w);
    g.translate(p.x, p.y, p.z);
    const c = new THREE.Color(p.color), n = g.getAttribute('position').count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g.index ? g.toNonIndexed() : g);
  }
  // (merged by hand: every part has the same attributes, position, normal, uv and colour)
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color'] as const) {
    const size = name === 'color' ? 3 : 3;
    const total = geos.reduce((s, g) => s + g.getAttribute(name).count, 0);
    const arr = new Float32Array(total * size);
    let off = 0;
    for (const g of geos) { const a = g.getAttribute(name).array as Float32Array; arr.set(a, off); off += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  for (const g of geos) g.dispose();
  const mesh = new THREE.Mesh(out, material);
  mesh.castShadow = true;
  return mesh;
}

/** The door: its panel on the hinge, its two handles (the frame is the shell's). Placed in the house's own frame. */
export class Door {
  readonly root = new THREE.Group();
  /** The panel's hinge: turned by `angle` about its upright. */
  private readonly hinge = new THREE.Group();
  private readonly lever = new THREE.Group();
  private readonly knob = new THREE.Group();
  /** How far open, radians (0 = shut), and whether it is latched. */
  angle = 0;
  latched = true;
  /** How far the lever is down, the knob turned (0..1 of a full twist). */
  leverTwist = 0;
  knobTwist = 0;
  /** Where it stands in the house's frame, and which way its pull side (+z) faces there. */
  private px = 0;
  private pz = 0;
  private yaw = 0;

  constructor(paint: { door: string; trim: string; glass: string; metal: string } = { door: '#3f6f8f', trim: '#f4f1e8', glass: '#2b3a44', metal: '#c9b47a' }, material?: THREE.Material) {
    this.root.name = 'front door';
    const mat = material ?? new THREE.MeshLambertMaterial({ vertexColors: true });
    const half = DOOR.width / 2;
    // the panel, on the hinge at the doorway's -x edge: the door's paint, two raised panels low down, a little window
    this.hinge.position.set(-half, 0, 0);
    const W = DOOR.width - 0.01, H = DOOR.tall - 0.01, T = DOOR.thick, mid = DOOR.width / 2;
    const panel = paintedBoxes([
      { w: W, h: H, d: T, x: mid, y: H / 2, z: 0, color: paint.door },
      // (the window: dark glass, a trim frame round it, both faces)
      { w: 0.5, h: 0.62, d: T + 0.012, x: mid, y: 1.6, z: 0, color: paint.trim },
      { w: 0.42, h: 0.54, d: T + 0.02, x: mid, y: 1.6, z: 0, color: paint.glass },
      // (two raised panels low down, both faces)
      { w: 0.28, h: 0.62, d: T + 0.016, x: mid - 0.19, y: 0.62, z: 0, color: paint.door },
      { w: 0.28, h: 0.62, d: T + 0.016, x: mid + 0.19, y: 0.62, z: 0, color: paint.door },
      // (the roses round each handle, both faces)
      { w: 0.06, h: 0.06, d: T + 0.02, x: DOOR.handleAcross, y: DOOR.handleHigh, z: 0, color: paint.metal },
    ], mat);
    panel.name = 'front door panel';
    this.hinge.add(panel);
    // THE LEVER, on the pull side (+z): a neck out, a bar back toward the hinge; it turns down about the door's own
    // through-axis at the end of its neck
    this.lever.position.set(DOOR.handleAcross, DOOR.handleHigh, DOOR.thick / 2 + DOOR.handleOut);
    const lever = paintedBoxes([
      { w: DOOR.leverRadius * 2, h: DOOR.leverRadius * 2, d: DOOR.handleOut, x: 0, y: 0, z: -DOOR.handleOut / 2, color: paint.metal },
      { w: DOOR.leverLong, h: DOOR.leverRadius * 2, d: DOOR.leverRadius * 2, x: -DOOR.leverLong / 2, y: 0, z: 0, color: paint.metal },
    ], mat);
    this.lever.add(lever);
    this.hinge.add(this.lever);
    // THE KNOB, on the push side (-z): a neck and a ball; it turns about the door's through-axis
    this.knob.position.set(DOOR.handleAcross, DOOR.handleHigh, -(DOOR.thick / 2 + DOOR.handleOut));
    const knob = paintedBoxes([
      { w: 0.024, h: 0.024, d: DOOR.handleOut, x: 0, y: 0, z: DOOR.handleOut / 2, color: paint.metal },
      { w: DOOR.knobRadius * 2, h: DOOR.knobRadius * 2, d: DOOR.knobRadius * 1.5, x: 0, y: 0, z: 0, color: paint.metal, round: true },
    ], mat);
    this.knob.add(knob);
    this.hinge.add(this.knob);
    this.root.add(this.hinge);
  }

  /** Put the door on the floor at (x, z) of the house's frame, its pull side (+z) facing `yaw` (0 = +Z). */
  place(x: number, z: number, yaw: number): void {
    this.px = x; this.pz = z; this.yaw = yaw;
    this.root.position.set(x, 0, z);
    this.root.rotation.set(0, yaw, 0);
    this.pose();
  }

  /** Show the door as it is now (its angle, its handles). */
  pose(): void {
    // (opening toward +z: the panel's free edge, at +x from the hinge, swings round toward +z)
    this.hinge.rotation.y = -this.angle;
    this.lever.rotation.z = this.leverTwist * DOOR.leverDown;   // (+ turns its bar, pointing -x, downward)
    this.knob.rotation.z = -this.knobTwist * DOOR.knobTurn;
  }

  /** A point of the house's frame in the door's own (its root's) frame: x across the doorway, z out its pull side. */
  toRoot(x: number, z: number): { x: number; z: number } {
    const dx = x - this.px, dz = z - this.pz, c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    // (three.js turns +x toward -z for a positive yaw: undone here)
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  }

  /** And back again. */
  private fromRoot(x: number, z: number): { x: number; z: number } {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return { x: this.px + x * c + z * s, z: this.pz - x * s + z * c };
  }

  /** A point of the house's frame in the panel's frame (x out from the hinge along the panel, z out of its face). */
  private toHinge(x: number, z: number): { x: number; z: number } {
    const r = this.toRoot(x, z), hx = r.x + DOOR.width / 2, c = Math.cos(-this.angle), s = Math.sin(-this.angle);
    return { x: hx * c - r.z * s, z: hx * s + r.z * c };
  }

  /**
   * Which side of the door a point (house frame) is on, and how far from its face. Measured from the PANEL where it has
   * swung to (GDM, Joshua 2026-11-19): standing in the doorway of an open door, the side that counts is which face of the
   * panel she is in front of.
   */
  sideOf(x: number, z: number): { side: DoorSide; across: number; out: number } {
    const p = this.toHinge(x, z);
    return { side: p.z >= 0 ? 'pull' : 'push', across: p.x, out: Math.abs(p.z) };
  }

  /** Which side of the doorway's LINE (the door shut) a point is on: +1 the pull side, -1 the push side. */
  lineSide(x: number, z: number): { side: 1 | -1; out: number; along: number } {
    const p = this.toRoot(x, z);
    return { side: p.z >= 0 ? 1 : -1, out: Math.abs(p.z), along: p.x };
  }

  /**
   * KEEP A BODY OUT OF THE DOOR (GDM's): its middle at (x, z), with its radius, moved out of the panel (where it has
   * swung to) and the posts. Writes the corrected place into `out` (x, z; house frame); returns whether it was moved.
   */
  keepOut(x: number, z: number, radius: number, out: { x: number; z: number }): boolean {
    const p = this.toRoot(x, z);
    v1.set(p.x, 0, p.z);
    let moved = false;
    // (a segment, as thick as `half`: the body's middle pushed out to `radius + half` from it)
    const awayFrom = (ax: number, az: number, bx: number, bz: number, half: number) => {
      const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? THREE.MathUtils.clamp(((v1.x - ax) * dx + (v1.z - az) * dz) / len2, 0, 1) : 0;
      const qx = ax + dx * t, qz = az + dz * t;
      let ox = v1.x - qx, oz = v1.z - qz;
      const d = Math.hypot(ox, oz), need = radius + half;
      if (d >= need) return;
      if (d < 1e-6) { ox = -dz; oz = dx; } // (exactly on it: out to one side)
      const n = Math.hypot(ox, oz) || 1;
      v1.x = qx + (ox / n) * need;
      v1.z = qz + (oz / n) * need;
      moved = true;
    };
    // the panel: from the hinge to its free edge, swung round toward +z by its angle
    const hx = -DOOR.width / 2, ex = hx + Math.cos(this.angle) * DOOR.width, ez = Math.sin(this.angle) * DOOR.width;
    awayFrom(hx, 0, ex, ez, DOOR.thick / 2);
    // the posts
    for (const side of [-1, 1]) {
      const qx = side * (DOOR.width / 2 + DOOR.post / 2);
      awayFrom(qx, 0, qx, 0, DOOR.post / 2 + 0.03);
    }
    if (!moved) return false;
    const w = this.fromRoot(v1.x, v1.z);
    out.x = w.x;
    out.z = w.z;
    return true;
  }

  /** The way a body faces the door from a side (toward the door), a compass angle in the house's frame (GDM's). */
  faceYaw(side: DoorSide, angle = 0): number {
    return this.yaw - angle + (side === 'pull' ? Math.PI : 0);
  }

  /** The handle's middle on a side (house frame, y over the floor), as the door is now. */
  handlePoint(side: DoorSide, out: THREE.Vector3): THREE.Vector3 {
    // (the handle is DOOR.handleAcross from the hinge, out from the panel's face on that side)
    const across = DOOR.handleAcross, outZ = (side === 'pull' ? 1 : -1) * (DOOR.thick / 2 + DOOR.handleOut);
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    const rx = -DOOR.width / 2 + across * c - outZ * s, rz = across * s + outZ * c;
    const w = this.fromRoot(rx, rz);
    return out.set(w.x, DOOR.handleHigh, w.z);
  }
}

/** What a FrontDoor asks of the game: who is where, and who holds the house key. */
export interface DoorPerson {
  readonly id: string;
  /** where they stand, the house's frame */
  readonly x: number;
  readonly z: number;
}

/** What OPEN DOOR did: opened, or not (and what to tell them). */
export interface DoorAnswer {
  readonly opened: boolean;
  /** a notice to show, or null */
  readonly notice: string | null;
}

/**
 * THE FRONT DOOR'S LOCK AND ITS OPENING AT A TAP (Mow & Grow, 2026-11-28; see the top). Pure but for the Door it moves:
 * selftest.ts runs it in node. `outsideSide`: which side of the door (its pull side +1, push side -1) is OUTSIDE the
 * house (the front door opens inward: the push side is outside).
 */
export class FrontDoor {
  /** Locked (shut and latched, and nobody has opened it since). */
  locked = true;
  /** What it is doing: shut, swinging open, standing open, swinging shut. */
  state: 'shut' | 'opening' | 'open' | 'closing' = 'shut';
  /** Who opened it, and which side of the door's line they were on then (+1 / -1). */
  private opener: string | null = null;
  private openerSide: 1 | -1 = -1;
  /** Seconds since it was opened; the twist of the handle so far (seconds). */
  private openFor = 0;
  private readonly keep = { x: 0, z: 0 };
  /** Told when it locks behind someone (the game shows the notice). */
  onLocked: ((by: string | null) => void) | null = null;

  constructor(readonly door: Door, private readonly outsideSide: 1 | -1 = -1) {}

  /** Is the spot (house frame) inside the house, as far as the door's line goes? */
  inside(x: number, z: number): boolean { return this.door.lineSide(x, z).side !== this.outsideSide; }

  /** Is (x, z) near enough for the prompt (and the door shut or shutting: an open door needs no opening)? */
  near(x: number, z: number): boolean {
    const l = this.door.lineSide(x, z);
    return (this.state === 'shut' || this.state === 'closing') && Math.hypot(l.along, l.out) < DOOR.near;
  }

  /**
   * OPEN DOOR, by `who` standing at (x, z), holding the house key or not. From outside without the key it stays shut;
   * otherwise it unlocks and swings open by itself.
   */
  open(who: string, x: number, z: number, hasKey: boolean): DoorAnswer {
    if (this.state === 'opening' || this.state === 'open') return { opened: false, notice: null };
    const fromInside = this.inside(x, z);
    if (this.locked && !hasKey && !fromInside) return { opened: false, notice: 'Locked 🔒 (you need the house key 🔑 from your 🎒)' };
    const notice = this.locked && !hasKey && fromInside ? 'Opened from inside 🔓 (the inside latch turns by hand)' : null;
    this.locked = false;
    this.door.latched = false;
    this.state = 'opening';
    this.opener = who;
    this.openerSide = this.door.lineSide(x, z).side;
    this.openFor = 0;
    return { opened: true, notice };
  }

  /**
   * Each frame: the handle twists, the door swings open (stopped by anyone in its way), stands open until whoever
   * opened it is through and nobody is in its swing, then swings shut (GDM's swing, stopped by anyone in its way),
   * latches and locks. `people`: everyone's place (house frame).
   */
  update(dt: number, people: readonly DoorPerson[]): void {
    const d = this.door;
    this.openFor += dt;
    // (the handles: twisted while it is being opened, sprung back after: GDM's)
    const twisting = this.state === 'opening' && this.openFor < DOOR.twistSeconds * 2;
    const step = dt / DOOR.twistSeconds;
    const toward = (now: number, want: number) => (now < want ? Math.min(want, now + step) : Math.max(want, now - step));
    const pull = this.openerSide === 1;
    d.leverTwist = toward(d.leverTwist, twisting && pull ? 1 : 0);
    d.knobTwist = toward(d.knobTwist, twisting && !pull ? 1 : 0);
    const blocked = (): boolean => people.some((p) => d.keepOut(p.x, p.z, DOOR.bodyRadius, this.keep));
    if (this.state === 'opening') {
      // (after the twist, the door swings open, eased; anyone it would swing into stops it there, as GDM's swing shut)
      if (this.openFor > DOOR.twistSeconds) {
        const was = d.angle;
        d.angle = Math.min(DOOR.openTo, d.angle + (DOOR.openTo / DOOR.openSeconds) * dt * (1.4 - 0.8 * (d.angle / DOOR.openTo)));
        d.pose();
        if (blocked()) { d.angle = was; d.pose(); }
        if (d.angle >= DOOR.openTo - 1e-4) this.state = 'open';
        // (held by someone in its way a long while: it counts as open where it is)
        if (this.openFor > DOOR.twistSeconds + DOOR.openSeconds * 3) this.state = 'open';
      }
    } else if (this.state === 'open') {
      const by = people.find((p) => p.id === this.opener);
      const l = by ? d.lineSide(by.x, by.z) : null;
      const through = !by || !l ? true : (l.side !== this.openerSide && l.out > DOOR.throughBy) || Math.hypot(l.along, l.out) > DOOR.walkedOff;
      if ((through || this.openFor > DOOR.openLongest) && !this.inSwing(people)) this.state = 'closing';
    } else if (this.state === 'closing') {
      // GDM's swing shut: eased toward shut, stopping against anyone in its way (and opening again if they stay there:
      // a door doesn't push a person; it waits)
      const was = d.angle;
      d.angle *= Math.exp(-dt / DOOR.swingShut);
      d.angle = Math.max(0, d.angle - dt * 0.05); // (a last little push so it reaches the latch, never creeping for ever)
      d.pose();
      if (d.angle > DOOR.latchWithin && blocked()) { d.angle = was; d.pose(); }
      if (d.angle <= DOOR.latchWithin) {
        d.angle = 0; d.pose();
        d.latched = true;
        this.locked = true;
        this.state = 'shut';
        const by = this.opener;
        this.opener = null;
        this.onLocked?.(by);
      }
    }
    d.pose();
  }

  /** Anyone within the door's swing: nearer the hinge than DOOR.swingClear, between where it stands shut and open? */
  private inSwing(people: readonly DoorPerson[]): boolean {
    for (const p of people) {
      // (in the door's own frame, from the hinge: the door swings from along +x round toward +z, by its angle)
      const r = this.door.toRoot(p.x, p.z), hx = r.x + DOOR.width / 2, hz = r.z;
      const far = Math.hypot(hx, hz), turn = Math.atan2(hz, hx);
      if (far < DOOR.swingClear && turn > -0.25 && turn < this.door.angle + 0.35) return true;
    }
    return false;
  }

  /** Keep a body out of the door's panel and posts (house frame): `out` is written; true if moved. */
  keepOut(x: number, z: number, radius: number, out: { x: number; z: number }): boolean {
    return this.door.keepOut(x, z, radius, out);
  }
}
