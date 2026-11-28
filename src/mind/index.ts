// ============================================================================
// mind/index.ts: THE COUPLE'S MIND, one import (DEVELOPMENT_PLAN.md F, "AI brain 🧠"). Copied from GDM's mind
// (Galaxy Defenders: Motherlands `Game/src/mind/`, commit 94eec0d) and given lawn work: see mind.ts for how a mind
// runs, activities.ts for what it can do, world.ts for its two doors, mowPlan.ts for the stripes, follow.ts for
// following them, and companion.ts for the one you are not playing (what the game wires in).
// ============================================================================
export * from './types';
export * from './traits';
export * from './profile';
export * from './pregnancy';
export * from './emotions';
export * from './memory';
export * from './world';
export * from './activities';
export * from './mind';
export * from './random';
export * from './mowPlan';
export * from './follow';
export * from './bridge';
export { createCompanion, type Companion, type CompanionOptions, type CompanionPerson, type CompanionMower, type CompanionLawn, type Who } from './companion';
