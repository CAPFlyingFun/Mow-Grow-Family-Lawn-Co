// ============================================================================
// graph.ts: THE ROAD GRAPH: where the roads go, and finding a way along them. Plain numbers only (no three.js), so
// the node check (roadsCheck.ts) runs it as the game does.
//
// A GRAPH is junctions ("nodes": where roads meet or end) joined by EDGES (a piece of one road from one junction to
// the next, a line of points). Finding a way from A to B is then going from junction to junction.
//
// FINDING THE WAY: "A*" (said "A star"), the usual way games find paths. It is Dijkstra's method (always carry on
// from the junction reached soonest so far, so the first time you reach the end you got there the quickest way)
// with a hint: each junction is judged by the time to get there PLUS a guess of the time still to go (the straight
// line at the fastest speed any road allows). The guess is never more than the truth, so the answer is still the
// best way, but junctions off toward the wrong side of town are never even looked at. It goes by TIME (each road's
// length over its speed limit), so it takes the highway over a twisty back street as a driver would; the route then
// says how many METRES that is, for auto-travel's ETA.
//
// FINDING THE NEAREST ROAD QUICKLY: every piece of road is filed in a grid of 50 m squares ("a spatial index"). To
// find the road nearest a spot, look in its square, then the ring of squares round it, then the next ring, and stop
// once the nearest found is nearer than any unlooked-at square could be. Then `nearest` and `onRoad` cost a handful
// of sums whether the map has 10 roads or 10,000.
// ============================================================================
import type { Route, XZ } from '../../game/contracts';
import type { RoadKind } from './format';

/** One road (several edges can share it: a long road is cut at each junction). */
export interface RoadInfo {
  readonly name: string;
  readonly kind: RoadKind;
  readonly lanes: number;
  readonly oneway: boolean;
  /** Speed limit, metres a second (for the time a way takes). */
  readonly speed: number;
  readonly ref?: string;
  /** Half the asphalt's width, and the grass verge each side (metres). */
  readonly half: number;
  readonly verge: number;
  /** Drawn by us (false: someone else draws it, as D draws its own street). */
  readonly drawn: boolean;
  /** A stand-in, until the real roads are baked (standIn.ts). */
  readonly standIn?: boolean;
}

/** A road's name for a route or the readout: its own, or its route number, or what it is. */
export function roadLabel(r: RoadInfo): string {
  if (r.name) return r.name;
  if (r.ref) return `Route ${r.ref}`;
  return r.kind === 'residential' || r.kind === 'unclassified' ? 'a side street' : r.kind === 'link' ? 'a slip road' : 'a road';
}

/** One edge: a road's points from junction a to junction b. */
export interface Edge {
  readonly id: number;
  readonly road: RoadInfo;
  a: number;
  b: number;
  /** x, z pairs from a to b (both included). */
  pts: number[];
  /** The distance along it at each point (cum[0] = 0), and its whole length. */
  cum: number[];
  len: number;
  /** A bridge: drawn straight from end to end, not on the ground. */
  readonly bridge: boolean;
  /** Taken out (split in two): kept so ids stay put, but no longer part of the graph. */
  dead?: boolean;
}

export interface Node { x: number; z: number; edges: number[] }

/** A spot on an edge: which edge, which of its pieces (segment `seg`, from point seg to seg+1), how far along that
 *  piece (0..1), how far along the whole edge (metres), where it is, and how far from the asked spot. */
export interface EdgeSpot { edge: Edge; seg: number; t: number; along: number; x: number; z: number; d: number }

const CELL = 50;

