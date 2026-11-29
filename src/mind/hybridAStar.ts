// ============================================================================
// mind/hybridAStar.ts: HOW THE RIG GETS FROM HERE TO THERE (stream F, 2026-11-28; Joshua: "What about a hybrid mowing
// path… it uses A*, but also the preset patterns").
//
// HYBRID A* (as self-driving cars park, Dolgov et al. 2008): a search over where the rig is AND the way it faces. From
// each spot it tries the moves a person pushing a mower can make: a short arc forward or back, turning left or right
// (at most as tight as the rig's turning radius) or going straight. Each move is checked against the walls (the
// person's circle and the deck's circles, rig.ts `rigBlocked`). The search grows the cheapest way first, with:
//   - THE COST: metres walked, backing up costing more (REVERSE), each change from forward to back costing a few
//     metres more (SWITCH: stopping and pulling the mower back takes a moment), the mower's middle over a flower bed
//     costing a lot (AVOID: it can, if there is no other way);
//   - A GUESS OF WHAT IS LEFT (the heuristic): the walking distance to the goal round the walls, worked out once per
//     search on a coarse 0.3 m grid (plain A*'s grid: `Field`), so the search heads round the house the right way
//     rather than into its wall;
//   - THE LAST STRETCH IN ONE GO: near the goal it tries a Reeds-Shepp way straight to it (reedsShepp.ts); when one is
//     clear, the search is done, exactly on the goal, facing exactly its way.
//
// It works out where things are in small pieces, `step(ms)`, so the companion can spread a long search over a few
// frames (the phone budget: a frame's share is a millisecond or two; a whole search is kept under ~50 ms of work).
//
// Also here: `planWalk`, plain A* for walking WITHOUT a mower (to the mower, home, to the shade): round the house, not
// into it.
// ============================================================================
import { PERSON_R, REACH, rigBlocked, settleHitch, type RigShape, type WallQuery } from './rig';
import { arcFrom, driveWay, rsWays } from './reedsShepp';

/**
 * A spot of the rig: the planner's back axle at (x, z), facing maths heading a (the mower's middle REACH ahead, facing
 * a too), going d (1 forward, -1 back); h the hitch (rig.ts): where the person really stands, round from straight behind.
 */
export interface RigPose { x: number; z: number; a: number; d: number; h: number; /** 1 on a mowing run (a stripe, a lap, a wander), left out on a join */ run?: 1 }

// ---- GAME TUNING ----
/** Backing up costs this many times a metre forward; each forward/back change costs this many metres. */
export const REVERSE = 1.4, SWITCH = 0.8;
/** The mower's middle over a bed or a mulch ring: this many metres extra a metre. */
const AVOID = 6;
/** One move: this long (metres), checked against the walls every SUB metres. */
const MOVE = 0.45, SUB = 0.15;
/** The search's grid: 0.2 m, 72 ways round (5°). */
const XY = 0.2, BINS = 72;
/** How much more the guess counts than the cost so far (above 1: quicker, a little less than the very best). */
const GREEDY = 1.5;
/** The coarse grid for the guess and for walking (metres). */
export const COARSE = 0.3;
/** A search looks no further than this round the start and the goal (metres). */
const MARGIN = 8;

export type SearchState = 'searching' | 'found' | 'failed';

/** One search for the rig, from a pose to a pose (both of the PERSON: the rig's back). Run it with `step`. */
export class RigSearch {
  state: SearchState = 'searching';
  /** The way found: the rig's spots every ~0.1 m, from the start to the goal. */
  path: RigPose[] = [];
  expansions = 0;
  ms = 0;
  // ---- the region and the guess ----
  private readonly x0: number; private readonly z0: number; private readonly nx: number; private readonly nz: number;
  private readonly field: Field;
  // ---- the nodes (typed arrays: no garbage while it searches) ----
  private cap = 4096;
  private nX = new Float64Array(this.cap); private nZ = new Float64Array(this.cap); private nA = new Float64Array(this.cap);
  private nG = new Float64Array(this.cap); private nP = new Int32Array(this.cap); private nK = new Float64Array(this.cap); private nD = new Int8Array(this.cap);
  private count = 0;
  private readonly best = new Map<number, number>();
  private readonly heap = new Heap();
  private readonly ks: number[];
  private readonly startBlocked: boolean;
  private tail: RigPose[] | null = null;
  private tailFrom = -1;
  /** The cheapest way to the goal found so far (a node's cost plus its last stretch): kept until nothing cheaper is left. */
  private bestCost = Infinity;

