// ============================================================================
// floraPlan.ts: WHERE THE PLANTS GO, worked out in plain numbers (no drawing here, so it can be checked on its own).
//
// The yard plants of a Wailua street (Kauaʻi's east side). Joshua, 2026-11-28: "Yeah, lot of tropical 🌴 plants 🪴".
//   trees     coconut palm, plumeria (frangipani), the odd great monkeypod, breadfruit (ʻulu), pandanus (hala, on
//             its stilt roots: beach lots), fan palm, areca palms in clumps
//   clumps    banana, heliconia (lobster claw), bird of paradise
//   hedges    hibiscus, or bougainvillea (magenta or orange) along a lawn's side or back
//   beds      ti (green or red), croton (bright mixed leaves), ginger and anthurium (red flowers, for shady beds), low
//             shrubs, bedding flowers
// Each planted one is a `Plant`: its kind (and `variant`: the orange bougainvillea), where it stands, how tall, its turn
// and its tint. flora.ts draws them.
//
// planYard(lot)   reads a lot (contracts.ts `Lot`, from the lots stream D) and plants it:
//   TREES      every small circle in its `obstacles` (a trunk, under 1 m round) gets a tree, sized so its trunk matches
//              that circle: coconuts by the beach, plumeria and coconuts in family yards, a monkeypod in a big yard, the
//              church or the park
//   BEDS       every hole in its lawns that is not a path, not a tree's ring and not the house is a garden bed: filled
//              with flowers, ti, croton, ginger or anthurium, low shrubs; a bird of paradise, a heliconia or a banana in a
//              big one (family yards lean to bananas and flowers, beach lots to palms)
//   TREE RINGS a hole round a trunk gets a ring of flowers or low shrubs round the tree's foot
//   HEDGES     only SOME yards (Joshua, 2026-11-28, asked whether every yard gets hedges: "Random"): about HEDGE_SHARE of
//              lots, each picking hibiscus or bougainvillea; along some of each lawn's sides and back (an edge not facing
//              the street), bushes a little apart, the odd gap; never on any lawn, in the house or across the driveway
//   CORNERS    the odd clump just off a lawn's corner: bananas and heliconia in family yards, areca palms or a pandanus by
//              the beach, croton and ti elsewhere
//   PATHS      a long hole that crosses its lawn (touching two opposite edges) is a path: left bare
// planScatter(area)  a verge, a garden or wild ground filled at a density (shrubs, ti, flowers, now and then a palm).
//
// `keepOff(x, z)` (handed in by the integrator: every lawn, road and house) is asked for every spot; true keeps it bare.
// A steady random from the lot's id, so a lot is always planted the same way.
// ============================================================================
import type { Lot, LawnOutline, Ring } from '../../game/contracts';

export type FloraKind =
  | 'coconut' | 'plumeria' | 'monkeypod' | 'breadfruit' | 'pandanus' | 'fanPalm' | 'areca'
  | 'banana' | 'heliconia' | 'birdOfParadise'
  | 'hibiscus' | 'bougainvillea'
  | 'ti' | 'croton' | 'ginger' | 'shrub' | 'flowers';
export const FLORA_KINDS: readonly FloraKind[] = [
  'coconut', 'plumeria', 'monkeypod', 'breadfruit', 'pandanus', 'fanPalm', 'areca', 'banana', 'heliconia', 'birdOfParadise',
  'hibiscus', 'bougainvillea', 'ti', 'croton', 'ginger', 'shrub', 'flowers',
];
/** The trees (kept off nothing: they stand on D's trunk circles, or are new obstacles of their own). */
export const TREE_KINDS: ReadonlySet<FloraKind> = new Set(['coconut', 'plumeria', 'monkeypod', 'breadfruit', 'pandanus', 'fanPalm', 'areca']);
/** Share of lots that get a hedge at all (Joshua: "Random"), and of a hedged lawn's sides and back that get one. */
export const HEDGE_SHARE = 0.45;
const HEDGE_SIDE_SHARE = 0.65;

