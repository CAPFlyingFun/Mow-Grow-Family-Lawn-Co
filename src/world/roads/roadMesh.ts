// ============================================================================
// roadMesh.ts: THE ROADS' SHAPES, laid on the 1 m ground. Two meshes for the whole network, so two draw calls:
//
//   NEAR (within NEAR_R metres of where it was built: rebuilt as the camera moves on)
//        asphalt that follows every bump of the 1 m ground across and along (a cross section every 2 m, a point
//        every 2 m or less across it), grass verges, the asphalt's edge a few centimetres up from the verge, painted
//        lines on the main roads (double yellow down Kūhiō Hwy, dashed yellow on the others, white edge lines, white
//        lane lines on 4-lane stretches), a patch of asphalt at each junction (so the corner between two roads has
//        no gap of grass), and bridges drawn straight across with a deck, sides and railings.
//   FAR  (all of it, built once)
//        just the asphalt, a cross section every 12 m and two corners each: from a few hundred metres up, a road is a
//        grey ribbon. It is told not to draw inside the near mesh's circle (a "discard" in its shader: see roads.ts),
//        so the two never fight over the same spot.
//
// FOLLOWING THE GROUND: each corner is put on `ground(x, z)` and lifted a few centimetres (and its material drawn a
// hair nearer: "polygon offset"), as D's street is. The island's own ground mesh is coarser further from the camera
// (terrainView.ts: 1 m within 170 m, 2 m to 420 m, 4 m beyond), and a coarser ground can poke up through a road
// that hugs the 1 m heights, so the further a piece is from where the near mesh was built, the higher it is lifted
// (RAMP): at the edge of the near circle a few tens of centimetres, which nobody sees from there.
//
// EVERY CORNER HAS ITS OWN COLOUR (vertex colours, as D's builder does) and its own normal (which way is up there,
// from the ground's slope), so one plain Lambert material serves asphalt, lines and grass in one draw.
// ============================================================================
import { detail } from '../../core/detail';
import * as THREE from 'three';
import type { Edge, RoadGraph } from './graph';
import { MAIN } from './network';
import type { RoadKind } from './format';

/** The near mesh reaches this far from where it was built (metres). */
export const NEAR_R = 450;
/** The near mesh's reach now: NEAR_R at the Detail setting's share (core/detail.ts; 200 m at Low, 300 at Medium). */
export function nearR(): number { return NEAR_R * detail().roads; }

const C = {
  asphalt: '#4a4b4d',      // (the same as D's street: streetMesh.ts)
  verge: '#6e9a48',        // (the same as D's verges)
  yellow: '#e3c454',       // (D's centre line)
  white: '#e9e7df',
  concrete: '#b9b4aa',     // (a bridge's deck edge, its sidewalks)
  rail: '#d8d4cb',
};

/** How high above the ground each thing is (metres). The main roads a hair above the side streets, so where two
 *  roads overlap at a junction the main road's paint shows; all below D's street (0.07), which wins where its end and
 *  our connector meet. */
const LIFT: Record<RoadKind, number> = {
  primary: 0.068, secondary: 0.066, tertiary: 0.064, link: 0.063, residential: 0.062, unclassified: 0.062,
  procedural: 0.07, connector: 0.06,
};
const VERGE_LIFT = 0.035, LINE_LIFT = 0.02, JUNCTION_DROP = 0.004;
/** The extra lift with distance from the near mesh's middle: none within 150 m, then up to 0.35 m at its edge. */
function ramp(d: number): number {
  // (v0.10.6: none here any more: the near roads are lifted by their distance from the CAMERA on the graphics chip,
  //  world/groundLift.ts, which keeps up as you move; this lift went by the near mesh's middle, up to 150 m behind)
  void d;
  return 0;
}

/** sRGB hex -> linear, cached (three.js wants vertex colours linear). */
const lin = new Map<string, [number, number, number]>();
function rgb(hex: string): [number, number, number] {
  let c = lin.get(hex);
  if (!c) { const k = new THREE.Color(hex); c = [k.r, k.g, k.b]; lin.set(hex, c); }
  return c;
}

