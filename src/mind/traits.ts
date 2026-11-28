// ============================================================================
// mind/traits.ts: PERSONALITY: the traits a character can have, each 0 (not at all) to 1 (very).
//
// COPIED from GDM's mind (`Game/src/mind/traits.ts`, commit 94eec0d), the list given lawn work. As in GDM (Joshua's
// brief there: "Traits should influence activity priorities, preferences and thresholds rather than forcing identical
// behavior every time"), a trait never forces anything: it scales how much an activity appeals (activities.ts).
// Later, hired staff get rolled traits (`randomTraits`), so each worker has their own ways (DEVELOPMENT_PLAN.md F, Staff).
// ============================================================================

/** The traits, and what each one does in the mind (activities.ts). */
export const TRAITS = {
  hardWorking: 'Gets the lawn done: mowing appeals more, rests later and shorter.',
  active: 'Restless when kept still; pushes a mower at a brisker pace.',
  foodLover: 'Enjoys meals more; a little hungrier for them.',
  disciplined: 'Keeps to the job and to meal times; less chance in their choices.',
  social: 'Seeks a chat; lonely sooner.',
  affectionate: 'Seeks time with their partner: goes over to help them more.',
  neat: 'Proud of straight stripes and a clean edge (later: slower, tidier work).',
} as const;

export type Trait = keyof typeof TRAITS;
export const TRAIT_NAMES = Object.keys(TRAITS) as Trait[];

/** A character's traits: every trait 0..1 (left out: 0). */
export type Traits = Readonly<Partial<Record<Trait, number>>>;

/** A trait's strength, 0..1 (0 if they do not have it). */
export function trait(traits: Traits, name: Trait): number {
  const v = traits[name];
  return v === undefined || !Number.isFinite(v) ? 0 : Math.min(1, Math.max(0, v));
}

/** ROLLED TRAITS for a new character (staff later): each 0..1, most of them mild, a few strong (as GDM). */
export function randomTraits(rng: () => number): Traits {
  const out: Partial<Record<Trait, number>> = {};
  for (const name of TRAIT_NAMES) out[name] = Math.round(Math.pow(rng(), 1.6) * 100) / 100;
  return out;
}
