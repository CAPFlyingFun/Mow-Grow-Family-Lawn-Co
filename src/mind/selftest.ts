// ============================================================================
// mind/selftest.ts: CHECKS for the mowing planner, the mind and the companion, run on their own (no browser, no game).
// The game never imports this file. To run it (from the repo's folder: the real-street checks read public/terrain/,
// and write their pictures to test-out/):
//   npx esbuild src/mind/selftest.ts --bundle --platform=node --outfile=/tmp/mind-selftest.cjs
//   node /tmp/mind-selftest.cjs
// It prints each check with its numbers, and stops at the first one that is wrong. (About two minutes: the street's
// checks plan 24 whole lots.)
//
// THE SIMULATED YARD: simple stand-ins for the game's parts, each as close as is cheap to the real thing:
//   people   walk the way they are steered at GDM's paces (1.1 m/s a walk), their body turning toward where they go
//            a moment behind (as GDM's BodyTurn); stamina runs down pushing (by the mower's effort) and comes back
//            standing or sitting; food, water and energy go down slowly over the game hours
//   mowers   B's: a reel mower (0.45 m) pushed 1.1 m ahead; a riding mower driven by its stick
//   lawns    E's: a 10 cm grid, cut where a blade passes (its width), the share cut read back
// ============================================================================
import type { LawnOutline, MowerKindSpec, Ring } from '../game/contracts';
import { planMowing, lawnArea, onLawn, insideRing } from './mowPlan';
import { Mind } from './mind';
import { KIMBERLY_PROFILE, MARK_PROFILE } from './profile';
import type { MindBody, MindWorld } from './world';
import type { NeedsSnapshot } from './types';
import { createCompanion, type CompanionLawn, type CompanionMower, type CompanionPerson, type Who } from './companion';
import { mowerKind } from '../game/mowers/specs';
import { HITCH, newRigState, rigStep, rigShape, OPEN } from './rig';
import { RigSearch } from './hybridAStar';
import { rsWays, driveWay } from './reedsShepp';
import { levelOf, levelUpText, mownForSkill, skillFromMown } from './skill';
import { styleFor } from './mowJob';
import { ShapeWalls } from './walls';
import { runYardTests } from './selftestYards';

let checks = 0;
function check(ok: boolean, what: string): void {
  checks++;
  if (!ok) throw new Error(`✗ ${what}`);
  console.log(`✓ ${what}`);
}

// ================================================================================================ the lawns

const RECT: LawnOutline = { outer: [[0, 0], [20, 0], [20, 12], [0, 12]], holes: [] };
const L_SHAPE: LawnOutline = { outer: [[0, 0], [16, 0], [16, 6], [6, 6], [6, 14], [0, 14]], holes: [] };
const circle = (cx: number, cz: number, r: number, n = 20): Ring => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * 2 * Math.PI), cz + r * Math.sin((i / n) * 2 * Math.PI)] as const);
const WITH_BED: LawnOutline = { outer: [[0, 0], [18, 0], [18, 14], [0, 14]], holes: [circle(9, 7, 1.5), circle(4, 10, 0.6, 12)] };

/** Coverage of a path swept with `w` on an outline (10 cm grid). */
function coverage(o: LawnOutline, path: readonly { x: number; z: number }[], w: number): number {
  const g = new Grid(o);
  for (let i = 1; i < path.length; i++) g.cut(path[i - 1].x, path[i - 1].z, path[i].x, path[i].z, w);
  return g.share;
}

/** E's lawn, simply: a 10 cm grid of cells on the lawn, cut where a blade passes. */
class Grid {
  readonly cell = 0.1;
  readonly x0: number; readonly z0: number; readonly nx: number; readonly nz: number;
  readonly on: Uint8Array; readonly cutCells: Uint8Array;
  total = 0; cutCount = 0;
  constructor(readonly o: LawnOutline) {
    const xs = o.outer.map((p) => p[0]), zs = o.outer.map((p) => p[1]);
    this.x0 = Math.min(...xs); this.z0 = Math.min(...zs);
    this.nx = Math.ceil((Math.max(...xs) - this.x0) / this.cell); this.nz = Math.ceil((Math.max(...zs) - this.z0) / this.cell);
    this.on = new Uint8Array(this.nx * this.nz); this.cutCells = new Uint8Array(this.nx * this.nz);
    for (let i = 0; i < this.nx; i++) for (let j = 0; j < this.nz; j++) {
      if (onLawn(this.x0 + (i + 0.5) * this.cell, this.z0 + (j + 0.5) * this.cell, o)) { this.on[i * this.nz + j] = 1; this.total++; }
    }
  }
  get share(): number { return this.total ? this.cutCount / this.total : 0; }
  cut(ax: number, az: number, bx: number, bz: number, w: number): number {
    const r = w / 2, c = this.cell;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - this.x0) / c)), i1 = Math.min(this.nx - 1, Math.floor((Math.max(ax, bx) + r - this.x0) / c));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - r - this.z0) / c)), j1 = Math.min(this.nz - 1, Math.floor((Math.max(az, bz) + r - this.z0) / c));
    let got = 0;
    const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = i * this.nz + j;
      if (!this.on[k] || this.cutCells[k]) continue;
      const px = this.x0 + (i + 0.5) * c, pz = this.z0 + (j + 0.5) * c;
      let t = l > 0 ? ((px - ax) * dx + (pz - az) * dz) / l : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (Math.hypot(ax + dx * t - px, az + dz * t - pz) <= r) { this.cutCells[k] = 1; this.cutCount++; got++; }
    }
    return got * c * c;
  }
}

