// ============================================================================
// mind/selftestYards.ts: THE RIG ON THE REAL STREET (stream F, 2026-11-28): part of selftest.ts (never the game).
//
// Joshua's iPhone, v0.10.6-0.10.7: Kimberly got stuck in fence lines and walked into the house. These checks run the
// new rig planner (rig.ts, hybridAStar.ts, mowJob.ts) on D's REAL street (createNeighbourhood on the real ground, as
// game.ts makes it; read in node as stream C's roadsCheck does: world/roads/nodeGround.ts), on several lots: the
// couple's home lot (wood fence round three sides, beds along the porch, trees, front and back lawn pieces), a family
// home (carport over the drive, lanai), a hedged one. Each lot is mown front then back (the rig going round the house
// from one to the other), in each pattern and at each skill, and checked:
//   - NEVER INSIDE A WALL: the person's circle (0.3 m) and the mower deck's real box, at every spot of the way,
//     against the exact shapes (not the planner's own circles)
//   - THE LAWN CUT: at least 97 % of each lawn piece, on a 10 cm grid as E's grass keeps it
//   - THE PHONE BUDGET: the longest single search, and the longest slice of work when given 2 ms a frame
// and draws each as a top-down picture into test-out/ (Joshua: "can do like a top down view and render maybe the
// paths/trails to see how it works").
// ============================================================================
import type { LawnOutline } from '../game/contracts';
import { loadNodeGround } from '../world/roads/nodeGround';
import { createNeighbourhood, type LotDetail } from '../world/lots';
import { lotToWorld } from '../world/lots/street';
import { lotWalls } from './lotWalls';
import { CoverGrid } from './coverage';
import { MowJob, type MowMode } from './mowJob';
import { onLawn } from './mowPlan';
import { headingOf, personAt, PERSON_R, REACH, rigShape, type RigShape } from './rig';
import type { RigPose } from './hybridAStar';
import { TopDown, type RGB } from './testPng';
import type { ShapeWalls } from './walls';

declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const process: { cwd(): string; cpuUsage(prev?: { user: number; system: number }): { user: number; system: number } };

type Check = (ok: boolean, what: string) => void;

/** A 10 cm grid of a lawn, cut where a blade passes (E's LawnPatch, simply). */
class FineGrid {
  readonly x0: number; readonly z0: number; readonly nx: number; readonly nz: number;
  readonly on: Uint8Array; readonly cut: Uint8Array; total = 0; cutN = 0;
  constructor(o: LawnOutline) {
    const xs = o.outer.map((p) => p[0]), zs = o.outer.map((p) => p[1]);
    this.x0 = Math.min(...xs); this.z0 = Math.min(...zs);
    this.nx = Math.ceil((Math.max(...xs) - this.x0) / 0.1); this.nz = Math.ceil((Math.max(...zs) - this.z0) / 0.1);
    this.on = new Uint8Array(this.nx * this.nz); this.cut = new Uint8Array(this.nx * this.nz);
    for (let i = 0; i < this.nx; i++) for (let j = 0; j < this.nz; j++) if (onLawn(this.x0 + (i + 0.5) * 0.1, this.z0 + (j + 0.5) * 0.1, o)) { this.on[i * this.nz + j] = 1; this.total++; }
  }
  get share(): number { return this.total ? this.cutN / this.total : 1; }
  sweep(ax: number, az: number, bx: number, bz: number, w: number): void {
    const r = w / 2;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - this.x0) / 0.1)), i1 = Math.min(this.nx - 1, Math.floor((Math.max(ax, bx) + r - this.x0) / 0.1));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - r - this.z0) / 0.1)), j1 = Math.min(this.nz - 1, Math.floor((Math.max(az, bz) + r - this.z0) / 0.1));
    const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = i * this.nz + j;
      if (!this.on[k] || this.cut[k]) continue;
      const px = this.x0 + (i + 0.5) * 0.1, pz = this.z0 + (j + 0.5) * 0.1;
      let t = l > 0 ? ((px - ax) * dx + (pz - az) * dz) / l : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (Math.hypot(ax + dx * t - px, az + dz * t - pz) <= r) { this.cut[k] = 1; this.cutN++; }
    }
  }
}

