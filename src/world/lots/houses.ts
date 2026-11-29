// ============================================================================
// houses.ts: THE STREET'S HOUSES, made from simple shapes in island styles (no models to download).
//
//   cottage    a PLANTATION COTTAGE: a small house on posts, a steep tin gable roof, a front porch (lanai) under its own
//              lower roof, white railings, double-hung windows. The old sugar-plantation camp houses of Kauaʻi.
//   home       the couple's own: a bigger plantation cottage, white with a green roof (GDM's world/home, with rooms and
//              doors, replaces it later: DEVELOPMENT_PLAN.md D)
//   beach      a BEACH HOUSE: up on stilts (for the storm surge), a low hip roof with deep eaves, a deck across the
//              front with stairs down, big windows to the sea
//   family     a SINGLE-STOREY FAMILY HOME: on a slab, a hip roof, a carport over the driveway, a covered lanai out back
//   church     the CHURCH: a tall white nave with a steep roof, tall narrow windows, a steeple over the front doors
//   pavilion   the beach park's picnic shelter: a roof on posts over a slab, two picnic tables
//
// Each house is built twice: NEAR (every detail: windows, railings, posts, steps; a few hundred to a thousand
// triangles) and FAR (its body as one box and its roof: a few dozen). neighbourhood.ts shows one or the other by how
// far the camera is ("level of detail"), so a whole street far off costs almost nothing.
//
// Everything is in the lot's own metres, laid out with the driveway on +x (yards.ts); the Mesher's frame turns and
// mirrors it into place. Heights: `low` and `high` are the lowest and highest ground under the house; its floor is
// `spec.floor` above the highest, and its posts or foundation reach down past the lowest, so it sits on any ground.
// ============================================================================
import type { Mesher, V3 } from './builder';
import type { Box, HouseSpec } from './yards';
import { GLASS } from './names';

const POST = '#8a7a66';      // (house posts and porch floor framing: weathered paint)
const DECK = '#a39482';      // (porch and deck boards)
const CRAWL = '#4b443d';     // (the shadowy lattice under a cottage on posts)
const CONCRETE = '#c8c3b8';
const WOOD = '#8a6a4a';

/** One wall of a box: a point on it, the way along it (u), the way out of it. */
interface Wall { at: (u: number, y: number, off: number) => V3; out: V3; from: number; to: number }
function walls(b: Box): Record<'front' | 'back' | 'left' | 'right', Wall> {
  return {
    front: { at: (u, y, o) => [u, y, b.z1 + o], out: [0, 0, 1], from: b.x0, to: b.x1 },
    back: { at: (u, y, o) => [u, y, b.z0 - o], out: [0, 0, -1], from: b.x0, to: b.x1 },
    left: { at: (u, y, o) => [b.x0 - o, y, u], out: [-1, 0, 0], from: b.z0, to: b.z1 },
    right: { at: (u, y, o) => [b.x1 + o, y, u], out: [1, 0, 0], from: b.z0, to: b.z1 },
  };
}

/** A flat panel on a wall: u0..u1 along it, y0..y1 up, `off` out from it. */
function panel(m: Mesher, w: Wall, u0: number, u1: number, y0: number, y1: number, off: number, color: string): void {
  m.quad(w.at(u0, y0, off), w.at(u1, y0, off), w.at(u1, y1, off), w.at(u0, y1, off), color, w.out);
}

/** A WINDOW: a trim frame, the dark glass, and (double-hung) a bar across the middle. */
function windowOn(m: Mesher, w: Wall, u: number, sill: number, width: number, height: number, trim: string, bar = true): void {
  panel(m, w, u - width / 2 - 0.09, u + width / 2 + 0.09, sill - 0.09, sill + height + 0.09, 0.03, trim);
  panel(m, w, u - width / 2, u + width / 2, sill, sill + height, 0.05, GLASS);
  if (bar) panel(m, w, u - width / 2, u + width / 2, sill + height / 2 - 0.03, sill + height / 2 + 0.03, 0.06, trim);
}

/** Windows spaced along a wall (every `every` metres, kept off the corners), skipping any too near `skip` spots. */
function windowRow(m: Mesher, w: Wall, sill: number, width: number, height: number, every: number, trim: string, skip: number[] = [], bar = true): void {
  const len = w.to - w.from, n = Math.max(1, Math.floor((len - 1) / every));
  for (let i = 0; i < n; i++) {
    const u = w.from + (len * (i + 0.5)) / n;
    if (skip.some((s) => Math.abs(s - u) < width / 2 + 0.9)) continue;
    windowOn(m, w, u, sill, width, height, trim, bar);
  }
}