  constructor(
    private readonly walls: WallQuery,
    private readonly shape: RigShape,
    private readonly start: RigPose,
    private readonly goal: RigPose,
    private readonly maxNodes = 30000,
  ) {
    const R = shape.turnRadius;
    this.ks = [-1 / R, -0.5 / R, 0, 0.5 / R, 1 / R];
    this.x0 = Math.min(start.x, goal.x) - MARGIN; this.z0 = Math.min(start.z, goal.z) - MARGIN;
    this.nx = Math.ceil((Math.max(start.x, goal.x) + MARGIN - this.x0) / XY);
    this.nz = Math.ceil((Math.max(start.z, goal.z) + MARGIN - this.z0) / XY);
    const t0 = now();
    // (the guess is spread a little at a time in `step`: a long way round the house takes a while to spread)
    this.field = new Field(walls, this.x0, this.z0, this.nx * XY, this.nz * XY, goal.x, goal.z, PERSON_R * 0.8, Infinity, start, 6, true);
    this.startBlocked = rigBlocked(walls, shape, start.x, start.z, start.a);
    if (rigBlocked(walls, shape, goal.x, goal.z, goal.a)) { this.state = 'failed'; this.ms = now() - t0; return; }
    this.ms = now() - t0;
  }

  /** Search for up to `maxMs` milliseconds; returns the state. */
  step(maxMs: number): SearchState {
    if (this.state !== 'searching') return this.state;
    const t0 = now();
    if (!this.field.done) {
      if (!this.field.spread(maxMs)) { this.ms += now() - t0; return this.state; }
      this.push(this.start.x, this.start.z, this.start.a, 0, -1, 0, this.start.d || 1);
    }
    const R = this.shape.turnRadius;
    while (this.heap.size) {
      if (now() - t0 > maxMs) break;
      // (nothing left that could beat the way already found: done, with it)
      if (this.heap.peekCost() >= this.bestCost) { this.finish(); break; }
      const i = this.heap.pop();
      const x = this.nX[i], z = this.nZ[i], a = this.nA[i], g = this.nG[i], d = this.nD[i];
      const k = this.cellKey(x, z, a);
      if ((this.best.get(k) ?? Infinity) < g - 1e-9) continue; // (a better way here was found since)
      this.expansions++;
      // ---- the last stretch in one go (near the goal: every node close, every 4th further) ----
      const eu = Math.hypot(this.goal.x - x, this.goal.z - z);
      if (eu < 2.5 || (eu < 10 && (this.expansions & 3) === 0)) {
        // (a clear last stretch is not taken at once: a cheaper one, from a node a little further on, may come; a big
        //  loop round the lawn is never kept when a three-point turn would do)
        const shot = this.shot(x, z, a, d, eu < 3 ? 3 : 1, g);
        if (shot) { this.bestCost = g + shot.cost; this.tail = shot.path; this.tailFrom = i; }
      }
      // ---- every move from here ----
      for (const dir of [1, -1]) {
        for (const kk of this.ks) {
          let px = x, pz = z, pa = a, ok = true, soft = 0;
          for (let s = SUB; s <= MOVE + 1e-9; s += SUB) {
            const q = arcFrom(x, z, a, kk, dir * s);
            px = q[0]; pz = q[1]; pa = q[2];
            if (px < this.x0 || pz < this.z0 || px > this.x0 + this.nx * XY || pz > this.z0 + this.nz * XY) { ok = false; break; }
            // (starting inside a wall's margin, as after a handover: let it get out, never hold it there)
            const exempt = this.startBlocked && Math.hypot(px - this.start.x, pz - this.start.z) < 0.6;
            if (!exempt && rigBlocked(this.walls, this.shape, px, pz, pa)) { ok = false; break; }
            if (this.walls.avoid?.(px + Math.cos(pa) * REACH, pz + Math.sin(pa) * REACH)) soft += SUB;
          }
          if (!ok) continue;
          let cost = MOVE * (dir < 0 ? REVERSE : 1) + soft * AVOID + Math.abs(kk) * R * 0.05 * MOVE;
          if (dir !== d) cost += SWITCH;
          // (changing how hard it turns costs a little: a steady curve, not a wobble)
          cost += Math.abs(kk - this.nK[i]) * R * 0.15;
          this.push(px, pz, pa, g + cost, i, kk, dir);
        }
      }
      if (this.count >= this.maxNodes) { if (this.tail) this.finish(); else this.state = 'failed'; break; }
    }
    if (this.state === 'searching' && !this.heap.size) { if (this.tail) this.finish(); else this.state = 'failed'; }
    this.ms += now() - t0;
    return this.state;
  }