type V3 = [number, number, number];

/**
 * A GROWING MESH: corners (position, normal, colour) and the triangles between them by number ("indexed": a corner
 * shared by the pieces either side of it is stored once). Positions are relative to the mesh's own origin (ox, oz),
 * so the numbers stay small and sharp on the graphics chip.
 */
/**
 * NUMBERS KEPT IN BLOCKS: a long list that grows without ever being copied (a plain array that outgrows its room is
 * copied whole to a bigger one, which, with a hundred thousand numbers in it, is a hitch in a frame). Each block is a
 * fixed-size typed array; `join()` puts them end to end once, at the end.
 */
class Blocks<T extends Float32Array | Uint32Array> {
  private readonly full: T[] = [];
  private cur: T;
  private at = 0;
  private readonly size = 1 << 15; // (a power of two, so finding a number's block is a shift, not a division)
  constructor(private readonly make: (n: number) => T) { this.cur = make(this.size); }
  get length(): number { return this.full.length * this.size + this.at; }
  push(v: number): void {
    if (this.at === this.size) { this.full.push(this.cur); this.cur = this.make(this.size); this.at = 0; }
    this.cur[this.at++] = v;
  }
  /** The n-th number (for reading back a corner's position). */
  get(i: number): number {
    const b = i >>> 15, k = i & 32767;
    return b < this.full.length ? this.full[b][k] : this.cur[k];
  }
  join(): T {
    const out = this.make(this.length);
    let o = 0;
    for (const b of this.full) { out.set(b, o); o += b.length; }
    out.set(this.cur.subarray(0, this.at), o);
    return out;
  }
}

export class Strips {
  private readonly pos = new Blocks((n) => new Float32Array(n));
  private readonly nor = new Blocks((n) => new Float32Array(n));
  private readonly col = new Blocks((n) => new Float32Array(n));
  private readonly idx = new Blocks((n) => new Uint32Array(n));
  constructor(readonly ox: number, readonly oz: number) {}

  get triangles(): number { return this.idx.length / 3; }
  get vertices(): number { return this.pos.length / 3; }

  /** A corner at world (x, y, z), facing `n`, coloured. Returns its number. */
  vert(x: number, y: number, z: number, n: V3, color: string): number {
    const c = rgb(color);
    this.pos.push(x - this.ox); this.pos.push(y); this.pos.push(z - this.oz);
    this.nor.push(n[0]); this.nor.push(n[1]); this.nor.push(n[2]);
    this.col.push(c[0]); this.col.push(c[1]); this.col.push(c[2]);
    return this.pos.length / 3 - 1;
  }

  /** Two triangles a-b-c-d (round the quad), turned so they face `out` (up unless told). */
  quad(a: number, b: number, c: number, d: number, out: V3 = [0, 1, 0]): void {
    const p = this.pos;
    const ax = p.get(a * 3), ay = p.get(a * 3 + 1), az = p.get(a * 3 + 2);
    const ux = p.get(b * 3) - ax, uy = p.get(b * 3 + 1) - ay, uz = p.get(b * 3 + 2) - az;
    const vx = p.get(c * 3) - ax, vy = p.get(c * 3 + 1) - ay, vz = p.get(c * 3 + 2) - az;
    // (the face's normal is u x v; three.js shows a triangle's front when its corners go anticlockwise as seen,
    //  which is when that normal points at the viewer: if it points away from `out`, go round the other way)
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) this.tri(a, b, c, d); else this.tri(a, c, b, d);
  }

  /** Triangles a-b-c and a-c-d (a quad's two, in the order given). */
  private tri(a: number, b: number, c: number, d: number): void {
    const I = this.idx;
    I.push(a); I.push(b); I.push(c);
    I.push(a); I.push(c); I.push(d);
  }

  /** A fan round a middle corner (a junction's patch). */
  fan(mid: number, ring: number[]): void {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const p = this.pos, I = this.idx;
      const ux = p.get(a * 3) - p.get(mid * 3), uz = p.get(a * 3 + 2) - p.get(mid * 3 + 2);
      const vx = p.get(b * 3) - p.get(mid * 3), vz = p.get(b * 3 + 2) - p.get(mid * 3 + 2);
      I.push(mid);
      if (uz * vx - ux * vz >= 0) { I.push(a); I.push(b); } else { I.push(b); I.push(a); }
    }
  }

  /**
   * The finished geometry. `sphere`: the ball it all fits in (mesh metres), when the caller knows it: three.js would
   * otherwise work it out by going over every corner twice, a few milliseconds in the frame the mesh is swapped in.
   */
  geometry(sphere?: { x: number; z: number; r: number }): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.join(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.join(), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.join(), 3));
    const idx = this.idx.join();
    g.setIndex(new THREE.BufferAttribute(this.vertices > 65535 ? idx : new Uint16Array(idx), 1)); // (16-bit when it fits: half the memory)
    if (sphere) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(sphere.x, 0, sphere.z), sphere.r);
    else g.computeBoundingSphere();
    return g;
  }
}