/** Each kind's numbers. Heights in metres; TRUNK its trunk's radius at its foot as a share of its height (0: walked through). */
export interface KindSpec {
  readonly size: readonly [number, number];
  readonly trunk: number;
}
export const KIND_SPECS: Readonly<Record<FloraKind, KindSpec>> = {
  // (a 12 m coconut is about 0.2 m round its foot; a 5 m plumeria 0.18 m; a 12 m monkeypod 0.55 m)
  coconut: { size: [7, 14], trunk: 0.017 },
  plumeria: { size: [3, 6], trunk: 0.036 },
  monkeypod: { size: [9, 15], trunk: 0.045 },
  breadfruit: { size: [8, 13], trunk: 0.035 },
  pandanus: { size: [4, 8], trunk: 0.03 },
  fanPalm: { size: [3, 7], trunk: 0.03 },
  areca: { size: [3, 6], trunk: 0.02 },
  banana: { size: [2.5, 5], trunk: 0.025 },
  heliconia: { size: [1.5, 3], trunk: 0 },
  birdOfParadise: { size: [0.9, 1.5], trunk: 0 },
  hibiscus: { size: [1.2, 1.9], trunk: 0 },
  bougainvillea: { size: [1.5, 2.6], trunk: 0 },
  ti: { size: [1.1, 2.4], trunk: 0 },
  croton: { size: [0.6, 1.5], trunk: 0 },
  ginger: { size: [0.6, 1.4], trunk: 0 },
  shrub: { size: [0.5, 1.1], trunk: 0 },
  flowers: { size: [0.25, 0.5], trunk: 0 },
};

/** One plant: where (island metres), how tall (m), its turn (radians), and its tint (times its colours). */
export interface Plant {
  readonly kind: FloraKind;
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly turn: number;
  readonly tint: readonly [number, number, number];
  /** Which look of its kind (bougainvillea: 0 magenta, 1 orange). */
  readonly variant?: number;
}

/** An area to fill (a verge, a garden, wild ground): its ring, what grows there, how thick (plants a 10 m²). */
export interface ScatterArea {
  readonly ring: Ring;
  readonly mix?: 'verge' | 'garden' | 'wild';
  readonly density?: number;
  /** For a steady planting: the same seed, the same plants. */
  readonly seed?: number;
}

export type KeepOff = (x: number, z: number) => boolean;

// ---------------------------------------------------------------------------------------------------------- helpers
/** A steady random generator (GDM's `rng`, treeModels.ts / floraKit.ts): the same seed, the same numbers. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A whole number from a word (a lot's id), for its seed. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function inRing(ring: Ring, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distToRing(ring: Ring, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez;
    let t = l2 > 1e-12 ? ((x - a[0]) * ex + (z - a[1]) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    best = Math.min(best, (x - a[0] - ex * t) ** 2 + (z - a[1] - ez * t) ** 2);
  }
  return Math.sqrt(best);
}

function ringArea(r: Ring): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2;
}

function ringBox(r: Ring): { x0: number; x1: number; z0: number; z1: number } {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  return { x0, x1, z0, z1 };
}

function onLawn(l: LawnOutline, x: number, z: number, margin: number): boolean {
  if (!inRing(l.outer, x, z) && distToRing(l.outer, x, z) > margin) return false;
  for (const h of l.holes) if (inRing(h, x, z) && distToRing(h, x, z) > margin) return false;
  return true;
}

/** Tints: a little lighter or darker each plant, and the kinds' own colourings. */
function greenTint(rand: () => number, vary = 0.18): [number, number, number] {
  const k = 1 - vary / 2 + rand() * vary;
  return [k, k * (0.97 + rand() * 0.06), k];
}
/** Ti: green-leaved, or the red-purple kind gardens on Kauaʻi love (the leaf picture is pale: the tint colours it). */
function tiTint(rand: () => number): [number, number, number] {
  return rand() < 0.45 ? [0.78, 0.22 + rand() * 0.1, 0.32 + rand() * 0.1] : [0.5 + rand() * 0.1, 0.82, 0.42 + rand() * 0.08];
}

