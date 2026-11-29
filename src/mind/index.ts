// ============================================================================
// mind/index.ts: THE COUPLE'S MIND, one import (DEVELOPMENT_PLAN.md F, "AI brain 🧠"). Copied from GDM's mind
// (Galaxy Defenders: Motherlands `Game/src/mind/`, commit 94eec0d) and given lawn work: see mind.ts for how a mind
// runs, activities.ts for what it can do, world.ts for its two doors, mowPlan.ts for the stripes, follow.ts for
// following them, and companion.ts for the one you are not playing (what the game wires in).
// v0.10.8 (2026-11-28, Joshua's truck and trailer and his hybrid mowing path): rig.ts (the person and the push mower as
// one, and `rigStep` for the played person's mower), hybridAStar.ts and reedsShepp.ts (getting the rig round things),
// mowJob.ts (the patterns, by skill), coverage.ts (what is cut), skill.ts (messy at first, neater with practice),
// walls.ts and lotWalls.ts (what is solid).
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
export * from './rig';
export * from './walls';
export * from './lotWalls';
export * from './coverage';
export * from './skill';
export { MowJob, RigFollower, styleFor, type MowMode, type MowStyle, type RigNow, type JobOptions } from './mowJob';
export { RigSearch, planWalk, type RigPose } from './hybridAStar';
export { createCompanion, type Companion, type CompanionOptions, type CompanionPerson, type CompanionMower, type CompanionLawn, type Who } from './companion';