// ================================================================================================ 1. the planner
console.log('\n— the mowing planner —');
for (const [name, o] of [['rectangle 20 x 12 m', RECT], ['L shape', L_SHAPE], ['lawn with a bed and a tree ring', WITH_BED]] as const) {
  for (const week of [0, 1]) {
    const t0 = performance.now();
    const p = planMowing({ lotId: name, outline: o }, { cutWidth: 0.45, week, start: { x: -1, z: -1 } });
    const ms = performance.now() - t0;
    const cov = coverage(o, p.path, 0.45);
    const ideal = lawnArea(o) / 0.45;
    const inHoles = p.path.filter((q) => o.holes.some((h) => insideRing(q.x, q.z, h))).length;
    const outside = p.path.filter((q) => !insideRing(q.x, q.z, o.outer)).length;
    let gaps = 0;
    for (let i = 1; i < p.path.length; i++) if (Math.hypot(p.path[i].x - p.path[i - 1].x, p.path[i].z - p.path[i - 1].z) > 0.51) gaps++;
    const tag = `${name}, ${week ? 'diagonal week' : 'straight week'}`;
    console.log(`   ${tag}: ${p.laps} laps, ${p.passes} stripes, ${p.metres.toFixed(0)} m of path (${(p.metres / ideal).toFixed(2)} x the least), coverage ${(cov * 100).toFixed(2)} %, planned in ${ms.toFixed(1)} ms`);
    check(cov >= 0.97, `${tag}: coverage ≥ 97 % (${(cov * 100).toFixed(2)} %)`);
    check(p.metres / ideal < 1.4, `${tag}: path length sensible (${(p.metres / ideal).toFixed(2)} x area ÷ cut width)`);
    check(inHoles === 0 && outside === 0, `${tag}: never through a bed nor off the lawn`);
    check(gaps === 0, `${tag}: a point every half metre or less`);
    check(p.stripesFrom > 0 && p.stripesFrom < p.path.length, `${tag}: the laps first, then the stripes`);
  }
}
{
  const a = planMowing({ lotId: 'r', outline: RECT }, { cutWidth: 0.45, week: 0 });
  const b = planMowing({ lotId: 'r', outline: RECT }, { cutWidth: 0.45, week: 1 });
  const deg = (r: number): number => Math.round((r * 180) / Math.PI);
  check(Math.abs(Math.sin(a.stripeYaw)) > 0.999, `stripes along the long side (yaw ${deg(a.stripeYaw)}°: along x, the 20 m side)`);
  const diff = Math.abs(((b.stripeYaw - a.stripeYaw + Math.PI) % Math.PI + Math.PI) % Math.PI);
  check(Math.abs(diff - Math.PI / 4) < 1e-6 || Math.abs(diff - (3 * Math.PI) / 4) < 1e-6, `odd weeks on the diagonal (${deg(b.stripeYaw)}°)`);
  const wide = planMowing({ lotId: 'r', outline: RECT }, { cutWidth: 1.07, week: 0 });
  check(wide.passes < a.passes / 2 && coverage(RECT, wide.path, 1.07) >= 0.97, `a 42" tractor deck: fewer passes (${wide.passes} vs ${a.passes}), still ≥ 97 %`);
}