function sized(kind: FloraKind, rand: () => number): number {
  const [a, b] = KIND_SPECS[kind].size;
  return a + (b - a) * rand();
}

// ---------------------------------------------------------------------------------------------------------- a yard
export interface YardOptions {
  /** Hibiscus along the lawns' sides and backs (default on). */
  readonly hedges?: boolean;
}

/** A pick from weighted choices: `[kind, weight]` pairs. */
function weighted(rand: () => number, choices: ReadonlyArray<readonly [FloraKind, number]>): FloraKind {
  let total = 0;
  for (const c of choices) total += c[1];
  let r = rand() * total;
  for (const c of choices) { r -= c[1]; if (r <= 0) return c[0]; }
  return choices[choices.length - 1][0];
}

/** The tint a kind is given (ti is coloured by it; the rest only lighter or darker). */
function tintFor(kind: FloraKind, rand: () => number): [number, number, number] {
  return kind === 'ti' ? tiTint(rand) : greenTint(rand, kind === 'hibiscus' || kind === 'bougainvillea' ? 0.12 : 0.25);
}

/** PLANT A LOT (see the top): its trees, beds, tree rings, corners and (in some yards) hedges. */
export function planYard(lot: Lot, keepOff: KeepOff = () => false, options: YardOptions = {}): Plant[] {
  const rand = rng(seedOf(lot.id));
  const out: Plant[] = [];
  const front = { x: Math.sin(lot.frontYaw), z: Math.cos(lot.frontYaw) };
  // (the trunks: D's own `trees` where the lot gives them, each trunk's real radius; else, as the stand-in lots, the
  //  small circles in `obstacles`. A real lot's obstacles hold its fence posts, bins and mailbox too, small circles
  //  every metre along a fence: taken for trunks, every fence post grew a 14 m coconut palm)
  const trunks = lot.trees ? lot.trees.map((t) => ({ x: t.x, z: t.z, r: t.trunk })) : lot.obstacles.filter((o) => o.r < 1);
  const blocks = lot.obstacles.filter((o) => o.r >= 1);
  const beach = lot.kind === 'beach';
  const family = lot.kind === 'family' || lot.kind === 'home';
  const big = lot.kind === 'park' || lot.kind === 'church' || lot.lawnArea > 450;
  // (this yard's own hedge: from its own seeded draw, so it is a fair coin toss a lot and the rest of the yard's planting
  //  does not shift with it)
  const hedgeRand = rng(seedOf(`${lot.id}:hedge`));
  const hedged = options.hedges ?? hedgeRand() < HEDGE_SHARE;
  const hedgeKind: FloraKind = hedgeRand() < 0.6 ? 'hibiscus' : 'bougainvillea';
  const hedgeVariant = hedgeRand() < 0.5 ? 0 : 1;
  const free = (x: number, z: number, pad: number): boolean => {
    if (keepOff(x, z)) return false;
    for (const b of blocks) if ((x - b.x) ** 2 + (z - b.z) ** 2 < (b.r + pad) ** 2) return false;
    for (const t of trunks) if ((x - t.x) ** 2 + (z - t.z) ** 2 < (t.r + pad) ** 2) return false;
    return true;
  };
  const add = (kind: FloraKind, x: number, z: number, height: number, tint: readonly [number, number, number], variant = 0): void => {
    out.push({ kind, x, z, height, turn: rand() * Math.PI * 2, tint, variant });
  };

  // ---- TREES on the trunks D left room for ----
  const treeMix: ReadonlyArray<readonly [FloraKind, number]> = beach
    ? [['coconut', 55], ['pandanus', 25], ['fanPalm', 10], ['plumeria', 10]]
    : big
      ? [['monkeypod', 40], ['breadfruit', 20], ['coconut', 25], ['plumeria', 15]]
      : [['plumeria', 35], ['coconut', 25], ['breadfruit', 15], ['areca', 15], ['fanPalm', 10]];
  for (const t of trunks) {
    const kind = weighted(rand, treeMix);
    // (sized so its trunk fills the circle D drew for it, within the kind's heights)
    const s = KIND_SPECS[kind], h = Math.max(s.size[0], Math.min(s.size[1], t.r / s.trunk));
    add(kind, t.x, t.z, h * (0.92 + rand() * 0.16), greenTint(rand));
  }

  // what grows in a bed (and its middle, where there is room for something taller)
  const bedEdge: ReadonlyArray<readonly [FloraKind, number]> = [['flowers', 6], ['croton', 2], ['shrub', 1], ['ginger', 1]];
  const bedMiddle: ReadonlyArray<readonly [FloraKind, number]> = family
    ? [['flowers', 4], ['ti', 2], ['croton', 2], ['ginger', 2], ['shrub', 1], ['birdOfParadise', 1]]
    : beach
      ? [['ti', 3], ['croton', 2], ['shrub', 2], ['flowers', 2], ['birdOfParadise', 1]]
      : [['flowers', 3], ['ti', 3], ['croton', 2], ['shrub', 2], ['ginger', 1], ['birdOfParadise', 1]];
  const bedBig: ReadonlyArray<readonly [FloraKind, number]> = family
    ? [['banana', 3], ['heliconia', 2], ['hibiscus', 1]]
    : beach ? [['areca', 2], ['heliconia', 1], ['hibiscus', 1]] : [['heliconia', 2], ['banana', 1], ['hibiscus', 1]];

  for (const lawn of lot.lawns) {
    for (const hole of lawn.holes) {
      const area = ringArea(hole), box = ringBox(hole);
      if (area > 60) continue; // (the house or a patio: not ours to plant)
      if (isPath(hole, lawn.outer)) continue;
      const trunk = trunks.find((t) => inRing(hole, t.x, t.z));
      if (trunk) {
        // ---- A TREE'S RING: flowers, croton or low shrubs round its foot ----
        const kind = weighted(rand, [['flowers', 5], ['shrub', 2], ['croton', 2]]);
        const ringR = Math.max(trunk.r + 0.35, Math.min(distToRing(hole, trunk.x, trunk.z) - 0.25, trunk.r + 0.9));
        const count = Math.max(4, Math.round((2 * Math.PI * ringR) / (kind === 'flowers' ? 0.45 : 0.7)));
        const a0 = rand() * Math.PI * 2;
        for (let i = 0; i < count; i++) {
          const a = a0 + (i / count) * Math.PI * 2, x = trunk.x + Math.cos(a) * ringR, z = trunk.z + Math.sin(a) * ringR;
          if (!keepOff(x, z) && inRing(hole, x, z)) add(kind, x, z, sized(kind, rand) * (kind === 'flowers' ? 1 : 0.7), tintFor(kind, rand));
        }
        continue;
      }
      // ---- A BED: a loose grid of plants inside it, kept off its edge; one big plant in a roomy one ----
      let bigDone = area < 6;
      for (let z = box.z0 + 0.3; z <= box.z1; z += 0.55) for (let x = box.x0 + 0.3; x <= box.x1; x += 0.55) {
        const jx = x + (rand() - 0.5) * 0.3, jz = z + (rand() - 0.5) * 0.3;
        if (!inRing(hole, jx, jz)) continue;
        const edge = distToRing(hole, jx, jz);
        if (edge < 0.2 || !free(jx, jz, 0.2)) continue;
        let kind: FloraKind;
        if (!bigDone && edge > 0.9) { kind = weighted(rand, bedBig); bigDone = true; }
        else if (edge < 0.5) kind = weighted(rand, bedEdge);
        else kind = weighted(rand, bedMiddle);
        // (tall ones spaced out: they take their neighbours' room)
        if ((kind === 'ti' || kind === 'birdOfParadise') && rand() < 0.35) kind = 'flowers';
        add(kind, jx, jz, sized(kind, rand), tintFor(kind, rand));
      }
    }
  }

  // ---- CORNERS: the odd clump just off a lawn's corner ----
  const cornerMix: ReadonlyArray<readonly [FloraKind, number]> = beach
    ? [['areca', 3], ['pandanus', 1], ['ti', 1], ['croton', 1]]
    : family ? [['banana', 3], ['heliconia', 2], ['croton', 1], ['ti', 1]] : [['croton', 2], ['ti', 2], ['heliconia', 1], ['banana', 1]];
  for (const lawn of lot.lawns) {
    const r = lawn.outer;
    for (let i = 0; i < r.length; i++) {
      if (rand() > 0.35) continue;
      const p = r[i], prev = r[(i + r.length - 1) % r.length], next = r[(i + 1) % r.length];
      // (out from the corner: away from its two neighbours along the ring)
      let ox = 2 * p[0] - prev[0] - next[0], oz = 2 * p[1] - prev[1] - next[1];
      const ol = Math.hypot(ox, oz);
      if (ol < 1e-6) continue;
      ox /= ol; oz /= ol;
      if (inRing(r, p[0] + ox * 0.3, p[1] + oz * 0.3)) { ox = -ox; oz = -oz; }
      const x = p[0] + ox * 1.3, z = p[1] + oz * 1.3;
      if (!free(x, z, 0.8) || Math.hypot(x - lot.entry.x, z - lot.entry.z) < 4) continue;
      if (lot.lawns.some((l) => onLawn(l, x, z, 0.5))) continue;
      const kind = weighted(rand, cornerMix);
      add(kind, x, z, sized(kind, rand), tintFor(kind, rand));
      // (a clump: a second, smaller one beside it)
      if (kind === 'banana' || kind === 'areca' || kind === 'heliconia') {
        const a = rand() * Math.PI * 2, x2 = x + Math.cos(a) * 0.9, z2 = z + Math.sin(a) * 0.9;
        if (free(x2, z2, 0.5) && !lot.lawns.some((l) => onLawn(l, x2, z2, 0.4))) add(kind, x2, z2, sized(kind, rand) * 0.8, tintFor(kind, rand));
      }
    }
  }

  // ---- HEDGES: only in some yards, along some of each lawn's sides and back ----
  if (hedged) {
    for (const lawn of lot.lawns) {
      const r = lawn.outer, cw = signedArea(r) > 0;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length], ex = b[0] - a[0], ez = b[1] - a[1], len = Math.hypot(ex, ez);
        if (len < 3) continue;
        // the edge's outward side (the ring's turning way tells which side is out)
        let nx = ez / len, nz = -ex / len;
        if (!cw) { nx = -nx; nz = -nz; }
        if (inRing(r, (a[0] + b[0]) / 2 + nx * 0.3, (a[1] + b[1]) / 2 + nz * 0.3)) { nx = -nx; nz = -nz; }
        if (nx * front.x + nz * front.z > 0.5) continue; // (facing the street: the front stays open)
        if (rand() > HEDGE_SIDE_SHARE) continue;         // (not every side)
        // (bushes about their own width apart, the odd one missing: a hedge, not a wall)
        const h = sized(hedgeKind, rand), step = h * 1.0, off = 0.35 + h * 0.3;
        for (let s = step / 2; s < len; s += step) {
          if (rand() < 0.12) continue;
          const x = a[0] + (ex / len) * s + nx * off, z = a[1] + (ez / len) * s + nz * off;
          if (!free(x, z, 0.6)) continue;
          // (never on top of the lot's own fence or hedge row: v0.10.6, Joshua's iPhone showed bougainvillea bushes
          //  growing over D's wood fence, and Kimberly caught between them)
          if ((lot.fences ?? []).some((f) => segDist(x, z, f.a[0], f.a[1], f.b[0], f.b[1]) < h * 0.45 + 0.35)) continue;
          if (Math.hypot(x - lot.entry.x, z - lot.entry.z) < 4) continue;
          if (lot.lawns.some((l) => onLawn(l, x, z, 0.3))) continue;
          add(hedgeKind, x, z, h * (0.92 + rand() * 0.16), tintFor(hedgeKind, rand), hedgeKind === 'bougainvillea' ? hedgeVariant : 0);
        }
      }
    }
  }
  return out;
}

