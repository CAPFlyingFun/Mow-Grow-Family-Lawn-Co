// ============================================================================
// specs.ts: THE MOWER LIST. Every kind of mower the couple can own, as plain numbers (no pictures, no code).
//
// The list and its prices are the ones Joshua approved on 2026-11-27 (GAME_DESIGN.md 7, DEVELOPMENT_PLAN.md B):
//   reel (free) -> corded electric $500 -> gas push $1k -> self-propelled $2k -> cordless $3.5k -> wide walk-behind $6k
//   -> lawn tractor $10k -> zero-turn $20k -> stand-on $35k -> Cloud Nine $60k -> late game: 72" zero-turn $80k,
//   robot $25k, batwing $150k.
//
// Each kind is a `MowerKindSpec` (src/game/contracts.ts: what every stream may read), plus a few things only the shop and
// the models need (`MowerKind`: what it runs on, a line for the shop, whether it has a model yet...).
//
// WHERE THE NUMBERS COME FROM (starting points, to tune on Joshua's phone):
//   cutWidth   the real thing's deck: a 14" corded electric is 0.36 m, a 21" gas mower 0.53 m, a 42" lawn tractor
//              1.07 m, a 15-foot batwing 4.6 m.
//   topPace    pushed mowers: the fastest GDM pace you can push it at (1 walk, 2 jog, 3 run, 4 sprint; in between is
//              fine: the MOVE stick's ceiling is a number). A heavy reel mower is a jog at most; a self-propelled one
//              pulls you along at a brisk jog-run.
//   topSpeed   ridden mowers (and self-propelled ones, whose wheels drive): metres a second at full throttle. A lawn
//              tractor does about 5.5 mph (2.5 m/s), a zero-turn about 10 mph (4.5 m/s). 0: as fast as you push it.
//   effort     how hard it is on the body, as game.ts and player.ts use it today: a MULTIPLIER on walking's effort
//              (1.6 = 60 % harder than walking; sitting on a mower is lighter than walking: under 1).
//   pregnancy  Joshua's plan (GAME_DESIGN.md 3, updated 2026-11-28): any mower until 28 weeks; then powered push
//              mowers when needed and the Cloud Nine (air-conditioned cab) to 36, riding preferred from 30; "she chooses to stop field work at 36 weeks". So:
//                pregnantUntilWeek  the HARD stop: from this week on she won't use it (the shop and game.ts check it);
//                pregnantFromWeek   the week it BECOMES her mower (riding mowers are hers from 30, the Cloud Nine
//                                   from 28). It is not a lower gate: not pregnant, or
//                                   early on, she can use any of them. (See `kimberlyCanUse`.)
// ============================================================================
import type { MowerKindSpec } from '../contracts';

/** What turns its blade: her arms (reel), a cord to the house, petrol, or a battery. */
export type MowerPower = 'manual' | 'corded' | 'gas' | 'battery';

/** One kind of mower: the contract's numbers, plus what the shop and the models need. */
export interface MowerKind extends MowerKindSpec {
  readonly power: MowerPower;
  /** One line about it in the shop. */
  readonly blurb: string;
  /** It can be bought now: its 3D model exists (Phase 1: the first four push mowers; riding ones come in Phase 2). */
  readonly hasModel: boolean;
  /** A late-game mower (GAME_DESIGN.md 7): shown last in the shop. */
  readonly lateGame: boolean;
}

/** Kimberly stops all field work from this week (Joshua: "she chooses to stop field work at 36 weeks"). */
export const FIELD_WORK_STOPS_WEEK = 36;
/**
 * Joshua, 2026-11-28 (twice): "she can use all mowers pregnant or not"; the reel (pushed by hand) until 28 weeks; "she
 * can do a powered push mower after 28 weeks if needed, but rather riding after 30 weeks" (small yards, or where a
 * bigger mower won't fit); riding mowers until 28 weeks; "keep mowing until 36 weeks with the nice lawn mower" (the
 * Cloud Nine). From PREFERS_RIDING_WEEK she says so if she takes a walk-behind.
 */