// ================================================================================================ 2. the mind
console.log('\n— the mind: mow or rest —');
{
  let needs: NeedsSnapshot = { food: 0.7, water: 0.7, energy: 0.9, fatigue: 0.1, stamina: 0.9, mood: 0.7, asleep: false };
  let week = 0;
  const reel = mowerKind('reel');
  let kind: MowerKindSpec = reel;
  const world: MindWorld = {
    lawns: () => [{ lotId: 'lot-1', at: { x: 10, z: 6 }, cutShare: 0.2, started: true, otherOnIt: false }],
    mower: () => ({ kind, held: false, at: { x: 0, z: 0 } }),
    home: () => ({ x: -20, z: 0 }), restSpots: () => [{ x: -5, z: 0 }], other: () => null, week: () => week,
  };
  const body: MindBody = {
    id: 'mark', position: () => ({ x: 0, z: 0 }), motion: () => 'stand', goTo: () => 'moving', stopMoving() {},
    pose: () => 'ready', consume() {}, takeMower: () => 'walking', mow: () => 'mowing', letGo() {}, lookAt() {},
  };
  const run = (profile = MARK_PROFILE): Mind => { const m = new Mind(profile, { ...body, id: profile.id }, world); m.tick(1.2, { day: 0, hour: 9, seconds: 9 * 3600 }, needs); m.tick(1.2, { day: 0, hour: 9, seconds: 9 * 3600 + 60 }, needs); return m; };
  let m = run();
  check(m.activity === 'mow', `stamina 90 %: Mark mows (${m.thought})`);
  needs = { ...needs, stamina: 0.1 };
  m = run();
  check(m.activity === 'rest', `stamina 10 %: Mark rests (${m.thought})`);
  // mowing, then tiring: the rest comes first (a switch in the decision log)
  needs = { ...needs, stamina: 0.9 };
  m = run();
  needs = { ...needs, stamina: 0.15 };
  m.tick(1.2, { day: 0, hour: 9.1, seconds: 9.1 * 3600 }, needs);
  check(m.activity === 'rest' && m.memory.log.some((e) => e.kind === 'switch'), `tiring while mowing: he stops to rest (log: "${m.memory.log.filter((e) => e.kind === 'interrupt').pop()?.text}")`);
  // a little tired but not spent: he keeps mowing (commitment)
  needs = { ...needs, stamina: 0.9 };
  m = run();
  needs = { ...needs, stamina: 0.5 };
  m.tick(1.2, { day: 0, hour: 9.1, seconds: 9.1 * 3600 }, needs);
  check(m.activity === 'mow', 'stamina 50 %: he carries on mowing (no flicking between them)');
  // hungry: the meal beats the mowing
  needs = { ...needs, stamina: 0.9, food: 0.12 };
  m = run();
  check(m.activity === 'eat', `food 12 %: home for a meal first (${m.thought})`);
  // Kimberly's weeks
  needs = { ...needs, food: 0.7 };
  week = 10; m = run(KIMBERLY_PROFILE);
  check(m.activity === 'mow', `Kimberly at 10 weeks mows with the reel (${m.thought})`);
  week = 29; m = run(KIMBERLY_PROFILE);
  check(m.activity !== 'mow', `Kimberly at 29 weeks: not the hand reel (kimberlyCanUse) (${m.thought})`);
  kind = mowerKind('gasPush'); week = 31;
  const k31 = run(KIMBERLY_PROFILE);
  kind = mowerKind('cloudNine');
  const k31ride = run(KIMBERLY_PROFILE);
  const s31 = k31.debug().scores.find((s) => s.activity === 'mow')?.score ?? 0, s31ride = k31ride.debug().scores.find((s) => s.activity === 'mow')?.score ?? 0;
  check(k31.activity === 'mow' && s31 < s31ride * 0.6, `31 weeks: she'd rather ride (gas push ${s31}, Cloud Nine ${s31ride}), but pushes if it's the only one`);
  week = 36; m = run(KIMBERLY_PROFILE);
  check(m.activity !== 'mow', `36 weeks: no field work (${m.thought})`);
  const lv0 = KIMBERLY_PROFILE.needs.restBelow, lv34 = (week = 34, run(KIMBERLY_PROFILE).levels().restBelow);
  check(lv34 > lv0 + 0.15, `tired sooner: she stops to rest at ${Math.round(lv34 * 100)} % stamina at 34 weeks (${Math.round(lv0 * 100)} % before)`);
}

// ================================================================================================ 3. the companion
interface SimPerson { x: number; z: number; yaw: number; speed: number; heading: number | null; pace: number; stamina: number; food: number; water: number; energy: number; load: { topPace: number; effort: number } | null; eatLeft: number; eatFood: number; eatWater: number; seat: SimMower | null; turning: number }
const PACE_SPEED = (p: number): number => (p <= 1 ? 1.1 * p : 1.1 + (p - 1) * 1.54);

class SimMower implements CompanionMower {
  x = 0; z = 0; yaw = 0; pushedBy = ''; speed = 0;
  drive?: (dt: number, steer: number, throttle: number) => void;
  constructor(readonly kind: MowerKindSpec, x: number, z: number, yaw: number) {
    this.x = x; this.z = z; this.yaw = yaw;
    if (kind.style !== 'push' && kind.style !== 'selfPropelled') {
      // (a ridden mower: turns by the stick, goes at its top speed by the throttle)
      this.drive = (dt, steer, throttle) => {
        this.yaw += steer * 1.8 * dt;
        this.speed = throttle * kind.topSpeed;
        this.x += Math.sin(this.yaw) * this.speed * dt; this.z += Math.cos(this.yaw) * this.speed * dt;
      };
    }
  }
  place(x: number, z: number, yaw: number): void { this.x = x; this.z = z; this.yaw = yaw; }
  handleSpot(out: { x: number; z: number }): { x: number; z: number } { out.x = this.x - Math.sin(this.yaw) * 1.1; out.z = this.z - Math.cos(this.yaw) * 1.1; return out; }
}

