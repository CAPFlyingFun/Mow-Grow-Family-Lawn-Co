// ============================================================================
// rng.ts: A SEEDED DICE for the neighbourhood: the same street, the same houses and the same colours every time.
//
// Math.random() gives different numbers each time the game opens, so the Akanas' house would be blue one day and
// yellow the next. A seeded generator gives the SAME run of numbers from the same seed: roll it in the same order and
// everything comes out the same. Change the seed (createNeighbourhood's second argument) for a different-looking
// street on the same ground.
//
// The generator is "mulberry32": a tiny, fast, well-mixed 32-bit generator (public domain, Tommy Ettinger), plenty
// for picking colours and shapes (not for anything secret).
// ============================================================================

/** A seeded run of numbers. */
export class Rng {
  private s: number;
  private readonly seed: number;
  constructor(seed: number) { this.seed = this.s = (seed >>> 0) || 1; }

  /** 0 (included) .. 1 (not included). */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** A number between a and b. */
  range(a: number, b: number): number { return a + (b - a) * this.next(); }

  /** A whole number a..b (both included). */
  int(a: number, b: number): number { return a + Math.floor(this.next() * (b - a + 1)); }

  /** One of the list. */
  pick<T>(list: readonly T[]): T { return list[Math.floor(this.next() * list.length)]; }

  /** True this share of the time (0..1). */
  chance(share: number): boolean { return this.next() < share; }

  /** The list in a shuffled order (a new list; Fisher-Yates). */
  shuffle<T>(list: readonly T[]): T[] {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /**
   * A dice of its own for one part (a lot, say), made from this dice's seed and a number of its own (`salt`): it does
   * not use up this dice's rolls, so adding a roll to one lot never changes how the next lot comes out.
   */
  fork(salt: number): Rng { return new Rng((this.seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0); }
}
