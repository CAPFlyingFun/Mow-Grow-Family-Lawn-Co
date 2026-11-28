// ============================================================================
// tuning.ts: EVERY NUMBER OF THE BUSINESS IN ONE PLACE (prices, weeks, knocking, stars, tips).
//
// The rest of the economy (jobs.ts, quality.ts, wallet.ts, the clock) reads its numbers from here and nowhere else, so
// tuning the game on Joshua's phone means changing this one file: "a 5★ lawn is too hard" is a change to STARS, "the
// neighbours say no too often" a change to KNOCK. Where a number came from Joshua it says so, with the date.
// ============================================================================

export const TUNING = {
  // ---- PRICE (Joshua, 2026-11-28: "keep these prices"; GAME_DESIGN.md 5) ----
  /** Dollars a square metre of lawn. */
  perSquareMetre: 0.2,
  /** Dollars just for coming out (the call-out). */
  callOut: 5,

  // ---- HOW OFTEN (Joshua, 2026-11-28: "lawns need mowing weekly", in game time) ----
  /** Game hours from a lawn being done to it being due again (a week). */
  repeatHours: 7 * 24,

  // ---- A JOB'S LIFE ----
  /** A job counts as done once this share of the lawn is mown (GAME_DESIGN.md 5: "done at 95 % mown"). */
  doneAt: 0.95,
  /**
   * Once past `doneAt`, the job is paid when the mowing stops for this many real seconds (or the lawn is all but
   * perfect, `perfectAt`): the moment to tidy the last patches and earn a better coverage score, without waiting long.
   */
  finishGraceSeconds: 3,
  perfectAt: 0.995,
  /** A job's timer stops counting while nothing new has been cut for this long (a drink, walking away to knock). */
  idleGraceSeconds: 20,

  // ---- KNOCKING ON DOORS (GAME_DESIGN.md 5: "door-knocking and flyers early") ----
  knock: {
    /** How close to a lot's `entry` (metres) the KNOCK prompt shows. */
    reach: 2.5,
    /** The chance a neighbour says yes with no reputation yet. */
    baseChance: 0.6,
    /** Each star of reputation above 3 adds this much (and below 3 takes it away). */
    perStar: 0.1,
    /** The chance never goes outside these. */
    minChance: 0.3,
    maxChance: 0.95,
  },

  // ---- REPUTATION: the average of the latest stars (paying neighbours only: the couple's own lawn does not count) ----
  reputationJobs: 8,
  /** After a poor job, the chance the customer stops booking you (by stars; missing = never). "Repeat bookings". */
  dropChance: { 1: 0.5, 2: 0.15 } as Readonly<Record<number, number>>,

  // ---- THE STARS (Joshua, 2026-11-28: customers judge "coverage, neatness, stripes, speed and care") ----
  quality: {
    /** How much each part counts toward the score (they add up to 1). */
    weights: { coverage: 0.25, stripes: 0.25, speed: 0.25, care: 0.25 },
    /** Coverage scores 0 at this share mown and 1 at all of it (a job ends at 95 %, which scores half). */
    coverageFrom: 0.9,
    /** The time a lawn should take, real seconds: area / (cut width x walkSpeed) x timeFactor. */
    walkSpeed: 1.1, // (GDM's walking pace, m/s: vendor/gdm/src/input/pace.ts PACES)
    timeFactor: 1.4, // (turning at the ends, overlap, the edges)
    /** Taking the expected time scores 1; each time over it costs this share of the speed score (2x expected: 0.5). */
    slowCost: 0.5,
    /** Each damage event (over a flower bed, into a pot) takes this much off the care score. */
    perDamage: 0.34,
    /** Score needed for 2, 3, 4 and 5 stars (below the first: 1 star). */
    stars: [0.3, 0.5, 0.7, 0.86] as readonly number[],
  },
  /** What is paid of the price, by stars (Joshua, 2026-11-28: poor work pays less; missing = all of it). */
  payShare: { 1: 0.6, 2: 0.85, 3: 1, 4: 1, 5: 1 } as Readonly<Record<number, number>>,
  /** Tip, as a share of the price, by stars (brief: 0 % at 3★ up to 25 % at 5★). */
  tipShare: { 1: 0, 2: 0, 3: 0, 4: 0.12, 5: 0.25 } as Readonly<Record<number, number>>,

  // ---- THE CLOCK (GAME_DESIGN.md 6) ----
  clock: {
    /** Game hours for each real second: Fast (1 game hour a real minute: a 24-minute day), Relaxed (a 60-minute day),
     *  Real (one hour an hour). */
    hoursPerSecond: { fast: 1 / 60, relaxed: 24 / 3600, real: 1 / 3600 },
    /** The first morning: Day 0, 7:00 am. */
    startHour: 7,
    /** Hawaiʻi time: UTC−10, no daylight saving. */
    hstOffsetHours: -10,
    /** Away from the game, time runs on at the mode's rate, but no more than this many REAL hours of it (idle cap). */
    offlineCapRealHours: 8,
    /** A gap shorter than this (real seconds) is not "away" (a phone call, the app switcher). */
    awayAtLeastSeconds: 30,
  },

  // ---- THE SAVE ----
  save: {
    /** A change is written this long after it happens (real ms): many changes at once make one write. */
    batchMs: 1000,
    /** The clock is saved this often (real seconds) even when nothing else changes. */
    clockEverySeconds: 15,
    /** The money's ledger keeps this many latest entries. */
    ledgerEntries: 50,
  },
} as const;

/** What a lawn of `area` square metres costs (whole dollars). */
export function priceFor(area: number): number {
  return Math.round(Math.max(0, area) * TUNING.perSquareMetre + TUNING.callOut);
}
