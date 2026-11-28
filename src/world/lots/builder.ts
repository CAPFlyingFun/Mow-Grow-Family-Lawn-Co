// ============================================================================
// builder.ts: A SMALL MESH MAKER: boxes, beams, roofs and flat shapes, all poured into ONE geometry.
//
// Why: the graphics chip pays for each separate thing it is asked to draw (a "draw call") far more than for the
// triangles in it. A house made of 200 boxes as 200 meshes would be 200 draw calls; poured into one geometry it is
// one. So every house here is one mesh, and the fences, mailboxes and bed plants of the whole street are one more.
//
// HOW: each shape adds its triangles to three long lists (corner positions, which way each face points, and colour),
// and `geometry()` hands them to three.js at the end. Colour is per corner ("vertex colours"), so one material serves
// walls, roofs, trim and windows alike: no textures, no extra materials, one draw.
//
// THE FRAME: shapes are given in the lot's own metres (x across, z toward the road, y up), and `frame()` says where
// that lot is (its middle and yaw) and whether it is mirrored (x -> -x, for a driveway on the other side). Mirroring
// turns every triangle inside out, so each face is given a rough "outward" direction (`out`) and its corners are put
// in the order that makes it face that way: then mirrored or not, every face shows its front to the outside.
// ============================================================================
import * as THREE from 'three';

export type V3 = readonly [number, number, number];

/** sRGB hex -> the linear numbers three.js wants in a colour list (cached: a street uses a few dozen colours). */
const linear = new Map<string, [number, number, number]>();
export function rgb(hex: string): [number, number, number] {
  let c = linear.get(hex);
  if (!c) { const k = new THREE.Color(hex); c = [k.r, k.g, k.b]; linear.set(hex, c); }
  return c;
}

export class Mesher {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private ox = 0; private oz = 0; private cs = 1; private sn = 0; private mx = 1;
  private readonly a = new THREE.Vector3(); private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3(); private readonly d = new THREE.Vector3();
  private readonly n = new THREE.Vector3(); private readonly o = new THREE.Vector3();
  private readonly e1 = new THREE.Vector3(); private readonly e2 = new THREE.Vector3();

  /** Where the shapes that follow are: a lot's middle (relative to the mesh's own origin), its yaw, mirrored or not. */
  frame(ox: number, oz: number, yaw: number, mirror: 1 | -1 = 1): this {
    this.ox = ox; this.oz = oz; this.cs = Math.cos(yaw); this.sn = Math.sin(yaw); this.mx = mirror;
    return this;
  }

  /** How many triangles so far. */
  get triangles(): number { return this.pos.length / 9; }

  private put(p: V3, out: THREE.Vector3): THREE.Vector3 {
    const x = p[0] * this.mx, z = p[2];
    return out.set(this.ox + x * this.cs + z * this.sn, p[1], this.oz - x * this.sn + z * this.cs);
  }

  /** A triangle (frame metres) facing roughly `out` (frame direction). */
  tri(p: V3, q: V3, r: V3, color: string, out: V3): void {
    const A = this.put(p, this.a), B = this.put(q, this.b), C = this.put(r, this.c);
    // the outward direction, turned and mirrored as the points were (a direction: no move)
    const ox = out[0] * this.mx, oz = out[2];
    this.o.set(ox * this.cs + oz * this.sn, out[1], -ox * this.sn + oz * this.cs);
    this.n.crossVectors(this.e1.subVectors(B, A), this.e2.subVectors(C, A));
    if (this.n.lengthSq() < 1e-14) return; // (a sliver: nothing to draw)
    let P = A, Q = B, R = C;
    if (this.n.dot(this.o) < 0) { Q = C; R = B; this.n.negate(); } // (the wrong way round: swap two corners)
    this.n.normalize();
    const k = rgb(color);
    for (const v of [P, Q, R]) { this.pos.push(v.x, v.y, v.z); this.nor.push(this.n.x, this.n.y, this.n.z); this.col.push(k[0], k[1], k[2]); }
  }

