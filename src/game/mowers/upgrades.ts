// ============================================================================
// upgrades.ts: UPGRADING A MOWER, HILL CLIMB RACING STYLE, and what each upgrade does to it.
//
// Every mower has the same five TRACKS (contracts.ts `UpgradeTrack`), each with 10 LEVELS, bought one at a time, as Hill
// Climb Racing upgrades a car's engine, suspension, tyres and 4WD (GAME_DESIGN.md 7, approved 2026-11-27):
//   engine   speed: the fastest pace you can push it at, or how fast it drives         (reel: its GEARS)
//   blades   cut width: a little wider each level                                         (reel: its REEL)
//   deck     cut quality: a cleaner, more even cut (a bonus for A's quality score)
//   tires    grip: steeper slopes, and a little easier to push
//   fuel     how long it runs: a bigger tank / battery; the corded one's CORD gets longer; the reel mower's BEARINGS
//            make it easier to push
//
// PRICES: level 1 costs 5 % of the mower's price, each level 40 % more than the last (Joshua, 2026-11-28: upgrades "cost
// more, to keep it engaging"). So one track all the way to 10 costs about 3.5 times the mower, all five about 17 times:
// the reel mower's levels are priced as if it were worth FREE_MOWER_VALUE, or they would all be free.
// SELLING pays back half the mower's price and half of what its upgrades cost; TRADING IN 60 % and half.
//
// Everything here is PURE (numbers in, numbers out: no screen, no saving), so it can be checked on its own
// (selftest.ts) and the same sums drive the shop, the models and later the staff's mowers. All the numbers to tune are
// at the top.
// ============================================================================
import type { MowerKindSpec, UpgradeTrack } from '../contracts';
import { type MowerKind, type MowerPower, isWalkBehind } from './specs';

// ---- TUNE HERE ----------------------------------------------------------------------------------------------------
/** Levels on each track. */
export const UPGRADE_LEVELS = 10;
/** Level 1's price, as a share of the mower's price (Joshua: 5 %). */
export const FIRST_LEVEL_SHARE = 0.05;
/** Each level costs this many times the last (Joshua: 40 % more). */
export const LEVEL_GROWTH = 1.4;
/** The free reel mower's upgrades are priced as if it cost this ($): level 1 is then $15. */
export const FREE_MOWER_VALUE = 300;
/** Selling: this share of the price back, and this share of the upgrades' cost. Trading in: a better share of the price. */
export const SELL_PRICE_SHARE = 0.5;
export const TRADE_IN_PRICE_SHARE = 0.6;
export const UPGRADES_RETURN_SHARE = 0.5;
/** Each ENGINE level: this much faster (a share: 0.04 is 4 %, so level 10 is 40 % faster). */
export const ENGINE_PER_LEVEL = 0.04;
/** Pushed: never past a sprint (GDM's pace 4). */
export const MAX_PACE = 4;
/** Each BLADES level: this much wider a cut (level 10: 25 % wider). */
export const BLADES_PER_LEVEL = 0.025;
/** Each DECK level: this much added to the cut's quality (0..1: level 10 gives +0.25 for A's quality score). */
export const DECK_PER_LEVEL = 0.025;
/** Each TIRES level: this many degrees more slope it holds, and this share less effort. */
export const TIRES_SLOPE_PER_LEVEL = 1.5;
export const TIRES_EFFORT_PER_LEVEL = 0.015;
/** The steepest slope (degrees) each style mows before upgrades: a walk-behind goes up a bank a rider can't. */
export const BASE_SLOPE_DEG = { walk: 18, ride: 15 };
/** Each FUEL level: this much longer a run (a share). The reel mower's BEARINGS: this share less effort a level. */
export const FUEL_PER_LEVEL = 0.12;
export const BEARINGS_EFFORT_PER_LEVEL = 0.03;
/** How long a full tank / charge mows before upgrades (real minutes of mowing; A's clock may turn these into game time). */
export const BASE_RUNTIME_MINUTES: Readonly<Record<MowerPower, number>> = { manual: Infinity, corded: Infinity, gas: 60, battery: 45 };
/** The corded mower's cord (metres), and each CORD level's extra length. */
export const BASE_CORD_M = 15;
export const CORD_PER_LEVEL_M = 2.5;
/** Effort never drops below this: walking behind one is at least a walk; riding is never quite nothing. */
export const MIN_EFFORT_WALKING = 1;
export const MIN_EFFORT_RIDING = 0.3;
// --------------------------------------------------------------------------------------------------------------------

/** The tracks, in the shop's order. */
export const TRACKS: readonly UpgradeTrack[] = ['engine', 'blades', 'deck', 'tires', 'fuel'];

/** No upgrades yet. */
export function noLevels(): Record<UpgradeTrack, number> { return { engine: 0, blades: 0, deck: 0, tires: 0, fuel: 0 }; }

/** A track's name on this mower (the reel mower has gears and bearings, not an engine and a fuel tank). */
export function trackName(track: UpgradeTrack, power: MowerPower): string {
  switch (track) {
    case 'engine': return power === 'manual' ? 'Gears' : power === 'gas' ? 'Engine' : 'Motor';
    case 'blades': return power === 'manual' ? 'Reel blades' : 'Blades';
    case 'deck': return 'Deck';
    case 'tires': return 'Tires';
    case 'fuel': return power === 'manual' ? 'Bearings' : power === 'corded' ? 'Cord' : power === 'gas' ? 'Fuel tank' : 'Battery';
  }
}

