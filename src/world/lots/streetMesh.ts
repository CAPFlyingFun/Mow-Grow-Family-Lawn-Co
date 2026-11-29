// ============================================================================
// streetMesh.ts: THE STREET'S GROUND AND ITS LITTLE THINGS, each poured into one mesh (builder.ts).
//
//   FLAT (laid on the ground, one mesh)   the road (asphalt, a dashed yellow centre line, grass verges), each lot's
//                                         driveway, the beds' soil, the trees' mulch rings, the stepping stones
//   SOLID (standing up, one mesh)         fences and hedges, mailboxes, the low plants in the beds
//
// FOLLOWING THE GROUND: everything flat is cut into pieces about a metre or two across, and each corner is put on
// the ground (`ground(x, z)`) and lifted a few centimetres, so the road rises and dips with the land. The lift, and a
// "polygon offset" on the flat mesh's material (neighbourhood.ts: the graphics chip told to draw it as if a hair
// nearer), keep the island's own ground from showing through it.
//
// The road is self-contained on purpose (the brief): stream C's real roads come in Phase 2 and can replace it, using
// the centre line this street exports.
// ============================================================================
import { Mesher, type V3 } from './builder';
import { FRONT_OFFSET, ROAD_HALF, lotToWorld, type StreetPlan } from './street';
import type { LotDetail } from './yards';

const ASPHALT = '#4a4b4d';
const ASPHALT_EDGE = '#3b3c3e';
const CENTRE_LINE = '#e3c454';
const VERGE_GRASS = '#6e9a48';
const DRIVE = '#cbc6bb';
const SOIL = '#4a3427';
const MULCH = '#6b4a32';
const STONE = '#a8a49a';
const HEDGE = '#2f5a2a';
const HEDGE_TOP = '#3f7034';
const POST_WHITE = '#ece7dc';

/** Heights above the ground (metres): each a little above the last, so none flickers into another. */
const LIFT = { verge: 0.04, asphalt: 0.07, line: 0.085, drive: 0.06, soil: 0.05, mulch: 0.05, stone: 0.065 };

export interface StreetMeshes {
  readonly flat: Mesher;
  readonly solid: Mesher;
}

/**
 * Build the street's flat and solid meshes. `ox, oz`: the mesh's own origin in world metres (the street's middle:
 * small numbers keep the graphics chip's sums sharp, as lawn.ts's lawns sit at their own middles).
 */