  /** Search to the end (a test, or a short hop): at most `maxMs`. */
  run(maxMs = 80): SearchState {
    this.step(maxMs);
    this.giveUp();
    return this.state;
  }

  /** Out of time: the best way found so far, if any, else failed. */
  giveUp(): SearchState {
    if (this.state === 'searching') { if (this.tail) this.finish(); else this.state = 'failed'; }
    return this.state;
  }

  private cellKey(x: number, z: number, a: number): number {
    const ix = Math.floor((x - this.x0) / XY), iz = Math.floor((z - this.z0) / XY);
    let ia = Math.round((a / (2 * Math.PI)) * BINS) % BINS;
    if (ia < 0) ia += BINS;
    return (ix * this.nz + iz) * BINS + ia;
  }

  private push(x: number, z: number, a: number, g: number, parent: number, k: number, d: number): void {
    const key = this.cellKey(x, z, a);
    if ((this.best.get(key) ?? Infinity) <= g) return;
    const h = this.guess(x, z, a);
    if (!isFinite(h)) return;
    this.best.set(key, g);
    if (this.count >= this.cap) this.grow();
    const i = this.count++;
    this.nX[i] = x; this.nZ[i] = z; this.nA[i] = a; this.nG[i] = g; this.nP[i] = parent; this.nK[i] = k; this.nD[i] = d;
    this.heap.push(i, g + GREEDY * h);
  }

  private guess(x: number, z: number, a: number): number {
    const f = this.field.at(x, z);
    const eu = Math.hypot(this.goal.x - x, this.goal.z - z);
    // (close by, the way it faces counts too: a turn round takes about half a circle's walk)
    const turn = Math.abs(Math.atan2(Math.sin(this.goal.a - a), Math.cos(this.goal.a - a))) * this.shape.turnRadius * (eu < 4 ? 0.6 : 0.2);
    return Math.max(f, eu) + turn;
  }

  private grow(): void {
    const c = this.cap * 2;
    const g64 = (o: Float64Array) => { const n = new Float64Array(c); n.set(o); return n; };
    this.nX = g64(this.nX); this.nZ = g64(this.nZ); this.nA = g64(this.nA); this.nG = g64(this.nG); this.nK = g64(this.nK);
    const p = new Int32Array(c); p.set(this.nP); this.nP = p;
    const dd = new Int8Array(c); dd.set(this.nD); this.nD = dd;
    this.cap = c;
  }

  /** A clear Reeds-Shepp way from here to the goal (cheapest first, a few tried), as spots and its cost; or null. */
  private shot(x: number, z: number, a: number, d: number, tries: number, g: number): { path: RigPose[]; cost: number } | null {
    // (only ways cheaper than the best already found are worth checking against the walls)
    return this.between(x, z, a, d, this.goal.x, this.goal.z, this.goal.a, tries, this.bestCost - g);
  }

  /** The cheapest clear Reeds-Shepp way between two poses costing at most `most` (of the `tries` cheapest), or null. */
  private between(x: number, z: number, a: number, d: number, gx: number, gz: number, ga: number, tries: number, most: number): { path: RigPose[]; cost: number } | null {
    const R = this.shape.turnRadius;
    const ways = rsWays(x, z, a, gx, gz, ga, R)
      .map((w) => {
        const first = w.pieces.length ? Math.sign(w.pieces[0].len) : 1;
        return { w, cost: w.metres + w.back * (REVERSE - 1) + w.switches * SWITCH + (first !== d ? SWITCH : 0) };
      })
      .filter((c) => c.cost <= most)
      .sort((p, q) => p.cost - q.cost);
    for (let t = 0; t < Math.min(tries, ways.length); t++) {
      const out: RigPose[] = [];
      const ok = driveWay(x, z, a, ways[t].w.pieces, R, 0.1, (px, pz, pa, dir) => {
        const exempt = this.startBlocked && Math.hypot(px - this.start.x, pz - this.start.z) < 0.6;
        if (!exempt && rigBlocked(this.walls, this.shape, px, pz, pa)) return false;
        out.push({ x: px, z: pz, a: pa, d: dir, h: 0 });
        return true;
      });
      if (ok) return { path: out, cost: ways[t].cost };
    }
    return null;
  }