function makeYard(opts: { turnRate: number; lawns: { id: string; outline: LawnOutline }[]; mowers: Partial<Record<Who, SimMower>>; start: Record<Who, { x: number; z: number }>; week?: number; hours?: number; levelUp?: (who: Who, level: number, text: string) => void }) {
  const people: Record<Who, SimPerson> = {} as Record<Who, SimPerson>;
  for (const who of ['kimberly', 'mark'] as Who[]) people[who] = { ...opts.start[who], yaw: 0, speed: 0, heading: null, pace: 1, stamina: 1, food: 0.7, water: 0.75, energy: 0.95, load: null, eatLeft: 0, eatFood: 0, eatWater: 0, seat: null, turning: 0 };
  const grids = new Map(opts.lawns.map((l) => [l.id, new Grid(l.outline)]));
  let hours = opts.hours ?? 8;
  let rests = 0, offLawn = 0, inBed = 0, mowFrames = 0;
  // (A's jobs, simply: a lawn is done once 95 % is cut and nothing more has been cut for 3 seconds (economy/tuning.ts
  //  doneAt, finishGraceSeconds), and stays done)
  let simT = 0;
  const lawns: CompanionLawn[] = opts.lawns.map((l) => {
    const g = grids.get(l.id)!;
    let lastCut = 0, done = false;
    return {
      id: l.id, lotId: l.id, outline: l.outline,
      get cutShare() { return g.share; },
      get wanted() { if (!done && g.share >= 0.95 && simT - lastCut >= 3) done = true; return !done; },
      contains: (x, z, m = 0) => insideRing(x, z, l.outline.outer) || (m > 0 && [[m, 0], [-m, 0], [0, m], [0, -m]].some(([a, b]) => insideRing(x + a, z + b, l.outline.outer))),
      cut: (x0, z0, x1, z1, w) => { const got = g.cut(x0, z0, x1, z1, w); if (got > 0) lastCut = simT; return got; },
    };
  });
  const person: CompanionPerson = {
    where: (who) => people[who],
    steer: (who, heading, pace) => { people[who].heading = heading; people[who].pace = pace; },
    put: (who, x, z, yaw) => { const p = people[who]; p.x = x; p.z = z; p.yaw = yaw; p.turning = 0.1; },
    setLoad: (who, load) => { people[who].load = load; },
    needs: (who) => { const p = people[who]; return { food: p.food, water: p.water, energy: p.energy, fatigue: 1 - p.energy, stamina: p.stamina, mood: 0.7, asleep: false }; },
    eat: (who, f, w, s) => { const p = people[who]; p.eatFood += f; p.eatWater += w; p.eatLeft = Math.max(p.eatLeft, s); },
    sit: (who, on) => { if (on) rests++; void who; },
    seat: (who, m) => { people[who].seat = m as SimMower | null; },
    get kimberlyWeek() { return opts.week ?? 0; },
  };
  const companion = createCompanion({
    person, lawns: () => lawns, mowerFor: (who) => opts.mowers[who] ?? null, ground: () => 0,
    clock: () => ({ hours }), home: { x: -15, z: -6 }, restSpots: [{ x: -3, z: -3 }], levelUp: opts.levelUp,
  });
  /** One frame of the simulated game (Player.update's stand-in, then the companion). */
  function step(dt: number, played: Who): void {
    hours += dt / 60; // (Fast: a 24-minute day, 60 game seconds a real second)
    simT += dt;
    for (const who of ['kimberly', 'mark'] as Who[]) {
      const p = people[who];
      if (who !== played) {
        if (p.seat) { p.x = p.seat.x; p.z = p.seat.z; p.yaw = p.seat.yaw; p.speed = p.seat.speed; }
        else if (p.heading !== null) {
          const top = Math.min(p.pace, p.load?.topPace ?? 9);
          p.speed = Math.min(PACE_SPEED(top), p.speed + 1.5 * dt);
          // (their body turns toward where they go, a moment behind: GDM's BodyTurn)
          let d = p.heading - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
          p.yaw += d * (1 - Math.exp(-opts.turnRate * dt));
          p.x += Math.sin(p.heading) * p.speed * dt; p.z += Math.cos(p.heading) * p.speed * dt;
        } else p.speed = 0;
      }
      // vitals, simply: pushing drains stamina by the mower's effort; standing, it comes back
      // (turning the mower round on the spot is work too)
      p.turning -= dt;
      const work = p.speed > 0.2 || p.turning > 0 ? (p.load ? p.load.effort : p.seat ? 0.3 : 0.5) : 0;
      p.stamina = Math.max(0, Math.min(1, p.stamina + (work > 0 ? -0.0028 * work : 0.012) * dt));
      p.energy = Math.max(0, p.energy - dt * 0.00003 * (1 + work));
      p.food = Math.max(0, p.food - dt * 0.00008); p.water = Math.max(0, p.water - dt * 0.00012 * (1 + work));
      if (p.eatLeft > 0) { const s = Math.min(1, dt / p.eatLeft); p.food = Math.min(1, p.food + (p.eatFood * s) / 1500); p.water = Math.min(1, p.water + (p.eatWater * s) / 1500); p.eatFood -= p.eatFood * s; p.eatWater -= p.eatWater * s; p.eatLeft -= dt; }
    }
    companion.update(dt, played);
    for (const who of ['kimberly', 'mark'] as Who[]) {
      const m = opts.mowers[who];
      if (m && m.pushedBy === who && who !== played && companion.minds[who].activity === 'mow' && companion.minds[who].doing.startsWith('mowing')) {
        const l = opts.lawns.find((q) => insideRing(m.x, m.z, q.outline.outer));
        mowFrames++;
        if (!l) offLawn++;
        else if (l.outline.holes.some((h) => insideRing(m.x, m.z, h))) inBed++;
      }
    }
  }
  /** A's job for this lawn is done (95 % cut, then a pause), and its mower let go. */
  const finishedLawn = (id: string): boolean => !lawns.find((l) => l.id === id)!.wanted && Object.values(opts.mowers).every((m) => !m || !m.pushedBy);
  return { people, grids, companion, step, finishedLawn, stats: () => ({ rests, offLawn: mowFrames ? offLawn / mowFrames : 0, inBed: mowFrames ? inBed / mowFrames : 0 }) };
}