/** A DOOR (and its frame) on a wall. */
function doorOn(m: Mesher, w: Wall, u: number, floor: number, width: number, height: number, door: string, trim: string): void {
  panel(m, w, u - width / 2 - 0.1, u + width / 2 + 0.1, floor, floor + height + 0.1, 0.03, trim);
  panel(m, w, u - width / 2, u + width / 2, floor, floor + height, 0.05, door);
}

/** Posts every <= `every` metres round a box's edge, from y0 to y1 (a house on posts, a porch's front). */
function postsRound(m: Mesher, b: Box, y0: number, y1: number, size: number, every: number, color: string, sides: Array<'front' | 'back' | 'left' | 'right'>): void {
  const h = size / 2, done = new Set<string>();
  const put = (x: number, z: number) => {
    const k = `${x.toFixed(2)},${z.toFixed(2)}`;
    if (done.has(k)) return;
    done.add(k);
    m.box(x - h, x + h, y0, y1, z - h, z + h, color);
  };
  const line = (ax: number, az: number, bx: number, bz: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / every));
    for (let i = 0; i <= n; i++) put(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n);
  };
  const x0 = b.x0 + h, x1 = b.x1 - h, z0 = b.z0 + h, z1 = b.z1 - h;
  if (sides.includes('front')) line(x0, z1, x1, z1);
  if (sides.includes('back')) line(x0, z0, x1, z0);
  if (sides.includes('left')) line(x0, z0, x0, z1);
  if (sides.includes('right')) line(x1, z0, x1, z1);
}

/** STEPS down from a floor at `top` to the ground (`ground`), `run` metres out from z at x0..x1 (going +z). */
function steps(m: Mesher, x0: number, x1: number, z: number, run: number, top: number, ground: number, color: string): void {
  const n = Math.max(1, Math.round((top - ground) / 0.19)), d = run / n;
  for (let i = 0; i < n; i++) m.box(x0, x1, ground - 0.25, top - ((i + 1) * (top - ground)) / (n + 1), z + i * d, z + (i + 1) * d, color);
}

/** A RAILING along a porch edge from a to b (at floor height y): top and bottom rails, and pickets between them. */
function railing(m: Mesher, a: [number, number], b: [number, number], y: number, color: string): void {
  m.beam([a[0], y + 0.08, a[1]], [b[0], y + 0.08, b[1]], 0.05, 0.06, color);
  m.beam([a[0], y + 0.88, a[1]], [b[0], y + 0.88, b[1]], 0.09, 0.07, color);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(len / 0.32);
  for (let i = 1; i < n; i++) {
    const t = i / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
    m.box(x - 0.025, x + 0.025, y + 0.14, y + 0.88, z - 0.025, z + 0.025, color, false, false);
  }
}

/** A railing along a porch's front, broken for the steps at the door (half-width `gap`). */
function frontRailing(m: Mesher, x0: number, x1: number, z: number, y: number, door: number, gap: number, color: string): void {
  if (door - gap > x0 + 0.3) railing(m, [x0, z], [door - gap, z], y, color);
  if (door + gap < x1 - 0.3) railing(m, [door + gap, z], [x1, z], y, color);
}

/**
 * BUILD A HOUSE into `near` (every detail) and `far` (a box and a roof). See the top for the styles.
 */