export const PREFERS_RIDING_WEEK = 30;
/** The reel (her own arms) and the riding mowers but the Cloud Nine: until this week (the stand-on counts as riding). */
export const RIDING_UNTIL_WEEK = 28;

/**
 * THE LIST, in the shop's order (cheapest first, late game last). The ids are saved in OwnedMower records: never rename
 * one (add a new one instead).
 */
export const MOWER_KINDS: readonly MowerKind[] = [
  {
    id: 'reel', name: 'Reel push mower', price: 0, style: 'push', power: 'manual',
    cutWidth: 0.45, topPace: 2, topSpeed: 0, effort: 1.6, pregnantFromWeek: 0, pregnantUntilWeek: RIDING_UNTIL_WEEK,
    blurb: 'The shed\'s old one. Quiet, no fuel, hard work.', hasModel: true, lateGame: false,
  },
  {
    // (a 14" plastic-deck electric: light, so easier than the reel mower, but the narrowest cut, and a cord to drag)
    id: 'corded', name: 'Corded electric', price: 500, style: 'push', power: 'corded',
    cutWidth: 0.36, topPace: 2.2, topSpeed: 0, effort: 1.35, pregnantFromWeek: 0, pregnantUntilWeek: FIELD_WORK_STOPS_WEEK,
    blurb: 'Light and easy, but it needs a socket and a cord.', hasModel: true, lateGame: false,
  },
  {
    // (the classic 21" steel-deck petrol mower with a pull cord and a grass bag: heavier, but the engine does the cutting)
    id: 'gasPush', name: 'Gas push mower', price: 1000, style: 'push', power: 'gas',
    cutWidth: 0.53, topPace: 2.3, topSpeed: 0, effort: 1.45, pregnantFromWeek: 0, pregnantUntilWeek: FIELD_WORK_STOPS_WEEK,
    blurb: 'A 21" deck and a pull-start engine. A real cut.', hasModel: true, lateGame: false,
  },
  {
    // (the same 21" deck, but its wheels drive: you walk behind it rather than shove it)
    id: 'selfPropelled', name: 'Self-propelled', price: 2000, style: 'selfPropelled', power: 'gas',
    cutWidth: 0.53, topPace: 2.8, topSpeed: 1.5, effort: 1.1, pregnantFromWeek: 0, pregnantUntilWeek: FIELD_WORK_STOPS_WEEK,
    blurb: 'Its wheels drive. You just steer and walk.', hasModel: true, lateGame: false,
  },
  {
    id: 'cordless', name: 'Cordless', price: 3500, style: 'selfPropelled', power: 'battery',
    cutWidth: 0.53, topPace: 2.8, topSpeed: 1.5, effort: 1.05, pregnantFromWeek: 0, pregnantUntilWeek: FIELD_WORK_STOPS_WEEK,
    blurb: 'Battery, self-propelled, quiet. No cord, no fuel.', hasModel: false, lateGame: false,
  },
  {
    // (a 36" commercial hydro walk-behind: the pros' mower before they ride)
    id: 'wideWalk', name: 'Wide commercial walk-behind', price: 6000, style: 'selfPropelled', power: 'gas',
    cutWidth: 0.91, topPace: 3, topSpeed: 2, effort: 1.15, pregnantFromWeek: 0, pregnantUntilWeek: FIELD_WORK_STOPS_WEEK,
    blurb: 'A 36" deck that drives itself. Built for big lawns.', hasModel: false, lateGame: false,
  },
  {
    id: 'tractor', name: 'Lawn tractor', price: 10000, style: 'riding', power: 'gas',
    cutWidth: 1.07, topPace: 1, topSpeed: 2.5, effort: 0.6, pregnantFromWeek: PREFERS_RIDING_WEEK, pregnantUntilWeek: RIDING_UNTIL_WEEK,
    blurb: 'The first one you sit on. A 42" deck.', hasModel: false, lateGame: false,
  },
  {
    id: 'zeroTurn', name: 'Zero-turn', price: 20000, style: 'riding', power: 'gas',
    cutWidth: 1.32, topPace: 1, topSpeed: 4.5, effort: 0.65, pregnantFromWeek: PREFERS_RIDING_WEEK, pregnantUntilWeek: RIDING_UNTIL_WEEK,
    blurb: 'Turns on the spot. A 52" deck, 10 mph.', hasModel: false, lateGame: false,
  },
  {
    // (standing on a platform: the pros' favourite; counted with the riding mowers for her weeks: ask Joshua)
    id: 'standOn', name: 'Stand-on', price: 35000, style: 'standOn', power: 'gas',
    cutWidth: 1.37, topPace: 1, topSpeed: 4.5, effort: 0.8, pregnantFromWeek: PREFERS_RIDING_WEEK, pregnantUntilWeek: RIDING_UNTIL_WEEK,
    blurb: 'Ride it standing. A 54" deck, quick on and off.', hasModel: false, lateGame: false,
  },
  {
    // (Joshua's air-conditioned cab mower: the one Kimberly can still ride late on, GAME_DESIGN.md 3)
    id: 'cloudNine', name: 'Cloud Nine (AC cab)', price: 60000, style: 'riding', power: 'gas',
    cutWidth: 1.52, topPace: 1, topSpeed: 4, effort: 0.5, pregnantFromWeek: RIDING_UNTIL_WEEK, pregnantUntilWeek: FIELD_WORK_STOPS_WEEK,
    blurb: 'A cool, quiet cab. Kimberly can ride it to 36 weeks.', hasModel: false, lateGame: false,
  },
  {
    id: 'zeroTurn72', name: '72" zero-turn', price: 80000, style: 'riding', power: 'gas',
    cutWidth: 1.83, topPace: 1, topSpeed: 5, effort: 0.65, pregnantFromWeek: PREFERS_RIDING_WEEK, pregnantUntilWeek: RIDING_UNTIL_WEEK,
    blurb: 'The biggest zero-turn. Parks and fields.', hasModel: false, lateGame: true,
  },
  {
    // (mows by itself: not field work, so her weeks don't stop it; `pregnantUntilWeek` past full term)
    id: 'robot', name: 'Robot mower', price: 25000, style: 'robot', power: 'battery',
    cutWidth: 0.55, topPace: 1, topSpeed: 0.8, effort: 0, pregnantFromWeek: 0, pregnantUntilWeek: 99,
    blurb: 'Mows by itself while you do other jobs.', hasModel: false, lateGame: true,
  },
  {
    // (a tractor towing three folding decks, 15 feet across: sports fields, the airport's verges)
    id: 'batwing', name: 'Batwing tractor', price: 150000, style: 'tractor', power: 'gas',
    cutWidth: 4.6, topPace: 1, topSpeed: 5, effort: 0.55, pregnantFromWeek: PREFERS_RIDING_WEEK, pregnantUntilWeek: RIDING_UNTIL_WEEK,
    blurb: 'Three folding decks, 15 feet wide. Whole fields.', hasModel: false, lateGame: true,
  },
];

/** Each kind by its id. */
export const MOWER_BY_ID: Readonly<Record<string, MowerKind>> = Object.fromEntries(MOWER_KINDS.map((k) => [k.id, k]));

/** The kind with this id (the reel mower if the id is unknown: an old save never breaks the game). */
export function mowerKind(id: string): MowerKind { return MOWER_BY_ID[id] ?? MOWER_BY_ID.reel; }

/** Is it one you walk behind (pushed or self-propelled), rather than ride or leave to itself? */
export function isWalkBehind(k: MowerKindSpec): boolean { return k.style === 'push' || k.style === 'selfPropelled'; }

/**
 * Can Kimberly use it at `week` weeks pregnant (0: not pregnant)? Only the hard stop counts (see the header): before
 * `pregnantUntilWeek`, and never field work from 36 weeks (the robot excepted: it is not field work).
 */
export function kimberlyCanUse(k: MowerKindSpec, week: number): boolean {
  if (k.style !== 'robot' && week >= FIELD_WORK_STOPS_WEEK) return false;
  return week < k.pregnantUntilWeek;
}
