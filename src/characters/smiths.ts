// ============================================================================
// smiths.ts: KIMBERLY AND MARK SMITH, as Joshua made them in the Character
// Builder (his export of 2026-11-27: data/characters/smiths-export-2026-11-27.json,
// with her uploaded fabric picture beside it).
//
// data/characters/looks.json is that export as the game wears it. One change, at his word:
//   Kimberly starts at 0 % belly (he saved her at her fullest, 130 %), and so with no milk (see milkForBelly).
// Her pregnancy is his: full term at 130 %, back to 20 % after the birth (`afterBump`), one baby first (twins or
// triplets maybe later).
//
// Their looks are BAKED (public/heroines/kimberly/, mark/): the pictures and shape GDM's fast body wears, made by
// GDM's bake page from these looks (SOURCES.md says how). Re-bake after changing either.
// ============================================================================
import LOOKS_JSON from '../../data/characters/looks.json';
import { LOOKS } from '../../vendor/gdm/src/heroine/looks';
import { LOOK_GEAR } from '../../vendor/gdm/src/heroine/looks/gear';
import type { HeroineLook } from '../../vendor/gdm/src/heroine/heroineLook';

export const KIMBERLY = 'kimberly';
export const MARK = 'mark';
export const SMITH_LOOKS = LOOKS_JSON as unknown as Record<'kimberly' | 'mark', HeroineLook>;

/** Her belly at the start of the story (%). */
export const KIMBERLY_START_BELLY = 0;
/** Her belly at full term (%), and after her baby is born (%): her pregnancy as Joshua set it. */
export const KIMBERLY_FULL_TERM = 130;
export const KIMBERLY_AFTER_BIRTH = 20;

/**
 * HER MILK FOLLOWS HER BELLY (Joshua, 2026-11-27: "starting at 30% belly size is when I would start the milk so at
 * 100% will be at 130% belly size"): none up to 30 %, then rising evenly to full (100) at 130 %.
 * (After the birth it will follow the story instead: nursing, then slowly less. Not yet.)
 */
export function milkForBelly(belly: number): number {
  return Math.round(Math.min(1, Math.max(0, (belly - 30) / 100)) * 100);
}

/**
 * Put the Smiths into GDM's list of looks, so its fast body knows them by name, as they are (GDM gives every woman's
 * look its own Mary's head: these keep their own). And their gear: no holsters and no clip pouches. (GDM's belt and
 * guns are hidden by couple.ts: a lawn-care couple doesn't carry them.)
 */
export function registerSmiths(): void {
  const looks = LOOKS as Record<string, HeroineLook>;
  const gear = LOOK_GEAR as Record<string, unknown>;
  for (const key of [KIMBERLY, MARK] as const) {
    looks[key] = SMITH_LOOKS[key];
    gear[key] = { holsters: [], pouches: false };
  }
}