/** One cross section's place: where along the edge, the point, and the way it runs (unit). */
interface Sample { along: number; x: number; z: number; tx: number; tz: number }

/** Points along an edge every `step` metres or less (its own corners kept, so a sharp bend stays sharp). */
function samples(g: RoadGraph, e: Edge, step: number): Sample[] {
  const out: Sample[] = [];
  const at = (s: number): Sample => {
    const [x, z] = g.pointAt(e, s);
    const [x0, z0] = g.pointAt(e, s - 1), [x1, z1] = g.pointAt(e, s + 1);
    const L = Math.hypot(x1 - x0, z1 - z0) || 1;
    return { along: s, x, z, tx: (x1 - x0) / L, tz: (z1 - z0) / L };
  };
  // (each piece between two of the edge's own points cut into equal bits no longer than `step`)
  for (let i = 0; i + 1 < e.cum.length; i++) {
    const a = e.cum[i], b = e.cum[i + 1], n = Math.max(1, Math.ceil((b - a) / step));
    for (let k = 0; k < n; k++) out.push(at(a + ((b - a) * k) / n));
  }
  out.push(at(e.len));
  return out;
}

/** Which way is up on the ground at (x, z) (from its slope over `r` metres either way). */
function upAt(ground: (x: number, z: number) => number, x: number, z: number, r = 1): V3 {
  const dx = ground(x - r, z) - ground(x + r, z), dz = ground(x, z - r) - ground(x, z + r);
  const L = Math.hypot(dx, 2 * r, dz);
  return [dx / L, (2 * r) / L, dz / L];
}

/** A bridge's deck height along it: straight from the ground at one end to the ground at the other. */
function deckAt(ground: (x: number, z: number) => number, e: Edge): (along: number) => number {
  const ha = ground(e.pts[0], e.pts[1]), hb = ground(e.pts[e.pts.length - 2], e.pts[e.pts.length - 1]);
  return (s) => ha + (hb - ha) * (e.len > 0 ? s / e.len : 0) + 0.1;
}

/** The painted lines a road has: offset from its centre (metres, + to its right), width, dashed or not, colour. */
function linesOf(e: Edge): Array<{ off: number; w: number; dashed: boolean; color: string }> {
  const r = e.road, out: Array<{ off: number; w: number; dashed: boolean; color: string }> = [];
  if (!MAIN.has(r.kind) && r.kind !== 'link') return out; // (side streets: no paint, as most of Wailua's are)
  const lane = (2 * r.half - 2 * Math.max(0, r.half - r.lanes * 1.7 - 0.1)) / Math.max(1, r.lanes); // (about the lane width)
  const lanesHalf = (r.lanes * lane) / 2;
  // edge lines (white), just inside the asphalt's edge or at the lanes' edge when there is a shoulder
  const edge = Math.min(r.half - 0.25, lanesHalf + 0.06);
  out.push({ off: -edge, w: 0.12, dashed: false, color: C.white }, { off: edge, w: 0.12, dashed: false, color: C.white });
  if (r.oneway) {
    for (let k = 1; k < r.lanes; k++) out.push({ off: -lanesHalf + k * lane, w: 0.12, dashed: true, color: C.white });
    return out;
  }
  // the middle: double yellow on the highway, one dashed yellow on the rest
  if (r.kind === 'primary') out.push({ off: -0.12, w: 0.1, dashed: false, color: C.yellow }, { off: 0.12, w: 0.1, dashed: false, color: C.yellow });
  else out.push({ off: 0, w: 0.12, dashed: true, color: C.yellow });
  // lanes between, each side, on roads of 4 lanes or more (Kūhiō Hwy through Kapaʻa)
  const perSide = Math.floor(r.lanes / 2);
  for (let k = 1; k < perSide; k++) for (const s of [-1, 1]) out.push({ off: s * k * lane, w: 0.12, dashed: true, color: C.white });
  return out;
}

