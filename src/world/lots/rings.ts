// ============================================================================
// rings.ts: THE MATHS OF A YARD'S SHAPES (rings of points), with no drawing in it.
//
// A lawn's outline is a RING: points going round once (contracts.ts `Ring`, world x and z, the last point joining
// the first). Its holes (the house, beds, a tree's mulch ring, stepping stones) are rings too. This file has the
// little sums the yards need:
//   area        how many square metres a ring holds (the "shoelace" sum: add up the cross products round the ring)
//   inside      is a spot inside a ring (count how many edges a line from the spot crosses: odd is inside)
//   distance    how far a spot is from a ring's edge (for keeping a bed 0.6 m clear of the house, say)
//   shapes      a circle, an ellipse, a kidney-shaped bed, a small square stone, as rings
//   checks      `lawnProblems`: is a lawn a proper one (its holes all inside, none crossing another or the edge)?
//               The street is made by rules, not by hand, so it checks itself and the node test checks it too.
//
// Plain numbers only (no three.js), so it runs anywhere, the node test included.
// ============================================================================

/** A point (x, z). */
export type P2 = readonly [number, number];
/** A ring we are still building (the same as contracts.ts `Ring`, but ours to change). */
export type Pts = Array<[number, number]>;

/** Signed area: + when the ring goes round one way, - the other (x east, z south: + is clockwise seen from above). */
export function signedArea(r: readonly P2[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return a / 2;
}

/** Square metres inside a ring. */
export function area(r: readonly P2[]): number { return Math.abs(signedArea(r)); }

/** The same ring going round the other way if needed, so that its signed area has the sign asked for. */
export function wound(r: Pts, positive: boolean): Pts {
  return (signedArea(r) > 0) === positive ? r : r.slice().reverse();
}

/** Is (x, z) inside the ring? (A ray from the spot toward +x: crossing the edge an odd number of times is inside.) */
export function inside(r: readonly P2[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** How far (x, z) is from the segment a-b. */
export function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  let t = len2 > 1e-12 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

/** How far (x, z) is from the nearest edge of the ring (inside or out). */
export function edgeDistance(r: readonly P2[], x: number, z: number): number {
  let d = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) d = Math.min(d, segmentDistance(x, z, r[j][0], r[j][1], r[i][0], r[i][1]));
  return d;
}

/** A circle of `n` points round (cx, cz). */
export function circle(cx: number, cz: number, radius: number, n = 12): Pts {
  return ellipse(cx, cz, radius, radius, 0, n);
}

/** An ellipse: half-widths a (along its own x) and b, turned by `turn` radians. */
export function ellipse(cx: number, cz: number, a: number, b: number, turn: number, n = 14): Pts {
  const out: Pts = [], c = Math.cos(turn), s = Math.sin(turn);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2, x = Math.cos(t) * a, z = Math.sin(t) * b;
    out.push([cx + x * c - z * s, cz + x * s + z * c]);
  }
  return out;
}

/**
 * A KIDNEY-SHAPED BED (the curved island beds of a Hawaiian yard): an ellipse pinched in on one side. `pinch` 0 is a
 * plain ellipse, 0.35 a clear kidney. Pinched only on its own +z side, and never past the middle, so it stays one
 * simple shape (no edge crossing another): `pinch` is kept under 0.5.
 */
export function kidney(cx: number, cz: number, a: number, b: number, turn: number, pinch: number, n = 16): Pts {
  const out: Pts = [], c = Math.cos(turn), s = Math.sin(turn);
  pinch = Math.min(0.45, Math.max(0, pinch));
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const x = Math.cos(t) * a;
    let z = Math.sin(t) * b;
    // (the dent: the +z side pulled in, most in its middle, where sin t is 1; pinch below 0.5 keeps z above 0)
    if (z > 0) z *= 1 - 2 * pinch * Math.sin(t) ** 4;
    out.push([cx + x * c - z * s, cz + x * s + z * c]);
  }
  return out;
}

/** A small square (a stepping stone) of side `size`, turned by `turn`. */
export function square(cx: number, cz: number, size: number, turn: number): Pts {
  const h = size / 2, c = Math.cos(turn), s = Math.sin(turn);
  return [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c] as [number, number]);
}

/** Do segments a-b and c-d cross (touching counts)? */
export function segmentsCross(a: P2, b: P2, c: P2, d: P2): boolean {
  const o = (p: P2, q: P2, r: P2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (p: P2, q: P2, r: P2) => Math.min(p[0], q[0]) - 1e-9 <= r[0] && r[0] <= Math.max(p[0], q[0]) + 1e-9 &&
    Math.min(p[1], q[1]) - 1e-9 <= r[1] && r[1] <= Math.max(p[1], q[1]) + 1e-9;
  return (Math.abs(d1) < 1e-12 && on(c, d, a)) || (Math.abs(d2) < 1e-12 && on(c, d, b)) ||
    (Math.abs(d3) < 1e-12 && on(a, b, c)) || (Math.abs(d4) < 1e-12 && on(a, b, d));
}

/** Do any edges of ring p cross any edges of ring q? */
function ringsCross(p: readonly P2[], q: readonly P2[]): boolean {
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    for (let k = 0, l = q.length - 1; k < q.length; l = k++)
      if (segmentsCross(p[j], p[i], q[l], q[k])) return true;
  return false;
}

/** Does a ring cross itself (two of its edges that are not neighbours crossing)? */
function selfCrosses(r: readonly P2[]): boolean {
  const n = r.length;
  for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) {
    if (k === i + 1 || (i === 0 && k === n - 1)) continue; // (neighbouring edges share a corner)
    if (segmentsCross(r[i], r[(i + 1) % n], r[k], r[(k + 1) % n])) return true;
  }
  return false;
}

/**
 * WHAT IS WRONG WITH A LAWN, if anything (an empty list: nothing). A proper lawn: its outline a simple ring, each hole
 * a simple ring wholly inside it, no hole crossing the outline or another hole, and no hole inside another.
 * (E's grass, and the mowers' "how much is cut", rely on this.)
 */
export function lawnProblems(outer: readonly P2[], holes: readonly (readonly P2[])[]): string[] {
  const out: string[] = [];
  if (outer.length < 3) out.push('outline has fewer than 3 points');
  if (selfCrosses(outer)) out.push('outline crosses itself');
  holes.forEach((h, i) => {
    if (selfCrosses(h)) out.push(`hole ${i} crosses itself`);
    if (!h.every(([x, z]) => inside(outer, x, z))) out.push(`hole ${i} is not wholly inside the outline`);
    if (ringsCross(outer, h)) out.push(`hole ${i} crosses the outline`);
    for (let j = i + 1; j < holes.length; j++) {
      const g = holes[j];
      if (ringsCross(h, g) || inside(h, g[0][0], g[0][1]) || inside(g, h[0][0], h[0][1])) out.push(`holes ${i} and ${j} overlap`);
    }
  });
  return out;
}
