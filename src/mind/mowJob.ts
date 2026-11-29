// ============================================================================
// mind/mowJob.ts: MOWING ONE LAWN WITH THE RIG (stream F, 2026-11-28). Joshua's design, approved that day:
//   "What about a hybrid mowing path… it uses A*, but also the preset patterns. It appears the body swings around into
//    stuff and it should be more realistic and think of it like a truck 🛻 and trailer…"
//   "maybe both messy at first and it automatically gets better the more you do it and level up…. Maybe at first it's
//    all random and no straight lines but have like an automatic progression to improve it… add both modes and test it"
//
// A JOB is the whole way the rig (rig.ts: the person and the push mower as one) goes to mow one lawn: a list of the
// rig's spots every ~0.1 m (`traj`), worked out a little at a time (`pump`: the phone budget) while the person walks
// the part already worked out (`RigFollower`). It is made of two kinds of stretch:
//   RUNS     the mowing itself: the mower's middle steered along a line (a lap round the edge, a stripe, a straight
//            run into uncut grass, a curvy wander), as an autosteer does (Stanley's steering: the way the line goes,
//            plus a pull back onto it), never turning tighter than the rig can;
//   JOINS    from where one run ends to where the next begins: a hybrid A* search (hybridAStar.ts), round beds, trees
//            and the house, through the side yard, with three-point turns where there is no room to turn round.
//
// WHERE THE RUNS COME FROM (the pattern), by the mowing skill (skill.ts; `styleFor`):
//   NEAT      the old planner's pattern (mowPlan.ts): laps round the edge first (enough for a headland the person can
//             turn in), a lap round each bed and tree ring, then stripes along the long side (on the diagonal on odd
//             weeks), each run split at its sharp corners (the rig pulls back and turns there, as people do)
//   NEAREST   always the nearest grass still uncut (walking distance, round the walls), then a straight run on into
//             the grass the way there is most of it
//   MESSY     curvy wandering, never a straight line, drawn toward uncut grass (the beginner's way), until most of it
//             is cut
// and after any of them, THE SWEEP: whatever is left, nearest first (every lawn gets finished, however messy the
// start). A spot the rig can't get to at all (right in a corner by the house) is given up after one try.
// ============================================================================
import type { LawnOutline, XZ } from '../game/contracts';
import { CoverGrid } from './coverage';
import { COARSE, Field, openAt, RigSearch, type RigPose } from './hybridAStar';
import { PERSON_R } from './rig';
import { insideRing, planMowing, signedArea2 } from './mowPlan';
import { arcFrom } from './reedsShepp';
import { clamp, personAt, REACH, rigHitch, settleHitch, wrap, yawOf, type RigShape, type WallQuery } from './rig';

export type MowMode = 'neat' | 'nearest' | 'messy';

/** How a person of this skill mows (skill.ts's levels, as numbers the job uses). */
export interface MowStyle {
  readonly mode: MowMode;
  /** neat: each stripe overlaps the last by this share of the cut width (tidier with skill) */
  readonly overlap: number;
  /** neat: stripes off their line by up to this (metres) */
  readonly jitter: number;
  /** nearest / sweep: the longest straight run into the grass (metres) */
  readonly runMax: number;
  /** messy: how much the wandering wiggles (0..1) */
  readonly wiggle: number;
  /** messy: wander until this share is cut, then sweep */
  readonly wanderUntil: number;
}

/**
 * THE STYLE FOR A SKILL (0..1). GAME TUNING (Joshua's progression: "messy at first and it automatically gets better"):
 *   below 0.3 (levels 1-3)  messy: wiggle from 1 down to 0.6, wandering until 80 % then 85 % is cut
 *   0.3 to 0.65 (4-6)       nearest grass, straight runs from 2.5 m up to 8 m
 *   0.65 and up (7-10)      neat: overlap from 22 % down to 8 %, stripes off their line by 10 cm down to none
 * `mode` forces one (Settings, the tests), keeping the rest of the skill's numbers.
 */
export function styleFor(skill: number, mode?: MowMode): MowStyle {
  const s = clamp(skill, 0, 1);
  const m: MowMode = mode ?? (s < 0.3 ? 'messy' : s < 0.65 ? 'nearest' : 'neat');
  const t = (lo: number, hi: number) => clamp((s - lo) / (hi - lo), 0, 1);
  return {
    mode: m,
    overlap: 0.22 - 0.14 * t(0.65, 1),
    jitter: 0.1 * (1 - t(0.65, 1)),
    runMax: 2.5 + 5.5 * t(0.3, 0.65),
    wiggle: 1 - 0.4 * t(0, 0.3),
    wanderUntil: 0.8 + 0.05 * t(0, 0.3),
  };
}