/**
 * THE NEAR MESH, built a piece at a time (`step` is called each frame with a few milliseconds to spend, so a rebuild
 * never stalls a frame): every drawn edge's ribbon, lines and bridge parts within NEAR_R of (cx, cz), then the
 * junction patches.
 */
export class NearBuilder {
  readonly strips: Strips;
  private next = 0;
  private readonly todo: Edge[];
  private junctionsDone = false;
  constructor(private readonly g: RoadGraph, private readonly ground: (x: number, z: number) => number,
              readonly cx: number, readonly cz: number, ox: number, oz: number) {
    this.strips = new Strips(ox, oz);
    // (only the edges with a point near enough: the rest are skipped without a look at their pieces)
    const R = nearR() + 20;
    this.todo = g.live().filter((e) => {
      if (!e.road.drawn) return false;
      for (let i = 0; i < e.pts.length; i += 2) if (Math.hypot(e.pts[i] - cx, e.pts[i + 1] - cz) < R + 30) return true;
      // (a long straight piece can pass near with both its points far: check its pieces' nearest points too)
      for (let i = 0; i + 3 < e.pts.length; i += 2) {
        const ax = e.pts[i], az = e.pts[i + 1], dx = e.pts[i + 2] - ax, dz = e.pts[i + 3] - az, l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.min(1, Math.max(0, ((cx - ax) * dx + (cz - az) * dz) / l2)) : 0;
        if (Math.hypot(ax + dx * t - cx, az + dz * t - cz) < R) return true;
      }
      return false;
    });
  }

  /**
   * Build for up to `ms` milliseconds (Infinity: all of it). True when done. Each edge is built by a "generator"
   * (`edge()`, a function that can stop part way and carry on later from the same place: `yield`), which stops every
   * 10 cross sections, so even a 2 km highway is built a few hundred metres a frame.
   */
  step(ms: number): boolean {
    const t0 = now();
    for (;;) {
      if (!this.current) {
        if (this.next >= this.todo.length) break;
        this.current = this.edge(this.todo[this.next++]);
      }
      if (this.current.next().done) this.current = null;
      if (now() - t0 > ms) return false;
    }
    if (!this.junctionsDone) { this.junctions(); this.junctionsDone = true; }
    return true;
  }
  private current: Generator<void, void, void> | null = null;

  private near(x: number, z: number): number { return Math.hypot(x - this.cx, z - this.cz); }

  /** How far from each end of an edge its paint stops (a junction of three or more roads: no lines across it). */
  private clearAtEnd(e: Edge, node: number): number {
    const n = this.g.nodes[node];
    if (n.edges.length < 3) return 0;
    let w = 0;
    for (const id of n.edges) if (id !== e.id) w = Math.max(w, this.g.edges[id].road.half);
    return w + 1.5;
  }