export function buildHouse(near: Mesher, far: Mesher, s: HouseSpec, low: number, high: number, roof: Mesher | null = null): void {
  const b = s.body, fy = high + s.floor, wy = fy + s.wallH;
  const w = walls(b);
  switch (s.style) {
    case 'cottage': case 'home': {
      // ---- NEAR ----
      // THE COUPLE'S OWN HOME IS HOLLOW (v0.11, the home stream; Joshua, 2026-11-28: "what about going in the house to
      // eat and explore"): given a `roof` mesher, its body's walls, windows and door are left out here (world/home draws
      // them with their rooms inside, and the front door that opens), and its roof goes into `roof`, its own mesh, so
      // it can fade away while the camera is inside. Its posts, skirt, corner boards and porch are drawn as before.
      const hollow = roof !== null;
      // on posts, with a dark lattice skirt set in under it (so the house reads solid, as island cottages do)
      postsRound(near, b, low - 0.3, fy - 0.2, 0.2, 2.6, POST, ['front', 'back', 'left', 'right']);
      near.box(b.x0 + 0.12, b.x1 - 0.12, low - 0.3, fy - 0.2, b.z0 + 0.12, b.z1 - 0.12, CRAWL, false, false);
      near.box(b.x0 - 0.04, b.x1 + 0.04, fy - 0.25, fy + 0.05, b.z0 - 0.04, b.z1 + 0.04, s.trim, false, false); // (the skirt board)
      if (!hollow) near.box(b.x0, b.x1, fy, wy, b.z0, b.z1, s.wall, false, false);
      // corner boards
      for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) near.box(x - 0.07, x + 0.07, fy, wy, z - 0.07, z + 0.07, s.trim, false, false);
      // the steep tin gable roof, ridge along the front (side gables), as plantation houses have
      (roof ?? near).gable(b.x0, b.x1, b.z0, b.z1, wy, (b.z1 - b.z0) * 0.32, 0.45, true, s.roof, s.wall, s.trim);
      if (!hollow) {
        // windows: two or three across the front either side of the door, along the sides and back
        windowRow(near, w.front, fy + 0.85, 0.85, 1.35, 2.4, s.trim, [s.doorX]);
        windowRow(near, w.back, fy + 0.85, 0.85, 1.35, 2.6, s.trim);
        windowRow(near, w.left, fy + 0.85, 0.85, 1.35, 2.8, s.trim);
        windowRow(near, w.right, fy + 0.85, 0.85, 1.35, 2.8, s.trim);
        doorOn(near, w.front, s.doorX, fy, 0.95, 2.05, s.door, s.trim);
      }
      if (s.porch) porch(near, s, b, s.porch, low, fy, wy);
      // ---- FAR ----
      far.box(b.x0, b.x1, low - 0.2, wy, b.z0, b.z1 + (s.porch ? s.porch.z1 - s.porch.z0 : 0), s.wall);
      far.gable(b.x0, b.x1, b.z0, b.z1, wy, (b.z1 - b.z0) * 0.32, 0.45, true, s.roof, s.wall, s.roof);
      break;
    }
    case 'beach': {
      // ---- NEAR ----
      // up on stilts: you can see under it (no skirt), the stilts thick
      postsRound(near, b, low - 0.3, fy - 0.15, 0.25, 3, POST, ['front', 'back', 'left', 'right']);
      near.box(b.x0 - 0.05, b.x1 + 0.05, fy - 0.3, fy + 0.05, b.z0 - 0.05, b.z1 + 0.05, s.trim, true, false); // (the floor's edge and underside)
      near.box(b.x0, b.x1, fy, wy, b.z0, b.z1, s.wall, false, false);
      for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) near.box(x - 0.07, x + 0.07, fy, wy, z - 0.07, z + 0.07, s.trim, false, false);
      // a low hip roof with deep eaves (shade, and wind: a hip roof holds better in a storm)
      near.hip(b.x0, b.x1, b.z0, b.z1, wy, 1.4, 0.75, s.roof, s.trim);
      // big windows to the view, and a sliding glass door onto the deck
      windowRow(near, w.front, fy + 0.6, 1.7, 1.6, 3.0, s.trim, [s.doorX], false);
      windowRow(near, w.back, fy + 0.9, 1.1, 1.2, 2.8, s.trim);
      windowRow(near, w.left, fy + 0.8, 1.2, 1.4, 3.0, s.trim, [], false);
      windowRow(near, w.right, fy + 0.8, 1.2, 1.4, 3.0, s.trim, [], false);
      panel(near, w.front, s.doorX - 1.05, s.doorX + 1.05, fy, fy + 2.2, 0.03, s.trim);
      panel(near, w.front, s.doorX - 0.95, s.doorX + 0.95, fy + 0.05, fy + 2.1, 0.05, GLASS);
      panel(near, w.front, s.doorX - 0.03, s.doorX + 0.03, fy + 0.05, fy + 2.1, 0.06, s.trim);
      if (s.porch) porch(near, s, b, s.porch, low, fy, wy);
      // ---- FAR ----
      far.box(b.x0, b.x1, fy - 0.3, wy, b.z0, b.z1, s.wall, true);
      for (const [x, z] of [[b.x0 + 0.3, b.z0 + 0.3], [b.x1 - 0.3, b.z0 + 0.3], [b.x0 + 0.3, b.z1 - 0.3], [b.x1 - 0.3, b.z1 - 0.3]]) far.box(x - 0.15, x + 0.15, low - 0.2, fy - 0.3, z - 0.15, z + 0.15, POST, false, false); // (its stilts)
      far.box(b.x0, b.x1, fy - 0.35, fy - 0.1, b.z1, s.porch ? s.porch.z1 : b.z1, DECK, true);
      far.hip(b.x0, b.x1, b.z0, b.z1, wy, 1.4, 0.75, s.roof, s.roof);
      break;
    }
    case 'family': {
      // ---- NEAR ----
      near.box(b.x0 - 0.06, b.x1 + 0.06, low - 0.3, fy, b.z0 - 0.06, b.z1 + 0.06, CONCRETE); // (the slab)
      near.box(b.x0, b.x1, fy, wy, b.z0, b.z1, s.wall, false, false);
      near.box(b.x0 - 0.02, b.x1 + 0.02, fy, fy + 0.25, b.z0 - 0.02, b.z1 + 0.02, s.trim, false, false); // (a base board)
      near.hip(b.x0, b.x1, b.z0, b.z1, wy, 1.8, 0.6, s.roof, s.trim);
      windowRow(near, w.front, fy + 0.9, 1.3, 1.3, 2.8, s.trim, [s.doorX], false);
      windowRow(near, w.back, fy + 0.9, 1.1, 1.2, 2.8, s.trim, [], false);
      windowRow(near, w.left, fy + 0.9, 1.1, 1.2, 3.0, s.trim, [], false);
      doorOn(near, w.front, s.doorX, fy, 1.0, 2.1, s.door, s.trim);
      near.shed(s.doorX - 1.0, s.doorX + 1.0, b.z1, b.z1 + 1.0, fy + 2.55, fy + 2.35, s.roof, s.trim); // (a hood over the door)
      steps(near, s.doorX - 0.9, s.doorX + 0.9, b.z1, s.steps, fy, low, CONCRETE);
      // the carport: its own slab, posts along the driveway side, a low roof off the house wall
      if (s.carport) {
        const c = s.carport, roofY = fy + 2.55;
        near.box(c.x0, c.x1, low - 0.3, high + 0.06, c.z0, c.z1, CONCRETE);
        for (const z of [c.z0 + 0.3, (c.z0 + c.z1) / 2, c.z1 - 0.3]) near.box(c.x1 - 0.3, c.x1 - 0.1, high, roofY, z - 0.1, z + 0.1, s.trim);
        near.box(c.x0, c.x1 + 0.2, roofY, roofY + 0.18, c.z0 - 0.1, c.z1 + 0.3, s.trim, true, false);
        near.quad([c.x0, roofY + 0.18, c.z0 - 0.1], [c.x1 + 0.2, roofY + 0.18, c.z0 - 0.1], [c.x1 + 0.2, roofY + 0.18, c.z1 + 0.3], [c.x0, roofY + 0.18, c.z1 + 0.3], s.roof, [0, 1, 0]);
        // (storage at the carport's back, as island carports have: a closed box)
        near.box(c.x0, c.x1 - 0.4, high, roofY, c.z0, c.z0 + 1.8, s.wall, false, false);
        far.box(c.x0, c.x1 + 0.2, high, roofY + 0.18, c.z0, c.z1, s.roof);
      }
      // the lanai out back: a slab, posts, and a shed roof off the eaves
      if (s.lanai) {
        const l = s.lanai;
        near.box(l.x0, l.x1, low - 0.3, fy - 0.08, l.z0, l.z1, CONCRETE);
        postsRound(near, { x0: l.x0, x1: l.x1, z0: l.z0, z1: l.z1 }, fy - 0.08, wy - 0.35, 0.14, 2.6, s.trim, ['back']);
        near.shed(l.x0 - 0.2, l.x1 + 0.2, l.z1, l.z0 - 0.3, wy - 0.15, wy - 0.45, s.roof, s.trim);
        panel(near, w.back, l.x0 + 0.6, l.x0 + 2.4, fy, fy + 2.1, 0.05, GLASS); // (a sliding door onto it)
      }
      // ---- FAR ----
      far.box(b.x0, b.x1, low - 0.2, wy, b.z0, b.z1, s.wall);
      far.hip(b.x0, b.x1, b.z0, b.z1, wy, 1.8, 0.6, s.roof, s.roof);
      break;
    }
    case 'church': {
      // ---- NEAR ----
      near.box(b.x0 - 0.1, b.x1 + 0.1, low - 0.3, fy, b.z0 - 0.1, b.z1 + 0.1, CONCRETE);
      near.box(b.x0, b.x1, fy, wy, b.z0, b.z1, s.wall, false, false);
      const rise = (b.x1 - b.x0) * 0.42;
      near.gable(b.x0, b.x1, b.z0, b.z1, wy, rise, 0.4, false, s.roof, s.wall, s.trim);
      // tall narrow windows down both sides, with a pointed glass top
      for (const side of [w.left, w.right]) {
        const len = side.to - side.from, n = Math.floor(len / 3);
        for (let i = 0; i < n; i++) {
          const u = side.from + (len * (i + 0.5)) / n;
          if (u > b.z1 - 3.5) continue; // (not behind the steeple)
          windowOn(near, side, u, fy + 1.2, 0.8, 2.4, s.trim, false);
          near.tri(side.at(u - 0.4, fy + 3.6, 0.05), side.at(u + 0.4, fy + 3.6, 0.05), side.at(u, fy + 4.1, 0.05), GLASS, side.out);
        }
      }
      // the steeple: a square tower over the front doors, a belfry, a spire and a cross
      const tx0 = s.doorX - 1.5, tx1 = s.doorX + 1.5, tz0 = b.z1 - 3, tz1 = b.z1 + 0.15;
      const top = wy + rise + 1.0;
      near.box(tx0, tx1, fy, top, tz0, tz1, s.wall, false, true);
      near.box(tx0 - 0.1, tx1 + 0.1, top, top + 0.2, tz0 - 0.1, tz1 + 0.1, s.trim, true, true);
      near.box(tx0 + 0.1, tx1 - 0.1, top + 0.2, top + 2.0, tz0 + 0.1, tz1 - 0.1, s.wall, false, false);
      const belfry = walls({ x0: tx0 + 0.1, x1: tx1 - 0.1, z0: tz0 + 0.1, z1: tz1 - 0.1 });
      for (const side of [belfry.front, belfry.back, belfry.left, belfry.right]) {
        const mid = (side.from + side.to) / 2;
        panel(near, side, mid - 0.55, mid + 0.55, top + 0.5, top + 1.7, 0.03, '#2a2622');
      }
      near.box(tx0, tx1, top + 2.0, top + 2.2, tz0, tz1, s.trim, true, true);
      near.pyramid(s.doorX, (tz0 + tz1) / 2, 1.5, top + 2.2, 5.0, s.roof);
      const cy = top + 7.2, cz = (tz0 + tz1) / 2;
      near.box(s.doorX - 0.06, s.doorX + 0.06, cy - 0.1, cy + 1.3, cz - 0.06, cz + 0.06, '#f6e7a8');
      near.box(s.doorX - 0.4, s.doorX + 0.4, cy + 0.75, cy + 0.9, cz - 0.06, cz + 0.06, '#f6e7a8');
      const tw = walls({ x0: tx0, x1: tx1, z0: tz0, z1: tz1 });
      doorOn(near, tw.front, s.doorX, fy, 1.9, 2.7, s.door, s.trim);
      panel(near, tw.front, s.doorX - 0.03, s.doorX + 0.03, fy, fy + 2.7, 0.06, s.trim);
      windowOn(near, tw.front, s.doorX, fy + 4.2, 0.9, 1.6, s.trim, false);
      // the front steps
      if (s.porch) steps(near, s.porch.x0, s.porch.x1, b.z1 + 0.15, s.porch.z1 - s.porch.z0, fy, low, CONCRETE);
      // ---- FAR ----
      far.box(b.x0, b.x1, low - 0.2, wy, b.z0, b.z1, s.wall);
      far.gable(b.x0, b.x1, b.z0, b.z1, wy, rise, 0.4, false, s.roof, s.wall, s.roof);
      far.box(tx0, tx1, low - 0.2, top + 2.2, tz0, tz1, s.wall);
      far.pyramid(s.doorX, (tz0 + tz1) / 2, 1.5, top + 2.2, 5.0, s.roof);
      break;
    }
    case 'pavilion': {
      // ---- NEAR ----
      near.box(b.x0, b.x1, low - 0.3, high + 0.15, b.z0, b.z1, CONCRETE);
      const py = high + 0.15, ry = py + s.wallH;
      postsRound(near, b, py, ry, 0.2, 4, WOOD, ['front', 'back']);
      near.hip(b.x0 + 0.1, b.x1 - 0.1, b.z0 + 0.1, b.z1 - 0.1, ry, 1.3, 0.5, s.roof, s.trim);
      // two picnic tables
      for (const x of [b.x0 + (b.x1 - b.x0) * 0.3, b.x0 + (b.x1 - b.x0) * 0.7]) {
        const z = (b.z0 + b.z1) / 2;
        near.box(x - 0.4, x + 0.4, py + 0.72, py + 0.78, z - 0.9, z + 0.9, WOOD, true);
        for (const sz of [-0.65, 0.65]) near.box(x + sz - 0.15, x + sz + 0.15, py + 0.42, py + 0.47, z - 0.9, z + 0.9, WOOD, true);
        for (const lz of [-0.7, 0.7]) near.box(x - 0.7, x + 0.7, py, py + 0.72, z + lz - 0.05, z + lz + 0.05, POST, false, false);
      }
      // ---- FAR ----
      far.box(b.x0, b.x1, low - 0.2, high + 0.15, b.z0, b.z1, CONCRETE);
      far.hip(b.x0 + 0.1, b.x1 - 0.1, b.z0 + 0.1, b.z1 - 0.1, ry, 1.3, 0.5, s.roof, s.roof);
      for (const [x, z] of [[b.x0 + 0.3, b.z0 + 0.3], [b.x1 - 0.3, b.z0 + 0.3], [b.x0 + 0.3, b.z1 - 0.3], [b.x1 - 0.3, b.z1 - 0.3]]) far.box(x - 0.1, x + 0.1, py, ry, z - 0.1, z + 0.1, WOOD);
      break;
    }
  }
}

