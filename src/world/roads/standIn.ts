// ============================================================================
// standIn.ts: A STAND-IN "KŪHIŌ HWY", used ONLY until the real roads are baked.
//
// *** THIS IS NOT THE REAL HIGHWAY. *** It is a straight piece of main road laid just past the water end of D's
// street, square across it, so that the game has a main road to join the street to and to route along before Joshua
// runs the "Fetch roads" Action (.github/workflows/fetch-roads.yml). Once public/roads/wailua.json exists, this file
// is not used at all (network.ts), and the real Kūhiō Hwy, Kuamoʻo Rd and the rest take its place.
//
// HOW IT IS LAID: 14 m back from the street's first point (behind the couple's lot, which starts 6 m along: street.ts
// START), square across the street's way, out each way 4 m at a time until the ground drops to the beach (under
// 0.8 m: it never runs into the sea or the river) or 700 m is reached.
// ============================================================================

export interface StandIn {
  /** Its points, x, z pairs, one end to the other (the junction with the street's connector is near the middle). */
  readonly points: number[];
  readonly problems: string[];
}

const BACK = 14, STEP = 4, REACH = 700, BEACH = 0.8;

export function standInHighway(ground: (x: number, z: number) => number, centre: ReadonlyArray<readonly [number, number]>): StandIn {
  const problems: string[] = [];
  // the street's way at its start (averaged over its first 10 m: a bend's first point alone could mislead)
  const k = Math.min(5, centre.length - 1);
  let ux = centre[k][0] - centre[0][0], uz = centre[k][1] - centre[0][1];
  const L = Math.hypot(ux, uz) || 1;
  ux /= L; uz /= L;
  // the spot it crosses: BACK metres behind the street's start (less if that is down on the beach)
  let back = BACK;
  while (back > 6 && ground(centre[0][0] - ux * back, centre[0][1] - uz * back) < BEACH + 0.4) back -= 2;
  const jx = centre[0][0] - ux * back, jz = centre[0][1] - uz * back;
  if (ground(jx, jz) < BEACH) problems.push('stand-in Kūhiō Hwy: its junction is on low ground');
  // square across: (-uz, ux) one way, (uz, -ux) the other
  const walk = (sx: number, sz: number): number[] => {
    const out: number[] = [];
    for (let d = STEP; d <= REACH; d += STEP) {
      const x = jx + sx * d, z = jz + sz * d;
      if (ground(x, z) < BEACH) break;
      out.push(x, z);
    }
    return out;
  };
  const one = walk(-uz, ux), other = walk(uz, -ux);
  // (one end reversed, then the junction, then the other end: a single line from end to end)
  const points: number[] = [];
  for (let i = one.length - 2; i >= 0; i -= 2) points.push(one[i], one[i + 1]);
  points.push(jx, jz);
  points.push(...other);
  if (points.length < 4) points.push(jx - uz * STEP, jz + ux * STEP); // (never a road of one point)
  const metres = ((one.length + other.length) / 2) * STEP;
  if (metres < 100) problems.push(`stand-in Kūhiō Hwy is only ${metres} m long (low ground round it)`);
  return { points, problems };
}