/** What a track does, in a few words (the shop's row). */
export function trackDoes(track: UpgradeTrack, power: MowerPower): string {
  switch (track) {
    case 'engine': return 'faster';
    case 'blades': return 'wider cut';
    case 'deck': return 'cleaner cut';
    case 'tires': return 'grip on slopes';
    case 'fuel': return power === 'manual' ? 'easier to push' : power === 'corded' ? 'longer cord' : 'runs longer';
  }
}

/** A price as the shop shows it: whole dollars, rounded to $5 past $100 and to $10 past $1,000 (tidier numbers). */
export function roundPrice(dollars: number): number {
  if (dollars < 100) return Math.max(1, Math.round(dollars));
  if (dollars < 1000) return Math.round(dollars / 5) * 5;
  return Math.round(dollars / 10) * 10;
}

/** What one level (1..10) of any track costs on this kind of mower. */
export function upgradeCost(kind: MowerKindSpec, level: number): number {
  const value = kind.price > 0 ? kind.price : FREE_MOWER_VALUE;
  return roundPrice(value * FIRST_LEVEL_SHARE * Math.pow(LEVEL_GROWTH, level - 1));
}

/** All its upgrades have cost so far (the sum of every level bought on every track). */
export function upgradesSpent(kind: MowerKindSpec, levels: Readonly<Record<UpgradeTrack, number>>): number {
  let sum = 0;
  for (const t of TRACKS) for (let l = 1; l <= (levels[t] ?? 0); l++) sum += upgradeCost(kind, l);
  return sum;
}

/** What selling it pays: half its price and half its upgrades. */
export function sellValue(kind: MowerKindSpec, levels: Readonly<Record<UpgradeTrack, number>>): number {
  return Math.round(kind.price * SELL_PRICE_SHARE + upgradesSpent(kind, levels) * UPGRADES_RETURN_SHARE);
}

/** What trading it in takes off a new one: 60 % of its price and half its upgrades. */
export function tradeInValue(kind: MowerKindSpec, levels: Readonly<Record<UpgradeTrack, number>>): number {
  return Math.round(kind.price * TRADE_IN_PRICE_SHARE + upgradesSpent(kind, levels) * UPGRADES_RETURN_SHARE);
}

/**
 * A MOWER AS IT IS NOW: its kind's numbers with its upgrades worked in. It has every field of the contract's
 * MowerKindSpec (so it can stand in for one: game.ts reads `kind.topPace`, `kind.effort`, `kind.cutWidth`...), plus
 * what the upgrades add. Its fields are changed in place when it is upgraded (`applyLevels`), so whoever holds it sees
 * the new numbers without asking again.
 */
export interface MowerStats extends MowerKindSpec {
  cutWidth: number;
  topPace: number;
  topSpeed: number;
  effort: number;
  readonly power: MowerPower;
  /** Added to the cut's quality (0 .. 0.25): the deck upgrade. */
  quality: number;
  /** The steepest slope it mows (degrees). */
  slopeLimitDeg: number;
  /** How long it mows on a tank or a charge (real minutes; Infinity: no fuel). */
  runtimeMinutes: number;
  /** The corded mower's cord (metres; Infinity for the rest). */
  cordLength: number;
}

/** A fresh MowerStats for this kind at these levels. */
export function mowerStats(kind: MowerKind, levels: Readonly<Record<UpgradeTrack, number>>): MowerStats {
  const s: MowerStats = {
    ...kind, quality: 0, slopeLimitDeg: 0, runtimeMinutes: 0, cordLength: Infinity,
  };
  applyLevels(s, kind, levels);
  return s;
}

/** Work these levels into `s` (in place: see MowerStats), starting again from the kind's own numbers. */
export function applyLevels(s: MowerStats, kind: MowerKind, levels: Readonly<Record<UpgradeTrack, number>>): void {
  const lv = (t: UpgradeTrack) => Math.max(0, Math.min(UPGRADE_LEVELS, levels[t] ?? 0));
  const walk = isWalkBehind(kind);
  // engine: faster (pushed: a higher pace ceiling, never past a sprint; driven: a higher top speed)
  const faster = 1 + lv('engine') * ENGINE_PER_LEVEL;
  s.topPace = walk ? Math.min(MAX_PACE, kind.topPace * faster) : kind.topPace;
  s.topSpeed = kind.topSpeed * faster;
  // blades: a wider cut
  s.cutWidth = kind.cutWidth * (1 + lv('blades') * BLADES_PER_LEVEL);
  // deck: a cleaner cut
  s.quality = lv('deck') * DECK_PER_LEVEL;
  // tires: steeper slopes, a little less effort
  s.slopeLimitDeg = (walk ? BASE_SLOPE_DEG.walk : BASE_SLOPE_DEG.ride) + lv('tires') * TIRES_SLOPE_PER_LEVEL;
  let effort = kind.effort * (1 - lv('tires') * TIRES_EFFORT_PER_LEVEL);
  // fuel: a longer run, a longer cord, or (the reel mower) bearings that make it easier to push
  const fuel = lv('fuel');
  s.runtimeMinutes = BASE_RUNTIME_MINUTES[kind.power] * (1 + fuel * FUEL_PER_LEVEL);
  s.cordLength = kind.power === 'corded' ? BASE_CORD_M + fuel * CORD_PER_LEVEL_M : Infinity;
  if (kind.power === 'manual') effort *= 1 - fuel * BEARINGS_EFFORT_PER_LEVEL;
  // (the robot does all the work: no effort at all, whatever its tyres)
  s.effort = kind.effort === 0 ? 0 : Math.max(walk ? MIN_EFFORT_WALKING : MIN_EFFORT_RIDING, effort);
}
