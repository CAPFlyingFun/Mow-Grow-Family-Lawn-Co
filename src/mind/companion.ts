// ============================================================================
// mind/companion.ts: THE ONE YOU ARE NOT PLAYING GETS ON WITH THEIR DAY (Joshua: "rest, eat, help, mow").
//
// Each frame (`update`, after the player has moved) for Kimberly and Mark:
//   - the one played is the player's: their mind only watches ('manual': their feelings go on);
//   - the other one's mind ('autonomous': mind.ts) chooses what to do, and this turns it into the same movement the
//     player's stick gives (their kit's own pace, turning, vitals: Player `steer`): walking to their mower, taking hold,
//     pushing it along the mowing plan at their pace, letting go when the lawn is done or they are tired, walking to the
//     shade or home, eating and drinking there.
//
// BOTH CAN MOW AT ONCE (Joshua, 2026-11-28: "you can either play him or her so she can do the larger mower and you can
// play him the smaller mower or the other way around"): each has their own mower (`mowerFor(who)`: B's mower out for
// that person, any object with the few things `CompanionMower` lists), and each their own plan; the mind keeps them
// off the lawn the other is on, or sends one over to help.
//
// THE RIG (v0.10.8, Joshua's iPhone, 2026-11-28: Kimberly "got stuck in fence lines" and "walked into the house"; his
// answer: "think of it like a truck 🛻 and trailer", "a hybrid mowing path… it uses A*, but also the preset patterns"):
// a push mower is now pushed as ONE RIG with the person (rig.ts), along a way worked out a little each frame
// (mowJob.ts: the pattern's runs, joined by hybrid A* round the house, beds, trees and fences: hybridAStar.ts), never
// spun on the spot, never swung through a fence. Walking without a mower (to it, home, to the shade) goes round the
// walls too (`planWalk`). HOW they mow depends on THEIR MOWING SKILL (skill.ts: Joshua, "messy at first and it
// automatically gets better the more you do it and level up"), grown by every square metre they mow, saved.
//
// 🔄 THE HANDOVER: switched to the one mowing, they keep hold of the mower (the player pushes it on from there); what
// any mower cuts is marked on the lawn's own grid (coverage.ts), so switching back, their mind works out a fresh way on
// from where the mower is now, over what is still uncut (Joshua: "Mark finishes the lawn he started").
//
// THE PHONE BUDGET: a mind thinks once a second (staggered); each frame is a few sums per person, plus at most
// `planMs` (1.5 ms) of planning ahead for whoever is mowing.
// ============================================================================
import type { LawnOutline, MowerKindSpec, XZ } from '../game/contracts';
import type { NeedsSnapshot } from './types';
import type { LawnView, MindBody, MindWorld, MoveStatus, MowerView } from './world';
import { Mind } from './mind';
import { KIMBERLY_PROFILE, MARK_PROFILE } from './profile';
import { planMowing, type LawnPlan } from './mowPlan';
import { finished, markSwept, rideStick, startFollowing, type FollowState } from './follow';
import { CoverGrid } from './coverage';
import { MowJob, RigFollower, type MowMode, type RigNow } from './mowJob';
import { planWalk } from './hybridAStar';
import { HITCH, OPEN, REACH, clamp, headingOf, rigShape, wrap, type WallQuery } from './rig';
import { levelOf, levelUpText, skillFromMown, skillOfLevel } from './skill';

export type Who = 'kimberly' | 'mark';
const BOTH: readonly Who[] = ['kimberly', 'mark'];
const otherOf = (w: Who): Who => (w === 'kimberly' ? 'mark' : 'kimberly');
const NAME: Record<Who, string> = { kimberly: 'Kimberly', mark: 'Mark' };

/** Within this of the handle (metres) they take hold. */
const TAKE_HOLD_WITHIN = 0.4;
/** Paces (GDM's 1 walk .. 4 sprint): pushing the mower, walking about. GAME TUNING. */
const PUSH_PACE = 1, WALK_PACE = 1.4;
/** Pulling the mower back, they go at this share of their pushing pace. */
const BACK_PACE = 0.7;
/** Remember at most this many swept bits of each lawn (for marking off what was mowed before a riding plan was made). */
const TRAIL_KEPT = 6000;
/** Planning ahead each frame, for whoever is mowing (ms): the phone budget. */
const PLAN_MS = 1.5;
/** Plan on while less than this much of the way (spots, every ~0.1 m: 20 m) is worked out ahead of them. */
const PLAN_AHEAD = 200;
/** The mower more than this far from where their way says it should be (the player pushed it on): a fresh way. */
const OFF_WAY = 0.35;