  /**
   * THE WAY FOUND, from the start, every ~0.1 m. The search's own way is a chain of short arcs, each a little different
   * from the last: walked as it is, the person would wobble from side to side. So it is SMOOTHED: from each spot along
   * it, a single Reeds-Shepp way (one or two long smooth arcs and a straight) is tried to the furthest spot further on
   * that it can reach clear of the walls for no more cost; the arcs in between are dropped.
   */
  private finish(): void {
    const chain: number[] = [];
    for (let i = this.tailFrom; i >= 0; i = this.nP[i]) chain.push(i);
    chain.reverse();
    // the key spots: the start (chain[0]), each node, the goal; and the cost to each from the start
    const m = chain.length;
    const kx = (j: number) => (j < m ? this.nX[chain[j]] : this.goal.x), kz = (j: number) => (j < m ? this.nZ[chain[j]] : this.goal.z);
    const ka = (j: number) => (j < m ? this.nA[chain[j]] : this.goal.a), kg = (j: number) => (j < m ? this.nG[chain[j]] : this.bestCost);
    const last = m; // (the goal)
    const path: RigPose[] = [{ x: this.start.x, z: this.start.z, a: this.start.a, d: this.nD[chain[1]] ?? this.tail?.[0]?.d ?? 1, h: 0 }];
    let i = 0, dIn = this.start.d;
    // (at most this many smoothing tries: a long way is smoothed where it can be, the phone budget kept)
    let triesLeft = 30;
    while (i < last) {
      let jumped = false;
      // (the furthest first, then a few nearer)
      const tries = new Set<number>([last, i + Math.round((last - i) * 0.75), i + Math.round((last - i) * 0.5), i + Math.round((last - i) * 0.25), i + 2]);
      for (const j of [...tries].filter((j) => j >= i + 2 && j <= last).sort((p, q) => q - p)) {
        if (triesLeft-- <= 0) break;
        const w = this.between(kx(i), kz(i), ka(i), dIn, kx(j), kz(j), ka(j), 2, kg(j) - kg(i) + 0.05);
        if (!w) continue;
        for (const q of w.path) path.push(q);
        dIn = w.path.length ? w.path[w.path.length - 1].d : dIn;
        i = j; jumped = true;
        break;
      }
      if (jumped) continue;
      // (no shortcut from here: the search's own next piece)
      if (i + 1 < m) {
        const p = chain[i], n = chain[i + 1], dir = this.nD[n], k = this.nK[n];
        for (let s = 0.1; s <= MOVE + 1e-9; s += 0.1) {
          const q = arcFrom(this.nX[p], this.nZ[p], this.nA[p], k, dir * Math.min(s, MOVE));
          path.push({ x: q[0], z: q[1], a: q[2], d: dir, h: 0 });
        }
        path[path.length - 1] = { x: this.nX[n], z: this.nZ[n], a: this.nA[n], d: dir, h: 0 };
        dIn = dir;
      } else for (const q of this.tail ?? []) path.push(q);
      i++;
    }
    // (the very goal, exactly)
    if (path.length) { const l = path[path.length - 1]; l.x = this.goal.x; l.z = this.goal.z; l.a = this.goal.a; }
    // (where a wall is right behind the mower, the person steps out to the side: the hitch, eased in and out)
    settleHitch(this.walls, this.shape, path, this.start.h, this.goal.h);
    this.path = path;
    this.state = 'found';
  }
}

// ============================================================================================ the coarse grid

/**
 * THE WALKING DISTANCE TO ONE SPOT from everywhere round it, on a 0.3 m grid (Dijkstra's spreading out from the goal,
 * 8 ways): the hybrid search's guess. A cell is open if a person (a little slimmer than the rig, so the guess never
 * shuts a way the rig could take) fits there.
 */
