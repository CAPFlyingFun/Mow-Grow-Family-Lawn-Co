// ============================================================================
// types.ts: THE HOME'S WORDS: a spot on the floor, the things in a home and how each is used.
//
// COPIED from GDM's `Game/src/mind/types.ts` (commit c34921a, 2026-11-28): only the part the home needs (Vec2, ActorId,
// Motion, ObjectType, StockKind, ObjectSlot, SmartObject), kept word for word but for three new kinds of thing Mow &
// Grow's home has and GDM's does not: the nursery's CRIB, its CHANGING TABLE (a dresser with a pad on it) and the key
// HOOK by the front door. Kept here, in the home's own folder, so the home never reaches into src/mind/ (stream F's).
// Stream F's mind can read these same shapes: they are GDM's own.
//
// Units: metres on the floor (x across the house, z from its front wall to its back: the HOUSE'S OWN frame, see
// layout.ts), compass yaw in radians (0 faces +z, as `Math.atan2(dx, dz)`).
// ============================================================================

/** A spot on the ground, metres. */
export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

/** Who a character is: 'kimberly', 'mark'. */
export type ActorId = string;

/** HOW A BODY IS POSED to use something: standing at it, sitting on it, lying in it, or sleeping sitting up. */
export type Motion = 'stand' | 'sit' | 'lie' | 'doze';

/** THE KINDS OF THING IN A HOME (GDM's, and the nursery's crib and changing table, and the key hook: Mow & Grow). */
export type ObjectType =
  | 'bed' | 'toilet' | 'shower' | 'sink' | 'fridge' | 'stove' | 'cabinet' | 'counter'
  | 'diningTable' | 'diningChair' | 'sofa' | 'armchair' | 'screen' | 'desk' | 'deskChair' | 'wardrobe'
  | 'window' | 'floorSpot'
  | 'crib' | 'changingTable' | 'keyHook';

/** What a resource in a thing is counted in: meals in the fridge, drinks, snacks in the cabinet. */
export type StockKind = 'meals' | 'drinks' | 'snacks';

/** ONE PLACE TO USE A THING: a double bed has two (one each side), a sofa three seats, a toilet one. */
export interface ObjectSlot {
  /** its name within the thing: 'west', 'seat-2' */
  readonly id: string;
  /** WHERE THE BODY STANDS to start using it (for a seat: just in front of it, facing away, ready to sit back) */
  readonly use: Vec2;
  /** the way the body faces while using it, compass yaw (0 faces +z) */
  readonly facing: number;
  /** where to walk to first, and where to step back to when done (the entry and exit) */
  readonly approach: Vec2;
  /** the pose it is used in */
  readonly motion: Motion;
  /** whose it is (their side of the bed), if anyone's: others use it only when nothing else will do */
  readonly owner?: ActorId;
}

/** A THING IN A HOME and everything the mind needs to know to use it. */
export interface SmartObject {
  readonly id: string;
  readonly type: ObjectType;
  /** for people: "Fridge", "Sofa" */
  readonly name: string;
  /** the room it stands in */
  readonly room: string;
  /** its middle on the floor */
  readonly at: Vec2;
  /** the way its front faces, compass yaw */
  readonly facing: number;
  /** its size on the floor, metres (width across its front, depth front to back): it blocks walking */
  readonly size: { readonly w: number; readonly d: number };
  /** the places it can be used from (at least one) */
  readonly slots: readonly ObjectSlot[];
  /** the food and drink it holds at the start, by item (food.ts) */
  readonly items?: Readonly<Record<string, number>>;
  /** free words for the mind: 'faces-screen', 'quiet' */
  readonly tags?: readonly string[];
  /** the thing it belongs with (a dining chair's table): someone using one may walk through the other's box too */
  readonly partOf?: string;
  /** A CHAIR TUCKED IN AT ITS TABLE (GDM's homeChairs.ts; none in Mow & Grow's home yet). */
  readonly pullsOut?: { readonly side: Vec2 };
}