export function buildStreet(plan: StreetPlan, lots: readonly LotDetail[], ground: (x: number, z: number) => number, ox: number, oz: number): StreetMeshes {
  const flat = new Mesher(), solid = new Mesher();
  road(flat, plan, ground, ox, oz);
  for (const lot of lots) {
    // ---- flat: the driveway (in the lot's own metres, mirrored for its side), soil, mulch, stones ----
    if (lot.drive) {
      const d = lot.drive, f = lot.frame;
      flat.frame(f.cx - ox, f.cz - oz, f.yaw, lot.ds);
      const nx = Math.max(1, Math.ceil((d.x1 - d.x0) / 1.2)), nz = Math.max(1, Math.ceil((d.z1 - d.z0) / 1.5));
      const h = (x: number, z: number) => { const [wx, wz] = lotToWorld(f, x * lot.ds, z); return ground(wx, wz) + LIFT.drive; };
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x0 = d.x0 + ((d.x1 - d.x0) * i) / nx, x1 = d.x0 + ((d.x1 - d.x0) * (i + 1)) / nx;
        const z0 = d.z0 + ((d.z1 - d.z0) * j) / nz, z1 = d.z0 + ((d.z1 - d.z0) * (j + 1)) / nz;
        flat.quad([x0, h(x0, z0), z0], [x1, h(x1, z0), z0], [x1, h(x1, z1), z1], [x0, h(x0, z1), z1], DRIVE, [0, 1, 0]);
      }
    }
    flat.frame(-ox, -oz, 0);
    const lay = (ring: ReadonlyArray<readonly [number, number]>, lift: number, color: string) =>
      flat.flat(ring, ring.map(([x, z]) => ground(x, z) + lift), color);
    for (const r of lot.soil) lay(r, LIFT.soil, SOIL);
    for (const r of lot.mulch) lay(r, LIFT.mulch, MULCH);
    for (const r of lot.stones) lay(r, LIFT.stone, STONE);

    // ---- solid: fences and hedges, the mailbox, the bed plants (world metres) ----
    solid.frame(-ox, -oz, 0);
    for (const fe of lot.fences) fence(solid, fe.a, fe.b, fe.kind, fe.color, ground);
    for (const p of lot.plants) {
      const y = ground(p.x, p.z) + 0.03;
      if (p.tall) solid.gem(p.x, y, p.z, p.size * 0.45, p.size * 1.7, '#7a2f45');       // (a red ti plant: tall and slim)
      else if (p.flower) {
        solid.gem(p.x, y, p.z, p.size, p.size * 0.6, '#3f7a35');                       // (a flowering shrub: green...)
        solid.gem(p.x, y + p.size * 0.35, p.z, p.size * 0.6, p.size * 0.45, p.color);  // (...with its flowers on top)
      } else solid.gem(p.x, y, p.z, p.size, p.size * 0.7, p.color);
    }
    if (lot.mailbox) {
      const m = lot.mailbox, g = ground(m.x, m.z);
      solid.frame(m.x - ox, m.z - oz, m.yaw);
      solid.box(-0.045, 0.045, g - 0.1, g + 1.02, -0.045, 0.045, POST_WHITE);
      solid.box(-0.12, 0.12, g + 1.02, g + 1.24, -0.28, 0.2, m.color, true);
      solid.box(0.12, 0.14, g + 1.1, g + 1.32, -0.1, -0.02, '#c8352c'); // (its little red flag)
      solid.frame(-ox, -oz, 0);
    }
  }
  return { flat, solid };
}

/** THE ROAD: cross sections every 2 m along the centre line (verge, asphalt, verge), and the dashed centre line. */
function road(m: Mesher, plan: StreetPlan, groundTrue: (x: number, z: number) => number, ox: number, oz: number): void {
  m.frame(-ox, -oz, 0);
  // (the road's points are 2 m apart, the ground's 1 m: a bump between two of them poked up through the asphalt, on
  //  Joshua's iPhone, v0.10.6. So each point stands on the highest of the ground there and a metre round it)
  const ground = highGround(groundTrue);
  // across: the verge's outer edge, the asphalt's edge, the asphalt's middle parts
  const across = [-FRONT_OFFSET, -ROAD_HALF, -ROAD_HALF / 2, 0, ROAD_HALF / 2, ROAD_HALF, FRONT_OFFSET];
  const row = (i: number): V3[] => {
    const [x, z] = plan.centre[i], h = plan.heading[i], nx = Math.cos(h), nz = -Math.sin(h);
    return across.map((o, k) => {
      const px = x + nx * o, pz = z + nz * o;
      const asphalt = k > 0 && k < across.length - 1;
      return [px, ground(px, pz) + (asphalt ? LIFT.asphalt : LIFT.verge), pz];
    });
  };
  // (the asphalt's edge at the verge: the asphalt's own height there, so the step down to the verge shows as an edge)
  const edge = (i: number, k: number): V3 => {
    const [x, z] = plan.centre[i], h = plan.heading[i], o = across[k];
    const px = x + Math.cos(h) * o, pz = z - Math.sin(h) * o;
    return [px, ground(px, pz) + LIFT.verge, pz];
  };
  let prev = row(0);
  for (let i = 1; i < plan.centre.length; i++) {
    const cur = row(i);
    for (let k = 0; k < across.length - 1; k++) {
      const verge = k === 0 || k === across.length - 2;
      if (verge) {
        // (the verge reaches in to the asphalt's edge at verge height)
        const a = k === 0 ? prev[0] : edge(i - 1, k), b = k === 0 ? cur[0] : edge(i, k);
        const c = k === 0 ? edge(i, k + 1) : cur[k + 1], d = k === 0 ? edge(i - 1, k + 1) : prev[k + 1];
        m.quad(a, b, c, d, VERGE_GRASS, [0, 1, 0]);
      } else m.quad(prev[k], cur[k], cur[k + 1], prev[k + 1], ASPHALT, [0, 1, 0]);
    }
    // (the asphalt's two edges, the few centimetres up from the verge)
    for (const k of [1, across.length - 2]) {
      const outward: V3 = k === 1 ? [-Math.cos(plan.heading[i]), 0, Math.sin(plan.heading[i])] : [Math.cos(plan.heading[i]), 0, -Math.sin(plan.heading[i])];
      m.quad(edge(i - 1, k), edge(i, k), cur[k], prev[k], ASPHALT_EDGE, outward);
    }
    prev = cur;
  }
  // the centre line: 3 m dashes every 9 m
  const at = (s: number) => {
    const f = Math.min(plan.centre.length - 1.001, Math.max(0, s / 2)), i = Math.floor(f), u = f - i;
    const [x0, z0] = plan.centre[i], [x1, z1] = plan.centre[i + 1];
    return { x: x0 + (x1 - x0) * u, z: z0 + (z1 - z0) * u, h: plan.heading[i] + (plan.heading[i + 1] - plan.heading[i]) * u };
  };
  for (let s = 4; s + 3 < plan.length - 2; s += 9) {
    const a = at(s), b = at(s + 3), w = 0.06;
    const corner = (p: { x: number; z: number; h: number }, side: number): V3 => {
      const x = p.x + Math.cos(p.h) * w * side, z = p.z - Math.sin(p.h) * w * side;
      return [x, ground(x, z) + LIFT.line, z];
    };
    m.quad(corner(a, -1), corner(b, -1), corner(b, 1), corner(a, 1), CENTRE_LINE, [0, 1, 0]);
  }
}

