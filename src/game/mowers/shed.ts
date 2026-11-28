// ============================================================================
// shed.ts: A STAND-IN TOOL SHED, so the shop's SHED prompt has something to stand by until stream D builds the
// couple's home (DEVELOPMENT_PLAN.md D: GDM's `world/home` for their house near the water). A small wooden garden shed
// (2 m wide, 1.6 m deep, 2.2 m to the ridge) with a door, from shapes, as one merged mesh (one draw: parts.ts).
// Its own frame: the door's middle at (0, 0, 0) on the ground, the door facing +z (turn it with the shed's yaw), the
// shed behind it (-z). Once D's home has a shed, this goes, and index.ts's `shed` option points at D's door instead.
// ============================================================================
import * as THREE from 'three';
import { MOWER_MATERIAL, Parts } from './parts';

export function shedStandIn(): THREE.Mesh {
  const WOOD = '#8a6a48', TRIM = '#e9e2d0', ROOF = '#4b5560', DOOR = '#6d5238';
  const W = 2, D = 1.6, H = 1.8;
  const p = new Parts();
  // the walls (a box), the floor's edge, the corner trim
  p.box(W, H, D, WOOD, 0, H / 2, -D / 2);
  p.box(W + 0.06, 0.1, D + 0.06, TRIM, 0, 0.05, -D / 2);
  for (const sx of [-1, 1]) for (const sz of [0, -D]) p.box(0.06, H, 0.06, TRIM, sx * W / 2, H / 2, sz);
  // the roof: two sloping boards meeting at a ridge along x
  const slope = Math.atan2(0.4, D / 2), len = Math.hypot(0.4, D / 2) + 0.12;
  for (const s of [-1, 1]) p.box(W + 0.2, 0.05, len, ROOF, 0, H + 0.2, -D / 2 + s * (D / 4 + 0.03), s * slope);
  // the gable ends, front and back: the triangle under the roof filled with three boards, each shorter than the one below
  for (const z of [0.001, -D - 0.001]) for (let k = 0; k < 3; k++) p.box(W * (0.8 - k * 0.27), 0.13, 0.04, WOOD, 0, H + 0.065 + k * 0.13, z);
  // the double door, its frame and handle
  p.box(1.1, 1.6, 0.04, DOOR, 0, 0.85, 0.02);
  p.box(0.03, 1.6, 0.05, TRIM, 0, 0.85, 0.03);
  p.box(1.2, 0.06, 0.05, TRIM, 0, 1.68, 0.03);
  for (const sx of [-1, 1]) p.box(0.06, 1.66, 0.05, TRIM, sx * 0.58, 0.85, 0.03);
  p.cyl(0.02, 0.06, '#c9ccd0', 0.08, 0.9, 0.06, 'z', 8);
  return new THREE.Mesh(p.build(), MOWER_MATERIAL);
}

// ==================================================================================================================
// THE ISLAND SHED (Phase 2, 2026-11-28): the proper one, to replace `shedStandIn()` by the couple's driveway. A small
// Kauaʻi-style wooden shed, plantation-cottage style like the houses on the street: board-and-batten walls painted sage
// green, white trim, a corrugated tin roof with a deep overhang at the front (shade over the doors, as island sheds
// have), a little louvred window on the side, a step-free ramp into it, and DOUBLE DOORS WIDE ENOUGH FOR A RIDING MOWER:
// 2.0 m wide and 2.15 m high (a 52" zero-turn is about 1.6 m across its deck, the Cloud Nine's cab 2.0 m tall).
// 3.2 m wide, 3.8 m deep, 2.4 m at the eaves, 3.1 m at the ridge. Its frame as the stand-in's: the doors' middle at
// (0, 0, 0) on the ground, facing +z (turn it with the shed's yaw); the shed behind it (-z). Three draws: the shed, and
// each door (`open(share)` swings them out: 0 shut .. 1 open wide), all with the mowers' one material.
// ==================================================================================================================

