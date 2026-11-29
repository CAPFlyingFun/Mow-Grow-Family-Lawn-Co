// ============================================================================
// mind/activities.ts: EVERYTHING KIMBERLY AND MARK CAN CHOOSE TO DO: how much each appeals right now (a score, with the
// reason in words), and the steps it takes (a plan).
//
// COPIED in shape from GDM's mind (`Game/src/mind/activities.ts`, commit 94eec0d): the same scores, urgency curves,
// plans of steps and commitment (mind.ts). GDM's home life (meals at the table, the toilet, the bed, the TV, books)
// is gone; Mow & Grow's day is (Joshua: "the one you are not playing gets on with their day (rest, eat, help, mow)"):
//
//   mow    take their mower and mow a lawn in neat stripes (mowPlan.ts): the lawn they started first ("Mark finishes
//          the lawn he started, in neat stripes, by himself"), else the nearest one that wants it and the other is not on
//   rest   their stamina run down by pushing: sit in the shade or on the porch until it is back
//   eat    a meal at home (the food bar low, or near their meal time)
//   drink  a drink at home (the water bar low: hot work in Kauaʻi)
//   help   nothing of their own to mow while the other works: walk over and stay by them a while
//   chat   both near and free: a few words
//   idle   a moment's pause; or, far from home with nothing to do, the walk home
//
// SCORES run about 0..100, as GDM's: a pressing need 60-100, the work 40-80, a pastime 5-40. A need's score is 100 x its
// URGENCY (0..1); the rest are a BASE appeal x their traits and likes x a little chance (each mind's own seeded dice).
// What is running is held to unless something clearly better comes (mind.ts: commitment).
// ============================================================================
import type { ActivityId, ActorId, Motion, NeedsSnapshot, Vec2 } from './types';
import type { CharacterProfile, NeedLevels } from './profile';
import type { EmotionState } from './emotions';
import type { Memory } from './memory';
import type { MindBody, MindWorld } from './world';
import { trait } from './traits';
import { between, type Rng } from './random';
import { levelsAtWeek, mowerAppeal } from './pregnancy';

/** What kind of thing an activity is: it decides what may interrupt it (mind.ts). */
export type Category = 'need' | 'work' | 'rest' | 'social' | 'idle';

/** One activity, scored: what it would be now and why. */
export interface Choice {
  readonly activity: ActivityId;
  readonly score: number;
  readonly reason: string;
  readonly emergency?: boolean;
  /** the lawn to mow */
  readonly lotId?: string;
  /** a spot to go to (a rest spot, home) */
  readonly spot?: Vec2;
  /** who it is with (help, chat) */
  readonly with?: ActorId;
}

/** One step of a plan. */
export type Step =
  | { readonly kind: 'go'; readonly to: Vec2; readonly within?: number; readonly what: string }
  | { readonly kind: 'pose'; readonly motion: Motion; readonly what: string }
  | {
    readonly kind: 'work';
    readonly what: string;
    /** how long it lasts at most: game seconds, or real seconds, and/or until `until` says so */
    readonly gameSeconds?: number;
    readonly realSeconds?: number;
    /** it may not end before this many real seconds (a rest is a proper sit-down) */
    readonly atLeastReal?: number;
    readonly until?: (c: MindContext) => boolean;
    readonly start?: (c: MindContext) => void;
    /** each frame: false fails the plan (a mower that is not there) */
    readonly each?: (c: MindContext, gameDt: number, realDt: number) => boolean | void;
    readonly end?: (c: MindContext, finished: boolean) => void;
    /** how it feels while it lasts (emotions.ts): restful 0.35 walking .. 0.8 sat in the shade; enjoying 0..1 */
    readonly restful?: number;
    readonly enjoying?: number;
    readonly look?: Vec2;
  };

/** An activity: what it is, how it scores, how it is done. */
export interface ActivityDef {
  readonly id: ActivityId;
  /** for people: "Mow a lawn" */
  readonly label: string;
  readonly category: Category;
  evaluate(c: MindContext): Choice | null;
  plan(c: MindContext, choice: Choice): Step[];
}

/** What an activity can see of its character (the mind gives it: mind.ts). */
export interface MindContext {
  readonly id: ActorId;
  readonly profile: CharacterProfile;
  readonly needs: NeedsSnapshot;
  readonly feel: Readonly<EmotionState>;
  readonly memory: Memory;
  readonly world: MindWorld;
  readonly body: MindBody;
  readonly rng: Rng;
  readonly day: number;
  readonly hour: number;
  readonly now: number;
  /** their levels now (Kimberly's weeks counted in: pregnancy.ts) */
  readonly levels: NeedLevels;
  /** the activity running now */
  readonly running: ActivityId | null;
}

