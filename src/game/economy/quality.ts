// ============================================================================
// quality.ts: HOW A CUSTOMER GRADES A JOB, 1 to 5 ⭐, and what they pay for it.
//
// Joshua, 2026-11-28: customers judge "coverage, neatness, stripes, speed and care". Each becomes a score from 0 to 1:
//   coverage   how much of the lawn was mown when the job ended (LawnPatch.cutShare): 95 % (where a job ends) scores
//              a half, every last patch tidied up counts toward 1 (TUNING.quality.coverageFrom)
//   stripes    neatness and stripes together: the lawn's own `stripeScore` (straight, parallel, overlapping passes)
//   speed      the time it took against the time it should take: area / (cut width x walking pace) x a factor for the
//              turns and edges. On time or quicker scores 1; twice as long scores 0.5; and so on down
//   care       1, less a third for each thing damaged (a flower bed run over, a pot knocked: `recordDamage`)
// The four are weighed (TUNING.quality.weights) into one score, and the score into stars (TUNING.quality.stars).
//
// PAY = the price (less for poor work: 60 % at 1★, 85 % at 2★, Joshua 2026-11-28: TUNING.payShare), plus a tip by stars
// (0 % at 3★, up to 25 % at 5★: TUNING.tipShare).
// REPUTATION = the average of the latest stars (TUNING.reputationJobs); it makes neighbours likelier to say yes.
//
// All pure functions with every number in tuning.ts, so they can be tried and tuned without the game.
// ============================================================================

import { TUNING } from './tuning';

const Q = TUNING.quality;

/** What is known about a finished job. */
export interface JobFacts {
  /** Lawn area, m². */
  area: number;
  /** Share mown at the end, 0..1. */
  coverage: number;
  /** The lawn's stripe score at the end, 0..1. */
  stripes: number;
  /** Real seconds spent mowing it (breaks left out: jobs.ts). */
  seconds: number;
  /** The mower's cut width, metres. */
  cutWidth: number;
  /** Things damaged. */
  damage: number;
}

/** The four scores, the whole, and the stars. */
export interface Grade {
  coverage: number;
  stripes: number;
  speed: number;
  care: number;
  score: number;
  stars: number;
  /** The time it should have taken (real seconds). */
  expectedSeconds: number;
}

const clamp01 = (v: number) => (v > 1 ? 1 : v > 0 ? v : 0);

/** The time a lawn should take, real seconds. */
export function expectedSeconds(area: number, cutWidth: number): number {
  return (Math.max(0, area) / (Math.max(0.05, cutWidth) * Q.walkSpeed)) * Q.timeFactor;
}

/** Grade a job (see the top). */
export function gradeJob(f: JobFacts): Grade {
  const expected = expectedSeconds(f.area, f.cutWidth);
  const coverage = clamp01((f.coverage - Q.coverageFrom) / (1 - Q.coverageFrom));
  const stripes = clamp01(f.stripes);
  // (on time scores 1; each whole "expected time" over it costs slowCost: 2x is 0.5, 3x is 0)
  const over = f.seconds > expected && expected > 0 ? f.seconds / expected - 1 : 0;
  const speed = clamp01(1 - over * Q.slowCost);
  const care = clamp01(1 - Math.max(0, f.damage) * Q.perDamage);
  const w = Q.weights;
  const score = coverage * w.coverage + stripes * w.stripes + speed * w.speed + care * w.care;
  return { coverage, stripes, speed, care, score, stars: starsFor(score), expectedSeconds: expected };
}

/** A score (0..1) as 1..5 stars. */
export function starsFor(score: number): number {
  let stars = 1;
  for (const at of Q.stars) if (score >= at) stars++;
  return stars;
}

/** What is paid of `price` for `stars` (whole dollars). */
export function payFor(price: number, stars: number): number {
  return Math.round(price * (TUNING.payShare[Math.round(stars)] ?? 1));
}

/** The tip for `stars` on a job of `price` (whole dollars). */
export function tipFor(price: number, stars: number): number {
  return Math.round(price * (TUNING.tipShare[Math.round(stars)] ?? 0));
}

/** The average of the latest stars (null: none yet). */
export function reputation(recent: readonly number[]): number | null {
  const last = recent.slice(-TUNING.reputationJobs);
  if (!last.length) return null;
  return last.reduce((a, b) => a + b, 0) / last.length;
}

/** The chance a knock wins a customer, with this reputation (null: none yet). */
export function knockChance(rep: number | null): number {
  const k = TUNING.knock;
  const c = k.baseChance + (rep === null ? 0 : (rep - 3) * k.perStar);
  return Math.min(k.maxChance, Math.max(k.minChance, c));
}

/** "⭐⭐⭐⭐". */
export function starText(stars: number): string { return '⭐'.repeat(Math.max(0, Math.min(5, Math.round(stars)))); }
