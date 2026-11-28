// ============================================================================
// mind/profile.ts: WHO A CHARACTER IS, to their mind: personality, the levels at which each need moves them, their day's
// shape, what they like doing, and how tiring work is for them.
//
// COPIED in shape from GDM's mind (`Game/src/mind/profile.ts`, commit 94eec0d: Mary and John Fisher), with Kimberly and
// Mark Smith instead, and the levels a working day in the yards needs (when to stop and rest, when to go back to it).
// A profile is PLAIN DATA (JSON-able), as in GDM, so staff can have their own later.
//
// Every number is a share of the vitals card's bars (0 empty .. 1 full) unless it says otherwise. GAME TUNING: first
// guesses, to tune by watching them on Joshua's phone.
// ============================================================================
import type { ActivityId, ActorId } from './types';
import type { Traits } from './traits';

/** When each need moves them, and how far they take it. */
export interface NeedLevels {
  /** they go home to eat below this on the food bar (GDM: 30%) */
  readonly eatBelow: number;
  /** they go home to drink below this on the water bar (GDM: 40%) */
  readonly drinkBelow: number;
  /**
   * STAMINA: below `restBelow` a rest in the shade appeals enough to stop mowing; rested, they go back to it once
   * their stamina is over `restedAt` (two numbers, so they do not flick between the two at one level).
   */
  readonly restBelow: number;
  readonly restedAt: number;
  /** energy (the day's tiredness): below this mowing appeals less and less, and a long rest more */
  readonly tiredBelow: number;
}

/** Their day's usual shape, hours of the day (0..24). */
export interface Habits {
  /** they work between these hours (outside them they keep near home) */
  readonly workFrom: number;
  readonly workUntil: number;
  /** their usual meal times (a meal is more likely near them) */
  readonly meals: readonly number[];
}

/** The feelings they tend back toward when nothing is happening (emotions.ts), 0..1. */
export interface EmotionBase {
  readonly happiness: number;
  readonly stress: number;
  readonly comfort: number;
}

/** A CHARACTER'S PROFILE. */
export interface CharacterProfile {
  readonly id: ActorId;
  readonly name: string;
  /** their partner, if they have one: time together matters more (affectionate) */
  readonly partnerId?: ActorId;
  readonly traits: Traits;
  readonly needs: NeedLevels;
  readonly habits: Habits;
  /** how much they like each activity (1 as anyone; 1.4 a favourite; 0.6 not much) */
  readonly likes: Readonly<Partial<Record<ActivityId, number>>>;
  readonly base: EmotionBase;
  /** pregnant (Kimberly): her weeks change her levels (pregnancy.ts) */
  readonly canBePregnant?: boolean;
}

/** Anyone's levels (GDM's table for food and water; the rest Mow & Grow's own). */
export const DEFAULT_NEEDS: NeedLevels = {
  eatBelow: 0.3, drinkBelow: 0.4,
  restBelow: 0.3, restedAt: 0.8,
  tiredBelow: 0.35,
};

/**
 * KIMBERLY SMITH. A FIRST GUESS for Joshua to change: hard-working and neat (the lawns are her pride), very
 * affectionate and social, disciplined about meals. Her pregnancy (pregnancy.ts) moves her levels as the weeks go on.
 */
export const KIMBERLY_PROFILE: CharacterProfile = {
  id: 'kimberly',
  name: 'Kimberly Smith',
  partnerId: 'mark',
  traits: { hardWorking: 0.7, active: 0.5, foodLover: 0.5, disciplined: 0.6, social: 0.7, affectionate: 0.8, neat: 0.8 },
  needs: DEFAULT_NEEDS,
  habits: { workFrom: 7, workUntil: 18, meals: [7, 12, 18] },
  likes: { mow: 1.1, chat: 1.3, help: 1.2, rest: 1.0 },
  base: { happiness: 0.7, stress: 0.12, comfort: 0.5 },
  canBePregnant: true,
};

/**
 * MARK SMITH. A FIRST GUESS too: very hard-working and active (he'd rather finish the lawn than stop), less neat,
 * a food lover; affectionate, so he goes over to help Kimberly when he has nothing of his own to mow.
 */
export const MARK_PROFILE: CharacterProfile = {
  id: 'mark',
  name: 'Mark Smith',
  partnerId: 'kimberly',
  traits: { hardWorking: 0.85, active: 0.7, foodLover: 0.7, disciplined: 0.5, social: 0.5, affectionate: 0.7, neat: 0.5 },
  needs: { ...DEFAULT_NEEDS, restBelow: 0.25 },
  habits: { workFrom: 6.5, workUntil: 18.5, meals: [6.5, 12.5, 18.5] },
  likes: { mow: 1.3, help: 1.1, chat: 1.0, rest: 0.9 },
  base: { happiness: 0.7, stress: 0.1, comfort: 0.5 },
};

/** The profiles the game knows, by id. */
export const PROFILES: Readonly<Record<ActorId, CharacterProfile>> = { kimberly: KIMBERLY_PROFILE, mark: MARK_PROFILE };