/** Their levels now: Kimberly's weeks move hers (pregnancy.ts). */
export function levelsNow(profile: CharacterProfile, week: number): NeedLevels {
  return profile.canBePregnant ? levelsAtWeek(profile.needs, week) : profile.needs;
}

// ---- URGENCY CURVES (GDM's): a need 0..1 from a bar and their level ----------------------------------------------------

/** FOOD: nothing above their level, 0.6 at it (enough to go), 1 at empty. */
export function foodUrgency(bar: number, below: number): number {
  if (bar >= below) return 0;
  return 0.6 + (0.4 * (below - bar)) / Math.max(0.01, below);
}

/** WATER: a little appeal just above their level (a drink when handy), 0.6 at it, 1 at empty. */
export function waterUrgency(bar: number, below: number): number {
  if (bar >= below + 0.15) return 0;
  if (bar >= below) return (0.6 * (below + 0.15 - bar)) / 0.15;
  return 0.6 + (0.4 * (below - bar)) / Math.max(0.01, below);
}

/**
 * TIREDNESS (Mow & Grow's own): 0 with their stamina over `restedAt`; a little between that and `restBelow` (a rest
 * would be nice); 0.7 at `restBelow` (time to stop), 1 at empty. Their day's energy low adds to it.
 */
export function restUrgency(n: NeedsSnapshot, lv: NeedLevels): number {
  const s = n.stamina;
  let u = s >= lv.restedAt ? 0 : s >= lv.restBelow ? 0.25 * (lv.restedAt - s) / Math.max(0.01, lv.restedAt - lv.restBelow) : 0.7 + 0.3 * (lv.restBelow - s) / Math.max(0.01, lv.restBelow);
  if (n.energy < lv.tiredBelow) u = Math.max(u, 0.45 + 0.4 * (lv.tiredBelow - n.energy) / Math.max(0.01, lv.tiredBelow));
  return Math.min(1, u);
}

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
const pct = (v: number): string => `${Math.round(v * 100)}%`;
/** How much they like an activity (profile `likes`). */
const like = (c: MindContext, id: ActivityId): number => c.profile.likes[id] ?? 1;
/** A little chance in each choice, less for the disciplined (GDM's). */
const dice = (c: MindContext): number => 1 + (c.rng() - 0.5) * 0.2 * (1 - 0.6 * trait(c.profile.traits, 'disciplined'));
/** Within their working hours (an hour either side eased). */
function workHours(c: MindContext): number {
  const h = c.hour, { workFrom, workUntil } = c.profile.habits;
  if (h >= workFrom && h <= workUntil) return 1;
  const off = h < workFrom ? workFrom - h : h - workUntil;
  return Math.max(0.15, 1 - off);
}
/** The nearest rest spot (or home). */
function restSpot(c: MindContext): Vec2 {
  const at = c.body.position();
  let best = c.world.home(), bd = dist(at, best) + 5; // (home a little less handy than shade close by)
  for (const s of c.world.restSpots()) { const d = dist(at, s); if (d < bd) { bd = d; best = s; } }
  return best;
}

// =============================================================================================== THE ACTIVITIES

const EAT: ActivityDef = {
  id: 'eat', label: 'Have a meal at home', category: 'need',
  evaluate(c) {
    const n = c.needs, lv = c.levels;
    let u = foodUrgency(n.food, lv.eatBelow);
    // (near one of their meal times, and not full: a meal appeals anyway)
    const nearMeal = c.profile.habits.meals.some((m) => Math.abs(c.hour - m) < 0.5);
    if (nearMeal && n.food < 0.55 && c.memory.hoursSince('eat', c.now) > 3) u = Math.max(u, 0.45);
    if (u <= 0) return null;
    const score = 100 * u * (1 + 0.15 * trait(c.profile.traits, 'foodLover'));
    return { activity: 'eat', score, reason: nearMeal && n.food >= lv.eatBelow ? `meal time (food ${pct(n.food)})` : `hungry (food ${pct(n.food)} < ${pct(lv.eatBelow)})`, emergency: n.food < 0.08, spot: c.world.home() };
  },
  plan(c, ch) {
    return [
      { kind: 'go', to: ch.spot ?? c.world.home(), within: 1, what: 'walking home to eat' },
      {
        kind: 'work', what: 'having a meal', realSeconds: 20, restful: 0.7, enjoying: 0.5 + 0.3 * trait(c.profile.traits, 'foodLover'),
        // (a plate's worth, and a glass of water with it, eaten over the meal: their vitals take it in bit by bit)
        start: (cc) => cc.body.consume(450, 250, 20),
        end: (cc, finished) => { if (finished) cc.memory.day(cc.day).meals++; },
      },
    ];
  },
};