/** The closest the person and the deck's real box came to a wall along a way (metres; below 0: inside one). */
function closest(walls: ShapeWalls, shape: RigShape, traj: readonly RigPose[]): { person: number; deck: number; at: string } {
  let person = Infinity, deck = Infinity, at = '';
  for (const p of traj) {
    const [px, pz] = personAt(p.x, p.z, p.a, p.h);
    const dp = walls.distance(px, pz) - PERSON_R;
    if (dp < person) { person = dp; if (dp < 0) at = `person at ${px.toFixed(2)}, ${pz.toFixed(2)}`; }
    // (the deck's box: its edge and inside, every 5 cm)
    const c = Math.cos(p.a), s = Math.sin(p.a), mx = p.x + c * REACH, mz = p.z + s * REACH;
    for (let u = -shape.halfL; u <= shape.halfL + 1e-9; u += 0.05) for (let v = -shape.halfW; v <= shape.halfW + 1e-9; v += 0.05) {
      const edge = Math.abs(u) > shape.halfL - 0.05 || Math.abs(v) > shape.halfW - 0.05;
      if (!edge && (Math.round(u / 0.05) + Math.round(v / 0.05)) % 3) continue;
      const d = walls.distance(mx + c * u - s * v, mz + s * u + c * v);
      if (d < deck) { deck = d; if (d < 0) at = `deck at ${mx.toFixed(2)}, ${mz.toFixed(2)}`; }
    }
  }
  return { person, deck, at };
}

const GRASS: RGB = [196, 222, 140], CUT: RGB = [92, 160, 70], SOIL: RGB = [140, 100, 60], HOUSE: RGB = [120, 120, 128], POST: RGB = [70, 60, 55];
const JOIN: RGB = [120, 40, 200], FENCE: RGB = [150, 105, 60], HEDGE: RGB = [40, 100, 50], MOWER: RGB = [235, 120, 20], BACK: RGB = [200, 30, 160], PERSON: RGB = [40, 90, 220];

/** The picture of one lot after a job: its lawns (cut and not), beds, house, fences, and the two trails. */
function draw(path: string, lot: LotDetail, walls: ShapeWalls, grids: FineGrid[], traj: readonly RigPose[], title: string): void {
  const f = lot.frame;
  const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => lotToWorld(f, (a * f.width) / 2, (b * f.depth) / 2));
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of cs) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  for (const p of traj) { const m = { x: p.x + Math.cos(p.a) * REACH, z: p.z + Math.sin(p.a) * REACH }; x0 = Math.min(x0, p.x, m.x); x1 = Math.max(x1, p.x, m.x); z0 = Math.min(z0, p.z, m.z); z1 = Math.max(z1, p.z, m.z); }
  const img = new TopDown(x0 - 2, z0 - 2, x1 + 2, z1 + 2, 30);
  // the lawns: cut (dark) and left (light), 10 cm cells
  for (const g of grids) {
    img.fillWhere(g.x0, g.z0, g.x0 + g.nx * 0.1, g.z0 + g.nz * 0.1, (x, z) => {
      const i = Math.floor((x - g.x0) / 0.1), j = Math.floor((z - g.z0) / 0.1);
      return i >= 0 && j >= 0 && i < g.nx && j < g.nz && g.on[i * g.nz + j] === 1 && !g.cut[i * g.nz + j];
    }, GRASS);
    img.fillWhere(g.x0, g.z0, g.x0 + g.nx * 0.1, g.z0 + g.nz * 0.1, (x, z) => {
      const i = Math.floor((x - g.x0) / 0.1), j = Math.floor((z - g.z0) / 0.1);
      return i >= 0 && j >= 0 && i < g.nx && j < g.nz && g.cut[i * g.nz + j] === 1;
    }, CUT);
  }
  for (const r of [...lot.soil, ...lot.mulch]) img.poly(r, SOIL, 0.8);
  if (lot.drive) {
    const d = lot.drive, W = (x: number, z: number) => lotToWorld(f, x * lot.ds, z);
    img.poly([W(d.x0, d.z0), W(d.x1, d.z0), W(d.x1, d.z1), W(d.x0, d.z1)], [200, 196, 186]);
  }
  for (const p of walls.shapes.polygons ?? []) img.poly(p, HOUSE);
  for (const c of walls.shapes.circles ?? []) if (c.x > x0 - 3 && c.x < x1 + 3 && c.z > z0 - 3 && c.z < z1 + 3) img.disc(c.x, c.z, c.r, POST, 0.85);
  for (const s of walls.shapes.segments ?? []) img.line(s.ax, s.az, s.bx, s.bz, s.half * 2, s.half > 0.2 ? HEDGE : FENCE);
  // the trails: the mower's middle (orange; magenta where pulled back), the person (blue)
  for (let i = 1; i < traj.length; i++) {
    const p = traj[i - 1], q = traj[i];
    const [ax, az] = personAt(p.x, p.z, p.a, p.h), [bx, bz] = personAt(q.x, q.z, q.a, q.h);
    img.line(ax, az, bx, bz, 0.02, PERSON, 0.45);
  }
  for (let i = 1; i < traj.length; i++) {
    const p = traj[i - 1], q = traj[i];
    img.line(p.x + Math.cos(p.a) * REACH, p.z + Math.sin(p.a) * REACH, q.x + Math.cos(q.a) * REACH, q.z + Math.sin(q.a) * REACH, 0.02, q.d < 0 ? BACK : q.run ? MOWER : JOIN);
  }
  const s0 = traj[0];
  img.disc(s0.x, s0.z, 0.35, [0, 0, 0]);
  void title;
  img.save(path);
}

