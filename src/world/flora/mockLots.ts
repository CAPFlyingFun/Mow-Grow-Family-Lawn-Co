// ============================================================================
// mockLots.ts: A STAND-IN STREET, until the lots stream (D, src/world/lots/) makes the real one.
//
// The grass and the flora are written against contracts.ts `Lot` only; this makes a handful of Lots of the same shape
// D will hand over, so both can be tried on their own (game/grass/demo.ts uses it). Nothing else should use it once
// D's street is in.
//
// Each lot is 20 m along the street and 30 m deep, its front toward the street, laid out in its own frame:
//   w  across the lot (metres, + to its right as you face the street), d  toward the street (+) or back (-)
//   FRONT LAWN  d 4..14, beside the driveway (w 6.5..9.5), with a ROUND BED and a TREE'S RING cut out of it
//   THE HOUSE   d -6..3 (kept off: two circles in `obstacles`)
//   BACK LAWN   d -14..-7, with a long bed along its back edge and another tree's ring
// Two rows of four face each other across a street that runs a little off east-west (as Wailua's streets do).
// ============================================================================
import type { LawnOutline, Lot, LotKind, Ring } from '../../game/contracts';

/** The couple's home lot (DEVELOPMENT_PLAN / the brief: about x 21902, z -41, Wailua, near the water). */
export const HOME = { x: 21902, z: -41 } as const;

/** A circle as a ring of `n` points. */
function circle(cx: number, cz: number, r: number, n = 14): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return out;
}

/** A rectangle w0..w1 x d0..d1 in the lot's frame. */
function rect(w0: number, w1: number, d0: number, d1: number): [number, number][] {
  return [[w0, d0], [w1, d0], [w1, d1], [w0, d1]];
}

function ringArea(r: Ring): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2;
}

/**
 * THE STAND-IN STREET: `count` lots (8), near `near` (the home lot, by default 40 m east of it, so the couple's own
 * spot is left for the real one).
 */
export function mockLots(near: { x: number; z: number } = HOME, count = 8): Lot[] {
  const streetYaw = 1.45; // (the street runs this way: a little north of east)
  const along = { x: Math.sin(streetYaw), z: Math.cos(streetYaw) };
  const owners = ['The Akanas', 'Mrs. Lee', 'The Silvas', 'The Kealohas', 'Mr. Nakamura', 'The Pacheco family', 'Aunty Leilani', 'The Fernandez family'];
  const kinds: LotKind[] = ['cottage', 'family', 'beach', 'family', 'cottage', 'family', 'beach', 'cottage'];
  const lots: Lot[] = [];
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? 1 : -1, slot = Math.floor(i / 2);
    // (the lot's front faces the street: one row faces one way, the other row back at it)
    const frontYaw = streetYaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
    const f = { x: Math.sin(frontYaw), z: Math.cos(frontYaw) };
    const s = { x: Math.cos(frontYaw), z: -Math.sin(frontYaw) };
    // the middle: along the street by its slot, back from the street's middle by half the lot and the road (6 m)
    const cx = near.x + 40 * along.x + slot * 22 * along.x - f.x * 21;
    const cz = near.z + 40 * along.z + slot * 22 * along.z - f.z * 21;
    const world = (pts: [number, number][]): [number, number][] => pts.map(([w, d]) => [cx + s.x * w + f.x * d, cz + s.z * w + f.z * d]);
    // a little different each lot (bed sizes, the trees' places), as real yards are
    const j = (i * 37) % 5;
    const front: LawnOutline = {
      outer: world(rect(-9, 6, 4, 14)),
      holes: [world(circle(-5 + j * 0.3, 9, 1.4 + j * 0.1)), world(circle(2, 11 - j * 0.2, 1.1))],
    };
    const back: LawnOutline = {
      outer: world(rect(-9, 9, -14, -7)),
      holes: [world(rect(-8, -2 + j * 0.4, -13.5, -12.3)), world(circle(4 + j * 0.4, -10, 1.3))],
    };
    let lawnArea = 0;
    for (const l of [front, back]) { lawnArea += ringArea(l.outer); for (const h of l.holes) lawnArea -= ringArea(h); }
    const at = (w: number, d: number) => ({ x: cx + s.x * w + f.x * d, z: cz + s.z * w + f.z * d });
    const trunk1 = at(2, 11 - j * 0.2), trunk2 = at(4 + j * 0.4, -10);
    lots.push({
      id: `mock-${i + 1}`,
      kind: kinds[i % kinds.length],
      owner: owners[i % owners.length],
      center: { x: cx, z: cz },
      frontYaw,
      entry: at(8, 15),
      lawns: [front, back],
      lawnArea,
      obstacles: [
        { ...at(-3.5, -1.5), r: 5 }, { ...at(2.5, -1.5), r: 5 }, // (the house)
        { ...trunk1, r: 0.3 }, { ...trunk2, r: 0.35 },            // (the trees in the lawns' rings)
      ],
    });
  }
  return lots;
}