export class Field {
  private readonly nx: number; private readonly nz: number;
  private readonly x0: number; private readonly z0: number;
  private readonly i0: number; private readonly j0: number;
  private readonly d: Float32Array;
  private readonly open: Int8Array;
  private readonly settled: Uint8Array;
  private readonly heap = new Heap();
  private readonly uc: number;
  /** Spread all it will: `at` can be asked. */
  done = false;
  /**
   * `limit`: spread no further than this (metres); `until` (with `slack`): stop spreading `slack` metres past where
   * that spot is reached (the search's start: nothing much further away is any use to it). Both save the phone time.
   * `lazy`: don't spread yet (`spread` it a little each frame); otherwise it is spread at once.
   */
  constructor(private readonly walls: WallQuery, x0: number, z0: number, w: number, h: number, gx: number, gz: number, private readonly r = PERSON_R * 0.8,
    private limit = Infinity, until?: { x: number; z: number }, private readonly slack = 6, lazy = false) {
    // (on the world's own 0.3 m lattice, so what is open is worked out once and kept: `openAt`)
    this.i0 = Math.floor(x0 / COARSE); this.j0 = Math.floor(z0 / COARSE);
    this.x0 = this.i0 * COARSE; this.z0 = this.j0 * COARSE;
    this.nx = Math.max(1, Math.ceil((x0 + w - this.x0) / COARSE)); this.nz = Math.max(1, Math.ceil((z0 + h - this.z0) / COARSE));
    const n = this.nx * this.nz;
    // (what is open, asked only of the cells the spreading reaches: -1 not asked yet)
    this.open = new Int8Array(n).fill(-1);
    this.d = new Float32Array(n).fill(Infinity);
    this.settled = new Uint8Array(n);
    const gi = clampI(Math.floor((gx - this.x0) / COARSE), this.nx), gj = clampI(Math.floor((gz - this.z0) / COARSE), this.nz);
    const g0 = gi * this.nz + gj;
    this.d[g0] = 0; this.open[g0] = 1;
    this.heap.push(g0, 0);
    this.uc = until ? clampI(Math.floor((until.x - this.x0) / COARSE), this.nx) * this.nz + clampI(Math.floor((until.z - this.z0) / COARSE), this.nz) : -1;
    if (!lazy) this.spread(Infinity);
  }

  /** Spread for up to `maxMs` milliseconds; true when done. */
  spread(maxMs: number): boolean {
    if (this.done) return true;
    const t0 = now(), D = Math.SQRT2 * COARSE, heap = this.heap, nz = this.nz;
    let k = 0;
    while (heap.size) {
      if ((++k & 255) === 0 && now() - t0 > maxMs) return false;
      const c = heap.pop(), dc = this.d[c];
      if (this.settled[c]) continue;
      this.settled[c] = 1;
      if (dc > this.limit) { this.d[c] = Infinity; break; }
      if (c === this.uc) this.limit = Math.min(this.limit, dc + this.slack);
      const ci = Math.floor(c / nz), cj = c - ci * nz;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= this.nx || nj >= nz) continue;
        const nI = ni * nz + nj;
        if (this.open[nI] < 0) this.open[nI] = openAt(this.walls, this.r, this.i0 + ni, this.j0 + nj);
        if (!this.open[nI]) continue;
        const nd = dc + (di && dj ? D : COARSE);
        if (nd < this.d[nI]) { this.d[nI] = nd; heap.push(nI, nd); }
      }
    }
    this.done = true;
    return true;
  }
  at(x: number, z: number): number {
    const i = Math.floor((x - this.x0) / COARSE), j = Math.floor((z - this.z0) / COARSE);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return Infinity;
    const v = this.d[i * this.nz + j];
    // (a cell the coarse grid calls shut, right by a wall: the nearest open one round it, so a rig squeezed against a
    //  wall is not lost)
    if (isFinite(v)) return v;
    let best = Infinity;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= this.nx || nj >= this.nz) continue;
      best = Math.min(best, this.d[ni * this.nz + nj] + COARSE * 1.5);
    }
    return best;
  }
}

/**
 * IS THIS 0.3 m CELL OPEN for a circle of radius r? Asked of the walls once per cell and kept (in 32 x 32 chunks per
 * walls and radius): the walls never move, and the searches ask about the same cells over and over.
 */
