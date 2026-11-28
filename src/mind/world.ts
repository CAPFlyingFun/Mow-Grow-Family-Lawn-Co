// ============================================================================
// mind/world.ts: THE MIND'S TWO DOORS: the yards it works in (the lawns that want mowing, home, the shady spots) and the
// body it drives. Both are interfaces only, as GDM's (`Game/src/mind/world.ts`, commit 94eec0d, copied in idea): the
// companion fills them in with the game's own lawns, mowers and the couple's kits (companion.ts), and the self-test
// with its own simple ones (selftest.ts). So the mind runs the same in the game and in a test, and later for staff.
// ============================================================================
import type { ActorId, Motion, Vec2 } from './types';
import type { MowerKindSpec } from '../game/contracts';

/** One lawn as the mind sees it when choosing what to mow. */
export interface LawnView {
  readonly lotId: string;
  /** its middle (for how far away it is) */
  readonly at: Vec2;
  /** share of it cut now, 0..1 */
  readonly cutShare: number;
  /** they have mown some of it already (their plan for it has begun): finished first */
  readonly started: boolean;
  /** the other one is mowing it now */
  readonly otherOnIt: boolean;
}

/** The mower this person has out, as the mind sees it. */
export interface MowerView {
  readonly kind: Pick<MowerKindSpec, 'name' | 'style' | 'pregnantUntilWeek' | 'pregnantFromWeek'>;
  /** they have hold of it now (pushing it, or sat on it) */
  readonly held: boolean;
  /** where its handle (or seat) is */
  readonly at: Vec2;
}

/** The yards, as one mind may use them. */
export interface MindWorld {
  /** the lawns that want mowing now (booked jobs, the couple's own): any not yet done */
  lawns(who: ActorId): readonly LawnView[];
  /** the mower this person has out, or null (none out: Phase 1 has one mower out between them) */
  mower(who: ActorId): MowerView | null;
  /** where they eat and drink (the kitchen door at home) */
  home(): Vec2;
  /** where to sit and rest: the porch, the shade of a tree */
  restSpots(): readonly Vec2[];
  /** where the other one is, and what they are doing (null: not here) */
  other(who: ActorId): { readonly id: ActorId; readonly at: Vec2; readonly mowing: boolean; readonly played: boolean; readonly free: boolean } | null;
  /** Kimberly's week now (0 not pregnant) */
  week(): number;
}

/** What a walk is doing: still going, there, or unable to get there. */
export type MoveStatus = 'moving' | 'arrived' | 'blocked';

/**
 * ONE CHARACTER'S BODY, as the mind drives it. Every call is a wish for this frame; the body does it with the game's own
 * movement (their kit's pace and turning, as when played), and says how it is going.
 */
export interface MindBody {
  readonly id: ActorId;
  position(): Vec2;
  motion(): Motion;
  /** walk toward `to` (pushing the mower if they hold it); 'arrived' within `within` metres (default 0.6) */
  goTo(to: Vec2, within?: number): MoveStatus;
  stopMoving(): void;
  /** sit down where they are or stand up; 'ready' once in that pose */
  pose(motion: Motion): 'changing' | 'ready';
  /** eat and drink this much (millilitres), over `seconds` real seconds */
  consume(foodMl: number, waterMl: number, seconds: number): void;
  /** walk to their mower's handle and take hold: 'holding' once they have it, 'none' if there is no mower */
  takeMower(): 'walking' | 'holding' | 'none';
  /** mow this lawn by its plan (mowPlan.ts), holding the mower: 'done' when the plan is finished */
  mow(lotId: string): 'mowing' | 'done' | 'none';
  /** let go of the mower (left where it is) */
  letGo(): void;
  /** look at a spot (the other's face), or let go (null) */
  lookAt(p: Vec2 | null): void;
}