/** Lawns this mind has finished, any day (a long job runs over several game days: 60 game seconds a real second). */
const lawnsDone = (m: Mind): number => { let n = 0; for (let d = 0; d < 40; d++) n += m.memory.day(d).lawns; return n; };
/** The longest a test lawn may take (real seconds): a beginner's messy mowing, with rests, is slow (skill.ts). */
const CAP = 3 * 3600;

console.log('\n— the companion: Mark finishes a lawn by himself —');
for (const turnRate of [4, 8]) {
  const reel = new SimMower(mowerKind('reel'), 2, -2, 0);
  const y = makeYard({ turnRate, lawns: [{ id: 'bed-lawn', outline: WITH_BED }], mowers: { mark: reel }, start: { kimberly: { x: -14, z: -6 }, mark: { x: -2, z: -4 } } });
  const dt = 1 / 30;
  let t = 0;
  const grid = y.grids.get('bed-lawn')!;
  while (t < CAP && lawnsDone(y.companion.minds.mark) === 0 && !y.finishedLawn('bed-lawn')) { y.step(dt, 'kimberly'); t += dt; }
  const s = y.stats();
  console.log(`   body turning ${turnRate}/s: done in ${(t / 60).toFixed(1)} real minutes, coverage ${(grid.share * 100).toFixed(2)} %, ${s.rests} rests, mower off the lawn ${(s.offLawn * 100).toFixed(1)} % / over a bed ${(s.inBed * 100).toFixed(1)} % of the time mowing`);
  // (done as A's jobs count it: 95 % cut and the mowing paused 3 s; the rig's own plan goes on to 99.5 %, the yard
  //  checks show it does: selftestYards.ts)
  check((lawnsDone(y.companion.minds.mark) > 0 || y.finishedLawn('bed-lawn')) && grid.share >= 0.95, `turning ${turnRate}/s: Mark finished the lawn with the bed by himself, ${(grid.share * 100).toFixed(2)} % cut (done at ≥ 95 %, as A's jobs count it)`);
  check(s.rests >= 1, `turning ${turnRate}/s: he stopped to rest when tired (${s.rests}x) and went back to it`);
  check(s.inBed < 0.03, `turning ${turnRate}/s: kept off the beds (${(s.inBed * 100).toFixed(1)} %)`);
  check(reel.pushedBy === '', `turning ${turnRate}/s: let go of the mower when done`);
  if (turnRate === 4) {
    const log = y.companion.minds.mark.memory.log.filter((e) => e.kind !== 'note').slice(0, 8).map((e) => `${e.when} ${e.kind} ${e.text}`);
    console.log('   his decision log begins:\n     ' + log.join('\n     '));
  }
}

console.log('\n— the handover: switch to Mark mid-lawn, push a bit, switch back —');
{
  const reel = new SimMower(mowerKind('reel'), 2, -2, 0);
  const y = makeYard({ turnRate: 6, lawns: [{ id: 'rect', outline: RECT }], mowers: { mark: reel }, start: { kimberly: { x: -14, z: -6 }, mark: { x: -2, z: -4 } } });
  const dt = 1 / 30;
  // (until he is a good way into it, and mowing, not resting)
  for (let t = 0; t < 900; t += dt) {
    y.step(dt, 'kimberly');
    if ((y.companion.progress('mark', 'rect') ?? 0) > 0.2 && y.companion.minds.mark.doing.startsWith('mowing')) break;
  }
  const before = y.companion.progress('mark', 'rect') ?? 0;
  check(before > 0.1 && y.companion.minds.mark.activity === 'mow', `Mark mowing by himself (${Math.round(before * 100)} % of his plan)`);
  // 🔄 to Mark: he keeps hold (the handover); the player pushes him 6 m along the way he faces
  y.step(dt, 'mark');
  check(reel.pushedBy === 'mark' && y.companion.minds.mark.mode === 'manual', 'switched to Mark: he still has hold of the mower (the player pushes on)');
  const p = y.people.mark;
  for (let t = 0; t < 5; t += dt) {
    p.x += Math.sin(p.yaw) * 1.1 * dt; p.z += Math.cos(p.yaw) * 1.1 * dt;
    reel.place(p.x + Math.sin(p.yaw) * 1.1, p.z + Math.cos(p.yaw) * 1.1, p.yaw);
    y.step(dt, 'mark');
  }
  // 🔄 back to Kimberly: game.ts lets go of the mower he was pushing (as today); Mark's mind carries on
  reel.pushedBy = '';
  let t = 0;
  while (t < CAP && y.grids.get('rect')!.share < 0.95) { y.step(dt, 'kimberly'); t += dt; }
  for (let k = 0; k < 600 && reel.pushedBy; k++) y.step(dt, 'kimberly');
  const after = y.grids.get('rect')!.share;
  check(after >= 0.95, `switched back: Mark took hold again and finished (${(after * 100).toFixed(2)} % cut, ${(t / 60).toFixed(1)} more minutes)`);
}

