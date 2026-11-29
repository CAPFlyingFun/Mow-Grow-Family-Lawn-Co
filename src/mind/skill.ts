// ============================================================================
// mind/skill.ts: THE MOWING SKILL (Joshua, 2026-11-28: "maybe both messy at first and it automatically gets better the
// more you do it and level up…. Maybe at first it's all random and no straight lines but have like an automatic
// progression to improve it").
//
// Each of them has a mowing skill, 0 (never mown a lawn) to 1 (a pro), grown by the lawn they mow: every square metre
// cut by their mower, pushed by their mind or by you. It grows fast at first and slower later (the way people learn):
//     skill = 1 - e^(-mown / LEARN)        LEARN 4500 m²: about 8 small lawns to level 5, 30 or so to level 10
// shown as a level, 1 to 10. How the skill shows in how they mow (mowJob.ts `styleFor`):
//     levels 1-3   MESSY: no straight lines, curvy wandering toward the grass, uneven overlaps, bits missed (then
//                  gone back over: the lawn always gets finished)
//     levels 4-6   NEAREST GRASS: heading for the nearest uncut grass, with straight runs that get longer
//     levels 7-10  NEAT: laps round the edge first, then straight stripes, overlaps getting tidier
// ============================================================================

/** Square metres of mowing that bring the skill to 1 - 1/e (63 %). GAME TUNING. */
export const LEARN_M2 = 4500;

export function skillFromMown(m2: number): number { return 1 - Math.exp(-Math.max(0, m2) / LEARN_M2); }
/** The square metres that give a skill (for a Settings override, or a test). */
export function mownForSkill(skill: number): number { return -Math.log(1 - Math.min(0.999, Math.max(0, skill))) * LEARN_M2; }
/** The level, 1 to 10. */
export function levelOf(skill: number): number { return Math.max(1, Math.min(10, 1 + Math.floor(skill * 10))); }
/** The middle of a level's range of skill (a Settings override by level). */
export function skillOfLevel(level: number): number { return (Math.max(1, Math.min(10, Math.round(level))) - 0.5) / 10; }

/** What the levels look like, for the notice (Joshua's own words for it where he has them). */
export function levelWords(level: number): string {
  if (level <= 1) return 'still a bit messy';
  if (level <= 6) return 'getting neater';
  if (level <= 9) return 'neat stripes now';
  return 'a pro';
}

/** The notice the integrator shows when one of them goes up a level ("Kimberly's mowing is getting neater: level 3 🌱"). */
export function levelUpText(name: string, level: number): string {
  const sprout = level >= 10 ? '🏆' : level >= 7 ? '🌿' : '🌱';
  return `${name}'s mowing is ${levelWords(level)}: level ${level} ${sprout}`;
}
