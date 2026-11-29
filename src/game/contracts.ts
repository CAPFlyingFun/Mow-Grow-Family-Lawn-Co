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
  /** Where nothing may grow (world rings: the house, porch, steps, carport, driveway, a little bigger): E keeps off. */
  readonly keepClear?: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  /** What nobody walks through, as whole shapes (world quads; D): a house's body (not the walk-in home's) and closets. */
  readonly solids?: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  /** Its fences and hedge rows as lines (world; D), so E's hedges never grow on top of one. */
  readonly fences?: ReadonlyArray<{ readonly a: readonly [number, number]; readonly b: readonly [number, number] }>;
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

// ================================================================================================= PHASE 2 (v0.9.1)
// Joshua said "Keep working" (2026-11-28) after Phase 1 went live: Phase 2 is C (roads), B (riding mowers, pickup,
// trailer, auto-travel), F (the couple's mind, mowing patterns) and A (the phone app, the map). As before, the streams
// meet only here; the integrator wires them in src/game/game.ts and src/main.ts.

// ---------------------------------------------------------------------------------------------------------- C: roads

/** A point on the ground (world metres, the island's own x and z). */
export interface XZ { readonly x: number; readonly z: number }

/** A way from one place to another along the roads. */
export interface Route {
  /** The way, a point every few metres, from `from` (joined onto the nearest road) to `to`. */
  readonly points: readonly XZ[];
  /** How long, in metres along the roads (for auto-travel's ETA). */
  readonly metres: number;
  /** The roads it takes, by name, in order ("Kūhiō Hwy", "Kuamoʻo Rd", the street's own name...). */
  readonly roads: readonly string[];
}

/** C's roads: Wailua's real main roads and the procedural streets between them (D's street is one of them). */
export interface RoadNetwork {
  /** The roads drawn on the ground (asphalt, lines, verges), near in detail, far simple. */
  readonly group: THREE.Object3D;
  /** The nearest point on any road to (x, z), how far it is, and that road's name. */
  nearest(x: number, z: number): { readonly x: number; readonly z: number; readonly metres: number; readonly road: string };
  /** A way along the roads (null: no way, e.g. off the network's map). */
  route(from: XZ, to: XZ): Route | null;
  /** Is (x, z) on a road's driven part (for cars and the pickup; a little margin round it)? */
  onRoad(x: number, z: number, margin?: number): boolean;
  /** Each frame, for where the camera is. */
  update(camera: THREE.Camera): void;
  /** The roads as lines, for the phone's map to draw (optional: without it the map asks `onRoad` cell by cell). */
  readonly lines?: ReadonlyArray<{ readonly name: string; readonly points: readonly XZ[]; readonly halfWidth?: number }>;
}

// ---------------------------------------------------------------------------------------------- B: things you drive

/** Something driven (a riding mower, the pickup): what the game and the camera need from it. */
export interface Driven {
  readonly root: THREE.Object3D;
  /** Where it is and which way it points (radians, 0 = +Z), and how fast it goes (m/s, back is negative). */
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  /** Where the driver sits (local to root) and where they get on and off (world). */
  readonly seat: { readonly x: number; readonly y: number; readonly z: number };
  doorSpot(out: { x: number; z: number }): void;
  /** Each frame while driven: the stick (`steer` -1 left .. 1 right, `throttle` -1 back .. 1 forward). */
  drive(dt: number, steer: number, throttle: number): void;
  /** Each frame driven or not (wheels, engine sound, settling on the ground). */
  tick(dt: number): void;
}

// ------------------------------------------------------------------------------------------------- F: the mind

/** What the couple's mind needs to know about a lawn to mow it in stripes (F's planner). */
export interface MowArea {
  readonly lotId: string;
  readonly outline: LawnOutline;
}

/** F's mowing planner: a lawn's passes (a lap round the edge first, then stripes along its long side). */
export interface MowPlan {
  /** The path to walk or drive, in order, a point every half metre or so. */
  readonly path: readonly XZ[];
  /** The stripe way (radians), and how many passes. */
  readonly stripeYaw: number;
  readonly passes: number;
}