console.log('\n— the done-when: you mow with Mark, switch to Kimberly, Mark finishes the lawn he started —');
{
  const reel = new SimMower(mowerKind('reel'), 0.5, 0.2, Math.PI / 2);
  const y = makeYard({ turnRate: 6, lawns: [{ id: 'rect', outline: RECT }], mowers: { mark: reel }, start: { kimberly: { x: -14, z: -6 }, mark: { x: -0.6, z: 0.2 } } });
  const dt = 1 / 30;
  const grid = y.grids.get('rect')!;
  // you play Mark: take hold and push him along the bottom edge and back up the next pass (game.ts pushes and cuts)
  reel.pushedBy = 'mark';
  const p = y.people.mark;
  p.yaw = Math.PI / 2;
  const legs: [number, number][] = [[18.5, 0.2], [18.5, 0.6], [0.5, 0.6]];
  for (const [tx, tz] of legs) {
    for (let k = 0; k < 2000; k++) {
      const mx = reel.x, mz = reel.z;
      const d = Math.hypot(tx - mx, tz - mz);
      if (d < 0.1) break;
      p.yaw = Math.atan2(tx - mx, tz - mz);
      p.x += Math.sin(p.yaw) * Math.min(d, 1.1 * dt); p.z += Math.cos(p.yaw) * Math.min(d, 1.1 * dt);
      reel.place(p.x + Math.sin(p.yaw) * 1.1, p.z + Math.cos(p.yaw) * 1.1, p.yaw);
      grid.cut(mx, mz, reel.x, reel.z, 0.45);
      y.step(dt, 'mark');
    }
  }
  const byHand = grid.share;
  // 🔄 to Kimberly: game.ts lets go of the mower Mark was pushing; his mind takes over
  reel.pushedBy = '';
  let t = 0;
  while (t < CAP && lawnsDone(y.companion.minds.mark) === 0 && !y.finishedLawn('rect')) { y.step(dt, 'kimberly'); t += dt; }
  const job = y.companion.job('mark', 'rect');
  check(!!job && grid.share >= 0.95 && (lawnsDone(y.companion.minds.mark) > 0 || y.finishedLawn('rect')), `Mark finished the lawn he started (${(byHand * 100).toFixed(1)} % by hand, then ${(grid.share * 100).toFixed(2)} % by himself in ${(t / 60).toFixed(1)} min, his way ${job?.stats.metres.toFixed(0)} m, ${job?.style.mode})`);
}

console.log('\n— both at once: you mow one lawn, the other mows another —');
{
  const reel = new SimMower(mowerKind('reel'), 2, -2, 0);
  const gas = new SimMower(mowerKind('gasPush'), 1, 1, Math.PI / 2);
  const lawnB: LawnOutline = { outer: RECT.outer.map(([x, z]) => [x + 30, z] as const), holes: [] };
  const y = makeYard({ turnRate: 6, lawns: [{ id: 'A', outline: RECT }, { id: 'B', outline: lawnB }], mowers: { kimberly: gas, mark: reel }, start: { kimberly: { x: 0, z: 1 }, mark: { x: -2, z: -4 } } });
  // (Kimberly, played, has hold of her mower on lawn A)
  gas.pushedBy = 'kimberly';
  const dt = 1 / 30;
  for (let t = 0; t < 120; t += dt) y.step(dt, 'kimberly');
  const ch = y.companion.minds.mark.choice;
  check(ch?.activity === 'mow' && ch.lotId === 'B', `Mark leaves lawn A to Kimberly and mows lawn B (${y.companion.thought('mark')})`);
}

