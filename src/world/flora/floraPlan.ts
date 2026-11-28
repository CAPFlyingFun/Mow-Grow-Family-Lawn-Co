// ============================================================================
// floraPlan.ts: WHERE THE PLANTS GO, worked out in plain numbers (no drawing here, so it can be checked on its own).
//
// The yard plants of a Wailua street (Kauaʻi's east side): coconut palms, plumeria (frangipani), the odd great
// monkeypod, hibiscus hedges, ti plants, low shrubs, and bedding flowers. Each planted one is a `Plant`: its kind, where
// it stands, how tall, its turn and its tint. flora.ts draws them.
//
// planYard(lot)   reads a lot (contracts.ts `Lot`, from the lots stream D) and plants it:
//   TREES      every small circle in its `obstacles` (a trunk, under 1 m round) gets a tree, sized so its trunk matches
//              that circle: coconuts by the beach, plumeria and coconuts in family yards, a monkeypod in a big yard, the
//              church or the park
//   BEDS       every hole in its lawns that is not a path, not a tree's ring and not the house is a garden bed: filled
//              with flowers, ti, low shrubs (a hibiscus in a big one)
//   TREE RINGS a hole round a trunk gets a ring of flowers or low shrubs round the tree's foot
//   HEDGES     hibiscus along the sides and back of each lawn (an edge not facing the street), just off the grass; never
//              on any lawn, in the house or across the driveway's end
//   PATHS      a long hole that crosses its lawn (touching two opposite edges) is a path: left bare
// planScatter(area)  a verge, a garden or wild ground filled at a density (shrubs, ti, flowers, now and then a palm).
//
// `keepOff(x, z)` (handed in by the integrator: every lawn, road and house) is asked for every spot; true keeps it bare.
// A steady random from the lot's id, so a lot is always planted the same way.
// ============================================================================
import type { Lot, LawnOutline, Ring } from '../../game/contracts';

export type FloraKind = 'coconut' | 'plumeria' | 'monkeypod' | 'hibiscus' | 'ti' | 'shrub' | 'flowers';
export const FLORA_KINDS: readonly FloraKind[] = ['coconut', 'plumeria', 'monkeypod', 'hibiscus', 'ti', 'shrub', 'flowers'];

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
  hibiscus: { size: [1.2, 1.9], trunk: 0 },
  ti: { size: [1.1, 2.4], trunk: 0 },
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