/**
 * A FRONT PORCH (or a beach house's deck): its floor, posts along its front, a railing with a gap for the steps, the
 * steps down, and a shed roof off the house's eaves.
 */
function porch(m: Mesher, s: HouseSpec, b: Box, p: Box, low: number, fy: number, wy: number): void {
  // (the floor, and posts under it to the ground)
  m.box(p.x0, p.x1, fy - 0.18, fy, p.z0, p.z1, DECK, true);
  postsRound(m, p, low - 0.3, fy - 0.18, 0.18, 2.6, POST, ['front']);
  // (posts holding its roof, the roof, and the railing)
  const roofHi = wy - 0.12, roofLo = roofHi - (p.z1 - p.z0 + 0.3) * 0.22;
  postsRound(m, p, fy, roofLo - 0.08, 0.14, 2.6, s.trim, ['front']);
  m.shed(p.x0 - 0.25, p.x1 + 0.25, b.z1, p.z1 + 0.3, roofHi, roofLo, s.roof, s.trim);
  frontRailing(m, p.x0 + 0.1, p.x1 - 0.1, p.z1 - 0.07, fy, s.doorX, 0.9, s.trim);
  railing(m, [p.x0 + 0.07, p.z0 + 0.1], [p.x0 + 0.07, p.z1 - 0.1], fy, s.trim);
  railing(m, [p.x1 - 0.07, p.z0 + 0.1], [p.x1 - 0.07, p.z1 - 0.1], fy, s.trim);
  // (the steps down at the door: as far out as yards.ts left room for, in front of the porch)
  steps(m, s.doorX - 0.85, s.doorX + 0.85, p.z1, s.steps, fy, low, DECK);
  // (a handrail down each side of the steps, v0.11: the steps are walked now, and yards.ts `rails` keeps you on them
  //  between these, so you go up and down them, not over their sides)
  for (const sx of [-1, 1]) {
    const x = s.doorX + sx * 0.81, zb = p.z1 + s.steps;
    m.beam([x, fy + 0.86, p.z1], [x, low + 0.86, zb - 0.04], 0.05, 0.06, s.trim);
    m.box(x - 0.04, x + 0.04, low - 0.25, low + 0.92, zb - 0.08, zb, s.trim);
  }
}