console.log('\n— riding: Kimberly at 31 weeks on the Cloud Nine, Mark played —');
{
  const cloud = new SimMower(mowerKind('cloudNine'), 2, -3, 0);
  const y = makeYard({ turnRate: 6, lawns: [{ id: 'rect', outline: RECT }], mowers: { kimberly: cloud }, start: { kimberly: { x: -2, z: -6 }, mark: { x: -14, z: -6 } }, week: 31 });
  const dt = 1 / 30;
  let t = 0;
  while (t < CAP && lawnsDone(y.companion.minds.kimberly) === 0) { y.step(dt, 'mark'); t += dt; }
  const share = y.grids.get('rect')!.share;
  console.log(`   done in ${(t / 60).toFixed(1)} real minutes, ${(share * 100).toFixed(2)} % cut, off the lawn ${(y.stats().offLawn * 100).toFixed(1)} % of the time`);
  check(share >= 0.97, `Kimberly finished the lawn on the riding mower (${(share * 100).toFixed(2)} %)`);
}

console.log('\n— the phone budget —');
{
  const reel = new SimMower(mowerKind('reel'), 2, -2, 0);
  const y = makeYard({ turnRate: 6, lawns: [{ id: 'bed', outline: WITH_BED }], mowers: { mark: reel }, start: { kimberly: { x: -14, z: -6 }, mark: { x: -2, z: -4 } } });
  const dt = 1 / 60;
  for (let i = 0; i < 600; i++) y.step(dt, 'kimberly'); // (the plan made, mowing under way)
  // (the companion alone, timed: the stand-in yard's own sums are not the game's)
  const N = 6000;
  const t0 = performance.now();
  for (let i = 0; i < N; i++) y.companion.update(dt, 'kimberly');
  const us = ((performance.now() - t0) / N) * 1000;
  check(us < 100, `the companion costs ${us.toFixed(1)} µs a frame on this machine (a phone is perhaps 3-5x slower: still far under 1 % of a 55 FPS frame)`);
}

// ================================================================================================ 4. the rig (v0.10.8)
console.log('\n— the rig: Reeds-Shepp ways land exactly —');
{
  let worst = 0, found = 0;
  let seed = 5;
  const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 500; i++) {
    const x1 = (rnd() - 0.5) * 10, z1 = (rnd() - 0.5) * 10, a1 = (rnd() - 0.5) * 6.28, a0 = (rnd() - 0.5) * 6.28;
    for (const w of rsWays(0, 0, a0, x1, z1, a1, 1.2)) {
      found++;
      let ex = 0, ez = 0, ea = 0;
      driveWay(0, 0, a0, w.pieces, 1.2, 0.1, (x, z, a) => { ex = x; ez = z; ea = a; return true; });
      worst = Math.max(worst, Math.hypot(ex - x1, ez - z1) + Math.abs(Math.atan2(Math.sin(ea - a1), Math.cos(ea - a1))));
    }
  }
  check(worst < 1e-6 && found > 1000, `${found} Reeds-Shepp ways, each ending on its goal (worst miss ${worst.toExponential(1)})`);
}

console.log('\n— the rig: hybrid A* turns at a stripe\'s end, by a fence, and goes round a house —');
{
  const sh = rigShape(0.45);
  // (a stripe going +x ends with the mower at x 10; the next starts 0.41 m over, going back; a fence 1.3 m past the end)
  const fence = new ShapeWalls({ segments: [{ ax: 11.3, az: -20, bx: 11.3, bz: 20, half: 0.1 }] });
  const s1 = new RigSearch(fence, sh, { x: 10 - 1.1, z: 0, a: 0, d: 1, h: 0 }, { x: 10 + 1.1, z: 0.41, a: Math.PI, d: 1, h: 0 });
  s1.run(200);
  const back = s1.path.filter((p) => p.d < 0).length * 0.1;
  const minD = Math.min(...s1.path.map((p) => fence.distance(p.x + Math.cos(p.a) * 1.1, p.z + Math.sin(p.a) * 1.1)));
  check(s1.state === 'found' && minD > sh.deckR - 1e-6, `a U-turn by a fence: found in ${s1.ms.toFixed(1)} ms, ${(s1.path.length * 0.1).toFixed(1)} m (${back.toFixed(1)} m pulled back), the deck ${minD.toFixed(2)} m from the fence's middle`);
  const house = new ShapeWalls({ polygons: [[[3, -5], [9, -5], [9, 5], [3, 5]]] });
  const s2 = new RigSearch(house, sh, { x: 0, z: 0, a: 0, d: 1, h: 0 }, { x: 13, z: 1, a: Math.PI, d: 1, h: 0 });
  s2.run(200);
  const inside = s2.path.some((p) => house.distance(p.x, p.z) < 0.3 || house.distance(p.x + Math.cos(p.a) * 1.1, p.z + Math.sin(p.a) * 1.1) < 0.25);
  check(s2.state === 'found' && !inside, `round a house to the far side, turned round: found in ${s2.ms.toFixed(1)} ms (${s2.expansions} spots tried), ${(s2.path.length * 0.1).toFixed(1)} m, never in it`);
  // (smooth: no wobble from side to side: the heading changes no faster than the turning radius allows)
  let worstTurn = 0;
  for (const path of [s1.path, s2.path]) for (let i = 1; i < path.length; i++) {
    const ds = Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    if (ds > 0.02) worstTurn = Math.max(worstTurn, Math.abs(Math.atan2(Math.sin(path[i].a - path[i - 1].a), Math.cos(path[i].a - path[i - 1].a))) / ds);
  }
  check(worstTurn <= 1 / sh.turnRadius + 0.05, `every turn no tighter than the rig's ${sh.turnRadius} m (tightest ${(1 / Math.max(1e-9, worstTurn)).toFixed(2)} m)`);
}

