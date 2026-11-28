// ============================================================================
// mind/types.ts: THE MIND'S WORDS: places, time, needs, and everything Kimberly and Mark can choose to do.
//
// COPIED from GDM's mind (Galaxy Defenders: Motherlands, `Game/src/mind/types.ts`, commit 94eec0d) and given lawn work
// (DEVELOPMENT_PLAN.md F: "GDM's mind copied ... renamed and given lawn work: the one you are not playing gets on with
// their day (rest, eat, help, mow)"). GDM's home things (beds, fridges, sofas, the toilet) and its guns are gone: the
// couple's day is out in the yards, so what they choose between is mowing, resting in the shade or on the porch,
// eating and drinking at home, helping the other, a chat, or a moment's pause.
//
// As in GDM, the mind is PLAIN TYPESCRIPT: no three.js, no page, nothing of the game imported. Everything it knows
// of the world comes through the two doors in world.ts (the yards, and one body), so it runs the same in the game and
// in the self-test (selftest.ts).
//
// Units: metres on the ground (x east, z south: the island's own, contracts.ts), yaw in radians (0 faces +z, turning
// toward +x), game time in game seconds and game hours.
// ============================================================================
import type { XZ } from '../game/contracts';

/** A spot on the ground, metres (the contract's own XZ). */
export type Vec2 = XZ;

/** Who a character is: 'kimberly', 'mark' (later staff by their own ids). */
export type ActorId = string;

/**
 * WHO DRIVES A CHARACTER (as GDM):
 *   manual      the player: the mind only watches (their needs and feelings go on), it plans nothing;
 *   autonomous  the mind runs their day (the one you are not playing).
 */
export type ControlMode = 'manual' | 'autonomous';

/** The game clock as the mind needs it: the day, the hour 0..24, and game seconds since the game began. */
export interface GameTime {
  readonly day: number;
  readonly hour: number;
  readonly seconds: number;
}

/**
 * THEIR NEEDS as the mind reads them, from their vitals (GDM's heroineVitals, read by bridge.ts). Bars are 0 empty ..
 * 1 full, as on the vitals card.
 */
export interface NeedsSnapshot {
  /** the food bar (half is a normal stomach) */
  readonly food: number;
  /** the water bar (half is balanced) */
  readonly water: number;
  /** energy 0 exhausted .. 1 rested */
  readonly energy: number;
  /** fatigue 0..1: work builds it, rest takes it away */
  readonly fatigue: number;
  /** stamina now, a share of what their energy allows (1: all of it): pushing a mower runs it down */
  readonly stamina: number;
  /** their mood 0..1 (the vitals' own) */
  readonly mood: number;
  /** asleep now */
  readonly asleep: boolean;
}

/**
 * EVERYTHING THEY CAN CHOOSE TO DO (activities.ts has what each one is):
 *   mow     take their mower and mow a lawn in stripes (the one they started first)
 *   rest    sit in the shade or on the porch until their breath and stamina are back
 *   eat     a meal at home; drink: a drink at home
 *   help    walk over to the other while they work, and stay by them a while
 *   chat    a few words with the other, when both are near and free
 *   idle    a moment's pause (or the walk home when there is nothing else)
 */
export type ActivityId = 'mow' | 'rest' | 'eat' | 'drink' | 'help' | 'chat' | 'idle';

/** How a body is posed: standing, or sat down (resting). */
export type Motion = 'stand' | 'sit';