export interface JobOptions {
  readonly outline: LawnOutline;
  /** what of this lawn is cut (shared: every mower's sweep marks it) */
  readonly cover: CoverGrid;
  readonly walls: WallQuery;
  readonly shape: RigShape;
  readonly skill: number;
  /** force a pattern (Settings, the tests) */
  readonly mode?: MowMode;
  /** the week (diagonal stripes on odd ones) and the dice */
  readonly week?: number;
  readonly seed?: number;
  /** where the rig is now (the planner's back axle: rig.ts) */
  readonly start: RigPose;
}

// ---- GAME TUNING ----
/** A search taking longer than this (ms of work) is given up: the phone budget (Joshua's 55+ FPS). */
const SEARCH_MAX_MS = 50;
/** Runs are split where they turn sharper than this (a lap's corner): the rig turns there by a join. */
const CORNER = (35 * Math.PI) / 180;
/** Stanley's pull back onto the line (per metre off it). */
const PULL = 2.5;
/** The sweep's straight runs (metres). */
const SWEEP_RUN = 3;
/** Done when this share of the lawn is cut (or nothing left can be reached). */
const DONE_SHARE = 0.995;
/** A run already this much cut is skipped. */
const SKIP_CUT = 0.92;
/** The headland the neat pattern leaves (mowPlan `headland`: room for the person behind the mower at a stripe's start). */
const HEADLAND = 1.45;
/** Choosing the nearest grass: metres a spot counts as further for each radian it is round from straight ahead. */
const TURN_COST = 1.4;

type Action =
  | { kind: 'join'; goals: { goal: RigPose; run: XZ[] | null }[]; search: RigSearch | null; fail: () => void }
  | { kind: 'wander'; steps: number; gained: number };

export class MowJob {
  /** The rig's spots, every ~0.1 m, as worked out so far. */
  readonly traj: RigPose[] = [];
  readonly style: MowStyle;
  /** Nothing more to work out: the job is planned to its end. */
  done = false;
  /** For the readout and the tests. */
  readonly stats = { searches: 0, failed: 0, maxSearchMs: 0, workMs: 0, metres: 0, gaveUp: 0 };
  /** What the planned way will cut (on top of what is cut already: `cover`). */
  private readonly planned: Uint8Array;
  private readonly giveUp: Uint8Array;
  private act: Action | null = null;
  private phase: MowMode | 'sweep';
  private readonly runs: XZ[][] = [];
  private rng: number;
  private kappa = 0;
  private readonly R: number;
  private readonly area: number;
  /** The walls, and soft: the lawn's own beds and tree rings too (its bigger holes), even where the walls don't say. */
  private readonly walls: WallQuery & { base: WallQuery };