console.log('\n— the played person\'s mower trails their turn (rigStep: the truck and trailer) —');
{
  const st = newRigState();
  let x = 0, z = 0, yaw = 0, maxOff = 0, firstStep = 0;
  const dt = 1 / 60;
  // walk 3 m straight, then the body snaps a quarter turn right and walks on 3 m
  for (let i = 0; i < 360; i++) {
    if (i === 180) yaw = Math.PI / 2;
    x += Math.sin(yaw) * 1.1 * dt; z += Math.cos(yaw) * 1.1 * dt;
    const r = rigStep(st, x, z, yaw, dt, 1.2);
    const off = Math.abs(Math.atan2(Math.sin(r.yaw - yaw), Math.cos(r.yaw - yaw)));
    maxOff = Math.max(maxOff, off);
    if (i === 180) firstStep = off;
  }
  const end = Math.abs(Math.atan2(Math.sin(st.myaw - yaw), Math.cos(st.myaw - yaw)));
  check(firstStep > 0.6 && maxOff <= HITCH + 1e-9, `turned a quarter round at once, the mower swings round after (${(firstStep * 180 / Math.PI).toFixed(0)}° behind at first, never past ${(HITCH * 180 / Math.PI).toFixed(0)}°)`);
  check(end < 0.05, `walking on, it comes straight in front again (${(end * 180 / Math.PI).toFixed(1)}° off after 3 m)`);
  const st2 = newRigState();
  const r0 = rigStep(st2, 0, 0, 0.3, dt);
  check(Math.abs(r0.x - Math.sin(0.3) * 1.1) < 1e-9 && Math.abs(r0.z - Math.cos(0.3) * 1.1) < 1e-9, 'taking hold, the mower is where it always was: 1.1 m ahead the way they face');
  void OPEN;
}

console.log('\n— the mowing skill: messy at first, neater with every lawn —');
{
  check(levelOf(skillFromMown(0)) === 1 && styleFor(skillFromMown(0)).mode === 'messy', 'a new game: level 1, messy (no straight lines)');
  const lv = (m2: number) => `${levelOf(skillFromMown(m2))} (${styleFor(skillFromMown(m2)).mode})`;
  console.log(`   mown: 500 m² → level ${lv(500)}, 2,000 → ${lv(2000)}, 4,000 → ${lv(4000)}, 8,000 → ${lv(8000)}, 15,000 → ${lv(15000)}`);
  check(styleFor(0.5).mode === 'nearest' && styleFor(0.9).mode === 'neat' && styleFor(0.9).overlap < styleFor(0.66).overlap, 'mid: nearest grass; high: neat stripes, overlaps getting tidier');
  check(levelUpText('Kimberly', 3) === "Kimberly's mowing is getting neater: level 3 🌱", `the notice: "${levelUpText('Kimberly', 3)}"`);
  // (the companion: Mark just short of level 4, mowing: the level-up is told once; saved and loaded; an old save without it)
  const reel = new SimMower(mowerKind('reel'), 2, -2, 0);
  const ups: string[] = [];
  const y = makeYard({ turnRate: 6, lawns: [{ id: 'rect', outline: RECT }], mowers: { mark: reel }, start: { kimberly: { x: -14, z: -6 }, mark: { x: -2, z: -4 } }, levelUp: (_w, _l, text) => ups.push(text) });
  y.companion.load({ mownM2: { mark: mownForSkill(0.2995) } });
  check(y.companion.skillOf('mark').level === 3, `loaded: Mark at level ${y.companion.skillOf('mark').level}`);
  for (let t = 0; t < 600 && !ups.length; t += 1 / 30) y.step(1 / 30, 'kimberly');
  check(ups.length === 1 && y.companion.skillOf('mark').level === 4, `mowing on, he went up a level: "${ups[0]}"`);
  const saved = y.companion.save() as { mownM2: { mark: number } };
  check(saved.mownM2.mark > mownForSkill(0.2995), `saved: ${saved.mownM2.mark.toFixed(0)} m² mown`);
  y.companion.load({ minds: {}, finished: [] });
  check(y.companion.skillOf('mark').level === 1, 'an old save (no skill in it) loads: they start at level 1');
  y.companion.setSkillOverride('both', 9);
  check(y.companion.skillOf('kimberly').level === 9 && y.companion.skillOf('mark').override !== null, 'Settings override: both at level 9 (for testing)');
}

console.log('\n— the rig on the real street: each pattern and skill, several lots (pictures in test-out/) —');
runYardTests(check);

console.log(`\nAll ${checks} checks passed.`);