export interface YardRun { lot: string; label: string; cover: number[]; person: number; deck: number; maxSearch: number; maxSlice: number; p95: number; workMs: number; metres: number; backMetres: number; png: string }

/** THE CHECKS (from selftest.ts). Returns what each run did, for the report. */
export function runYardTests(check: Check): YardRun[] {
  const fs = require('fs');
  const root = process.cwd();
  const outDir = `${root}/test-out`;
  fs.mkdirSync(outDir, { recursive: true });
  const { ground } = loadNodeGround(root);
  const t0 = performance.now();
  const hood = createNeighbourhood(ground, 1);
  const lots = hood.lots as readonly LotDetail[];
  const walls = lotWalls(lots);
  console.log(`   (D's street: ${lots.length} lots, built in ${(performance.now() - t0).toFixed(0)} ms; walls: ${walls.shapes.circles?.length} circles, ${walls.shapes.segments?.length} fence lines, ${walls.shapes.polygons?.length} house parts)`);
  // the lots: the couple's own, a family home (carport, lanai), a hedged one, a beach house or cottage
  const home = lots.find((l) => l.kind === 'home')!;
  const family = lots.find((l) => l.kind === 'family' && l.lawns.length >= 2);
  const hedged = lots.find((l) => l !== family && l.kind !== 'home' && l.fences.some((f) => f.kind === 'hedge') && l.lawns.length >= 2);
  const other = lots.find((l) => (l.kind === 'beach' || l.kind === 'cottage') && l !== hedged && l.lawns.length >= 2);
  const chosen = [home, family, hedged, other].filter((l): l is LotDetail => !!l);
  const configs: { label: string; skill: number; mode?: MowMode }[] = [
    { label: 'mode-neat', skill: 0.5, mode: 'neat' }, { label: 'mode-nearest', skill: 0.5, mode: 'nearest' }, { label: 'mode-messy', skill: 0.5, mode: 'messy' },
    { label: 'skill-low', skill: 0.1 }, { label: 'skill-mid', skill: 0.5 }, { label: 'skill-high', skill: 0.9 },
  ];
  const reel = rigShape(0.45);
  const results: YardRun[] = [];
  for (const lot of chosen) {
    // (they start where the mower waits: the couple's at the end of their drive; elsewhere, off the trailer at the
    //  drive's mouth, facing in)
    const startM = lot === home ? hood.home.mower : { x: lot.entry.x, z: lot.entry.z, yaw: Math.atan2(lot.center.x - lot.entry.x, lot.center.z - lot.entry.z) };
    const a0 = headingOf(startM.yaw);
    for (const cfg of configs) {
      // (a test run of one only: globalThis.ONLY = 'lot-id:label')
      const only = (globalThis as { ONLY?: string }).ONLY;
      if (only && only !== `${lot.id}:${cfg.label}`) continue;
      let pose: RigPose = { x: startM.x - Math.cos(a0) * REACH, z: startM.z - Math.sin(a0) * REACH, a: a0, d: 1, h: 0 };
      const traj: RigPose[] = [pose];
      const grids: FineGrid[] = [];
      let maxSearch = 0, maxSlice = 0, workMs = 0, metres = 0, slices = 0, over8 = 0;
      const sliceTimes: number[] = [];
      let allDone = true;
      lot.lawns.forEach((outline, li) => {
        const cover = new CoverGrid(outline);
        const job = new MowJob({ outline, cover, walls, shape: reel, skill: cfg.skill, mode: cfg.mode, start: pose, week: 0, seed: 11 + li });
        // (as the companion runs it: 2 ms a frame)
        for (let frames = 0; frames < 60000 && !job.done; frames++) {
          // (timed in the computer's own work for this program (its CPU time), not the clock on the wall: the test
          //  computer is shared, and another program taking a turn in the middle of a slice is not the planner's doing)
          const c0 = process.cpuUsage();
          job.pump(2);
          const cu = process.cpuUsage(c0);
          const took = (cu.user + cu.system) / 1000;
          maxSlice = Math.max(maxSlice, took); slices++; if (took > 8) over8++;
          sliceTimes.push(took);
        }
        if (!job.done) console.log(`   (${lot.id} lawn ${li}: still planning after 60,000 slices!)`);
        allDone &&= job.done;
        maxSearch = Math.max(maxSearch, job.stats.maxSearchMs); workMs += job.stats.workMs; metres += job.stats.metres;
        for (let i = 1; i < job.traj.length; i++) traj.push(job.traj[i]);
        pose = job.end;
        const g = new FineGrid(outline);
        grids.push(g);
      });
      // what the mower cut, on each lawn's 10 cm grid
      for (let i = 1; i < traj.length; i++) {
        const p = traj[i - 1], q = traj[i];
        for (const g of grids) g.sweep(p.x + Math.cos(p.a) * REACH, p.z + Math.sin(p.a) * REACH, q.x + Math.cos(q.a) * REACH, q.z + Math.sin(q.a) * REACH, reel.cutWidth);
      }
      sliceTimes.sort((p, q) => p - q);
      const p95 = sliceTimes[Math.floor(sliceTimes.length * 0.95)] ?? 0, p50 = sliceTimes[Math.floor(sliceTimes.length * 0.5)] ?? 0;
      const near = closest(walls, reel, traj);
      let back = 0;
      for (let i = 1; i < traj.length; i++) if (traj[i].d < 0) back += Math.hypot(traj[i].x - traj[i - 1].x, traj[i].z - traj[i - 1].z);
      const png = `${outDir}/${lot.id}-${cfg.label}.png`;
      draw(png, lot, walls, grids, traj, `${lot.owner} ${cfg.label}`);
      const cover = grids.map((g) => g.share);
      results.push({ lot: `${lot.id} (${lot.kind})`, label: cfg.label, cover, person: near.person, deck: near.deck, maxSearch, maxSlice, p95, workMs, metres, backMetres: back, png });
      const tag = `${lot.id} (${lot.kind}) ${cfg.label}`;
      console.log(`   ${tag}: cut ${cover.map((c) => (c * 100).toFixed(1) + ' %').join(' + ')}, ${metres.toFixed(0)} m (${back.toFixed(0)} m pulled back), closest: person ${near.person.toFixed(3)} m, deck ${near.deck.toFixed(3)} m; planning ${workMs.toFixed(0)} ms in all, longest search ${maxSearch.toFixed(1)} ms, 2 ms slices: half within ${p50.toFixed(1)} ms, 95 % within ${p95.toFixed(1)} ms, longest ${maxSlice.toFixed(1)} ms (${over8} of ${slices} over 8 ms)`);
      check(allDone, `${tag}: planned to the end`);
      check(cover.every((c) => c >= 0.97), `${tag}: every lawn piece at least 97 % cut (${cover.map((c) => (c * 100).toFixed(1)).join(', ')} %)`);
      check(near.person >= 0 && near.deck >= 0, `${tag}: never inside a wall, the person nor the deck ${near.at}`);
      check(p50 <= 3 && p95 <= 6, `${tag}: 2 ms a frame kept to (half the slices within ${p50.toFixed(1)} ms, 95 % within ${p95.toFixed(1)} ms)`);
    }
  }
  return results;
}
