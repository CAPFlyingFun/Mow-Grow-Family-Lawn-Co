// ============================================================================
// contracts.ts: HOW THE GAME'S PARTS TALK TO EACH OTHER (DEVELOPMENT_PLAN.md, section 4).
//
// Phase 1 is built by four work streams at once, each in its own folder:
//   A  game core & economy   src/game/core/, src/game/economy/   wallet, save, game clock, customers, jobs, quality
//   B  mowers & the shop     src/game/mowers/                     the mower list, models, upgrades, buy / sell / trade
//   D  houses, lots, yards   src/world/lots/                      the street, its houses, each yard's lawn outline
//   E  landscaping & grass   src/world/flora/, src/game/grass/    GDM's plants, lawns of any shape, grass at scale
// A stream never reaches into another's folder: it uses only what is declared here. The integrator (the main session)
// owns this file, src/game/game.ts (where the parts are joined) and src/main.ts; a change here is asked for, not made.
//
// Positions are the island's own metres (x east, z south, y up: the floating origin is main.ts's business, never a
// stream's). Angles are a body's yaw: 0 faces +z, turning toward +x. Times are GAME hours unless named otherwise.
// ============================================================================
import type * as THREE from 'three';

// ---------------------------------------------------------------------------------------------------------- A: core

/** The money (one purse for now; the business's and the couple's are kept apart later). */
export interface Wallet {
  readonly money: number;
  canAfford(amount: number): boolean;
  /** Take `amount` if there is enough (true), or nothing (false). `why` goes in the ledger ("Gas push mower"). */
  spend(amount: number, why: string): boolean;
  earn(amount: number, why: string): void;
  /** Told after every change. */
  onChange(listener: (money: number) => void): void;
}

/** THE GAME CLOCK (GAME_DESIGN.md 6): Fast (a 24-minute day), Relaxed (about an hour), Real Hawaiʻi time. */
export type ClockMode = 'fast' | 'relaxed' | 'real';
export interface Clock {
  /** Game hours since the game began (never goes back). */
  readonly hours: number;
  /** Day number (0 the first) and the hour of that day (0..24). */
  readonly day: number;
  readonly hourOfDay: number;
  /** How many game hours pass in one real second now. */
  readonly hoursPerSecond: number;
  mode: ClockMode;
}

/** THE SAVE: each part keeps its own piece of one saved game, under its own key. */
export interface SaveStore {
  /**
   * Keep a piece: `write` gives what to save (plain JSON), `read` is handed what was saved (undefined on a new game)
   * once, at once if the save is already loaded.
   */
  register<T>(key: string, write: () => T, read: (data: T | undefined) => void): void;
  /** Something changed: save soon (the store batches it). */
  dirty(): void;
}

// ---------------------------------------------------------------------------------------------------------- D: lots

/** A ring of points (world x, z), going round once, not closed (the last joins the first). */
export type Ring = ReadonlyArray<readonly [number, number]>;

/** One lawn of a yard: its outline, and what is in it that is not lawn (beds, paths, a tree's ring, the house). */
export interface LawnOutline {
  readonly outer: Ring;
  readonly holes: readonly Ring[];
}

export type LotKind = 'home' | 'cottage' | 'beach' | 'family' | 'church' | 'park';

/** One property along a street. */
export interface Lot {
  readonly id: string;
  readonly kind: LotKind;
  /** Who lives there ("The Akanas", "Mrs. Lee"); the couple's own: "Home". */
  readonly owner: string;
  /** Its middle, and the way its front faces (toward the street). */
  readonly center: { readonly x: number; readonly z: number };
  readonly frontYaw: number;
  /** Where you arrive (the end of its driveway, by the street). */
  readonly entry: { readonly x: number; readonly z: number };
  /** Its lawns (front, back, side...). */
  readonly lawns: readonly LawnOutline[];
  /** All its lawn, square metres (outer less holes). */
  readonly lawnArea: number;
  /** What a mower must not go through (the house, fences, trees' trunks): circles, world metres. Kept off. */
  readonly obstacles: ReadonlyArray<{ readonly x: number; readonly z: number; readonly r: number }>;
  /** Where its trees go (E plants them): trunk spot, the mulch ring left in the lawn, the trunk's radius. */
  readonly trees?: ReadonlyArray<{ readonly x: number; readonly z: number; readonly ring: number; readonly trunk: number }>;
}

/** The street(s) D builds: its lots, and the group that draws them (houses, driveways, fences). */
export interface LotProvider {
  readonly lots: readonly Lot[];
  readonly group: THREE.Object3D;
  /** Each frame: what is near the camera drawn in detail, the rest simple. */
  update(camera: THREE.Camera): void;
}

// --------------------------------------------------------------------------------------------------------- E: grass

/** One lawn's grass: cut by mowers, growing by game time. */
export interface LawnPatch {
  readonly lotId: string;
  readonly area: number;
  /** Is this spot on the lawn (with `margin` metres round it)? */
  contains(x: number, z: number, margin?: number): boolean;
  /**
   * A blade `width` metres wide swept from (x0, z0) to (x1, z1) this frame, cutting to `height` (0..1 of the lawn's
   * mown height; 1 normal): returns how many square metres were newly cut.
   */
  cut(x0: number, z0: number, x1: number, z1: number, width: number): number;
  /** Share of the lawn cut now (0..1). */
  readonly cutShare: number;
  /** How even the stripes are (0..1: 1 straight, parallel, each pass overlapping the last a little). For quality. */
  readonly stripeScore: number;
  /** Grow for `hours` game hours (a cut lawn is long again after a week: GAME_DESIGN.md 5). */
  grow(hours: number): void;
  /** As if last mown `hours` ago (a saved game). */
  mownAgo(hours: number): void;
}

/** E's grass: lawns of any shape, and drawing them all cheaply. */
export interface Grass {
  makeLawn(lotId: string, outline: LawnOutline, ground: (x: number, z: number) => number): LawnPatch;
  readonly group: THREE.Object3D;
  /** Each frame: wind, near lawns in tufts, far lawns flat. */
  update(dtSeconds: number, camera: THREE.Camera): void;
}

// -------------------------------------------------------------------------------------------------------- B: mowers

/** The upgrade tracks every mower has (Hill Climb Racing style: GAME_DESIGN.md 7). */
export type UpgradeTrack = 'engine' | 'blades' | 'deck' | 'tires' | 'fuel';

/** One kind of mower (the list: GAME_DESIGN.md 7). */
export interface MowerKindSpec {
  readonly id: string;
  readonly name: string;
  readonly price: number;
  readonly style: 'push' | 'selfPropelled' | 'riding' | 'standOn' | 'robot' | 'tractor';
  readonly cutWidth: number;
  /** Fastest pace pushed (GDM's 1 walk .. 4 sprint), or top speed ridden (m/s). */
  readonly topPace: number;
  readonly topSpeed: number;
  /** Effort to the body, as a share more than walking (pushed mowers). */
  readonly effort: number;
  /** Kimberly uses it from / until these weeks pregnant (GAME_DESIGN.md 3). */
  readonly pregnantFromWeek: number;
  readonly pregnantUntilWeek: number;
}

/** A mower someone owns: its kind and its upgrade levels (0..10 each). */
export interface OwnedMower {
  readonly uid: string;
  readonly kind: string;
  readonly levels: Readonly<Record<UpgradeTrack, number>>;
  readonly fleet: 'personal' | 'business';
}