/** Distance from (px, pz) to the segment (ax, az)-(bx, bz): writes the nearest point's share along it to `out`. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number, out: { t: number }): number {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  out.t = t;
  const qx = ax + dx * t - px, qz = az + dz * t - pz;
  return Math.sqrt(qx * qx + qz * qz);
}

/** A small "binary heap": always hands back the smallest key first (A*'s "carry on from the soonest"). */
class Heap {
  private readonly k: number[] = [];
  private readonly v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop(): number {
    const k = this.k, v = this.v, top = v[0];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= k.length) break;
        if (c + 1 < k.length && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

export class RoadGraph {
  readonly nodes: Node[] = [];
  readonly edges: Edge[] = [];
  private grid = new Map<number, number[]>(); // (cell key -> edge id, segment, edge id, segment, ...)
  private maxHalf = 0;
  private fastest = 1;
  private box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };

  addNode(x: number, z: number): number {
    this.nodes.push({ x, z, edges: [] });
    return this.nodes.length - 1;
  }

  /** Add an edge from junction a to b along `pts` (x, z pairs; its ends are set onto a and b exactly). */
  addEdge(road: RoadInfo, a: number, b: number, pts: number[], bridge = false): Edge {
    const p = pts.slice();
    p[0] = this.nodes[a].x; p[1] = this.nodes[a].z;
    p[p.length - 2] = this.nodes[b].x; p[p.length - 1] = this.nodes[b].z;
    const cum = [0];
    for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
    const e: Edge = { id: this.edges.length, road, a, b, pts: p, cum, len: cum[cum.length - 1], bridge };
    this.edges.push(e);
    this.nodes[a].edges.push(e.id);
    if (b !== a) this.nodes[b].edges.push(e.id);
    return e;
  }

  /** The live edges (not split away). */
  live(): Edge[] { return this.edges.filter((e) => !e.dead); }

  /**
   * CUT AN EDGE IN TWO at a spot on it (a new junction there: where a connector joins a road). Returns the new
   * junction. The old edge is marked dead and two new ones take its place.
   */
  split(spot: EdgeSpot): number {
    const e = spot.edge;
    const nx = spot.x, nz = spot.z;
    // (at an end already: that end is the junction)
    if (spot.along < 0.5) return e.a;
    if (spot.along > e.len - 0.5) return e.b;
    const n = this.addNode(nx, nz);
    const i = spot.seg; // (the new point goes between point i and i+1)
    const first = e.pts.slice(0, (i + 1) * 2).concat([nx, nz]);
    const second = [nx, nz].concat(e.pts.slice((i + 1) * 2));
    e.dead = true;
    const drop = (node: number) => { const L = this.nodes[node].edges; const k = L.indexOf(e.id); if (k >= 0) L.splice(k, 1); };
    drop(e.a); drop(e.b);
    this.addEdge(e.road, e.a, n, first, e.bridge);
    this.addEdge(e.road, n, e.b, second, e.bridge);
    return n;
  }

  /** File every piece of road in the grid (call once the graph is complete, and again after it changes). */
  index(): void {
    this.grid.clear();
    this.maxHalf = 0;
    this.fastest = 1;
    this.box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    for (const e of this.edges) {
      if (e.dead) continue;
      this.maxHalf = Math.max(this.maxHalf, e.road.half);
      this.fastest = Math.max(this.fastest, e.road.speed);
      const p = e.pts;
      for (let s = 0; s + 3 < p.length; s += 2) {
        const ax = p[s], az = p[s + 1], bx = p[s + 2], bz = p[s + 3];
        const i0 = Math.floor(Math.min(ax, bx) / CELL), i1 = Math.floor(Math.max(ax, bx) / CELL);
        const j0 = Math.floor(Math.min(az, bz) / CELL), j1 = Math.floor(Math.max(az, bz) / CELL);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          const key = this.key(i, j);
          let L = this.grid.get(key);
          if (!L) this.grid.set(key, (L = []));
          L.push(e.id, s >> 1);
        }
        this.box.x0 = Math.min(this.box.x0, ax, bx); this.box.x1 = Math.max(this.box.x1, ax, bx);
        this.box.z0 = Math.min(this.box.z0, az, bz); this.box.z1 = Math.max(this.box.z1, az, bz);
      }
    }
  }
  private key(i: number, j: number) { return (i + 32768) * 65536 + (j + 32768); }

