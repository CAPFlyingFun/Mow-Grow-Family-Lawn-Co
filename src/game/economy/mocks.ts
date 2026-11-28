// ============================================================================
// mocks.ts: STAND-INS for the other streams' parts, so the economy can be tried before they exist.
//
//   MOCK_LOTS        the couple's home and three neighbours (the same three as v0.8's game.ts), as D's `Lot`s would be:
//                    rectangle lawns round today's spots near the home lot (x 21902, z -41, Wailua). D's LotProvider
//                    replaces them (its `lots`): the economy only reads the `Lot` interface.
//   MockLawnPatch    a LawnPatch with no grass: cutting it adds the swept area to its share mown, growing it a week takes
//                    it back. For node tests (economy.selftest.ts), and for wiring the jobs before E's grass is in.
//   patchFromLawn    today's `Lawn` (src/game/lawn.ts, a rectangle of tufts) seen as a LawnPatch, so the integrator can run
//                    the new jobs on today's lawns. Written against the Lawn's shape (not imported: lawn.ts is E's).
// None of this is the game's real content: delete it once D's lots and E's grass are wired.
// ============================================================================

import type { LawnPatch, LotKind } from '../contracts';
import type { MailboxLot } from './calls';
import { TUNING } from './tuning';

/** The couple's home lot (GAME_DESIGN.md 4: "at the home lot near the water"). */
export const HOME = { x: 21902, z: -41 };

/** A mock lot, with a mailbox as D's LotDetail has one (Phase 2's flyers): 2.2 m beside the entry, nearer the road. */
function rectLot(id: string, kind: LotKind, owner: string, east: number, south: number, w: number, d: number): MailboxLot {
  const x = HOME.x + east, z = HOME.z + south;
  return {
    id, kind, owner,
    center: { x, z },
    frontYaw: 0, // (its front faces +z, the "street" south of it)
    entry: { x, z: z + d / 2 + 2 },
    lawns: [{ outer: [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]], holes: [] }],
    lawnArea: w * d,
    obstacles: [],
    mailbox: kind === 'home' ? null : { x: x - 2.2, z: z + d / 2 + 2.75 },
  };
}

/** Home first (the tutorial), then v0.8's three neighbours (game.ts YARDS), with their sizes and prices kept. */
export const MOCK_LOTS: readonly MailboxLot[] = [
  rectLot('home', 'home', 'Home', -8, 6, 10, 8),
  rectLot('akana', 'family', 'The Akanas', 30, -10, 12, 9),
  rectLot('lee', 'cottage', 'Mrs. Lee', 10, 35, 14, 10),
  rectLot('silva', 'beach', 'The Silvas', -35, 20, 18, 12),
];

/** A lawn with no grass: just how much of it is cut (see the top). */
export class MockLawnPatch implements LawnPatch {
  private cut_ = 0;
  stripeScore = 0.7;
  constructor(readonly lotId: string, readonly area: number) {}
  contains(): boolean { return true; }
  cut(x0: number, z0: number, x1: number, z1: number, width: number): number {
    const m2 = Math.min(this.area * (1 - this.cut_), Math.hypot(x1 - x0, z1 - z0) * width);
    this.cut_ += m2 / this.area;
    return m2;
  }
  get cutShare(): number { return this.cut_; }
  /** (tests: set the share mown straight away) */
  setCut(share: number): void { this.cut_ = Math.max(0, Math.min(1, share)); }
  grow(hours: number): void { this.cut_ = Math.max(0, this.cut_ - hours / TUNING.repeatHours); }
  mownAgo(hours: number): void { this.cut_ = Math.max(0, 1 - hours / TUNING.repeatHours); }
}

/** What patchFromLawn needs of today's Lawn (src/game/lawn.ts). */
export interface OldLawn {
  readonly width: number;
  readonly depth: number;
  readonly cutShare: number;
  contains(x: number, z: number, margin?: number): boolean;
  cut(x0: number, z0: number, x1: number, z1: number, width: number): number;
  grow(dtSeconds: number): void;
  mownLongAgo(share: number): void;
  flush(): void;
}

/**
 * Today's Lawn as a LawnPatch: it grows by real seconds over `regrowSeconds` (lawn.ts REGROW_SECONDS, 15 min), so a game
 * week is made to be that long for it. Its stripes are not scored yet (a fixed 0.7: E's grass scores them).
 */
export function patchFromLawn(lotId: string, lawn: OldLawn, regrowSeconds: number): LawnPatch {
  const perHour = regrowSeconds / TUNING.repeatHours;
  return {
    lotId,
    area: lawn.width * lawn.depth,
    contains: (x, z, m) => lawn.contains(x, z, m),
    cut: (x0, z0, x1, z1, w) => lawn.cut(x0, z0, x1, z1, w) * 0.25, // (cells of 0.5 m a side: a quarter m² each)
    get cutShare() { return lawn.cutShare; },
    stripeScore: 0.7,
    grow: (hours) => lawn.grow(hours * perHour),
    mownAgo: (hours) => lawn.mownLongAgo(hours / TUNING.repeatHours),
  };
}