  constructor(private readonly o: JobOptions) {
    const beds = o.outline.holes.filter((h) => Math.abs(signedArea2(h)) / 2 >= 0.6).map((h) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of h) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      return { h, x0, x1, z0, z1 };
    });
    const w = o.walls;
    this.walls = {
      // (the same solid walls: `base` lets hybridAStar.ts keep what it learns about them across jobs: `openAt`)
      base: w,
      blocked: (x, z, r) => w.blocked(x, z, r),
      avoid: (x, z) => !!w.avoid?.(x, z) || beds.some((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && insideRing(x, z, b.h)),
    };
    this.style = styleFor(o.skill, o.mode);
    this.phase = this.style.mode;
    this.planned = new Uint8Array(o.cover.on.length);
    this.giveUp = new Uint8Array(o.cover.on.length);
    this.rng = ((o.seed ?? 7) * 2654435761) >>> 0 || 1;
    this.R = o.shape.turnRadius;
    this.area = o.cover.total * 0.04;
    this.traj.push({ ...o.start });
    if (this.phase === 'neat') {
      // (stepping stones are holes in the lawn, but flush with it: a mower rolls straight over them, so the pattern
      //  does not lap round each one and break its stripes there; only beds and tree rings are gone round)
      const holes = o.outline.holes.filter((h) => Math.abs(signedArea2(h)) / 2 >= 0.6);
      const plan = planMowing({ lotId: '', outline: { outer: o.outline.outer, holes } }, {
        cutWidth: o.shape.cutWidth, week: o.week ?? 0, overlap: this.style.overlap, jitter: this.style.jitter,
        seed: o.seed, headland: HEADLAND, start: this.mowerAt(o.start),
      });
      for (const p of plan.pieces) for (const r of splitAtCorners(p)) this.runs.push(r);
    }
  }

  /** The share of the lawn cut, or to be cut by what is planned. */
  get share(): number {
    const c = this.o.cover;
    let n = 0;
    for (let k = 0; k < c.on.length; k++) if (c.on[k] && (c.cut[k] || this.planned[k])) n++;
    return c.total ? n / c.total : 1;
  }

  /** The cut width it was planned for. */
  get cutWidth(): number { return this.o.shape.cutWidth; }

  /** The last spot worked out. */
  get end(): RigPose { return this.traj[this.traj.length - 1]; }

  /**
   * WORK OUT MORE OF THE WAY, for at most `budgetMs` milliseconds (a frame's share; a test can give it all at once).
   */
  pump(budgetMs: number): void {
    const t0 = now();
    this.warmUp(t0, budgetMs);
    while (!this.done && now() - t0 < budgetMs) {
      // (a new step (finding the nearest grass, driving a run) takes a millisecond or two of its own: not begun in the
      //  frame's last sliver)
      if (!this.act && now() - t0 > budgetMs * 0.5) break;
      if (!this.act) { this.act = this.next(); if (!this.act) { this.done = true; break; } }
      const a = this.act;
      if (a.kind === 'wander') { this.wander(a); continue; }
      // ---- a join: search to the first goal; on, failing, to the next ----
      if (!a.goals.length) { this.act = null; continue; }
      if (!a.search) {
        const g = a.goals[0].goal, e = this.end;
        if (Math.hypot(g.x - e.x, g.z - e.z) < 0.05 && Math.abs(wrap(g.a - e.a)) < 0.05) {
          // (already there: straight on into the run)
          const run = a.goals[0].run;
          this.act = null;
          if (run) this.track(run); else a.fail();
          continue;
        }
        a.search = new RigSearch(this.walls, this.o.shape, { ...e, d: e.d }, g);
        this.stats.searches++;
      }
      const left = budgetMs - (now() - t0);
      let st = a.search.step(Math.max(0.5, left));
      if (st === 'searching' && a.search.ms < SEARCH_MAX_MS) continue;
      if (st === 'searching') st = a.search.giveUp();
      this.stats.maxSearchMs = Math.max(this.stats.maxSearchMs, a.search.ms);
      if (st === 'found') {
        this.append(a.search.path);
        const run = a.goals[0].run;
        this.act = null;
        if (run) this.track(run);
      } else {
        this.stats.failed++;
        a.goals.shift();
        a.search = null;
        if (!a.goals.length) { this.act = null; a.fail(); }
      }
    }
    this.stats.workMs += now() - t0;
  }

  /** How far the warm-up has got (cells of the coarse grid round the lawn, for each size asked). */
  private warmed = 0;

  /**
   * THE WARM-UP: what is open round the lawn (hybridAStar.ts `openAt`, kept once known) worked out a few hundred
   * cells a frame before any planning, so the first searches don't stall a frame working it all out at once.
   */
  private warmUp(t0: number, budgetMs: number): void {
    const c = this.o.cover;
    const i0 = Math.floor((c.x0 - 5) / COARSE), j0 = Math.floor((c.z0 - 5) / COARSE);
    const ni = Math.ceil((c.nx * 0.2 + 10) / COARSE), nj = Math.ceil((c.nz * 0.2 + 10) / COARSE);
    const total = ni * nj * 2;
    while (this.warmed < total) {
      if ((this.warmed & 255) === 0 && now() - t0 > budgetMs * 0.8) return;
      const k = this.warmed++, r = k < ni * nj ? this.o.shape.halfW : PERSON_R * 0.8, kk = k % (ni * nj);
      openAt(this.walls, r, i0 + Math.floor(kk / nj), j0 + (kk % nj));
    }
  }

  /** Work it all out now (tests, or a lawn planned at a quiet moment). */
  planAll(maxMs = 20000): void {
    const t0 = now();
    while (!this.done && now() - t0 < maxMs) this.pump(50);
  }

  // ------------------------------------------------------------------------------------------- what comes next

  private next(): Action | null {
    if (this.stats.metres > 10 * this.area / this.o.shape.cutWidth + 300) return null; // (a safety stop)
    if (this.phase === 'neat') {
      while (this.runs.length) {
        const run = this.runs.shift()!;
        if (this.cutAlong(run) >= SKIP_CUT) continue;
        const at = this.freeStart(run, 0);
        if (!at) continue;
        return { kind: 'join', goals: [{ goal: at.pose, run: at.rest }], search: null, fail: () => {} };
      }
      this.phase = 'sweep';
    }
    if (this.phase === 'messy') {
      if (this.share < this.style.wanderUntil) {
        // (a wander from here, if the rig can go on from where it is; else a hop to the nearest grass first)
        if (this.act === null && this.canWander()) return { kind: 'wander', steps: 0, gained: 0 };
        return this.toNearest(this.style.runMax * 0.5);
      }
      this.phase = 'sweep';
    }
    if (this.share >= DONE_SHARE) return null;
    return this.toNearest(this.phase === 'nearest' ? this.style.runMax : SWEEP_RUN);
  }

  /** A join to the nearest grass still uncut (walking distance from the mower), then a straight run on into it. */
  private toNearest(runMax: number): Action | null {
    const c = this.o.cover;
    const m = this.mowerAt(this.end);
    // (the region: the lawn and round it, and wherever the mower is now: it may be coming from another lawn)
    const fx0 = Math.min(c.x0 - 4, m.x - 2), fz0 = Math.min(c.z0 - 4, m.z - 2);
    const fw = Math.max(c.x0 + c.nx * 0.2 + 4, m.x + 2) - fx0, fh = Math.max(c.z0 + c.nz * 0.2 + 4, m.z + 2) - fz0;
    // (spread out from the mower only as far as it must: near grass first, then further)
    // (the walking distance within 5 m, where it matters most (round a bed, a tree); past that, as the crow flies:
    //  the search finds the way round, and spreading the walking distance over the whole lawn is too slow for a phone)
    const near = new Field(this.walls, fx0, fz0, fw, fh, m.x, m.z, this.o.shape.halfW, 5);
    const field = this.anyUncutWithin(near) ? near : null;
    // (nearest by walking distance, a spot ahead counting nearer than one behind: turning round to it takes a
    //  three-point turn, so grass ahead is mown first, in runs, as anyone would)
    const a = this.end.a;
    let best = -1, bestD = Infinity;
    for (let k = 0; k < c.on.length; k++) {
      if (!c.on[k] || c.cut[k] || this.planned[k] || this.giveUp[k]) continue;
      const x = c.cx(k), z = c.cz(k);
      const d = field ? field.at(x, z) : Math.hypot(x - m.x, z - m.z);
      if (d - 3 > bestD) continue;
      const off = Math.abs(wrap(Math.atan2(z - m.z, x - m.x) - a));
      const cost = d + TURN_COST * off;
      if (cost < bestD) { bestD = cost; best = k; }
    }
    if (best < 0) return null;
    const tx = c.cx(best), tz = c.cz(best);
    const goals = this.goalsAt(tx, tz, runMax);
    const fail = (): void => { this.stats.gaveUp++; this.giveUpNear(tx, tz, 0.3); };
    // (nowhere to stand to cut it: given up, and on to the next one, next time round: the phone budget)
    if (!goals.length) { fail(); return { kind: 'join', goals, search: null, fail: () => {} }; }
    return { kind: 'join', goals, search: null, fail };
  }

  /**
   * WHERE TO STAND TO CUT THIS SPOT: the mower's middle on it (or a little to one side, off a wall), facing one of
   * eight ways (and the way it faces now): those the rig fits at, best first: the most uncut grass straight ahead,
   * the least turning from the way it faces now. Each with its straight run on into the grass.
   */
  private goalsAt(tx: number, tz: number, runMax: number): { goal: RigPose; run: XZ[] | null }[] {
    const cur = this.end.a;
    const out: { goal: RigPose; run: XZ[] | null; score: number }[] = [];
    // (the ways: the way it faces, the lawn's edge nearest the spot (along it both ways, and square to it: a mower
    //  goes along a fence or a hedge, never at a slant into it), and the eight round the compass)
    const e = this.edgeWay(tx, tz);
    const ways = [cur, e, e + Math.PI, e + Math.PI / 2, e - Math.PI / 2, ...Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4)];
    const offs: [number, number][] = [[0, 0], [0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15]];
    for (const [ox, oz] of offs) {
      for (const th of ways) {
        const mx = tx + ox, mz = tz + oz;
        const px = mx - Math.cos(th) * REACH, pz = mz - Math.sin(th) * REACH;
        const h = rigHitch(this.walls, this.o.shape, px, pz, th);
        if (Number.isNaN(h)) continue;
        const ahead = this.uncutAhead(mx, mz, th, runMax);
        const score = ahead - 0.6 * Math.abs(wrap(th - cur)) - Math.hypot(ox, oz) * 3 - Math.abs(h);
        const run = ahead >= 0.3 ? [{ x: mx, z: mz }, { x: mx + Math.cos(th) * ahead, z: mz + Math.sin(th) * ahead }] : null;
        out.push({ goal: { x: px, z: pz, a: th, d: 1, h }, run, score });
      }
      if (out.length >= 3) break;
    }
    out.sort((p, q) => q.score - p.score);
    return out.slice(0, 3).map(({ goal, run }) => ({ goal, run }));
  }

  private anyUncutWithin(f: Field): boolean {
    const c = this.o.cover;
    for (let k = 0; k < c.on.length; k++) if (c.on[k] && !c.cut[k] && !this.planned[k] && !this.giveUp[k] && isFinite(f.at(c.cx(k), c.cz(k)))) return true;
    return false;
  }

  /** The way of the lawn's edge (outer or a hole's) nearest a spot (maths heading). */
  private edgeWay(x: number, z: number): number {
    let best = Infinity, way = 0;
    for (const ring of [this.o.outline.outer, ...this.o.outline.holes]) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, az] = ring[j], [bx, bz] = ring[i];
        const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1e-9;
        const t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1);
        const d = Math.hypot(ax + ex * t - x, az + ez * t - z);
        if (d < best) { best = d; way = Math.atan2(ez, ex); }
      }
    }
    return way;
  }

  /** How far straight ahead from the mower's middle the grass is mostly uncut (metres, at most `most`). */
  private uncutAhead(mx: number, mz: number, th: number, most: number): number {
    const c = this.o.cover, cs = Math.cos(th), sn = Math.sin(th);
    let len = 0, misses = 0;
    for (let s = 0.2; s <= most + 1e-9; s += 0.2) {
      const k = c.at(mx + cs * s, mz + sn * s);
      const good = k >= 0 && c.on[k] === 1 && !c.cut[k] && !this.planned[k];
      if (k < 0 || !c.on[k]) break;
      if (good) { misses = 0; len = s; } else if (++misses >= 3) break;
    }
    return len;
  }

  // ------------------------------------------------------------------------------------------------- runs

  /**
   * DRIVE A RUN: the mower's middle steered along the line `pts` (Stanley's steering: turn by how far off the line's
   * way it faces, plus a pull back onto it), never tighter than the rig turns. Stops at the line's end, or where the
   * rig would touch something: the rest of the line (from where the rig fits again) is kept as a run for later.
   */
  private track(pts: XZ[]): void {
    if (pts.length < 2) return;
    const out: RigPose[] = [];
    let { x, z, a, h } = this.end;
    let seg = 0;
    const kMax = 1 / this.R;
    const len = lineLength(pts);
    const maxSteps = Math.ceil((len * 2 + 4) / 0.1);
    let blockedAt = -1;
    for (let n = 0; n < maxSteps; n++) {
      const mx = x + Math.cos(a) * REACH, mz = z + Math.sin(a) * REACH;
      // (where the mower is along the line: the nearest of this piece and the next few)
      let bj = seg, bt = 0, bd = Infinity;
      for (let j = seg; j < Math.min(pts.length - 1, seg + 4); j++) {
        const p = pts[j], q = pts[j + 1], ex = q.x - p.x, ez = q.z - p.z, l2 = ex * ex + ez * ez || 1e-9;
        const t = clamp(((mx - p.x) * ex + (mz - p.z) * ez) / l2, 0, 1);
        const d = Math.hypot(p.x + ex * t - mx, p.z + ez * t - mz);
        if (d < bd - 1e-9) { bd = d; bj = j; bt = t; }
      }
      seg = bj;
      const p = pts[bj], q = pts[bj + 1];
      const th = Math.atan2(q.z - p.z, q.x - p.x);
      // (past the line's end: done)
      if (bj === pts.length - 2) {
        const ex = q.x - p.x, ez = q.z - p.z, l2 = ex * ex + ez * ez || 1e-9;
        if (((mx - p.x) * ex + (mz - p.z) * ez) / l2 >= 1 - 1e-6 || Math.hypot(q.x - mx, q.z - mz) < 0.06) break;
      }
      const side = (mx - p.x) * -Math.sin(th) + (mz - p.z) * Math.cos(th); // (+: left of the line)
      const steer = wrap(th - a) - Math.atan(PULL * side);
      const k = clamp(Math.tan(clamp(steer, -1.2, 1.2)) / REACH, -kMax, kMax);
      const nq = arcFrom(x, z, a, k, 0.1);
      const nh = rigHitch(this.walls, this.o.shape, nq[0], nq[1], nq[2], h);
      if (Number.isNaN(nh)) { blockedAt = bj + bt; break; }
      x = nq[0]; z = nq[1]; a = nq[2]; h = nh;
      out.push({ x, z, a, d: 1, h });
    }
    settleHitch(this.walls, this.o.shape, out, this.end.h, 0);
    this.append(out, true);
    if (blockedAt >= 0) {
      // (the rest of the line, from where the rig fits again, mown later)
      const at = this.freeStart(pts, blockedAt + 0.0001, 0.3);
      if (at && lineLength(at.rest) > 0.5) this.runs.unshift(at.rest);
    }
  }

  /**
   * THE FIRST SPOT ALONG A LINE (from `from`, as a piece index plus a share of it, and `skip` metres on) WHERE THE RIG
   * FITS with the mower's middle on the line facing its way; the rig's pose there and the line from there on.
   */
  private freeStart(pts: XZ[], from: number, skip = 0): { pose: RigPose; rest: XZ[] } | null {
    let j = Math.floor(from), t = from - j;
    let skipped = 0;
    while (j < pts.length - 1) {
      const p = pts[j], q = pts[j + 1];
      const l = Math.hypot(q.x - p.x, q.z - p.z);
      const th = Math.atan2(q.z - p.z, q.x - p.x);
      while (t <= 1) {
        const mx = p.x + (q.x - p.x) * t, mz = p.z + (q.z - p.z) * t;
        if (skipped >= skip) {
          const px = mx - Math.cos(th) * REACH, pz = mz - Math.sin(th) * REACH;
          const h = rigHitch(this.walls, this.o.shape, px, pz, th);
          if (!Number.isNaN(h)) return { pose: { x: px, z: pz, a: th, d: 1, h }, rest: [{ x: mx, z: mz }, ...pts.slice(j + 1)] };
        }
        const dt = l > 1e-6 ? 0.1 / l : 1;
        t += dt; skipped += 0.1;
      }
      j++; t = 0;
    }
    return null;
  }

  // ----------------------------------------------------------------------------------------------- wander

  /** Can the rig wander on from where it is (on the lawn, clear a little way ahead)? */
  private canWander(): boolean {
    const e = this.end, m = this.mowerAt(e);
    if (!this.o.cover.lawnAt(m.x, m.z)) return false;
    return this.rollout(e.x, e.z, e.a, 0, 0.6) > -10;
  }

  /**
   * THE BEGINNER'S WAY (Joshua: "at first it's all random and no straight lines"): the mower wanders on curves, its
   * turning drifting at random, every 0.6 m choosing among a few curves (never straight) the one that seems to cut
   * most grass in the next 1.6 m, by eye (a random nudge to each, more the less skilled). Stops when it would leave
   * the lawn or touch something, or stops finding grass: then a hop to the nearest grass, and on.
   */
  private wander(a: Extract<Action, { kind: 'wander' }>): void {
    const R = this.R, wig = this.style.wiggle;
    const ks = [-1, -0.65, -0.35, 0.35, 0.65, 1].map((f) => f / R);
    const out: RigPose[] = [];
    let { x, z, a: hd, h } = this.end;
    let target = this.kappa, stop = false;
    for (let n = 0; n < 24 && !stop; n++, a.steps++) {
      if (a.steps % 6 === 0) {
        let best = -Infinity;
        for (const k of ks) {
          const sc = this.rollout(x, z, hd, k, 1.6) + this.gumbel() * 1.5 * wig;
          if (sc > best) { best = sc; target = k; }
        }
        if (best < -10) { stop = true; break; }
      }
      this.kappa += (target - this.kappa) * 0.35 + (this.rand() - 0.5) * 0.3 * wig / R;
      this.kappa = clamp(this.kappa, -1 / R, 1 / R);
      const q = arcFrom(x, z, hd, this.kappa, 0.1);
      const nh = rigHitch(this.walls, this.o.shape, q[0], q[1], q[2], h);
      const m = { x: q[0] + Math.cos(q[2]) * REACH, z: q[1] + Math.sin(q[2]) * REACH };
      if (Number.isNaN(nh) || !this.o.cover.lawnAt(m.x, m.z)) { stop = true; break; }
      x = q[0]; z = q[1]; hd = q[2]; h = nh;
      out.push({ x, z, a: hd, d: 1, h });
    }
    settleHitch(this.walls, this.o.shape, out, this.end.h, 0);
    const before = this.share;
    this.append(out, true);
    a.gained += this.share - before;
    // (stuck, or 8 m without much grass: hop to the nearest)
    if (stop || (a.steps >= 80 && a.gained < 0.002)) this.act = this.share < this.style.wanderUntil ? this.toNearest(this.style.runMax * 0.5) : null;
    else if (this.share >= this.style.wanderUntil) this.act = null;
  }

  /** How much uncut grass a curve `k` cuts in the next `len` metres (cells), or very negative where it can't go. */
  private rollout(x: number, z: number, a: number, k: number, len: number): number {
    const c = this.o.cover, w = this.o.shape.cutWidth;
    let got = 0;
    for (let s = 0.2; s <= len + 1e-9; s += 0.2) {
      const q = arcFrom(x, z, a, k, s);
      const mx = q[0] + Math.cos(q[2]) * REACH, mz = q[1] + Math.sin(q[2]) * REACH;
      if (!c.lawnAt(mx, mz) || Number.isNaN(rigHitch(this.walls, this.o.shape, q[0], q[1], q[2]))) return -20 + s;
      // (three spots across the blade)
      const sx = -Math.sin(q[2]) * w * 0.35, sz = Math.cos(q[2]) * w * 0.35;
      for (const f of [-1, 0, 1]) {
        const kk = c.at(mx + sx * f, mz + sz * f);
        if (kk >= 0 && c.on[kk] && !c.cut[kk] && !this.planned[kk]) got++;
      }
    }
    return got;
  }

  // ------------------------------------------------------------------------------------------------ inside

  /** Add spots to the way (the first, if `all` is false, is where it already is), marking what the mower will cut. */
  private append(path: RigPose[], all = false): void {
    let last = this.end;
    let lm = this.mowerAt(last);
    for (let i = all ? 0 : 1; i < path.length; i++) {
      const p = path[i];
      if (all) p.run = 1;
      this.traj.push(p);
      const m = this.mowerAt(p);
      this.o.cover.sweep(lm.x, lm.z, m.x, m.z, this.o.shape.cutWidth, this.planned);
      this.stats.metres += Math.hypot(p.x - last.x, p.z - last.z);
      last = p; lm = m;
    }
  }

  private mowerAt(p: { x: number; z: number; a: number }): { x: number; z: number } {
    return { x: p.x + Math.cos(p.a) * REACH, z: p.z + Math.sin(p.a) * REACH };
  }

  /** Share of a line's spots (every 0.3 m) already cut. */
  private cutAlong(pts: XZ[]): number {
    const c = this.o.cover;
    let n = 0, cut = 0;
    for (let j = 0; j < pts.length - 1; j++) {
      const p = pts[j], q = pts[j + 1], l = Math.hypot(q.x - p.x, q.z - p.z), m = Math.max(1, Math.ceil(l / 0.3));
      for (let i = 0; i < m; i++) {
        const k = c.at(p.x + ((q.x - p.x) * i) / m, p.z + ((q.z - p.z) * i) / m);
        if (k < 0 || !c.on[k]) continue;
        n++;
        if (c.cut[k] || this.planned[k]) cut++;
      }
    }
    return n ? cut / n : 1;
  }

  private giveUpNear(x: number, z: number, r: number): void {
    // (whole cells round it, the spot's own included: counted in cells, not stepped in metres, so no rounding misses it)
    const c = this.o.cover, n = Math.round(r / 0.2);
    for (let di = -n; di <= n; di++) for (let dj = -n; dj <= n; dj++) {
      const k = c.at(x + di * 0.2, z + dj * 0.2);
      if (k >= 0) this.giveUp[k] = 1;
    }
  }

  private rand(): number { this.rng = (this.rng * 1664525 + 1013904223) >>> 0; return this.rng / 4294967296; }
  private gumbel(): number { return -Math.log(-Math.log(Math.max(1e-9, this.rand()))); }
}