  /** A four-cornered face (corners in order round it). */
  quad(p: V3, q: V3, r: V3, s: V3, color: string, out: V3): void {
    this.tri(p, q, r, color, out);
    this.tri(p, r, s, color, out);
  }

  /** A box, square to the frame. `bottom` false leaves its underside off (a box standing on the ground: never seen). */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string, bottom = false, top = true): void {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, [0, 0, 1]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], color, [0, 0, -1]);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], color, [1, 0, 0]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, [-1, 0, 0]);
    if (top) this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], color, [0, 1, 0]);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, [0, -1, 0]);
  }

  /**
   * A BEAM from a to b (frame metres: the middle of its bottom face at each end), `w` wide and `h` tall, its sides kept
   * upright however much it slopes (a fence rail or a hedge going up a slope: its top follows the slope, its sides
   * stand plumb).
   */
  beam(a: V3, b: V3, w: number, h: number, color: string, top = true): void {
    const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    const sx = (-dz / len) * (w / 2), sz = (dx / len) * (w / 2); // (half its width, square to it, flat)
    const a0: V3 = [a[0] - sx, a[1], a[2] - sz], a1: V3 = [a[0] + sx, a[1], a[2] + sz];
    const b0: V3 = [b[0] - sx, b[1], b[2] - sz], b1: V3 = [b[0] + sx, b[1], b[2] + sz];
    const up = (p: V3): V3 => [p[0], p[1] + h, p[2]];
    const side: V3 = [sx, 0, sz], along: V3 = [dx, 0, dz];
    this.quad(a1, b1, up(b1), up(a1), color, side);
    this.quad(a0, b0, up(b0), up(a0), color, [-sx, 0, -sz]);
    this.quad(a0, a1, up(a1), up(a0), color, [-along[0], 0, -along[2]]);
    this.quad(b0, b1, up(b1), up(b0), color, along);
    if (top) this.quad(up(a0), up(a1), up(b1), up(b0), color, [0, 1, 0]);
  }

  /**
   * A GABLE ROOF over the box x0..x1, z0..z1 (eaves at height y, the ridge `rise` above): its ridge along x (`alongX`)
   * or along z; the roof hangs `over` past the walls; the two triangular gable ends are wall-coloured (`gable`), and a
   * soffit (the underside of the overhang) in `trim` keeps you from seeing up into the roof.
   */
  gable(x0: number, x1: number, z0: number, z1: number, y: number, rise: number, over: number, alongX: boolean, roof: string, gable: string, trim: string): void {
    const X0 = x0 - over, X1 = x1 + over, Z0 = z0 - over, Z1 = z1 + over, t = 0.12;
    if (alongX) {
      const zm = (z0 + z1) / 2, yt = y + rise, drop = (over / ((z1 - z0) / 2)) * rise; // (the eave hangs lower past the wall)
      const ye = y - drop;
      this.quad([X0, ye, Z1], [X1, ye, Z1], [X1, yt, zm], [X0, yt, zm], roof, [0, 1, 1]);
      this.quad([X0, ye, Z0], [X1, ye, Z0], [X1, yt, zm], [X0, yt, zm], roof, [0, 1, -1]);
      // (its thickness at the eaves and the gable ends, as tin on rafters)
      this.quad([X0, ye - t, Z1], [X1, ye - t, Z1], [X1, ye, Z1], [X0, ye, Z1], trim, [0, 0, 1]);
      this.quad([X0, ye - t, Z0], [X1, ye - t, Z0], [X1, ye, Z0], [X0, ye, Z0], trim, [0, 0, -1]);
      for (const [x, s] of [[x0, -1], [x1, 1]] as const) this.tri([x, y, z0], [x, y, z1], [x, yt, zm], gable, [s, 0, 0]);
      for (const [X, s] of [[X0, -1], [X1, 1]] as const) {
        this.quad([X, ye - t, Z0], [X, ye, Z0], [X, yt, zm], [X, yt - t, zm], trim, [s, 0, 0]);
        this.quad([X, ye - t, Z1], [X, ye, Z1], [X, yt, zm], [X, yt - t, zm], trim, [s, 0, 0]);
      }
      this.quad([X0, ye - t, Z0], [X1, ye - t, Z0], [X1, ye - t, Z1], [X0, ye - t, Z1], trim, [0, -1, 0]);
    } else {
      const xm = (x0 + x1) / 2, yt = y + rise, drop = (over / ((x1 - x0) / 2)) * rise;
      const ye = y - drop;
      this.quad([X1, ye, Z0], [X1, ye, Z1], [xm, yt, Z1], [xm, yt, Z0], roof, [1, 1, 0]);
      this.quad([X0, ye, Z0], [X0, ye, Z1], [xm, yt, Z1], [xm, yt, Z0], roof, [-1, 1, 0]);
      this.quad([X1, ye - t, Z0], [X1, ye - t, Z1], [X1, ye, Z1], [X1, ye, Z0], trim, [1, 0, 0]);
      this.quad([X0, ye - t, Z0], [X0, ye - t, Z1], [X0, ye, Z1], [X0, ye, Z0], trim, [-1, 0, 0]);
      for (const [z, s] of [[z0, -1], [z1, 1]] as const) this.tri([x0, y, z], [x1, y, z], [xm, yt, z], gable, [0, 0, s]);
      for (const [Z, s] of [[Z0, -1], [Z1, 1]] as const) {
        this.quad([X0, ye - t, Z], [X0, ye, Z], [xm, yt, Z], [xm, yt - t, Z], trim, [0, 0, s]);
        this.quad([X1, ye - t, Z], [X1, ye, Z], [xm, yt, Z], [xm, yt - t, Z], trim, [0, 0, s]);
      }
      this.quad([X0, ye - t, Z0], [X1, ye - t, Z0], [X1, ye - t, Z1], [X0, ye - t, Z1], trim, [0, -1, 0]);
    }
  }

  /** A HIP ROOF (sloping down on all four sides) over x0..x1, z0..z1, eaves at y, its ridge `rise` above. */
  hip(x0: number, x1: number, z0: number, z1: number, y: number, rise: number, over: number, roof: string, trim: string): void {
    const X0 = x0 - over, X1 = x1 + over, Z0 = z0 - over, Z1 = z1 + over, t = 0.12;
    const w = X1 - X0, d = Z1 - Z0, half = Math.min(w, d) / 2, yt = y + rise;
    const ye = y - (over / Math.max(0.1, Math.min(x1 - x0, z1 - z0) / 2)) * rise;
    // (the ridge runs along the longer side, as long as that side less the shorter: a pyramid when square)
    const r0: V3 = w >= d ? [X0 + half, yt, (Z0 + Z1) / 2] : [(X0 + X1) / 2, yt, Z0 + half];
    const r1: V3 = w >= d ? [X1 - half, yt, (Z0 + Z1) / 2] : [(X0 + X1) / 2, yt, Z1 - half];
    const c00: V3 = [X0, ye, Z0], c10: V3 = [X1, ye, Z0], c11: V3 = [X1, ye, Z1], c01: V3 = [X0, ye, Z1];
    if (w >= d) {
      this.quad(c01, c11, r1, r0, roof, [0, 1, 1]);
      this.quad(c00, c10, r1, r0, roof, [0, 1, -1]);
      this.tri(c00, c01, r0, roof, [-1, 1, 0]);
      this.tri(c10, c11, r1, roof, [1, 1, 0]);
    } else {
      this.quad(c10, c11, r1, r0, roof, [1, 1, 0]);
      this.quad(c00, c01, r1, r0, roof, [-1, 1, 0]);
      this.tri(c00, c10, r0, roof, [0, 1, -1]);
      this.tri(c01, c11, r1, roof, [0, 1, 1]);
    }
    this.box(X0, X1, ye - t, ye, Z0, Z1, trim, true, false); // (the fascia round the eaves and the soffit under them)
  }

  /** A SHED (single slope) roof: x0..x1, z0..z1, at height `yHigh` along z0 falling to `yLow` along z1. */
  shed(x0: number, x1: number, z0: number, z1: number, yHigh: number, yLow: number, roof: string, trim: string): void {
    const t = 0.1, dir = Math.sign(z1 - z0) || 1;
    this.quad([x0, yHigh, z0], [x1, yHigh, z0], [x1, yLow, z1], [x0, yLow, z1], roof, [0, 1, dir * 0.3]);
    this.quad([x0, yHigh - t, z0], [x1, yHigh - t, z0], [x1, yLow - t, z1], [x0, yLow - t, z1], trim, [0, -1, 0]);
    this.quad([x0, yLow - t, z1], [x1, yLow - t, z1], [x1, yLow, z1], [x0, yLow, z1], trim, [0, 0, dir]);
    this.quad([x0, yHigh - t, z0], [x0, yLow - t, z1], [x0, yLow, z1], [x0, yHigh, z0], trim, [-1, 0, 0]);
    this.quad([x1, yHigh - t, z0], [x1, yLow - t, z1], [x1, yLow, z1], [x1, yHigh, z0], trim, [1, 0, 0]);
  }

  /** A four-sided pyramid (a steeple's spire) on the square cx +- half, cz +- half at height y. */
  pyramid(cx: number, cz: number, half: number, y: number, rise: number, color: string): void {
    const top: V3 = [cx, y + rise, cz];
    const c: V3[] = [[cx - half, y, cz - half], [cx + half, y, cz - half], [cx + half, y, cz + half], [cx - half, y, cz + half]];
    const outs: V3[] = [[0, 0.5, -1], [1, 0.5, 0], [0, 0.5, 1], [-1, 0.5, 0]];
    for (let i = 0; i < 4; i++) this.tri(c[i], c[(i + 1) % 4], top, color, outs[i]);
  }

  /** A low plant: a squat eight-faced gem `w` across and `h` tall, standing on y. */
  gem(x: number, y: number, z: number, w: number, h: number, color: string): void {
    const r = w / 2, mid = y + h * 0.4, top: V3 = [x, y + h, z], bot: V3 = [x, y, z];
    const ring: V3[] = [[x + r, mid, z], [x, mid, z + r], [x - r, mid, z], [x, mid, z - r]];
    for (let i = 0; i < 4; i++) {
      const p = ring[i], q = ring[(i + 1) % 4], ox = (p[0] + q[0]) / 2 - x, oz = (p[2] + q[2]) / 2 - z;
      this.tri(p, q, top, color, [ox, 0.6, oz]);
      this.tri(p, q, bot, color, [ox, -0.4, oz]);
    }
  }

  /**
   * A FLAT SHAPE ON THE GROUND (a bed's soil, a stepping stone, a driveway): a ring of points (frame metres x, z, with
   * each point's height `y`), cut into triangles (three.js's ShapeUtils, "ear clipping"), facing up.
   */
  flat(ring: ReadonlyArray<readonly [number, number]>, heights: readonly number[], color: string): void {
    const pts = ring.map(([x, z]) => new THREE.Vector2(x, z));
    const faces = THREE.ShapeUtils.triangulateShape(pts, []);
    for (const [i, j, k] of faces)
      this.tri([ring[i][0], heights[i], ring[i][1]], [ring[j][0], heights[j], ring[j][1]], [ring[k][0], heights[k], ring[k][1]], color, [0, 1, 0]);
  }

  /** Everything so far, as one geometry (null if nothing was added). */
  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}