  private *edge(e: Edge): Generator<void, void, void> {
    const s = this.strips, ground = this.ground, r = e.road;
    const list = samples(this.g, e, 2);
    const R = nearR() + 12;
    const lift = LIFT[r.kind];
    const deck = e.bridge ? deckAt(ground, e) : null;
    const h = r.half, v = r.verge;
    // across: verge out, verge in, asphalt edge, the asphalt's middle points (2 m apart at most), asphalt edge, verge in, out
    const inner: number[] = [];
    const n = Math.max(2, Math.ceil((2 * h) / 2));
    for (let i = 0; i <= n; i++) inner.push(-h + (2 * h * i) / n);
    // ---- the ribbon: one row of corners per cross section; a quad between each two neighbours, row to row ----
    let prev: number[] | null = null, count = 0;
    for (const p of list) {
      if (++count % 10 === 0) yield; // (a pause: the rest next frame if the time is up)
      if (this.near(p.x, p.z) > R) { prev = null; continue; }
      const nx = p.tz, nz = -p.tx; // (square to the road, to its right)
      const extra = ramp(this.near(p.x, p.z));
      const row: number[] = [];
      if (deck) {
        const y = deck(p.along) + extra;
        const flat: V3 = [0, 1, 0];
        const at = (o: number, dy: number, col: string) => s.vert(p.x + nx * o, y + dy, p.z + nz * o, flat, col);
        // (deck side, sidewalk, the asphalt, sidewalk, deck side)
        row.push(at(-(h + v), -1.0, C.concrete), at(-(h + v), 0.15, C.concrete), at(-h, 0.15, C.concrete));
        for (const o of inner) row.push(at(o, 0, C.asphalt));
        row.push(at(h, 0.15, C.concrete), at(h + v, 0.15, C.concrete), at(h + v, -1.0, C.concrete));
      } else {
        // (one "up" for the whole cross section, from the ground's slope at its middle: plenty for lighting a road)
        const up = upAt(ground, p.x, p.z, 1.5);
        const at = (o: number, l: number, col: string) => {
          const x = p.x + nx * o, z = p.z + nz * o;
          return s.vert(x, ground(x, z) + l + extra, z, up, col);
        };
        row.push(at(-(h + v), VERGE_LIFT, C.verge), at(-h, VERGE_LIFT, C.verge));
        for (const o of inner) row.push(at(o, lift, C.asphalt));
        row.push(at(h, VERGE_LIFT, C.verge), at(h + v, VERGE_LIFT, C.verge));
      }
      if (prev) for (let k = 0; k + 1 < row.length; k++) {
        // (which way each strip faces: the deck's sides outward, everything else up)
        let out: V3 = [0, 1, 0];
        if (deck && k === 0) out = [-nx, 0, -nz];
        if (deck && k === row.length - 2) out = [nx, 0, nz];
        if (!deck && k === 1) out = [-nx * 0.3, 1, -nz * 0.3];                 // (the asphalt's edge up from the verge: faces out)
        if (!deck && k === row.length - 3) out = [nx * 0.3, 1, nz * 0.3];
        s.quad(prev[k], row[k], row[k + 1], prev[k + 1], out);
      }
      prev = row;
    }
    // ---- a bridge's railings: a low wall each side ----
    if (deck) for (const side of [-1, 1]) {
      let last: number[] | null = null;
      for (const p of list) {
        if (this.near(p.x, p.z) > R) { last = null; continue; }
        const nx = p.tz * side, nz = -p.tx * side, y = deck(p.along) + ramp(this.near(p.x, p.z)) + 0.15;
        const o = h + v, t = 0.2;
        const outN: V3 = [nx, 0, nz], inN: V3 = [-nx, 0, -nz], topN: V3 = [0, 1, 0];
        const ring = [
          s.vert(p.x + nx * o, y, p.z + nz * o, outN, C.rail), s.vert(p.x + nx * o, y + 0.9, p.z + nz * o, outN, C.rail),
          s.vert(p.x + nx * o, y + 0.9, p.z + nz * o, topN, C.rail), s.vert(p.x + nx * (o - t), y + 0.9, p.z + nz * (o - t), topN, C.rail),
          s.vert(p.x + nx * (o - t), y + 0.9, p.z + nz * (o - t), inN, C.rail), s.vert(p.x + nx * (o - t), y, p.z + nz * (o - t), inN, C.rail),
        ];
        if (last) {
          s.quad(last[0], ring[0], ring[1], last[1], outN);
          s.quad(last[2], ring[2], ring[3], last[3], topN);
          s.quad(last[4], ring[4], ring[5], last[5], inN);
        }
        last = ring;
      }
    }
    // ---- the painted lines (main roads): a thin strip each, in 2 m pieces, dashes 4 m on, 8 m off ----
    const lines = linesOf(e);
    if (!lines.length) return;
    const clearA = this.clearAtEnd(e, e.a), clearB = e.len - this.clearAtEnd(e, e.b);
    for (const ln of lines) {
      let last: [number, number] | null = null;
      for (const p of list) {
        if (++count % 10 === 0) yield;
        const show = p.along >= clearA && p.along <= clearB && this.near(p.x, p.z) <= R;
        if (!show) { last = null; continue; }
        const nx = p.tz, nz = -p.tx, extra = ramp(this.near(p.x, p.z));
        const up: V3 = deck ? [0, 1, 0] : upAt(ground, p.x, p.z, 1.5);
        const at = (o: number) => {
          const x = p.x + nx * o, z = p.z + nz * o;
          const y = deck ? deck(p.along) + LINE_LIFT + extra : ground(x, z) + lift + LINE_LIFT + extra;
          return s.vert(x, y, z, up, ln.color);
        };
        const pair: [number, number] = [at(ln.off - ln.w / 2), at(ln.off + ln.w / 2)];
        // (a dash: this 2 m piece is drawn when it starts in the first third of each 12 m)
        if (last && (!ln.dashed || ((p.along - 2) % 12 + 12) % 12 < 4)) s.quad(last[0], pair[0], pair[1], last[1]);
        last = pair;
      }
    }
  }