export class IslandShed {
  readonly root = new THREE.Group();
  private readonly doors: [THREE.Mesh, THREE.Mesh];
  private share = 0;
  private shareTo = 0;
  /** Inside, where a mower is parked (local: the middle of its floor), for when mowers go into the shed. */
  readonly inside = { x: 0, z: -1.9 };
  static readonly W = 3.2;
  static readonly D = 3.8;
  static readonly DOOR_W = 2.0;
  static readonly DOOR_H = 2.15;

  constructor() {
    this.root.add(new THREE.Mesh(islandShedGeometry(), MOWER_MATERIAL));
    const leaf = doorLeafGeometry();
    const make = (side: 1 | -1) => {
      const m = new THREE.Mesh(leaf, MOWER_MATERIAL);
      m.position.set(side * IslandShed.DOOR_W / 2, 0.12, 0.03);
      // (each leaf is drawn reaching toward -x from its hinge: the right-hand one is turned round to reach +x)
      if (side < 0) m.scale.x = -1;
      this.root.add(m);
      return m;
    };
    this.doors = [make(1), make(-1)];
  }

  /** Open the doors (true) or shut them; they swing over a second or so (`tick`). */
  setOpen(open: boolean): void { this.shareTo = open ? 1 : 0; }
  /** Each frame (only does anything while the doors move). */
  tick(dt: number): void {
    if (this.share === this.shareTo) return;
    this.share = this.share < this.shareTo ? Math.min(this.shareTo, this.share + dt * 1.2) : Math.max(this.shareTo, this.share - dt * 1.2);
    const e = this.share * this.share * (3 - 2 * this.share), a = e * 1.9;
    // (the left leaf, hinged at +x, swings out toward +z: round y, positive; the right one the mirror of it)
    this.doors[0].rotation.y = a;
    this.doors[1].rotation.y = -a;
  }
}