/** PLANT A LOT (see the top): its trees, beds, tree rings and hedges. */
export function planYard(lot: Lot, keepOff: KeepOff = () => false, options: YardOptions = {}): Plant[] {
  const rand = rng(seedOf(lot.id));
  const out: Plant[] = [];
  const front = { x: Math.sin(lot.frontYaw), z: Math.cos(lot.frontYaw) };
  const trunks = lot.obstacles.filter((o) => o.r < 1);
  const blocks = lot.obstacles.filter((o) => o.r >= 1);
  const free = (x: number, z: number, pad: number): boolean => {
    if (keepOff(x, z)) return false;
    for (const b of blocks) if ((x - b.x) ** 2 + (z - b.z) ** 2 < (b.r + pad) ** 2) return false;
    for (const t of trunks) if ((x - t.x) ** 2 + (z - t.z) ** 2 < (t.r + pad) ** 2) return false;
    return true;
  };
  const add = (kind: FloraKind, x: number, z: number, height: number, tint: readonly [number, number, number]): void => {
    out.push({ kind, x, z, height, turn: rand() * Math.PI * 2, tint });
  };

  // ---- TREES on the trunks D left room for ----
  const big = lot.kind === 'park' || lot.kind === 'church' || lot.lawnArea > 450;
  for (const t of trunks) {
    let kind: FloraKind;
    const r = rand();
    if (lot.kind === 'beach') kind = r < 0.8 ? 'coconut' : 'plumeria';
    else if (big) kind = r < 0.5 ? 'monkeypod' : r < 0.8 ? 'coconut' : 'plumeria';
    else kind = r < 0.5 ? 'plumeria' : 'coconut';
    // (sized so its trunk fills the circle D drew for it, within the kind's heights)
    const s = KIND_SPECS[kind], h = Math.max(s.size[0], Math.min(s.size[1], t.r / s.trunk));
    add(kind, t.x, t.z, h * (0.92 + rand() * 0.16), greenTint(rand));
  }

  for (const lawn of lot.lawns) {
    for (const hole of lawn.holes) {
      const area = ringArea(hole), box = ringBox(hole);
      if (area > 60) continue; // (the house or a patio: not ours to plant)
      if (isPath(hole, lawn.outer)) continue;
      const trunk = trunks.find((t) => inRing(hole, t.x, t.z));
      if (trunk) {
        // ---- A TREE'S RING: flowers or low shrubs round its foot ----
        const kind: FloraKind = rand() < 0.6 ? 'flowers' : 'shrub';
        const ringR = Math.max(trunk.r + 0.35, Math.min(distToRing(hole, trunk.x, trunk.z) - 0.25, trunk.r + 0.9));
        const count = Math.max(4, Math.round((2 * Math.PI * ringR) / (kind === 'flowers' ? 0.45 : 0.7)));
        const a0 = rand() * Math.PI * 2;
        for (let i = 0; i < count; i++) {
          const a = a0 + (i / count) * Math.PI * 2, x = trunk.x + Math.cos(a) * ringR, z = trunk.z + Math.sin(a) * ringR;
          if (!keepOff(x, z) && inRing(hole, x, z)) add(kind, x, z, sized(kind, rand) * (kind === 'shrub' ? 0.7 : 1), greenTint(rand, 0.25));
        }
        continue;
      }
      // ---- A BED: a loose grid of plants inside it, kept off its edge ----
      const roomy = area > 6;
      for (let z = box.z0 + 0.3; z <= box.z1; z += 0.55) for (let x = box.x0 + 0.3; x <= box.x1; x += 0.55) {
        const jx = x + (rand() - 0.5) * 0.3, jz = z + (rand() - 0.5) * 0.3;
        if (!inRing(hole, jx, jz)) continue;
        const edge = distToRing(hole, jx, jz);
        if (edge < 0.2 || !free(jx, jz, 0.2)) continue;
        const r = rand();
        let kind: FloraKind;
        if (edge < 0.5) kind = r < 0.8 ? 'flowers' : 'shrub';
        else if (roomy && edge > 0.8 && r < 0.12) kind = 'hibiscus';
        else kind = r < 0.45 ? 'flowers' : r < 0.75 ? 'ti' : 'shrub';
        // (tall ones spaced out: a ti or a hibiscus takes its neighbours' room)
        if ((kind === 'ti' || kind === 'hibiscus') && rand() < 0.35) kind = 'flowers';
        add(kind, jx, jz, sized(kind, rand), kind === 'ti' ? tiTint(rand) : greenTint(rand, 0.25));
      }
    }
  }

  // ---- HEDGES along each lawn's sides and back ----
  if (options.hedges !== false) {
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
        const h = sized('hibiscus', rand), step = h * 0.75, off = 0.35 + h * 0.3;
        for (let s = step / 2; s < len; s += step) {
          const x = a[0] + (ex / len) * s + nx * off, z = a[1] + (ez / len) * s + nz * off;
          if (!free(x, z, 0.6)) continue;
          if (Math.hypot(x - lot.entry.x, z - lot.entry.z) < 4) continue;
          if (lot.lawns.some((l) => onLawn(l, x, z, 0.3))) continue;
          add('hibiscus', x, z, h * (0.92 + rand() * 0.16), greenTint(rand, 0.12));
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
    const r = rand();
    let kind: FloraKind;
    if (mix === 'garden') kind = r < 0.5 ? 'flowers' : r < 0.75 ? 'ti' : r < 0.92 ? 'shrub' : 'hibiscus';
    else if (mix === 'wild') kind = r < 0.5 ? 'shrub' : r < 0.7 ? 'hibiscus' : r < 0.85 ? 'ti' : r < 0.97 ? 'coconut' : 'monkeypod';
    else kind = r < 0.55 ? 'shrub' : r < 0.8 ? 'ti' : r < 0.95 ? 'flowers' : 'coconut';
    out.push({ kind, x: jx, z: jz, height: sized(kind, rand), turn: rand() * Math.PI * 2, tint: kind === 'ti' ? tiTint(rand) : greenTint(rand, 0.25) });
  }
  return out;
}