/** THE PEOPLE, as the companion moves them: the integrator fills it in from `Player` (see the wiring in the report). */
export interface CompanionPerson {
  /** where they stand, which way their body faces, how fast they go */
  where(who: Who): { x: number; z: number; yaw: number; speed: number } | null;
  /**
   * Walk them the way `heading` (yaw) at `pace` (1 walk .. 4 sprint: their pace builds to it as the stick's would), or
   * stand (null). Called every frame for the one not played, and once with null when the player takes them over.
   * `face` (optional): keep their body facing this yaw while they walk (pulling the mower back, they face it and step
   * backward: GDM's BodyTurn `hold`); left out or null, they face the way they walk.
   */
  steer(who: Who, heading: number | null, pace: number, face?: number | null): void;
  /**
   * PUT THEM HERE, facing `yaw`, at once (their kit's motion and body turning set: Player `put`): taking hold of a
   * mower squarely, and each frame as they push it along the rig's way (mowJob.ts: the way is the walls-checked one).
   */
  put(who: Who, x: number, z: number, yaw: number): void;
  /** what they push (a mower's top pace and effort), as game.ts gives it */
  setLoad(who: Who, load: { topPace: number; effort: number } | null): void;
  /** their needs from their vitals (bridge.ts `needsFromReading`), or null */
  needs(who: Who): NeedsSnapshot | null;
  /** eat and drink this much (mL) over `seconds` */
  eat(who: Who, foodMl: number, waterMl: number, seconds: number): void;
  /** sit down (resting) or stand up (their body's sit, when it has one; left out: they rest standing) */
  sit?(who: Who, on: boolean): void;
  /** onto a riding mower's seat (or off it: null) */
  seat?(who: Who, mower: CompanionMower | null): void;
  /** Kimberly's week now (0 not pregnant) */
  readonly kimberlyWeek: number;
}

/** THE MOWER THIS PERSON HAS OUT: B's MowerModel fits it (and a riding one, `drive`, as contracts `Driven`). */
export interface CompanionMower {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly kind: Pick<MowerKindSpec, 'name' | 'style' | 'cutWidth' | 'topPace' | 'effort' | 'pregnantUntilWeek' | 'pregnantFromWeek'>;
  /** who has hold of it ('' nobody) */
  pushedBy: string;
  place(x: number, z: number, yaw: number, groundY: number): void;
  /** where the one pushing stands to take hold (or gets on) */
  handleSpot(out: { x: number; z: number }): { x: number; z: number };
  /** a ridden mower: each frame while driven (contracts `Driven.drive`) */
  drive?(dt: number, steer: number, throttle: number): void;
}

/** ONE LAWN (one of a lot's lawns: front, back...), as the companion needs it. */
export interface CompanionLawn {
  /** unique per lawn ("lot-3#0": a lot can have more than one) */
  readonly id: string;
  readonly lotId: string;
  readonly outline: LawnOutline;
  /** share of it cut (E's LawnPatch `cutShare`) */
  readonly cutShare: number;
  /** it wants mowing now (a booked job not yet done, or the couple's own): A's jobs say */
  readonly wanted: boolean;
  contains(x: number, z: number, margin?: number): boolean;
  cut(x0: number, z0: number, x1: number, z1: number, width: number): number;
}

export interface CompanionOptions {
  person: CompanionPerson;
  /** every lawn (the companion looks at the `wanted` ones) */
  lawns: () => readonly CompanionLawn[];
  /** the mower this person has out (null: none) */
  mowerFor: (who: Who) => CompanionMower | null;
  ground: (x: number, z: number) => number;
  /** the game clock (contracts Clock): game hours since the game began */
  clock: () => { readonly hours: number };
  /** where they eat and drink (the couple's kitchen door) */
  home: XZ;
  /** where they rest: the porch, the shade of the yards' trees (none: home) */
  restSpots?: readonly XZ[];
  /** their hands on the mower's grips, as game.ts does for the one played: each frame while pushed, and let go */
  hands?: { hold(who: Who, mower: CompanionMower): void; release(who: Who): void };
  /** a line for the log or a notice ("Mark: done with the Akanas' lawn ✓") */
  say?: (who: Who, text: string) => void;
  /**
   * WHAT CAN'T BE WALKED OR PUSHED INTO (rig.ts WallQuery): mind/lotWalls.ts `lotWalls(game.hood.lots)`, or the
   * integrator's own `blocked(x, z, r)`. Left out: open ground (the tests' plain lawns).
   */
  walls?: WallQuery;
  /** One of them went up a mowing level: the text to show ("Kimberly's mowing is getting neater: level 3 🌱"). */
  levelUp?: (who: Who, level: number, text: string) => void;
  /** Something to save changed (their mowing skill): the save store's `dirty()`. */
  dirty?: () => void;
  /** Planning ahead each frame (ms), for whoever is mowing (default 1.5). */
  planMs?: number;
}