/**
 * A FENCE from a to b (world metres): a low wooden one (posts every 2.4 m at most, a board panel between, a cap rail)
 * or a hedge (a long clipped box of green, in pieces of 3 m at most so it follows the ground).
 */
function fence(m: Mesher, a: readonly [number, number], b: readonly [number, number], kind: 'wood' | 'hedge', color: string, ground: (x: number, z: number) => number): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(len / (kind === 'hedge' ? 3 : 2.4)));
  const pt = (i: number): V3 => { const x = a[0] + ((b[0] - a[0]) * i) / n, z = a[1] + ((b[1] - a[1]) * i) / n; return [x, ground(x, z), z]; };
  for (let i = 0; i < n; i++) {
    const p = pt(i), q = pt(i + 1);
    if (kind === 'hedge') {
      m.beam([p[0], p[1] - 0.05, p[2]], [q[0], q[1] - 0.05, q[2]], 0.7, 0.85, HEDGE, false);
      m.beam([p[0], p[1] + 0.8, p[2]], [q[0], q[1] + 0.8, q[2]], 0.58, 0.22, HEDGE_TOP);
    } else {
      m.beam([p[0], p[1] + 0.12, p[2]], [q[0], q[1] + 0.12, q[2]], 0.03, 0.78, color, false); // (the boards)
      m.beam([p[0], p[1] + 0.9, p[2]], [q[0], q[1] + 0.9, q[2]], 0.09, 0.05, color);         // (the cap rail)
    }
  }
  if (kind === 'wood') for (let i = 0; i <= n; i++) {
    const p = pt(i);
    m.box(p[0] - 0.05, p[0] + 0.05, p[1] - 0.1, p[1] + 1.0, p[2] - 0.05, p[2] + 0.05, color);
  }
}

/** The ground's height as the highest of it at (x, z) and a metre each way round: a road laid on it stays above every
 *  bump between its points (exported: stream C's roads stand on it too). */
export function highGround(ground: (x: number, z: number) => number): (x: number, z: number) => number {
  return (x, z) => Math.max(ground(x, z), ground(x + 1, z), ground(x - 1, z), ground(x, z + 1), ground(x, z - 1));
}
