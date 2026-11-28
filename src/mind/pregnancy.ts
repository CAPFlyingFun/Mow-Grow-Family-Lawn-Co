// ============================================================================
// mind/pregnancy.ts: KIMBERLY'S WEEKS, TO HER MIND. How far along she is changes what she chooses:
//
//   TIRED SOONER   from 20 weeks her rest comes sooner and lasts longer, a little more each week (by 36 weeks she
//                  stops to rest with a third more stamina left than before she was pregnant).
//   RIDING FROM 30 Joshua, 2026-11-28: "she can do a powered push mower after 28 weeks if needed, but rather riding
//                  after 30 weeks". So from PREFERS_RIDING_WEEK a walk-behind mower appeals to her much less (she
//                  still takes it if it's the only one she has: "if needed"), a riding one as much as ever.
//   NO FIELD WORK FROM 36  Joshua: "she chooses to stop field work at 36 weeks". She does not mow at all.
// The hard gates are the mower shop's own (`kimberlyCanUse`, src/game/mowers/specs.ts), so the mind and the PUSH
// MOWER button always agree: the reel until 28, powered push mowers and the Cloud Nine to 36, other riding mowers to 28.
// ============================================================================
import type { MowerKindSpec } from '../game/contracts';
import { FIELD_WORK_STOPS_WEEK, PREFERS_RIDING_WEEK, isWalkBehind, kimberlyCanUse } from '../game/mowers/specs';
import type { NeedLevels } from './profile';

export { FIELD_WORK_STOPS_WEEK, PREFERS_RIDING_WEEK };

/** Tiredness starts showing from this week. GAME TUNING. */
const TIRED_FROM_WEEK = 20;

/** How far her tiredness has come, 0 (before 20 weeks) .. 1 (36 weeks and on). */
export function tiredShare(week: number): number {
  return Math.min(1, Math.max(0, (week - TIRED_FROM_WEEK) / (FIELD_WORK_STOPS_WEEK - TIRED_FROM_WEEK)));
}

/** Her levels at `week` weeks (0: not pregnant): she rests sooner, and rests longer. */
export function levelsAtWeek(base: NeedLevels, week: number): NeedLevels {
  const t = tiredShare(week);
  if (t <= 0) return base;
  return {
    ...base,
    restBelow: Math.min(0.6, base.restBelow + 0.25 * t),
    restedAt: Math.min(0.95, base.restedAt + 0.1 * t),
    tiredBelow: Math.min(0.6, base.tiredBelow + 0.15 * t),
    // (eating and drinking for two: a little sooner)
    eatBelow: Math.min(0.5, base.eatBelow + 0.08 * t),
    drinkBelow: Math.min(0.55, base.drinkBelow + 0.08 * t),
  };
}

/**
 * Will she mow with this mower at `week` weeks, and how much does it appeal (1 as ever; less a walk-behind from 30
 * weeks; 0 no)? With the reason, for the decision log.
 */
export function mowerAppeal(kind: Pick<MowerKindSpec, 'style' | 'pregnantUntilWeek' | 'pregnantFromWeek'>, week: number): { appeal: number; why: string } {
  if (week <= 0) return { appeal: 1, why: '' };
  if (week >= FIELD_WORK_STOPS_WEEK) return { appeal: 0, why: `${Math.floor(week)} weeks: no field work` };
  if (!kimberlyCanUse(kind as MowerKindSpec, week)) return { appeal: 0, why: `${Math.floor(week)} weeks: not this mower` };
  if (week >= PREFERS_RIDING_WEEK && isWalkBehind(kind as MowerKindSpec)) return { appeal: 0.45, why: `${Math.floor(week)} weeks: would rather ride` };
  return { appeal: 1 - 0.2 * tiredShare(week), why: '' };
}