/** What the integrator gets back. */
export interface Companion {
  /** each frame, after Player.update: `played` is who the player has now */
  update(dt: number, played: Who): void;
  readonly minds: Readonly<Record<Who, Mind>>;
  /** what they are thinking ("Mowing lot-3: finish the lawn") */
  thought(who: Who): string;
  /** how far through a lawn they are (0..1), or null */
  progress(who: Who, lawnId: string): number | null;
  /** the riding plan they follow on a lawn (a ridden mower: the old planner's), or null */
  plan(who: Who, lawnId: string): LawnPlan | null;
  /** the rig's job on a lawn (a push mower): its way (`traj`), its style, its numbers; or null */
  job(who: Who, lawnId: string): MowJob | null;
  /** is the companion pushing / riding this person's mower now (game.ts leaves it to the companion) */
  driving(who: Who): boolean;
  /** THEIR MOWING SKILL (skill.ts): 0..1, the level 1..10, the square metres mown, and a Settings override if set. */
  skillOf(who: Who): { skill: number; level: number; mownM2: number; override: number | null };
  /** Settings (testing): their mowing level forced (1..10), or null to go back to what they have earned. */
  setSkillOverride(who: Who | 'both', level: number | null): void;
  /** Settings (testing): every lawn mown in one pattern ('neat', 'nearest', 'messy'), or null: as their skill says. */
  setModeOverride(mode: MowMode | null): void;
  save(): unknown;
  load(data: unknown): void;
}

/** A push mower's job on one lawn, and the person's place along it. */
interface RigJob { job: MowJob; follow: RigFollower; lawnId: string }