// ================================================================================================ following it

/** Where the rig is on the way, for the game: the mower's middle and yaw, the person's spot and yaw (game yaws). */
export interface RigNow { mx: number; mz: number; myaw: number; px: number; pz: number; pyaw: number; dir: number; moveYaw: number }

/**
 * WALKING THE WAY, frame by frame (companion.ts): moved on by how far the person walked (their own pace: tired, slow
 * when pregnant), slowing toward each place where they stop and pull the mower back.
 */
export class RigFollower {
  /** between traj[i] and traj[i + 1], this share of the way */
  i = 0;
  t = 0;
  constructor(public job: MowJob) {}

  /** At the end of the way worked out so far. */
  get atEnd(): boolean { return this.i >= this.job.traj.length - 1; }
  /** The whole job walked. */
  get finished(): boolean { return this.job.done && this.atEnd; }

  /** Move on `ds` metres (the back axle's way). */
  advance(ds: number): void {
    const tr = this.job.traj;
    while (ds > 0 && this.i < tr.length - 1) {
      const p = tr[this.i], q = tr[this.i + 1];
      const l = Math.hypot(q.x - p.x, q.z - p.z);
      if (l < 1e-6) { this.i++; this.t = 0; continue; }
      const leftHere = (1 - this.t) * l;
      if (ds < leftHere) { this.t += ds / l; ds = 0; }
      else { ds -= leftHere; this.i++; this.t = 0; }
    }
  }