function islandShedGeometry(): THREE.BufferGeometry {
  const SAGE = '#7f9a7a', BATTEN = '#748e70', TRIM = '#f1ede2', TIN = '#a9b0b5', RIB = '#949ba1', FLOOR = '#8a6a48', DARK = '#2a2420';
  const W = IslandShed.W, D = IslandShed.D, EAVE = 2.4, RIDGE = 3.1, DW = IslandShed.DOOR_W, DH = IslandShed.DOOR_H;
  const p = new Parts();
  const T = 0.08; // (the walls' thickness)
  // the floor on its skids, and the ramp up to the doors (its rise is the floor's 0.12 m)
  p.box(W, 0.12, D, FLOOR, 0, 0.06, -D / 2);
  p.box(DW, 0.03, 0.6, FLOOR, 0, 0.055, 0.3, Math.atan2(0.12, 0.6));
  // the walls: back, sides, and the front either side of and over the doorway
  p.box(W, EAVE, T, SAGE, 0, EAVE / 2 + 0.12, -D + T / 2);
  for (const sx of [-1, 1]) p.box(T, EAVE, D, SAGE, sx * (W / 2 - T / 2), EAVE / 2 + 0.12, -D / 2);
  const side = (W - DW) / 2;
  for (const sx of [-1, 1]) p.box(side, EAVE, T, SAGE, sx * (DW / 2 + side / 2), EAVE / 2 + 0.12, -T / 2);
  p.box(DW, EAVE - DH, T, SAGE, 0, 0.12 + DH + (EAVE - DH) / 2, -T / 2);
  // the gable ends (the triangle under the roof), in steps of board, front and back
  for (const z of [-T / 2, -D + T / 2]) for (let k = 0; k < 4; k++) {
    const h = (RIDGE - EAVE) / 4;
    p.box(W * (1 - (k + 0.5) / 4.2), h, T, SAGE, 0, 0.12 + EAVE + h * (k + 0.5), z);
  }
  // board and batten: thin battens up the front and sides
  for (let k = 0; k <= 8; k++) {
    const x = -W / 2 + (k / 8) * W;
    if (Math.abs(x) > DW / 2 + 0.05) p.box(0.04, EAVE, 0.02, BATTEN, x, EAVE / 2 + 0.12, 0.005);
  }
  for (const sx of [-1, 1]) for (let k = 1; k < 8; k++) p.box(0.02, EAVE, 0.04, BATTEN, sx * (W / 2 + 0.005), EAVE / 2 + 0.12, -(k / 8) * D);
  // the white trim: corners, the door frame, the fascia
  for (const sx of [-1, 1]) for (const z of [0, -D]) p.box(0.1, EAVE, 0.1, TRIM, sx * W / 2, EAVE / 2 + 0.12, z);
  for (const sx of [-1, 1]) p.box(0.1, DH, 0.06, TRIM, sx * (DW / 2 + 0.05), DH / 2 + 0.12, 0.02);
  p.box(DW + 0.2, 0.12, 0.06, TRIM, 0, DH + 0.18, 0.02);
  // the side window (louvred, as the plantation cottages): its frame and three slats
  p.box(0.06, 0.6, 0.7, TRIM, W / 2 + 0.03, 1.5, -D / 2);
  for (let k = 0; k < 4; k++) p.box(0.04, 0.03, 0.62, DARK, W / 2 + 0.05, 1.28 + k * 0.14, -D / 2, 0, 0, 0.5);
  // THE TIN ROOF: two sloping sheets meeting at the ridge (along z), ribbed, overhanging 0.6 m at the front for shade
  const run = W / 2 + 0.25, rise = RIDGE - EAVE, slope = Math.atan2(rise, W / 2), len = Math.hypot(run, rise * run / (W / 2)) + 0.05;
  const depth = D + 0.9, zMid = -D / 2 + 0.3;
  for (const s of [-1, 1]) {
    const cx = s * run / 2, cy = 0.12 + RIDGE - rise * (run / 2) / (W / 2) + 0.05;
    p.box(len, 0.03, depth, TIN, cx, cy, zMid, 0, 0, -s * slope);
    // (its ribs: raised strips down the slope)
    for (let k = -4; k <= 4; k++) p.box(len, 0.025, 0.03, RIB, cx, cy + 0.025, zMid + (k / 4.5) * depth / 2, 0, 0, -s * slope);
  }
  p.box(0.16, 0.06, depth, TRIM, 0, 0.12 + RIDGE + 0.06, zMid); // (the ridge cap)
  // two posts holding up the front overhang, and the dark inside seen through the doorway (its back wall's inner face)
  for (const sx of [-1, 1]) p.box(0.1, EAVE - 0.05, 0.1, TRIM, sx * (W / 2 - 0.05), (EAVE + 0.12) / 2, 0.55);
  p.box(W - 0.2, EAVE - 0.1, 0.02, DARK, 0, EAVE / 2 + 0.12, -D + T + 0.02);
  return p.build();
}

/** One door leaf in its own frame: its hinge at the origin, reaching toward -x half the doorway (a Z-braced plank door). */
function doorLeafGeometry(): THREE.BufferGeometry {
  const PLANK = '#6d5238', BRACE = '#5c4530', TRIM = '#f1ede2';
  const w = IslandShed.DOOR_W / 2 - 0.01, h = IslandShed.DOOR_H - 0.02;
  const p = new Parts();
  for (let k = 0; k < 5; k++) p.box(w / 5 - 0.008, h, 0.04, k % 2 ? PLANK : '#755a3f', -(k + 0.5) * (w / 5), h / 2, 0);
  // the Z brace: top and bottom rails and the diagonal
  for (const y of [0.25, h - 0.25]) p.box(w - 0.06, 0.12, 0.03, BRACE, -w / 2, y, 0.03);
  const dx = w - 0.1, dy = h - 0.5;
  p.box(0.1, Math.hypot(dx, dy), 0.03, BRACE, -w / 2, h / 2, 0.03, 0, 0, Math.atan2(dx, dy));
  // the hinges and the handle
  for (const y of [0.3, h - 0.3]) p.box(0.22, 0.04, 0.02, '#2a2c30', -0.11, y, 0.05);
  p.cyl(0.02, 0.12, TRIM, -w + 0.08, h / 2, 0.06, 'y', 8);
  return p.build();
}