  /** A round patch of asphalt at every junction of two or more drawn roads within reach (no grass gap at a corner). */
  private junctions(): void {
    const s = this.strips, ground = this.ground;
    for (const n of this.g.nodes) {
      const drawn = n.edges.map((id) => this.g.edges[id]).filter((e) => !e.dead && e.road.drawn);
      if (drawn.length < 2 || drawn.some((e) => e.bridge)) continue;
      const d = this.near(n.x, n.z);
      if (d > nearR()) continue;
      let rad = 0, lift = 0;
      for (const e of drawn) { rad = Math.max(rad, e.road.half); lift = Math.max(lift, LIFT[e.road.kind]); }
      lift += ramp(d) - JUNCTION_DROP;
      const mid = s.vert(n.x, ground(n.x, n.z) + lift, n.z, upAt(ground, n.x, n.z), C.asphalt);
      const ring: number[] = [];
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, x = n.x + Math.cos(a) * rad, z = n.z + Math.sin(a) * rad;
        ring.push(s.vert(x, ground(x, z) + lift, z, upAt(ground, x, z), C.asphalt));
      }
      s.fan(mid, ring);
    }
  }
}

/** THE FAR MESH: every drawn road's asphalt, simply (a cross section every 12 m, its two edges). */
export function buildFar(g: RoadGraph, ground: (x: number, z: number) => number, ox: number, oz: number): Strips {
  const s = new Strips(ox, oz);
  for (const e of g.live()) {
    if (!e.road.drawn) continue;
    const deck = e.bridge ? deckAt(ground, e) : null;
    const h = e.road.half;
    let prev: [number, number] | null = null;
    for (const p of samples(g, e, 12)) {
      const nx = p.tz, nz = -p.tx;
      const lx = p.x - nx * h, lz = p.z - nz * h, rx = p.x + nx * h, rz = p.z + nz * h;
      // (the highest of its middle and edges, 0.3 m up: the far ground is coarse and must not cover it)
      const y = deck ? deck(p.along) + 0.3 : Math.max(ground(p.x, p.z), ground(lx, lz), ground(rx, rz)) + 0.3;
      const up = deck ? [0, 1, 0] as V3 : upAt(ground, p.x, p.z, 4);
      const pair: [number, number] = [s.vert(lx, y, lz, up, C.asphalt), s.vert(rx, y, rz, up, C.asphalt)];
      if (prev) s.quad(prev[0], pair[0], pair[1], prev[1]);
      prev = pair;
    }
  }
  return s;
}

/** The time now in milliseconds (the browser's clock, or node's in the check). */
function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