export function createCompanion(o: CompanionOptions): Companion {
  const walls = o.walls ?? OPEN;
  const planMs = o.planMs ?? PLAN_MS;
  // ---- the plans, per person and lawn, kept through swaps ----
  /** a ridden mower's plan (the old planner and follower: riding.ts drives it) */
  const plans = new Map<string, FollowState>(); // key `${who}|${lawnId}`
  /** a pushed mower's job (the rig) */
  const jobs = new Map<string, RigJob>(); // key `${who}|${lawnId}`
  /** what of each lawn is cut (by anyone), on the mind's own grid */
  const covers = new Map<string, CoverGrid>();
  /** lawns whose plan someone has finished since they last grew back (not planned again until then) */
  const finishedLawns = new Set<string>();
  /** what each lawn has had cut since it last grew back: bits swept by anyone (x0, z0, x1, z1, width: five numbers each), and by whom */
  const trails = new Map<string, { segs: number[]; by: Set<Who> }>();
  /** the most of each lawn that has been cut since it last grew back (to tell when it has) */
  const mostCut = new Map<string, number>();
  const lastAt: Record<Who, { x: number; z: number } | null> = { kimberly: null, mark: null };
  let played: Who = 'kimberly';
  const handingOver: Record<Who, boolean> = { kimberly: false, mark: false };
  const sitting: Record<Who, boolean> = { kimberly: false, mark: false };
  /** what the mind asked of the body this frame: walk this way (null: stand) at this pace; ride with this stick; push the rig along this job */
  const want: Record<Who, { heading: number | null; pace: number; face: number | null; ride: { steer: number; throttle: number } | null; rig: RigJob | null }> = {
    kimberly: { heading: null, pace: WALK_PACE, face: null, ride: null, rig: null }, mark: { heading: null, pace: WALK_PACE, face: null, ride: null, rig: null },
  };
  /** where the rig is now (the follower's answer), per person */
  const rigNow: Record<Who, RigNow> = { kimberly: blankNow(), mark: blankNow() };
  /** a walking way round the walls, per person (to the mower, home, the shade) */
  const walks: Record<Who, { tx: number; tz: number; pts: { x: number; z: number }[]; i: number; age: number } | null> = { kimberly: null, mark: null };
  // ---- the mowing skill (skill.ts), per person: square metres mown, kept in the save ----
  const mown: Record<Who, number> = { kimberly: 0, mark: 0 };
  const shownLevel: Record<Who, number> = { kimberly: 1, mark: 1 };
  const override: Record<Who, number | null> = { kimberly: null, mark: null };
  let modeOverride: MowMode | null = null;
  let sinceDirty = 0;
  const hand = { x: 0, z: 0 };

  const lawnById = (id: string): CompanionLawn | undefined => o.lawns().find((l) => l.id === id);
  const riding = (m: CompanionMower): boolean => !!m.drive && m.kind.style !== 'push' && m.kind.style !== 'selfPropelled';
  const lawnUnder = (x: number, z: number): CompanionLawn | null => {
    for (const l of o.lawns()) if (l.contains(x, z, 0.3)) return l;
    return null;
  };
  const coverOf = (l: CompanionLawn): CoverGrid => {
    let c = covers.get(l.id);
    if (!c) covers.set(l.id, (c = new CoverGrid(l.outline)));
    return c;
  };
  const skillNow = (who: Who): number => override[who] ?? skillFromMown(mown[who]);

  // ---- THE YARDS, as the minds see them (world.ts MindWorld) ----
  const world: MindWorld = {
    lawns(who) {
      const out: LawnView[] = [];
      const om = o.mowerFor(otherOf(who as Who));
      const otherLawn = om && om.pushedBy === otherOf(who as Who) ? lawnUnder(om.x, om.z) : null;
      for (const l of o.lawns()) {
        if (!l.wanted || finishedLawns.has(l.id)) continue;
        const st = plans.get(`${who}|${l.id}`), rj = jobs.get(`${who}|${l.id}`);
        const otherPlan = plans.get(`${otherOf(who as Who)}|${l.id}`), otherJob = jobs.get(`${otherOf(who as Who)}|${l.id}`);
        const tr = trails.get(l.id);
        out.push({
          lotId: l.id, at: middle(l.outline), cutShare: l.cutShare,
          started: (!!st && st.index > 0) || (!!rj && rj.follow.i > 0) || !!tr?.by.has(who as Who),
          // (the other is on it: their mower is there, or they are partway through their own plan for it)
          otherOnIt: otherLawn?.id === l.id || (!!otherPlan && otherPlan.index > 0 && !finished(otherPlan)) ||
            (!!otherJob && otherJob.follow.i > 0 && !otherJob.follow.finished),
        });
      }
      return out;
    },
    mower(who): MowerView | null {
      const m = o.mowerFor(who as Who);
      if (!m) return null;
      // (someone else's hold on it: not theirs to take)
      if (m.pushedBy && m.pushedBy !== who) return null;
      return { kind: m.kind, held: m.pushedBy === who, at: m.handleSpot(hand) };
    },
    home: () => o.home,
    restSpots: () => o.restSpots ?? [],
    other(who) {
      const w = otherOf(who as Who), at = o.person.where(w);
      if (!at) return null;
      const m = o.mowerFor(w);
      const mowing = !!m && m.pushedBy === w && !!lawnUnder(m.x, m.z);
      const mind = minds[w];
      const free = w === played ? at.speed < 0.3 && !mowing : !mind.busy && (mind.activity === null || mind.activity === 'idle' || mind.activity === 'chat');
      return { id: w, at: { x: at.x, z: at.z }, mowing, played: w === played, free };
    },
    week: () => o.person.kimberlyWeek,
  };

  /**
   * WALK TOWARD (tx, tz) ROUND THE WALLS (no mower): the way is worked out (hybridAStar.ts `planWalk`) when the goal is
   * new or has moved, or every 4 seconds (in case they were pushed off it), and they walk from corner to corner of it.
   * Returns the heading to walk now.
   */
  function walkHeading(who: Who, px: number, pz: number, tx: number, tz: number, dt: number): number {
    let w = walks[who];
    if (!w || Math.hypot(w.tx - tx, w.tz - tz) > 0.7 || w.age > 4) {
      const pts = planWalk(walls, px, pz, tx, tz) ?? [{ x: tx, z: tz }];
      walks[who] = w = { tx, tz, pts, i: 0, age: 0 };
    }
    w.age += dt;
    while (w.i < w.pts.length - 1 && Math.hypot(w.pts[w.i].x - px, w.pts[w.i].z - pz) < 0.45) w.i++;
    const p = w.pts[w.i];
    return Math.atan2(p.x - px, p.z - pz);
  }

  // ---- ONE BODY EACH, as the mind drives it (world.ts MindBody) ----
  const bodyFor = (who: Who): MindBody => ({
    id: who,
    position() { const p = o.person.where(who); return p ? { x: p.x, z: p.z } : o.home; },
    motion: () => (sitting[who] ? 'sit' : 'stand'),
    goTo(to: XZ, within = 0.6): MoveStatus {
      const p = o.person.where(who);
      if (!p) return 'blocked';
      want[who].rig = null; want[who].face = null;
      const d = Math.hypot(to.x - p.x, to.z - p.z);
      if (d <= within) { want[who].heading = null; walks[who] = null; return 'arrived'; }
      const m = o.mowerFor(who);
      const holding = !!m && m.pushedBy === who;
      if (holding && riding(m!)) {
        // (riding somewhere: steer the mower toward it)
        const off = wrap(Math.atan2(to.x - m!.x, to.z - m!.z) - m!.yaw);
        want[who].ride = { steer: clamp(off * 2, -1, 1), throttle: Math.abs(off) < 0.5 ? 1 : 0.3 };
        return 'moving';
      }
      // (on foot: round the walls; holding a push mower, straight, as before: the mind lets go before it walks off)
      want[who].heading = holding ? Math.atan2(to.x - p.x, to.z - p.z) : walkHeading(who, p.x, p.z, to.x, to.z, 1 / 60);
      want[who].pace = holding ? PUSH_PACE : walkPace(who);
      return 'moving';
    },
    stopMoving() { want[who].heading = null; want[who].ride = null; want[who].rig = null; want[who].face = null; },
    pose(motion) {
      const on = motion === 'sit';
      if (sitting[who] !== on) { sitting[who] = on; o.person.sit?.(who, on); }
      return 'ready';
    },
    consume(food, water, seconds) { o.person.eat(who, food, water, seconds); },
    takeMower() {
      const m = o.mowerFor(who);
      if (!m || (m.pushedBy && m.pushedBy !== who)) return 'none';
      if (m.pushedBy === who) return 'holding';
      const p = o.person.where(who);
      if (!p) return 'none';
      m.handleSpot(hand);
      const d = Math.hypot(hand.x - p.x, hand.z - p.z);
      want[who].rig = null; want[who].face = null;
      if (d > TAKE_HOLD_WITHIN) {
        // (to the handle, round the house and the fences: no more walking straight through them)
        want[who].heading = walkHeading(who, p.x, p.z, hand.x, hand.z, 1 / 60);
        want[who].pace = walkPace(who);
        return 'walking';
      }
      // there: square up to it and take hold (as the PUSH MOWER button: game.ts `act`)
      want[who].heading = null; walks[who] = null;
      { const hs = m.handleSpot(hand); o.person.put(who, hs.x, hs.z, m.yaw); }
      m.pushedBy = who;
      o.person.setLoad(who, riding(m) ? null : { topPace: m.kind.topPace, effort: m.kind.effort });
      if (riding(m)) o.person.seat?.(who, m);
      lastAt[who] = { x: m.x, z: m.z };
      return 'holding';
    },
    mow(lawnId) {
      const m = o.mowerFor(who), p = o.person.where(who), lawn = lawnById(lawnId);
      if (!m || !p || !lawn || m.pushedBy !== who) return 'none';
      // (A's jobs call it done (95 % cut, the mowing paused a moment: economy/tuning.ts doneAt): so do they)
      if (!lawn.wanted && lawn.cutShare >= 0.9) { done(who, lawn); return 'done'; }
      if (riding(m)) {
        // ---- a ridden mower: the old planner and its follower (riding.ts drives it) ----
        const st = planFor(who, lawn, m);
        if (finished(st)) { done(who, lawn); return 'done'; }
        want[who].ride = rideStick(st, m);
        want[who].heading = null;
        return 'mowing';
      }
      // ---- a pushed mower: THE RIG along its job's way (mowJob.ts) ----
      const rj = rigJobFor(who, lawn, m, p);
      // (planning only while the way worked out ahead of them is short: most frames plan nothing at all)
      if (!rj.job.done && rj.job.traj.length - rj.follow.i < PLAN_AHEAD) rj.job.pump(planMs);
      if (rj.follow.finished) { done(who, lawn); return 'done'; }
      want[who].rig = rj;
      want[who].ride = null;
      return 'mowing';
    },
    letGo() {
      // (handing over to the player: they keep hold, and the player pushes on from here)
      if (handingOver[who]) return;
      const m = o.mowerFor(who);
      want[who].heading = null; want[who].ride = null; want[who].rig = null; want[who].face = null;
      if (!m || m.pushedBy !== who) return;
      m.pushedBy = '';
      o.person.setLoad(who, null);
      if (riding(m)) o.person.seat?.(who, null);
      o.hands?.release(who);
      lastAt[who] = null;
    },
    lookAt() { /* (their head turned to the other: later, with GDM's look) */ },
  });

  const minds: Record<Who, Mind> = {
    kimberly: new Mind(KIMBERLY_PROFILE, bodyFor('kimberly'), world, { mode: 'manual' }),
    mark: new Mind(MARK_PROFILE, bodyFor('mark'), world, { mode: 'autonomous' }),
  };

  function done(who: Who, lawn: CompanionLawn): void {
    finishedLawns.add(lawn.id);
    want[who].heading = null; want[who].ride = null; want[who].rig = null; want[who].face = null;
    o.say?.(who, `done with ${lawn.lotId} ✓`);
  }

  /**
   * THE RIG'S JOB on this lawn for this person: made the first time from where the mower is (their skill now says how
   * they mow it: mowJob.ts `styleFor`), and made afresh when the mower is no longer where its way says (the player
   * pushed it on, after a handover): what is cut stays cut on the lawn's grid, so only what is left is planned.
   */
  function rigJobFor(who: Who, lawn: CompanionLawn, m: CompanionMower, p: { x: number; z: number }): RigJob {
    const k = `${who}|${lawn.id}`;
    let rj = jobs.get(k);
    if (rj) {
      rj.follow.now(rigNow[who]);
      if (Math.hypot(rigNow[who].mx - m.x, rigNow[who].mz - m.z) > OFF_WAY || rj.job.cutWidth !== m.kind.cutWidth) rj = undefined;
    }
    if (!rj) {
      // (the rig as it stands: the mower's middle and way; the person's place round from straight behind it: the hitch)
      const a = headingOf(m.yaw);
      const h = clamp(wrap(Math.atan2(m.z - p.z, m.x - p.x) - a), -HITCH, HITCH);
      const week = Math.floor(o.clock().hours / (24 * 7));
      const job = new MowJob({
        outline: lawn.outline, cover: coverOf(lawn), walls, shape: rigShape(m.kind.cutWidth, m.kind.style === 'selfPropelled'),
        skill: skillNow(who), mode: modeOverride ?? undefined, week, seed: hashOf(`${who}|${lawn.id}|${week}`),
        start: { x: m.x - Math.cos(a) * REACH, z: m.z - Math.sin(a) * REACH, a, d: 1, h },
      });
      rj = { job, follow: new RigFollower(job), lawnId: lawn.id };
      jobs.set(k, rj);
    }
    return rj;
  }

  /** The riding plan this person follows on this lawn: made the first time, from where their mower is. */
  function planFor(who: Who, lawn: CompanionLawn, m: CompanionMower): FollowState {
    const k = `${who}|${lawn.id}`;
    let st = plans.get(k);
    if (!st || Math.abs(st.plan.cutWidth - m.kind.cutWidth) > 1e-6) {
      const week = Math.floor(o.clock().hours / (24 * 7));
      const plan = planMowing({ lotId: lawn.id, outline: lawn.outline }, { cutWidth: m.kind.cutWidth, week, start: { x: m.x, z: m.z } });
      st = startFollowing(plan);
      // (what was mown before this plan was made, by anyone, is marked off it)
      const tr = trails.get(lawn.id);
      if (tr) for (let i = 0; i < tr.segs.length; i += 5) markSwept(st, tr.segs[i], tr.segs[i + 1], tr.segs[i + 2], tr.segs[i + 3], tr.segs[i + 4]);
      plans.set(k, st);
    }
    return st;
  }

  /**
   * A mower moved from `a` to (x, z): remembered on the lawn's trail, marked on its grid (for the rig's jobs), marked off
   * everyone else's riding plan for it, and counted toward the mowing skill of whoever's mower it is.
   */
  function swept(who: Who, lawn: CompanionLawn, a: { x: number; z: number }, x: number, z: number, w: number): void {
    let tr = trails.get(lawn.id);
    if (!tr) trails.set(lawn.id, (tr = { segs: [], by: new Set() }));
    tr.by.add(who);
    if (tr.segs.length < TRAIL_KEPT * 5) tr.segs.push(a.x, a.z, x, z, w);
    const cells = coverOf(lawn).sweep(a.x, a.z, x, z, w);
    grow(who, cells * CoverGrid.cellArea);
    for (const w2 of BOTH) {
      // (their own riding plan is marked by following it, not by sweeping: the laps go over the stripes' ends, which
      //  would otherwise be skipped; the one played mowing by hand marks their own plan too)
      if (w2 === who && !(who === played)) continue;
      const st = plans.get(`${w2}|${lawn.id}`);
      if (st) markSwept(st, a.x, a.z, x, z, w);
    }
  }

  /** THE MOWING SKILL GROWS (skill.ts): by this many square metres newly cut; a new level is told once. */
  function grow(who: Who, m2: number): void {
    if (m2 <= 0) return;
    mown[who] += m2;
    sinceDirty += m2;
    if (sinceDirty >= 5) { sinceDirty = 0; o.dirty?.(); }
    if (override[who] !== null) return;
    const lv = levelOf(skillFromMown(mown[who]));
    if (lv > shownLevel[who]) {
      shownLevel[who] = lv;
      const text = levelUpText(NAME[who], lv);
      o.levelUp?.(who, lv, text);
      o.say?.(who, text);
      o.dirty?.();
    }
  }

  function walkPace(who: Who): number {
    // (Kimberly from 20 weeks walks, never hurries)
    return who === 'kimberly' && o.person.kimberlyWeek >= 20 ? 1 : WALK_PACE;
  }

  return {
    minds,
    update(dt, nowPlayed) {
      // ---- 🔄 who is played: the mind lets go of them (the mower kept held: the handover), or takes them back ----
      if (nowPlayed !== played || minds[nowPlayed].mode !== 'manual') {
        handingOver[nowPlayed] = true;
        minds[nowPlayed].setMode('manual');
        handingOver[nowPlayed] = false;
        o.person.steer(nowPlayed, null, 0);
        want[nowPlayed].heading = null; want[nowPlayed].ride = null; want[nowPlayed].rig = null; want[nowPlayed].face = null;
        walks[nowPlayed] = null;
        if (sitting[nowPlayed]) { sitting[nowPlayed] = false; o.person.sit?.(nowPlayed, false); }
        played = nowPlayed;
        minds[otherOf(nowPlayed)].setMode('autonomous');
      }
      const hours = o.clock().hours;
      const time = { day: Math.floor(hours / 24), hour: hours % 24, seconds: hours * 3600 };
      for (const who of BOTH) {
        const p = o.person.where(who);
        if (!p) continue;
        const m = o.mowerFor(who);
        // ---- 1. THE MOWER FOLLOWS the one the companion has pushing it (the one played: game.ts / crew.ts does it) ----
        if (m && m.pushedBy === who && who !== played) {
          if (riding(m)) {
            const r = want[who].ride;
            m.drive!(dt, r?.steer ?? 0, r?.throttle ?? 0);
          } else {
            const rj = want[who].rig;
            if (rj) {
              // THE RIG: on along its way as far as they walked (their own pace: tired, pregnant, slowing toward each
              // place where they stop and pull the mower back); the person and the mower both set where the way says
              // (the way is the walls-checked one: mowJob.ts)
              // (their speed already eases off toward a turn: the stick's pace, step 4)
              const ds = Math.min(p.speed, 2) * dt;
              rj.follow.advance(ds);
              const rn = rj.follow.now(rigNow[who]);
              o.person.put(who, rn.px, rn.pz, rn.pyaw);
              m.place(rn.mx, rn.mz, rn.myaw, o.ground(rn.mx, rn.mz));
            } else {
              // (holding it, not mowing: it rolls ahead of them the way they face, as before)
              const x = p.x + Math.sin(p.yaw) * REACH, z = p.z + Math.cos(p.yaw) * REACH;
              m.place(x, z, p.yaw, o.ground(x, z));
            }
            o.hands?.hold(who, m);
          }
        }
        // ---- 2. WHAT ANY MOWER CUT (the companion cuts for its own; game.ts cuts for the player's) ----
        if (m && m.pushedBy === who) {
          const a = lastAt[who];
          if (a) {
            const moved = Math.hypot(m.x - a.x, m.z - a.z);
            if (moved > 0.15) {
              const lawn = lawnUnder(m.x, m.z);
              if (lawn) {
                if (who !== played) {
                  const got = lawn.cut(a.x, a.z, m.x, m.z, m.kind.cutWidth);
                  minds[who].memory.day(time.day).mownM2 += got;
                }
                swept(who, lawn, a, m.x, m.z, m.kind.cutWidth);
              }
              lastAt[who] = { x: m.x, z: m.z };
            }
          } else lastAt[who] = { x: m.x, z: m.z };
        } else lastAt[who] = null;
        // ---- 3. THEIR MIND: thinks (once a second) and runs its plan, through the body above ----
        const needs = o.person.needs(who);
        if (needs) minds[who].tick(dt, time, needs);
        // ---- 4. THE STICK for the one not played (read by Player.update next frame) ----
        if (who !== played) {
          const wnt = want[who];
          if (sitting[who]) o.person.steer(who, null, wnt.pace);
          else if (wnt.rig) {
            // (pushing the rig: walking the way it goes, facing the mower; standing while the way ahead is still being
            //  worked out)
            const rj = wnt.rig, rn = rigNow[who];
            if (rj.follow.atEnd) o.person.steer(who, null, PUSH_PACE);
            else {
              const slow = clamp(rj.follow.toTurn(1) / 0.6, 0.4, 1);
              o.person.steer(who, rn.moveYaw, PUSH_PACE * slow * (rn.dir < 0 ? BACK_PACE : 1), rn.pyaw);
            }
          } else o.person.steer(who, wnt.heading, wnt.pace, wnt.face);
        }
      }
      // ---- lawns grown back (a new week): their trails, plans, grids and "finished" forgotten ----
      // (grown back: mostly cut once, nearly uncut now; A grows them by the game clock)
      for (const l of o.lawns()) {
        const most = mostCut.get(l.id) ?? 0;
        if (l.cutShare > most) mostCut.set(l.id, l.cutShare);
        else if (most >= 0.3 && l.cutShare < 0.05) {
          mostCut.set(l.id, l.cutShare);
          trails.delete(l.id); finishedLawns.delete(l.id);
          covers.get(l.id)?.reset();
          for (const who of BOTH) { plans.delete(`${who}|${l.id}`); jobs.delete(`${who}|${l.id}`); }
        }
      }
    },
    thought: (who) => minds[who].thought,
    progress(who, lawnId) {
      const rj = jobs.get(`${who}|${lawnId}`);
      if (rj) return covers.get(lawnId)?.share ?? null;
      const st = plans.get(`${who}|${lawnId}`);
      if (!st) return null;
      const n = st.plan.path.length;
      let d = 0;
      for (let i = 0; i < n; i++) if (i < st.index || st.done[i]) d++;
      return n ? d / n : 1;
    },
    plan: (who, lawnId) => plans.get(`${who}|${lawnId}`)?.plan ?? null,
    job: (who, lawnId) => jobs.get(`${who}|${lawnId}`)?.job ?? null,
    driving: (who) => who !== played && o.mowerFor(who)?.pushedBy === who,
    skillOf(who) {
      const s = skillNow(who);
      return { skill: s, level: levelOf(s), mownM2: mown[who], override: override[who] };
    },
    setSkillOverride(who, level) {
      for (const w of who === 'both' ? BOTH : [who]) override[w] = level === null ? null : skillOfLevel(level);
    },
    setModeOverride(mode) { modeOverride = mode; },
    save() {
      const kept: { who: string; lawn: string; index: number; done: number[] }[] = [];
      for (const [k, st] of plans) {
        const [who, lawn] = k.split('|');
        const done: number[] = [];
        st.done.forEach((v, i) => { if (v) done.push(i); });
        kept.push({ who, lawn, index: st.index, done });
      }
      return {
        minds: { kimberly: minds.kimberly.save(), mark: minds.mark.save() }, plans: kept, finished: [...finishedLawns],
        // (the mowing skill: square metres each has mown, ever: skill.ts)
        mownM2: { kimberly: mown.kimberly, mark: mown.mark },
      };
    },
    load(data) {
      const d = data as { minds?: Record<Who, unknown>; finished?: string[]; mownM2?: Partial<Record<Who, number>> } | undefined;
      if (!d) return;
      for (const who of BOTH) minds[who].load(d.minds?.[who]);
      for (const id of d.finished ?? []) finishedLawns.add(id);
      // (an old save has no skill in it: they start messy, as a new game does)
      for (const who of BOTH) {
        const v = Number(d.mownM2?.[who] ?? 0);
        mown[who] = isFinite(v) && v > 0 ? v : 0;
        shownLevel[who] = levelOf(skillFromMown(mown[who]));
      }
      // (plans are made again from where the mower is when they next mow: their lawn's cut stays in E's grass)
    },
  };
}

function blankNow(): RigNow { return { mx: 0, mz: 0, myaw: 0, px: 0, pz: 0, pyaw: 0, dir: 1, moveYaw: 0 }; }

function middle(o: LawnOutline): XZ {
  let x = 0, z = 0;
  for (const [px, pz] of o.outer) { x += px; z += pz; }
  const n = Math.max(1, o.outer.length);
  return { x: x / n, z: z / n };
}

/** A number from a text (the job's dice: the same lawn, person and week mown the same way). */
function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