  /** The network's bounds (world metres). */
  get bounds() { return this.box; }

  /**
   * THE NEAREST SPOT ON ANY ROAD to (x, z) (only roads `keep` says yes to, if given). Null only when there are no
   * roads at all.
   */
  nearestSpot(x: number, z: number, keep?: (e: Edge) => boolean): EdgeSpot | null {
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
    // (how many rings could ever be needed: out to the far side of the network)
    const reach = Math.ceil(Math.max(Math.abs(x - this.box.x0), Math.abs(x - this.box.x1), Math.abs(z - this.box.z0), Math.abs(z - this.box.z1)) / CELL) + 1;
    let best: EdgeSpot | null = null;
    const o = { t: 0 };
    for (let r = 0; r <= reach; r++) {
      if (best && best.d <= r * CELL) break; // (nothing in a further ring can beat it)
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue; // (only this ring's squares)
        const L = this.grid.get(this.key(i, j));
        if (!L) continue;
        for (let k = 0; k < L.length; k += 2) {
          const e = this.edges[L[k]], s = L[k + 1], p = e.pts;
          if (keep && !keep(e)) continue;
          const d = segDist(x, z, p[s * 2], p[s * 2 + 1], p[s * 2 + 2], p[s * 2 + 3], o);
          if (!best || d < best.d) {
            const t = o.t;
            best = { edge: e, seg: s, t, along: e.cum[s] + (e.cum[s + 1] - e.cum[s]) * t,
              x: p[s * 2] + (p[s * 2 + 2] - p[s * 2]) * t, z: p[s * 2 + 1] + (p[s * 2 + 3] - p[s * 2 + 1]) * t, d };
          }
        }
      }
    }
    return best;
  }

  /** Is (x, z) on a road's asphalt (with `margin` metres round it)? Looks only in the few squares round the spot. */
  onRoad(x: number, z: number, margin = 0.3): boolean {
    const reach = this.maxHalf + margin;
    const i0 = Math.floor((x - reach) / CELL), i1 = Math.floor((x + reach) / CELL);
    const j0 = Math.floor((z - reach) / CELL), j1 = Math.floor((z + reach) / CELL);
    const o = { t: 0 };
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const L = this.grid.get(this.key(i, j));
      if (!L) continue;
      for (let k = 0; k < L.length; k += 2) {
        const e = this.edges[L[k]], s = L[k + 1], p = e.pts;
        if (segDist(x, z, p[s * 2], p[s * 2 + 1], p[s * 2 + 2], p[s * 2 + 3], o) <= e.road.half + margin) return true;
      }
    }
    return false;
  }

  /** The point `along` metres along an edge (from its a end). */
  pointAt(e: Edge, along: number): [number, number] {
    const c = e.cum, p = e.pts;
    along = Math.min(Math.max(along, 0), e.len);
    let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= along) lo = m; else hi = m; }
    const span = c[hi] - c[lo], t = span > 0 ? (along - c[lo]) / span : 0;
    return [p[lo * 2] + (p[hi * 2] - p[lo * 2]) * t, p[lo * 2 + 1] + (p[hi * 2 + 1] - p[lo * 2 + 1]) * t];
  }

  /**
   * A WAY FROM `from` TO `to` (A*: see the top). Each end is joined onto its nearest road (null when either is more
   * than `maxJoin` metres from any road, or the two roads don't connect). `step`: metres between the points handed back.
   */
  route(from: XZ, to: XZ, maxJoin = 2000, step = 3): Route | null {
    const s = this.nearestSpot(from.x, from.z), t = this.nearestSpot(to.x, to.z);
    if (!s || !t || s.d > maxJoin || t.d > maxJoin) return null;
    const N = this.nodes.length, START = N, GOAL = N + 1;
    // (time to get somewhere, by node; how we got there: the edge and which way)
    const time = new Float64Array(N + 2).fill(Infinity);
    const viaEdge = new Int32Array(N + 2).fill(-1);
    const viaFrom = new Int32Array(N + 2).fill(-1);
    const done = new Uint8Array(N + 2);
    const fast = this.fastest;
    const guess = (n: number) => {
      if (n === GOAL) return 0;
      const p = n === START ? s : this.nodes[n];
      return Math.hypot(p.x - t.x, p.z - t.z) / fast;
    };
    const heap = new Heap();
    time[START] = 0;
    heap.push(guess(START), START);
    // (the ways on from a node: real junctions follow their edges; the start goes to its edge's two ends; the goal is
    //  reached from its edge's two ends, or straight along when both ends are on the same edge)
    const relax = (n: number, m: number, metres: number, road: RoadInfo, edge: number) => {
      const tt = time[n] + metres / road.speed;
      if (tt < time[m]) { time[m] = tt; viaEdge[m] = edge; viaFrom[m] = n; heap.push(tt + guess(m), m); }
    };
    const se = s.edge, te = t.edge;
    while (heap.size) {
      const n = heap.pop();
      if (done[n]) continue;
      done[n] = 1;
      if (n === GOAL) break;
      if (n === START) {
        if (!se.road.oneway) relax(START, se.a, s.along, se.road, se.id);
        relax(START, se.b, se.len - s.along, se.road, se.id);
        if (se === te && (t.along >= s.along || !se.road.oneway)) relax(START, GOAL, Math.abs(t.along - s.along), se.road, se.id);
        continue;
      }
      if (n === te.a) relax(n, GOAL, t.along, te.road, te.id);
      if (n === te.b && !te.road.oneway) relax(n, GOAL, te.len - t.along, te.road, te.id);
      for (const id of this.nodes[n].edges) {
        const e = this.edges[id];
        if (e.dead) continue;
        if (e.a === n) relax(n, e.b, e.len, e.road, id);
        else if (!e.road.oneway) relax(n, e.a, e.len, e.road, id);
        if (e.a === n && e.b === n) relax(n, n, e.len, e.road, id); // (a loop: never better, kept for completeness)
      }
    }
    if (!done[GOAL]) return null;
    // ---- back from the goal to the start: the pieces of edge taken, then their points ----
    type Piece = { e: Edge; from: number; to: number };
    const pieces: Piece[] = [];
    for (let m = GOAL; m !== START;) {
      const n = viaFrom[m], e = this.edges[viaEdge[m]];
      const at = (node: number, end: boolean): number => {
        if (node === START) return s.along;
        if (node === GOAL) return t.along;
        // (a real junction: the end of the edge it is; `end` chooses for a loop)
        return e.a === node && !(end && e.b === node) ? 0 : e.len;
      };
      pieces.push({ e, from: at(n, false), to: at(m, true) });
      m = n;
    }
    pieces.reverse();
    const points: XZ[] = [{ x: from.x, z: from.z }];
    const roads: string[] = [];
    let metres = s.d + t.d; // (the bits to and from the road: a driveway, a yard)
    for (const p of pieces) {
      const len = Math.abs(p.to - p.from);
      metres += len;
      const name = roadLabel(p.e.road);
      if (len > 0.5 && roads[roads.length - 1] !== name) roads.push(name); // (a road only touched at a junction: not taken)
      const n = Math.max(1, Math.ceil(len / step));
      for (let i = 0; i <= n; i++) {
        const [x, z] = this.pointAt(p.e, p.from + ((p.to - p.from) * i) / n);
        const last = points[points.length - 1];
        if (Math.hypot(last.x - x, last.z - z) > 0.05) points.push({ x, z });
      }
    }
    const last = points[points.length - 1];
    if (Math.hypot(last.x - to.x, last.z - to.z) > 0.05) points.push({ x: to.x, z: to.z });
    return { points, metres, roads };
  }
}