  /** Metres until the way changes between forward and back (at most `look`). */
  toTurn(look = 1.5): number {
    const tr = this.job.traj;
    if (this.i >= tr.length - 1) return 0;
    const d0 = tr[this.i + 1].d;
    let s = Math.hypot(tr[this.i + 1].x - tr[this.i].x, tr[this.i + 1].z - tr[this.i].z) * (1 - this.t);
    for (let j = this.i + 1; j < tr.length - 1 && s < look; j++) {
      if (tr[j + 1].d !== d0) return s;
      s += Math.hypot(tr[j + 1].x - tr[j].x, tr[j + 1].z - tr[j].z);
    }
    return this.job.done && this.i + 1 >= tr.length - 1 ? s : look;
  }

  /** The rig now (out: reused). */
  now(out: RigNow): RigNow {
    const tr = this.job.traj;
    const p = tr[Math.min(this.i, tr.length - 1)], q = tr[Math.min(this.i + 1, tr.length - 1)], t = this.t;
    const x = p.x + (q.x - p.x) * t, z = p.z + (q.z - p.z) * t, a = p.a + wrap(q.a - p.a) * t, h = p.h + (q.h - p.h) * t;
    const [px, pz, pa] = personAt(x, z, a, h);
    out.mx = x + Math.cos(a) * REACH; out.mz = z + Math.sin(a) * REACH; out.myaw = yawOf(a);
    out.px = px; out.pz = pz; out.pyaw = yawOf(pa);
    out.dir = q.d;
    // (the way they walk: the way the back axle goes, forward or back)
    const mvx = q.x - p.x, mvz = q.z - p.z;
    out.moveYaw = Math.hypot(mvx, mvz) > 1e-6 ? Math.atan2(mvx, mvz) : out.pyaw;
    return out;
  }
}

// ================================================================================================ small sums

/** A piece of a pattern split where it turns sharper than CORNER (and too-short bits left out). */
export function splitAtCorners(p: readonly XZ[]): XZ[][] {
  const out: XZ[][] = [];
  let cur: XZ[] = [p[0]];
  for (let i = 1; i < p.length; i++) {
    cur.push(p[i]);
    if (i < p.length - 1) {
      const a = Math.atan2(p[i].z - p[i - 1].z, p[i].x - p[i - 1].x), b = Math.atan2(p[i + 1].z - p[i].z, p[i + 1].x - p[i].x);
      if (Math.abs(wrap(b - a)) > CORNER) { out.push(cur); cur = [p[i]]; }
    }
  }
  out.push(cur);
  return out.filter((r) => r.length >= 2 && lineLength(r) >= 0.3);
}

function lineLength(p: readonly XZ[]): number {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
  return s;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