const DRINK: ActivityDef = {
  id: 'drink', label: 'Have a drink', category: 'need',
  evaluate(c) {
    const n = c.needs, u = waterUrgency(n.water, c.levels.drinkBelow);
    if (u <= 0) return null;
    // (a drink only "when handy" above their level: further than 40 m from home it waits)
    if (n.water >= c.levels.drinkBelow && dist(c.body.position(), c.world.home()) > 40) return null;
    return { activity: 'drink', score: 100 * u, reason: `thirsty (water ${pct(n.water)})`, emergency: n.water < 0.08, spot: c.world.home() };
  },
  plan(c, ch) {
    return [
      { kind: 'go', to: ch.spot ?? c.world.home(), within: 1, what: 'walking home for a drink' },
      { kind: 'work', what: 'having a drink', realSeconds: 6, restful: 0.6, start: (cc) => cc.body.consume(0, 400, 6), end: (cc, f) => { if (f) cc.memory.day(cc.day).drinks++; } },
    ];
  },
};

const REST: ActivityDef = {
  id: 'rest', label: 'Rest in the shade', category: 'rest',
  evaluate(c) {
    const u = restUrgency(c.needs, c.levels);
    if (u <= 0) return null;
    // (the hard-working stop a little later)
    const score = 100 * u * (1 - 0.15 * trait(c.profile.traits, 'hardWorking')) * like(c, 'rest');
    return { activity: 'rest', score, reason: `tired (stamina ${pct(c.needs.stamina)}, energy ${pct(c.needs.energy)})`, spot: restSpot(c) };
  },
  plan(c, ch) {
    const lv = c.levels;
    return [
      { kind: 'go', to: ch.spot ?? restSpot(c), within: 1, what: 'walking to the shade' },
      { kind: 'pose', motion: 'sit', what: 'sitting down' },
      {
        // (until their stamina is back over `restedAt`, a proper sit-down of at least 8 s, at most 40 game minutes)
        kind: 'work', what: 'resting in the shade', gameSeconds: 40 * 60, atLeastReal: 8, restful: 0.8, enjoying: 0.2,
        until: (cc) => cc.needs.stamina >= lv.restedAt && cc.needs.energy >= lv.tiredBelow * 0.8,
        each: (cc, gameDt) => { cc.memory.day(cc.day).restMinutes += gameDt / 60; },
      },
      { kind: 'pose', motion: 'stand', what: 'getting up' },
    ];
  },
};

const MOW: ActivityDef = {
  id: 'mow', label: 'Mow a lawn', category: 'work',
  evaluate(c) {
    const m = c.world.mower(c.id);
    if (!m) return null;
    const week = c.profile.canBePregnant ? c.world.week() : 0;
    const fit = mowerAppeal(m.kind, week);
    if (fit.appeal <= 0) return null;
    // the lawn: the one they started first, else the nearest one wanting it that the other is not on
    const at = c.body.position();
    let pick: { lotId: string; started: boolean; metres: number; share: number } | null = null;
    for (const l of c.world.lawns(c.id)) {
      if (l.otherOnIt || l.cutShare >= 0.985) continue;
      const d = dist(at, l.at);
      if (!pick || (l.started && !pick.started) || (l.started === pick.started && d < pick.metres)) pick = { lotId: l.lotId, started: l.started, metres: d, share: l.cutShare };
    }
    if (!pick) return null;
    const n = c.needs, lv = c.levels;
    // (tired, it appeals less: below `restBelow` hardly at all, so the rest wins clearly; a low day's energy, less too)
    // (but nearly done, they push on and finish it first, unless they are spent: v0.10.8, a beginner's slow messy
    //  mowing had them resting with the last few patches left, and the job paid out at 95 % meanwhile)
    const nearlyDone = pick.started && pick.share >= 0.88 && n.stamina > 0.1;
    const stam = n.stamina < lv.restBelow && !nearlyDone ? 0.3 : 1;
    const energy = n.energy < lv.tiredBelow ? Math.max(0.2, n.energy / lv.tiredBelow) : 1;
    // (hungry or thirsty, the work appeals less, so the meal or the drink comes first)
    const hungry = 1 - 0.6 * Math.max(foodUrgency(n.food, lv.eatBelow), waterUrgency(n.water, lv.drinkBelow));
    const base = 50 + (pick.started ? 20 : 0) + 15 * trait(c.profile.traits, 'hardWorking');
    const score = base * like(c, 'mow') * fit.appeal * stam * energy * hungry * workHours(c) * dice(c) - Math.min(15, pick.metres * 0.1);
    const why = `${pick.started ? 'finish the lawn' : 'a lawn to mow'} (${pick.lotId}, ${m.kind.name})${fit.why ? `, ${fit.why}` : ''}${stam < 1 ? ', tired' : ''}`;
    return { activity: 'mow', score, reason: why, lotId: pick.lotId };
  },
  plan(_c, ch) {
    const lotId = ch.lotId!;
    let took: ReturnType<MindBody['takeMower']> = 'walking';
    let mowing: ReturnType<MindBody['mow']> = 'mowing';
    return [
      {
        kind: 'work', what: 'walking to the mower', realSeconds: 120, restful: 0.35,
        each: (cc) => { took = cc.body.takeMower(); return took !== 'none'; },
        until: () => took === 'holding',
      },
      {
        kind: 'work', what: `mowing ${lotId}`, restful: 0.3, enjoying: 0.4,
        each: (cc) => { mowing = cc.body.mow(lotId); return mowing !== 'none'; },
        until: () => mowing === 'done',
        // (done or stopped, the mower is let go where it is: a handover to the player keeps it held: companion.ts)
        end: (cc, finished) => { cc.body.letGo(); if (finished) cc.memory.day(cc.day).lawns++; },
      },
    ];
  },
};

