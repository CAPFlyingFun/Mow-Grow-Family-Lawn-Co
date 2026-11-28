// ============================================================================
// mind/companion.ts: THE ONE YOU ARE NOT PLAYING GETS ON WITH THEIR DAY (Joshua: "rest, eat, help, mow").
//
// Each frame (`update`, after the player has moved) for Kimberly and Mark:
//   - the one played is the player's: their mind only watches ('manual': their feelings go on);
//   - the other one's mind ('autonomous': mind.ts) chooses what to do, and this turns it into the same movement the
//     player's stick gives (their kit's own pace, turning, vitals: Player `steer`): walking to their mower, taking hold,
//     pushing it along the mowing plan (mowPlan.ts, follow.ts) at their pace, letting go when the lawn is done or they
//     are tired, walking to the shade or home, eating and drinking there.
//
// BOTH CAN MOW AT ONCE (Joshua, 2026-11-28: "you can either play him or her so she can do the larger mower and you can
// play him the smaller mower or the other way around"): each has their own mower (`mowerFor(who)`: B's mower out for
// that person, any object with the few things `CompanionMower` lists), and each their own plan; the mind keeps them
// off the lawn the other is on, or sends one over to help.
//
// 🔄 THE HANDOVER: switched to the one mowing, they keep hold of the mower (the player pushes it on from there); the
// plan's progress is kept, so switching back, they carry on from where the mower is. Mowed by hand meanwhile? What
// any mower has cut is marked off their plan (follow.ts `markSwept`), and the mind finishes "the lawn he started".
//
// THE PHONE BUDGET: a mind thinks once a second (staggered); each frame is a few sums per person. Plans are made once
// per lawn (a few milliseconds), when they start it.
// ============================================================================
import type { LawnOutline, MowerKindSpec, XZ } from '../game/contracts';
import type { NeedsSnapshot } from './types';
import type { LawnView, MindBody, MindWorld, MoveStatus, MowerView } from './world';
import { Mind } from './mind';
import { KIMBERLY_PROFILE, MARK_PROFILE } from './profile';
import { planMowing, type LawnPlan } from './mowPlan';
import { finished, markSwept, pushMove, rideStick, startFollowing, type FollowState } from './follow';

export type Who = 'kimberly' | 'mark';
const BOTH: readonly Who[] = ['kimberly', 'mark'];
const otherOf = (w: Who): Who => (w === 'kimberly' ? 'mark' : 'kimberly');

/** How far ahead of the one pushing it a mower's middle rolls (game.ts / mowers HANDLE_REACH). */
const REACH = 1.1;
/** Within this of the handle (metres) they take hold. */
const TAKE_HOLD_WITHIN = 0.4;
/** Paces (GDM's 1 walk .. 4 sprint): pushing the mower, walking about. GAME TUNING. */
const PUSH_PACE = 1, WALK_PACE = 1.4;
/** How fast a pushed mower is turned on the spot at a stripe's end (radians a second: half a turn in about 1.6 s). */
const PIVOT_RATE = 2;
/** Remember at most this many swept bits of each lawn (for marking off what was mowed before a plan was made). */
const TRAIL_KEPT = 6000;