const openKept = new WeakMap<WallQuery, Map<number, Map<number, Int8Array>>>();
export function openAt(walls: WallQuery, r: number, i: number, j: number): number {
  // (a job's walls wrap the street's: kept under the street's, so every job shares what is known)
  walls = (walls as { base?: WallQuery }).base ?? walls;
  let byR = openKept.get(walls);
  if (!byR) openKept.set(walls, (byR = new Map()));
  const rk = Math.round(r * 1000);
  let chunks = byR.get(rk);
  if (!chunks) byR.set(rk, (chunks = new Map()));
  const ci = Math.floor(i / 32), cj = Math.floor(j / 32), key = (ci + 50000) * 100003 + (cj + 50000);
  let ch = chunks.get(key);
  if (!ch) chunks.set(key, (ch = new Int8Array(1024).fill(-1)));
  const k = (i - ci * 32) * 32 + (j - cj * 32);
  if (ch[k] < 0) ch[k] = walls.blocked((i + 0.5) * COARSE, (j + 0.5) * COARSE, r) ? 0 : 1;
  return ch[k];
}

// ============================================================================================ walking, no mower

/**
 * A WALKING WAY from (x0, z0) to (x1, z1) round the walls, for a person on foot (plain A* on the 0.3 m grid, then
 * pulled straight wherever a straight line is clear: they walk in straight lines between corners, as people do).
 * The points after the start, the goal last; just [goal] if the straight line is clear; null if there is no way.
 */
export function planWalk(walls: WallQuery, x0: number, z0: number, x1: number, z1: number, r = PERSON_R + 0.05): { x: number; z: number }[] | null {
  if (clearLine(walls, x0, z0, x1, z1, r)) return [{ x: x1, z: z1 }];
  const m = 10;
  const ox = Math.min(x0, x1) - m, oz = Math.min(z0, z1) - m;
  const f = new Field(walls, ox, oz, Math.abs(x1 - x0) + 2 * m, Math.abs(z1 - z0) + 2 * m, x1, z1, r);
  if (!isFinite(f.at(x0, z0))) return null;
  // (down the distance field from the start: each step to the neighbour nearest the goal)
  const raw: { x: number; z: number }[] = [];
  let cx = x0, cz = z0;
  for (let k = 0; k < 2000; k++) {
    let bx = cx, bz = cz, bd = f.at(cx, cz);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const nx = cx + di * COARSE, nz = cz + dj * COARSE, nd = f.at(nx, nz);
      if (nd < bd - 1e-6) { bd = nd; bx = nx; bz = nz; }
    }
    if (bx === cx && bz === cz) break;
    cx = bx; cz = bz;
    raw.push({ x: cx, z: cz });
    if (bd < COARSE) break;
  }
  raw.push({ x: x1, z: z1 });
  // pulled straight: from each point, on to the furthest one a straight line reaches
  const out: { x: number; z: number }[] = [];
  let ax = x0, az = z0, i = 0;
  while (i < raw.length) {
    let j = raw.length - 1;
    while (j > i && !clearLine(walls, ax, az, raw[j].x, raw[j].z, r * 0.9)) j--;
    out.push(raw[j]);
    ax = raw[j].x; az = raw[j].z;
    i = j + 1;
  }
  return out;
}

/** Is the straight line from a to b clear for a circle of radius r (checked every 0.15 m)? */
export function clearLine(walls: WallQuery, ax: number, az: number, bx: number, bz: number, r: number): boolean {
  const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.15));
  for (let i = 1; i <= n; i++) if (walls.blocked(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, r)) return false;
  return true;
}

// ============================================================================================ a small heap

/** The cheapest first: a binary heap of (item, cost). */
export class Heap {
  private items: number[] = [];
  private costs: number[] = [];
  get size(): number { return this.items.length; }
  /** The cheapest cost waiting (Infinity when empty). */
  peekCost(): number { return this.costs.length ? this.costs[0] : Infinity; }
  push(item: number, cost: number): void {
    const it = this.items, c = this.costs;
    let i = it.length;
    it.push(item); c.push(cost);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p] <= cost) break;
      it[i] = it[p]; c[i] = c[p]; i = p;
    }
    it[i] = item; c[i] = cost;
  }
  pop(): number {
    const it = this.items, c = this.costs;
    const top = it[0];
    const lastI = it.pop()!, lastC = c.pop()!;
    if (it.length) {
      let i = 0;
      const n = it.length;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mc = lastC;
        if (l < n && c[l] < mc) { m = l; mc = c[l]; }
        if (r < n && c[r] < mc) { m = r; mc = c[r]; }
        if (m === i) break;
        it[i] = it[m]; c[i] = c[m]; i = m;
      }
      it[i] = lastI; c[i] = lastC;
    }
    return top;
  }
}

function clampI(i: number, n: number): number { return i < 0 ? 0 : i >= n ? n - 1 : i; }
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