const HELP: ActivityDef = {
  id: 'help', label: 'Go and help', category: 'social',
  evaluate(c) {
    const o = c.world.other(c.id);
    if (!o || !o.mowing) return null;
    const score = (25 + 20 * trait(c.profile.traits, 'affectionate') + 15 * c.feel.loneliness) * like(c, 'help') * dice(c);
    return { activity: 'help', score, reason: `${o.id === 'mark' ? 'Mark' : o.id === 'kimberly' ? 'Kimberly' : o.id} is mowing`, with: o.id };
  },
  plan(_c, ch) {
    const who = ch.with!;
    let status: string = 'moving';
    return [
      {
        // (stays by them as they go, about 3 m off, for up to 20 game minutes or until they stop mowing)
        kind: 'work', what: 'going over to help', gameSeconds: 20 * 60, restful: 0.45, enjoying: 0.4,
        each: (cc) => { const o = cc.world.other(cc.id); if (!o) return false; status = cc.body.goTo(o.at, 3); cc.body.lookAt(status === 'arrived' ? o.at : null); },
        until: (cc) => { const o = cc.world.other(cc.id); return !o || o.id !== who || !o.mowing; },
        end: (cc) => cc.body.lookAt(null),
      },
    ];
  },
};

const CHAT: ActivityDef = {
  id: 'chat', label: 'Have a chat', category: 'social',
  evaluate(c) {
    const o = c.world.other(c.id);
    if (!o || !o.free || o.mowing) return null;
    const d = dist(c.body.position(), o.at);
    if (d > 8 || c.memory.hoursSince('chat', c.now) < 1) return null;
    const score = (12 + 20 * trait(c.profile.traits, 'social') + 20 * c.feel.loneliness) * like(c, 'chat') * dice(c);
    return { activity: 'chat', score, reason: `a word with ${o.id === 'mark' ? 'Mark' : 'Kimberly'} (lonely ${pct(c.feel.loneliness)})`, with: o.id };
  },
  plan(_c, ch) {
    return [
      {
        kind: 'work', what: 'chatting', gameSeconds: 4 * 60, restful: 0.6, enjoying: 0.7,
        each: (cc) => { const o = cc.world.other(cc.id); if (!o || o.id !== ch.with) return false; const s = cc.body.goTo(o.at, 1.6); cc.body.lookAt(s === 'arrived' ? o.at : null); },
        end: (cc) => cc.body.lookAt(null),
      },
    ];
  },
};

const IDLE: ActivityDef = {
  id: 'idle', label: 'Pause', category: 'idle',
  evaluate(c) {
    // (far from home with nothing to do, the pause is the walk home)
    const far = dist(c.body.position(), c.world.home()) > 25;
    return { activity: 'idle', score: 5 + between(c.rng, 0, 4), reason: far ? 'nothing to do here: home' : 'a moment', spot: far ? c.world.home() : undefined };
  },
  plan(_c, ch) {
    if (ch.spot) return [{ kind: 'go', to: ch.spot, within: 2, what: 'walking home' }];
    return [{ kind: 'work', what: 'pausing', realSeconds: 4, restful: 0.5 }];
  },
};

export const ACTIVITIES: readonly ActivityDef[] = [EAT, DRINK, REST, MOW, HELP, CHAT, IDLE];
export const ACTIVITY_BY_ID: Readonly<Record<ActivityId, ActivityDef>> = Object.fromEntries(ACTIVITIES.map((a) => [a.id, a])) as Record<ActivityId, ActivityDef>;
/** A word or two for each (a thought bubble, the debug panel). */
export const ACTIVITY_SHORT: Readonly<Record<ActivityId, string>> = { mow: 'mow', rest: 'rest', eat: 'meal', drink: 'drink', help: 'help', chat: 'chat', idle: 'pause' };