/** THE PEOPLE, as the companion moves them: the integrator fills it in from `Player` (see the wiring in the report). */
export interface CompanionPerson {
  /** where they stand, which way their body faces, how fast they go */
  where(who: Who): { x: number; z: number; yaw: number; speed: number } | null;
  /**
   * Walk them the way `heading` (yaw) at `pace` (1 walk .. 4 sprint: their pace builds to it as the stick's would), or
   * stand (null). Called every frame for the one not played, and once with null when the player takes them over.
   */
  steer(who: Who, heading: number | null, pace: number): void;
  /**
   * PUT THEM HERE, facing `yaw`, at once (their kit's motion and body turning set: Player `put`): taking hold of a
   * mower squarely, and stepping round it as it is turned on the spot at a stripe's end (follow.ts `pushMove`).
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
}

/** What the integrator gets back. */
export interface Companion {
  /** each frame, after Player.update: `played` is who the player has now */
  update(dt: number, played: Who): void;
  readonly minds: Readonly<Record<Who, Mind>>;
  /** what they are thinking ("Mowing lot-3: finish the lawn") */
  thought(who: Who): string;
  /** how far through a lawn's plan they are (0..1), or null */
  progress(who: Who, lawnId: string): number | null;
  /** the plan they follow on a lawn (to draw it, or for a test) */
  plan(who: Who, lawnId: string): LawnPlan | null;
  /** is the companion pushing / riding this person's mower now (game.ts leaves it to the companion) */
  driving(who: Who): boolean;
  save(): unknown;
  load(data: unknown): void;
}

export function createCompanion(o: CompanionOptions): Companion {
  // ---- the plans, per person and lawn, kept through swaps ----
  const plans = new Map<string, FollowState>(); // key `${who}|${lawnId}`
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
  /** what the mind asked of the body this frame: walk this way (null: stand) at this pace; ride with this stick */
  const want: Record<Who, { heading: number | null; pace: number; ride: { steer: number; throttle: number } | null; pivot: number | null }> = {
    kimberly: { heading: null, pace: WALK_PACE, ride: null, pivot: null }, mark: { heading: null, pace: WALK_PACE, ride: null, pivot: null },
  };
  const hand = { x: 0, z: 0 };

  const lawnById = (id: string): CompanionLawn | undefined => o.lawns().find((l) => l.id === id);
  const riding = (m: CompanionMower): boolean => !!m.drive && m.kind.style !== 'push' && m.kind.style !== 'selfPropelled';
  const lawnUnder = (x: number, z: number): CompanionLawn | null => {
    for (const l of o.lawns()) if (l.contains(x, z, 0.3)) return l;
    return null;
  };

  // ---- THE YARDS, as the minds see them (world.ts MindWorld) ----
  const world: MindWorld = {
    lawns(who) {
      const out: LawnView[] = [];
      const om = o.mowerFor(otherOf(who as Who));
      const otherLawn = om && om.pushedBy === otherOf(who as Who) ? lawnUnder(om.x, om.z) : null;
      for (const l of o.lawns()) {
        if (!l.wanted || finishedLawns.has(l.id)) continue;
        const st = plans.get(`${who}|${l.id}`);
        const otherPlan = plans.get(`${otherOf(who as Who)}|${l.id}`);
        const tr = trails.get(l.id);
        out.push({
          lotId: l.id, at: middle(l.outline), cutShare: l.cutShare,
          started: (!!st && st.index > 0) || !!tr?.by.has(who as Who),
          // (the other is on it: their mower is there, or they are partway through their own plan for it)
          otherOnIt: otherLawn?.id === l.id || (!!otherPlan && otherPlan.index > 0 && !finished(otherPlan)),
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

  // ---- ONE BODY EACH, as the mind drives it (world.ts MindBody) ----
  const bodyFor = (who: Who): MindBody => ({
    id: who,
    position() { const p = o.person.where(who); return p ? { x: p.x, z: p.z } : o.home; },
    motion: () => (sitting[who] ? 'sit' : 'stand'),
    goTo(to: XZ, within = 0.6): MoveStatus {
      const p = o.person.where(who);
      if (!p) return 'blocked';
      const d = Math.hypot(to.x - p.x, to.z - p.z);
      if (d <= within) { want[who].heading = null; return 'arrived'; }
      const m = o.mowerFor(who);
      const holding = !!m && m.pushedBy === who;
      if (holding && riding(m!)) {
        // (riding somewhere: steer the mower toward it)
        const off = wrap(Math.atan2(to.x - m!.x, to.z - m!.z) - m!.yaw);
        want[who].ride = { steer: clamp(off * 2, -1, 1), throttle: Math.abs(off) < 0.5 ? 1 : 0.3 };
        return 'moving';
      }
      want[who].heading = Math.atan2(to.x - p.x, to.z - p.z);
      want[who].pace = holding ? PUSH_PACE : walkPace(who);
      return 'moving';
    },
    stopMoving() { want[who].heading = null; want[who].ride = null; want[who].pivot = null; },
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
      if (d > TAKE_HOLD_WITHIN) {
        want[who].heading = Math.atan2(hand.x - p.x, hand.z - p.z);
        want[who].pace = walkPace(who);
        return 'walking';
      }
      // there: square up to it and take hold (as the PUSH MOWER button: game.ts `act`)
      want[who].heading = null;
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
      const st = planFor(who, lawn, m);
      if (finished(st)) {
        finishedLawns.add(lawn.id);
        want[who].heading = null; want[who].ride = null;
        o.say?.(who, `done with ${lawn.lotId} ✓`);
        return 'done';
      }
      if (riding(m)) {
        want[who].ride = rideStick(st, m);
        want[who].heading = null;
      } else {
        const mv = pushMove(st, m);
        want[who].pivot = mv?.kind === 'pivot' ? mv.yaw : null;
        want[who].heading = mv?.kind === 'walk' ? mv.heading : null;
        want[who].pace = PUSH_PACE;
      }
      return 'mowing';
    },
    letGo() {
      // (handing over to the player: they keep hold, and the player pushes on from here)
      if (handingOver[who]) return;
      const m = o.mowerFor(who);
      want[who].heading = null; want[who].ride = null;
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

  /** The plan this person follows on this lawn: made the first time, from where their mower is. */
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

  /** A mower moved from `a` to (x, z): remembered on the lawn's trail, and marked off everyone else's plan for it. */
  function swept(who: Who, lawn: CompanionLawn, a: { x: number; z: number }, x: number, z: number, w: number): void {
    let tr = trails.get(lawn.id);
    if (!tr) trails.set(lawn.id, (tr = { segs: [], by: new Set() }));
    tr.by.add(who);
    if (tr.segs.length < TRAIL_KEPT * 5) tr.segs.push(a.x, a.z, x, z, w);
    for (const w2 of BOTH) {
      // (their own plan is marked by following it, not by sweeping: the laps go over the stripes' ends, which would
      //  otherwise be skipped; the one played mowing by hand marks their own plan too)
      if (w2 === who && !(who === played)) continue;
      const st = plans.get(`${w2}|${lawn.id}`);
      if (st) markSwept(st, a.x, a.z, x, z, w);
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
        want[nowPlayed].heading = null; want[nowPlayed].ride = null;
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
        // ---- 1. THE MOWER FOLLOWS the one the companion has pushing it (the one played: game.ts does it) ----
        if (m && m.pushedBy === who && who !== played) {
          if (riding(m)) {
            const r = want[who].ride;
            m.drive!(dt, r?.steer ?? 0, r?.throttle ?? 0);
          } else {
            let yaw = p.yaw, px = p.x, pz = p.z;
            const piv = want[who].pivot;
            if (piv !== null) {
              // (turned on the spot: the mower's middle stays, its way turns at PIVOT_RATE, and they step round it)
              const d = wrap(piv - m.yaw), stepA = Math.sign(d) * Math.min(Math.abs(d), PIVOT_RATE * dt);
              yaw = m.yaw + stepA;
              px = m.x - Math.sin(yaw) * REACH; pz = m.z - Math.cos(yaw) * REACH;
              o.person.put(who, px, pz, yaw);
            }
            const x = px + Math.sin(yaw) * REACH, z = pz + Math.cos(yaw) * REACH;
            m.place(x, z, yaw, o.ground(x, z));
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
          o.person.steer(who, sitting[who] || wnt.pivot !== null ? null : wnt.heading, wnt.pace);
        }
      }
      // ---- lawns grown back (a new week): their trails, plans and "finished" forgotten ----
      // (grown back: mostly cut once, nearly uncut now; A grows them by the game clock)
      for (const l of o.lawns()) {
        const most = mostCut.get(l.id) ?? 0;
        if (l.cutShare > most) mostCut.set(l.id, l.cutShare);
        else if (most >= 0.3 && l.cutShare < 0.05) {
          mostCut.set(l.id, l.cutShare);
          trails.delete(l.id); finishedLawns.delete(l.id);
          for (const who of BOTH) plans.delete(`${who}|${l.id}`);
        }
      }
    },
    thought: (who) => minds[who].thought,
    progress(who, lawnId) {
      const st = plans.get(`${who}|${lawnId}`);
      if (!st) return null;
      const n = st.plan.path.length;
      let d = 0;
      for (let i = 0; i < n; i++) if (i < st.index || st.done[i]) d++;
      return n ? d / n : 1;
    },
    plan: (who, lawnId) => plans.get(`${who}|${lawnId}`)?.plan ?? null,
    driving: (who) => who !== played && o.mowerFor(who)?.pushedBy === who,
    save() {
      const kept: { who: string; lawn: string; index: number; done: number[] }[] = [];
      for (const [k, st] of plans) {
        const [who, lawn] = k.split('|');
        const done: number[] = [];
        st.done.forEach((v, i) => { if (v) done.push(i); });
        kept.push({ who, lawn, index: st.index, done });
      }
      return { minds: { kimberly: minds.kimberly.save(), mark: minds.mark.save() }, plans: kept, finished: [...finishedLawns] };
    },
    load(data) {
      const d = data as { minds?: Record<Who, unknown>; finished?: string[] } | undefined;
      if (!d) return;
      for (const who of BOTH) minds[who].load(d.minds?.[who]);
      for (const id of d.finished ?? []) finishedLawns.add(id);
      // (plans are made again from where the mower is when they next mow: their lawn's cut stays in E's grass)
    },
  };
}

function middle(o: LawnOutline): XZ {
  let x = 0, z = 0;
  for (const [px, pz] of o.outer) { x += px; z += pz; }
  const n = Math.max(1, o.outer.length);
  return { x: x / n, z: z / n };
}

function wrap(a: number): number {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(v: number, lo: number, hi: number): number { return v < lo ? lo : v > hi ? hi : v; }