function signedArea(r: Ring): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

/**
 * A PATH, not a bed: a hole touching two of its lawn's outer edges that run the same way (opposite sides) more than 2 m
 * apart, so it crosses the lawn (from the street to the door, say).
 */
function isPath(hole: Ring, outer: Ring): boolean {
  const touched: number[] = [];
  for (const p of hole) {
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i], b = outer[(i + 1) % outer.length];
      const ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez;
      let t = l2 > 1e-12 ? ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      if ((p[0] - a[0] - ex * t) ** 2 + (p[1] - a[1] - ez * t) ** 2 < 0.4 * 0.4 && !touched.includes(i)) touched.push(i);
    }
  }
  for (let m = 0; m < touched.length; m++) for (let n = m + 1; n < touched.length; n++) {
    const a = outer[touched[m]], b = outer[(touched[m] + 1) % outer.length];
    const c = outer[touched[n]], d = outer[(touched[n] + 1) % outer.length];
    const ux = b[0] - a[0], uz = b[1] - a[1], vx = d[0] - c[0], vz = d[1] - c[1];
    const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
    if (lu < 1e-6 || lv < 1e-6) continue;
    const same = Math.abs((ux * vx + uz * vz) / (lu * lv)) > 0.9;
    const apart = Math.abs(((c[0] - a[0]) * -uz + (c[1] - a[1]) * ux) / lu);
    if (same && apart > 2) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------- an area
/** What grows in each kind of area (weights). */
const SCATTER_MIX: Readonly<Record<'verge' | 'garden' | 'wild', ReadonlyArray<readonly [FloraKind, number]>>> = {
  verge: [['shrub', 30], ['ti', 20], ['croton', 15], ['flowers', 15], ['birdOfParadise', 5], ['areca', 5], ['fanPalm', 3], ['coconut', 5], ['bougainvillea', 5]],
  garden: [['flowers', 35], ['ti', 15], ['croton', 12], ['ginger', 10], ['birdOfParadise', 8], ['heliconia', 8], ['shrub', 7], ['banana', 5]],
  wild: [['shrub', 30], ['hibiscus', 12], ['heliconia', 12], ['banana', 10], ['ti', 10], ['coconut', 10], ['fanPalm', 4], ['pandanus', 7], ['breadfruit', 5], ['monkeypod', 4]],
};

/** FILL AN AREA (a verge, a garden, wild ground): a jittered grid at `density` plants a 10 m², at most 5,000. */
export function planScatter(area: ScatterArea, keepOff: KeepOff = () => false): Plant[] {
  const mix = area.mix ?? 'verge';
  const density = area.density ?? (mix === 'garden' ? 12 : mix === 'wild' ? 4 : 2);
  const rand = rng(area.seed ?? seedOf(`${area.ring[0]?.[0]},${area.ring[0]?.[1]}`));
  const step = Math.sqrt(10 / Math.max(0.01, density)), box = ringBox(area.ring);
  const out: Plant[] = [];
  for (let z = box.z0 + step / 2; z <= box.z1; z += step) for (let x = box.x0 + step / 2; x <= box.x1; x += step) {
    if (out.length >= 5000) return out;
    const jx = x + (rand() - 0.5) * step * 0.8, jz = z + (rand() - 0.5) * step * 0.8;
    if (!inRing(area.ring, jx, jz) || keepOff(jx, jz)) continue;
    const kind = weighted(rand, SCATTER_MIX[mix]);
    out.push({ kind, x: jx, z: jz, height: sized(kind, rand), turn: rand() * Math.PI * 2, tint: tintFor(kind, rand), variant: kind === 'bougainvillea' ? (rand() < 0.5 ? 0 : 1) : 0 });
  }
  return out;
}

/** How far (x, z) is from the line from (ax, az) to (bx, bz). */
function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
  return Math.hypot(x - (ax + ex * t), z - (az + ez * t));
}
