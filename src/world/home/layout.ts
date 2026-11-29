// ============================================================================
// layout.ts: THE SMITHS' HOME, GENERATED FROM A ROOM LIST: its rooms, walls, doorways and every thing in it, with what
// the mind needs to use each thing (types.ts SmartObject). PLAIN DATA: no three.js.
//
// ADAPTED from GDM's `Game/src/world/home/homeLayout.ts` (commit c34921a): its room list (two rows of rooms either side
// of one hallway), its doorways and wall pieces cut round them, and its way of furnishing (`put`, `front`, `seat`, each
// thing's slots) are GDM's own; what is new is the room list itself, a NURSERY 👶, an open DOORWAY kind (no door: a
// plantation cottage has no futuristic sliding doors) and a HINGED front door (door.ts), no back door, and furniture
// placed to fit these smaller rooms.
//
// JOSHUA, 2026-11-28: "what about going in the house to eat and explore… maybe can work on that with a personal
// inventory with a house key 🔑 that lets you go in and out". The plan he approved: two bedrooms (theirs and a nursery),
// one bathroom, a kitchen, a living room and a hallway; "just an interact button to open the door, will automatically
// lock behind you".
//
// IT FITS INSIDE STREAM D's HOUSE (world/lots/yards.ts: the home's body is 10 m across its front and 9 m deep, its floor
// 0.8 m up on posts). The walls' OUTER faces are the body's sides, so the posts, corner boards and porch D draws meet
// them; everything here is in the HOUSE'S OWN METRES: x along the front wall, z from the front wall (0) to the back
// (D), the floor at y 0. home.ts puts that frame in the world (turned with the lot, the floor at D's floor height).
//
//     z = D   +-------------+--------+------------+
//             | our bedroom |  bath  |  nursery   |   BACK ROW: each room's doorway onto the hall
//             |  (double)   |  🚽 🚿  |  👶 crib    |
//             +------D------+---D----+-----D------+
//             |                 HALL               |
//             +- - - - - - - +-----+- - - - - - - -+   FRONT ROW: the living room and kitchen open onto the hall
//             |   living     |entry|   kitchen     |
//             |   🛋  📺      |     |  🧊 fridge     |
//     z = 0   +--------------+--D--+---------------+   (the front door, in the middle: D's porch steps are there)
// ============================================================================
import type { ActorId, Motion, ObjectSlot, ObjectType, SmartObject, Vec2 } from './types';
import { START_STOCK } from './food';
import { OUTER_THICK } from './blocks';

/** The kinds of room a home is made of (GDM's, and the nursery). */
export type RoomKind = 'mainBedroom' | 'bedroom' | 'nursery' | 'bathroom' | 'ensuite' | 'living' | 'entry' | 'kitchen' | 'hall';

/** A rectangle on the floor, metres: x from x0 to x1, z from z0 to z1. */
export interface Rect {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

/** One room as built. */
export interface Room {
  readonly id: string;
  readonly kind: RoomKind;
  readonly name: string;
  readonly rect: Rect;
}

/**
 * A DOORWAY: two rooms joined at a point on the wall between them.
 *   open      no wall at all (the living room and the kitchen onto the hall: GDM's)
 *   doorway   a gap in a wall with no door in it (the bedrooms' and the bathroom's: Mow & Grow, a cottage's doorways)
 *   hinged    the FRONT DOOR: a real door on hinges with handles (door.ts), locked when shut
 *   sliding   GDM's automatic sliding doors (kept so GDM's code reads the same; none in this home)
 * `outside` is the name used for the world beyond an outer door.
 */
export interface Doorway {
  readonly id: string;
  readonly rooms: readonly [string, string];
  /** its middle, on the wall */
  readonly at: Vec2;
  /** how wide the gap is, metres */
  readonly width: number;
  /** the wall it is in runs along x ('x') or along z ('z') */
  readonly along: 'x' | 'z';
  readonly kind: 'sliding' | 'open' | 'doorway' | 'hinged';
}

/** A STRAIGHT PIECE OF WALL (doorways are gaps between pieces). Windows are wall that can be looked out of. */
export interface WallPiece {
  readonly a: Vec2;
  readonly b: Vec2;
  readonly outer: boolean;
  /** a window along it (only the drawing cares: it is still wall to walk into) */
  readonly window?: boolean;
}

/** The whole home. */
export interface HomeLayout {
  readonly id: string;
  readonly name: string;
  /** where the house's own 0,0 sits (in this frame: always 0,0; home.ts moves the frame into the world) */
  readonly origin: Vec2;
  readonly size: { readonly w: number; readonly d: number };
  readonly rooms: readonly Room[];
  readonly doors: readonly Doorway[];
  readonly walls: readonly WallPiece[];
  readonly objects: readonly SmartObject[];
  /** where each resident starts (and later, comes home to) */
  readonly spawns: Readonly<Record<ActorId, Vec2>>;
  /** a place or two in each room to stand about in (wandering, a chat): room id to spots */
  readonly standSpots: Readonly<Record<string, readonly Vec2[]>>;
}

/** One room of a row in the list, and how wide it is. */
export interface RoomSpec {
  readonly kind: RoomKind;
  readonly width: number;
  readonly name?: string;
  /** the doorway onto the hall: how far along the room's south wall its middle is, metres (default: the middle) */
  readonly doorAt?: number;
}

/** A HOME AS A ROOM LIST: the back row and the front row, their depths, the hall between, who sleeps where. */
export interface HomeSpec {
  readonly id: string;
  readonly name: string;
  readonly back: readonly RoomSpec[];
  readonly front: readonly RoomSpec[];
  readonly backDepth: number;
  readonly hallWidth: number;
  readonly frontDepth: number;
  /** the main bed's two sides: [the -x side, the +x side] */
  readonly mainBed: readonly [ActorId, ActorId];
  /** who lives here, and where each starts */
  readonly residents: Readonly<Record<ActorId, Vec2>>;
}

/**
 * THE SMITHS' HOME, sized to fit D's home body (10 x 9 m) less its outer walls (OUTER_THICK each side): 9.8 x 8.8 m
 * of room. The entry is in the middle so the front door is where D's porch steps come up (yards.ts `doorX`). Kimberly
 * on the bed's -x side and Mark on its +x side (a first guess, as GDM's Mary and John were: Joshua can swap them).
 */
export const SMITH_HOME: HomeSpec = {
  id: 'smith-home',
  name: "The Smiths' home",
  back: [
    { kind: 'mainBedroom', width: 4.0, name: 'Our bedroom', doorAt: 3.25 },
    { kind: 'bathroom', width: 2.2, name: 'Bathroom', doorAt: 0.7 },
    { kind: 'nursery', width: 3.6, name: 'Nursery 👶', doorAt: 0.75 },
  ],
  front: [
    { kind: 'living', width: 4.1, name: 'Living room' },
    { kind: 'entry', width: 1.6, name: 'Entry' },
    { kind: 'kitchen', width: 4.1, name: 'Kitchen' },
  ],
  frontDepth: 3.9,
  hallWidth: 1.2,
  backDepth: 3.7,
  mainBed: ['kimberly', 'mark'],
  residents: { kimberly: { x: 2.3, z: 4.5 }, mark: { x: 7.5, z: 4.5 } },
};

/** The size of D's home body this was made for (yards.ts houseSize 'home'), metres: home.ts checks it still fits. */
export const BODY_FOR = { w: 10, d: 9 } as const;

/** Inner doorways and the front door: how wide the gap is (the front door's: GDM door.ts's 0.9 m panel and its posts). */
const DOOR_WIDTH = 0.9, FRONT_DOOR_WIDTH = 1.04;
/** Compass yaws in the house's frame: facing +z (toward the back) is 0, +x PI/2, -x -PI/2, toward the front PI. */
const NORTH = 0, EAST = Math.PI / 2, SOUTH = Math.PI, WEST = -Math.PI / 2;
/**
 * SEATS (GDM homeLayout.ts, Joshua 2026-11-26): sitting takes a body BACK from where it stood to where its hips rest by
 * about this much (each body's own `seatFor().back`), metres: the body stands this far in front of where its hips go.
 */
export const SEAT_BACK = 0.37;
/** Where the hips rest, metres along the seat's facing from the thing's middle (GDM's numbers). */
const SOFA_HIPS = 0.2, ARMCHAIR_HIPS = 0.15, TOILET_HIPS = 0.06;

/**
 * BUILDS THE HOME from its room list, in its own frame (its front-left inside corner of the walls' lines at 0,0).
 */
export function generateHome(spec: HomeSpec = SMITH_HOME): HomeLayout {
  const origin: Vec2 = { x: 0, z: 0 };
  const W = Math.max(sum(spec.back), sum(spec.front));
  const zHall0 = spec.frontDepth, zHall1 = spec.frontDepth + spec.hallWidth, D = zHall1 + spec.backDepth;
  const at = (x: number, z: number): Vec2 => ({ x, z });

  // ---- 1. ROOMS: the back row, the hall, the front row (the last room of a row stretched to the full width) --------
  const rooms: Room[] = [];
  const kindCount = new Map<RoomKind, number>();
  const idFor = (kind: RoomKind): string => {
    const n = (kindCount.get(kind) ?? 0) + 1;
    kindCount.set(kind, n);
    return n === 1 ? kind : `${kind}${n}`;
  };
  const specOf = new Map<string, RoomSpec>();
  const addRow = (row: readonly RoomSpec[], z0: number, z1: number): Room[] => {
    const made: Room[] = [];
    let x = 0;
    row.forEach((r, i) => {
      const x1 = i === row.length - 1 ? W : x + r.width;
      const id = idFor(r.kind);
      const room: Room = { id, kind: r.kind, name: r.name ?? id, rect: { x0: x, z0, x1, z1 } };
      rooms.push(room);
      made.push(room);
      specOf.set(id, r);
      x = x1;
    });
    return made;
  };
  const backRow = addRow(spec.back, zHall1, D);
  rooms.push({ id: 'hall', kind: 'hall', name: 'Hallway', rect: { x0: 0, z0: zHall0, x1: W, z1: zHall1 } });
  const frontRow = addRow(spec.front, 0, zHall0);
  const L = (id: string): Rect => rooms.find((r) => r.id === id)!.rect;

  // ---- 2. DOORWAYS ---------------------------------------------------------------------------------------------
  const doors: Doorway[] = [];
  // the back row: each room's doorway onto the hall, in its south wall (where its spec says, else the middle)
  for (const room of backRow) {
    const r = L(room.id), along = specOf.get(room.id)?.doorAt;
    doors.push({ id: `door-${room.id}`, rooms: ['hall', room.id], at: at(along !== undefined ? r.x0 + along : (r.x0 + r.x1) / 2, r.z0), width: DOOR_WIDTH, along: 'x', kind: 'doorway' });
  }
  // the front row: open onto the hall along its whole width (an open doorway every 0.75 m along it, as GDM's, so the
  // way from the hall in can come straight in), and the entry's FRONT DOOR in the middle of its south wall
  for (const room of frontRow) {
    const r = L(room.id);
    if (room.kind !== 'entry') {
      const steps = Math.max(1, Math.floor((r.x1 - r.x0 - 0.6) / 0.75));
      for (let k = 0; k <= steps; k++) {
        const x = r.x0 + 0.3 + ((r.x1 - r.x0 - 0.6) * k) / steps;
        doors.push({ id: `open-${room.id}-${k}`, rooms: ['hall', room.id], at: at(x, r.z1), width: 0.75, along: 'x', kind: 'open' });
      }
    } else {
      // (the entry opens onto the hall across its width, its side walls keeping it a little lobby by the front door)
      doors.push({ id: `open-${room.id}`, rooms: ['hall', room.id], at: at((r.x0 + r.x1) / 2, r.z1), width: r.x1 - r.x0, along: 'x', kind: 'open' });
      doors.push({ id: 'front-door', rooms: [room.id, 'outside'], at: at((r.x0 + r.x1) / 2, 0), width: FRONT_DOOR_WIDTH, along: 'x', kind: 'hinged' });
    }
  }

  // ---- 3. WALLS: the outer box, the hall's north wall, the back row's partitions and the entry's sides; each cut where
  // a doorway with a wall round it is (a doorway, the front door; open doorways have no wall at all) -----------------
  const walls: WallPiece[] = [];
  const cut = doors.filter((d) => d.kind !== 'open');
  /** A straight wall from a to b (house metres), cut round every doorway that lies on it. */
  const wall = (ax: number, az: number, bx: number, bz: number, outer: boolean, window = false): void => {
    const horizontal = az === bz;
    const lo = horizontal ? Math.min(ax, bx) : Math.min(az, bz), hi = horizontal ? Math.max(ax, bx) : Math.max(az, bz);
    const cuts = cut
      .filter((d) => (horizontal ? d.along === 'x' && Math.abs(d.at.z - az) < 1e-6 : d.along === 'z' && Math.abs(d.at.x - ax) < 1e-6))
      .map((d) => { const c = horizontal ? d.at.x : d.at.z; return [c - d.width / 2, c + d.width / 2] as const; })
      .filter(([a, b]) => b > lo && a < hi)
      .sort((p, q) => p[0] - q[0]);
    let from = lo;
    for (const [a, b] of cuts) {
      if (a > from + 1e-6) walls.push(horizontal ? { a: at(from, az), b: at(a, az), outer, window } : { a: at(ax, from), b: at(ax, a), outer, window });
      from = Math.max(from, b);
    }
    if (hi > from + 1e-6) walls.push(horizontal ? { a: at(from, az), b: at(hi, az), outer, window } : { a: at(ax, from), b: at(ax, hi), outer, window });
  };
  wall(0, 0, W, 0, true, true);     // the front, windows
  wall(0, D, W, D, true, true);     // the back, windows
  wall(0, 0, 0, D, true, true);     // the -x side
  wall(W, 0, W, D, true, true);     // the +x side
  wall(0, zHall1, W, zHall1, false);   // the hall's back wall, the back row's doorways in it
  for (const room of backRow.slice(1)) { const r = L(room.id); wall(r.x0, zHall1, r.x0, D, false); }
  for (const room of frontRow) {
    // (only the entry is walled off from its neighbours; the living room and kitchen are open to the hall)
    if (room.kind !== 'entry') continue;
    const r = L(room.id);
    wall(r.x0, 0, r.x0, zHall0, false);
    wall(r.x1, 0, r.x1, zHall0, false);
  }

  // ---- 4. FURNISHING: each room's things against its walls (GDM's `put`, `front` and `seat`) ----------------------
  const objects: SmartObject[] = [];
  const standSpots: Record<string, Vec2[]> = {};
  const used = new Map<string, number>();
  /** Put a thing in the home; returns its id. */
  const put = (type: ObjectType, name: string, room: string, x: number, z: number, facing: number, w: number, d: number, slots: SlotSpec[], extra: { items?: SmartObject['items']; tags?: string[] } = {}): string => {
    const n = (used.get(type) ?? 0) + 1;
    used.set(type, n);
    const id = `${type}-${n}`;
    objects.push({
      id, type, name, room, at: at(x, z), facing, size: { w, d },
      slots: slots.map((s) => ({ id: s.id, use: at(s.use[0], s.use[1]), facing: s.facing, approach: at(s.approach[0], s.approach[1]), motion: s.motion, ...(s.owner ? { owner: s.owner } : {}) })),
      ...(extra.items ? { items: extra.items } : {}),
      ...(extra.tags ? { tags: extra.tags } : {}),
    });
    return id;
  };
  /** A slot standing in front of a thing: `out` metres out along the way its front faces, the body facing back at it. */
  const front = (id: string, x: number, z: number, facing: number, out: number, motion: Motion = 'stand', owner?: ActorId): SlotSpec => ({
    id, use: [x + Math.sin(facing) * out, z + Math.cos(facing) * out], facing: facing + Math.PI,
    approach: [x + Math.sin(facing) * (out + 0.5), z + Math.cos(facing) * (out + 0.5)], motion, owner,
  });
  /** A SEAT (GDM's): the body stands SEAT_BACK in front of where its hips will rest, facing the way the seat faces. */
  const seat = (id: string, x: number, z: number, facing: number, hipsAt: number, owner?: ActorId): SlotSpec => {
    const s = Math.sin(facing), c = Math.cos(facing), u = hipsAt + SEAT_BACK;
    return { id, use: [x + s * u, z + c * u], facing, approach: [x + s * (u + 0.55), z + c * (u + 0.55)], motion: 'sit', owner };
  };
  const spots = (room: string, ...pts: [number, number][]): void => { standSpots[room] = pts.map(([x, z]) => at(x, z)); };

  for (const room of rooms) {
    const r = L(room.id), cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    switch (room.kind) {
      case 'mainBedroom': {
        // OUR BEDROOM: a double bed, its head against the back wall, one side each (who sleeps where: spec.mainBed);
        // a wardrobe against the hall wall; windows by the bed and beside it on the back wall
        const bx = cx - 0.15, bz = r.z1 - 1.05;
        put('bed', 'Our bed', room.id, bx, bz, SOUTH, 1.6, 2.1, [
          { id: 'west', use: [bx - 0.4, r.z1 - 0.55], facing: SOUTH, approach: [bx - 1.25, bz], motion: 'lie', owner: spec.mainBed[0] },
          { id: 'east', use: [bx + 0.4, r.z1 - 0.55], facing: SOUTH, approach: [bx + 1.25, bz], motion: 'lie', owner: spec.mainBed[1] },
        ], { tags: ['double'] });
        // (the wardrobe against the hall wall, by the -x corner: on the side wall it closed the way round the bed's foot
        //  to Kimberly's side, the self-test's walk grid found)
        put('wardrobe', 'Wardrobe', room.id, r.x0 + 0.85, r.z0 + 0.3, NORTH, 1.2, 0.6, [front('front', r.x0 + 0.85, r.z0 + 0.3, NORTH, 0.65)]);
        put('window', 'Bedroom window', room.id, r.x0 + 0.05, bz, EAST, 0.85, 0.1, [front('look', r.x0 + 0.05, bz, EAST, 0.55)]);
        put('window', 'Bedroom back window', room.id, r.x1 - 0.55, r.z1 - 0.05, SOUTH, 0.75, 0.1, [front('look', r.x1 - 0.55, r.z1 - 0.05, SOUTH, 0.55)]);
        spots(room.id, [cx - 0.2, r.z0 + 1.0]);
        break;
      }
      case 'ensuite':
      case 'bathroom': {
        // THE BATHROOM (GDM's): a toilet against the back wall at the +x end; a shower in the back -x corner; a sink on
        // the +x wall nearer the door; a small window over the toilet
        const tx = r.x1 - 0.5, tz = r.z1 - 0.4;
        put('toilet', 'Toilet', room.id, tx, tz, SOUTH, 0.4, 0.7, [seat('seat', tx, tz, SOUTH, TOILET_HIPS)]);
        const sx = r.x0 + 0.55, sz = r.z1 - 0.55;
        put('shower', 'Shower', room.id, sx, sz, SOUTH, 1.1, 1.1, [{ id: 'in', use: [sx, sz], facing: SOUTH, approach: [sx + 0.3, sz - 0.9], motion: 'stand' }]);
        const kz = r.z0 + 1.25;
        put('sink', 'Bathroom sink', room.id, r.x1 - 0.25, kz, WEST, 0.5, 0.45, [front('front', r.x1 - 0.25, kz, WEST, 0.5)]);
        put('window', 'Bathroom window', room.id, tx, r.z1 - 0.05, SOUTH, 0.55, 0.1, [front('look', tx, r.z1 - 0.05, SOUTH, 0.55)]);
        spots(room.id, [cx - 0.1, r.z0 + 0.9]);
        break;
      }
      case 'nursery': {
        // THE NURSERY 👶 (for baby Hope: GAME_DESIGN.md 10): a crib against the back wall, a rocking chair turned toward
        // it, a changing table on the +x wall, windows on the back and the +x side
        const kx = r.x1 - 1.35, kz = r.z1 - 0.4;
        put('crib', 'Crib', room.id, kx, kz, SOUTH, 1.3, 0.7, [front('look', kx, kz, SOUTH, 0.55)], { tags: ['baby'] });
        const ax = r.x0 + 1.0, az = r.z1 - 1.6, toCrib = Math.atan2(kx - ax, kz - az);
        put('armchair', 'Rocking chair', room.id, ax, az, toCrib, 0.75, 0.75, [seat('seat', ax, az, toCrib, ARMCHAIR_HIPS)], { tags: ['rocking', 'soft'] });
        put('changingTable', 'Changing table', room.id, r.x1 - 0.3, r.z0 + 1.2, WEST, 1.0, 0.55, [front('front', r.x1 - 0.3, r.z0 + 1.2, WEST, 0.6)], { tags: ['baby'] });
        put('window', 'Nursery window', room.id, r.x1 - 0.05, r.z1 - 1.45, WEST, 0.85, 0.1, [front('look', r.x1 - 0.05, r.z1 - 1.45, WEST, 0.55)]);
        put('window', 'Nursery back window', room.id, r.x0 + 0.9, r.z1 - 0.05, SOUTH, 0.75, 0.1, [front('look', r.x0 + 0.9, r.z1 - 0.05, SOUTH, 0.55)]);
        spots(room.id, [cx - 0.3, r.z0 + 0.9]);
        break;
      }
      case 'bedroom': {
        // (GDM's spare bedroom: a single bed; not in the Smiths' list, kept so another room list can have one)
        const bx = r.x1 - 0.55, bz = r.z1 - 1.0;
        put('bed', `Bed (${room.name.toLowerCase()})`, room.id, bx, bz, SOUTH, 0.9, 2.0, [{ id: 'side', use: [bx, r.z1 - 0.5], facing: SOUTH, approach: [bx - 0.85, bz], motion: 'lie' }], { tags: ['single', 'guest'] });
        spots(room.id, [cx - 0.4, r.z0 + 1.0]);
        break;
      }
      case 'living': {
        // THE LIVING ROOM: the screen on the -x wall; the sofa facing it (three seats); the front window, and one on the
        // -x wall nearer the front
        const sx = r.x0 + 0.15, sz = cz + 0.1;
        put('screen', 'TV', room.id, sx, sz, EAST, 1.6, 0.15, [front('front', sx, sz, EAST, 1.2)], { tags: ['screen'] });
        const fx = r.x0 + 2.75;
        put('sofa', 'Sofa', room.id, fx, sz, WEST, 2.3, 0.9, [
          seat('seat-1', fx, sz - 0.75, WEST, SOFA_HIPS), seat('seat-2', fx, sz, WEST, SOFA_HIPS), seat('seat-3', fx, sz + 0.75, WEST, SOFA_HIPS),
        ], { tags: ['faces-screen', 'soft'] });
        put('window', 'Front window', room.id, r.x0 + 2.0, r.z0 + 0.05, NORTH, 1.2, 0.1, [front('look', r.x0 + 2.0, r.z0 + 0.05, NORTH, 0.9)]);
        put('window', 'Side window', room.id, r.x0 + 0.05, r.z0 + 0.6, EAST, 0.7, 0.1, [front('look', r.x0 + 0.05, r.z0 + 0.6, EAST, 0.55)]);
        spots(room.id, [r.x0 + 1.4, r.z0 + 3.2], [r.x0 + 1.5, r.z0 + 0.9]);
        break;
      }
      case 'entry': {
        // THE ENTRY: a key hook 🔑 by the door (where a key can go later: the 🎒's house key)
        put('keyHook', 'Key hook', room.id, r.x1 - 0.07, 1.2, WEST, 0.3, 0.06, [front('front', r.x1 - 0.07, 1.2, WEST, 0.45)]);
        spots(room.id, [cx, r.z0 + 1.6]);
        break;
      }
      case 'kitchen': {
        // THE KITCHEN: the counter, the sink (under the front window) and the pantry along the front wall; the stove and
        // the fridge along the +x wall
        const fz = r.z0 + 0.3;
        put('counter', 'Counter', room.id, r.x0 + 0.75, fz, NORTH, 1.0, 0.6, [front('front', r.x0 + 0.75, fz, NORTH, 0.6)]);
        put('sink', 'Kitchen sink', room.id, r.x0 + 1.65, fz, NORTH, 0.8, 0.6, [front('front', r.x0 + 1.65, fz, NORTH, 0.6)]);
        put('cabinet', 'Pantry', room.id, r.x0 + 2.55, fz, NORTH, 0.9, 0.6, [front('front', r.x0 + 2.55, fz, NORTH, 0.6)], { items: START_STOCK.cabinet });
        const ex = r.x1 - 0.35;
        put('stove', 'Stove', room.id, ex, r.z0 + 1.75, WEST, 0.7, 0.65, [front('front', ex, r.z0 + 1.75, WEST, 0.65)]);
        put('fridge', 'Fridge', room.id, ex, r.z1 - 0.5, WEST, 0.8, 0.7, [front('front', ex, r.z1 - 0.5, WEST, 0.7)], { items: START_STOCK.fridge });
        put('window', 'Kitchen window', room.id, r.x0 + 1.65, r.z0 + 0.05, NORTH, 1.0, 0.1, [front('look', r.x0 + 1.65, r.z0 + 0.05, NORTH, 0.9)]);
        spots(room.id, [cx - 0.4, cz + 0.3]);
        break;
      }
      case 'hall': {
        spots(room.id, [r.x0 + 1.6, cz], [r.x1 - 1.6, cz]);
        break;
      }
    }
  }

  const spawns: Record<ActorId, Vec2> = {};
  for (const [who, p] of Object.entries(spec.residents)) spawns[who] = at(p.x, p.z);
  return { id: spec.id, name: spec.name, origin, size: { w: W, d: D }, rooms, doors, walls, objects, spawns, standSpots };
}

/** A slot before it is made: house metres. */
interface SlotSpec {
  readonly id: string;
  readonly use: readonly [number, number];
  readonly facing: number;
  readonly approach: readonly [number, number];
  readonly motion: Motion;
  readonly owner?: ActorId;
}

/** A row's width. */
function sum(row: readonly RoomSpec[]): number {
  return row.reduce((s, r) => s + r.width, 0);
}

/** The room a spot is in (on a wall between two, the first found), or null outside. */
export function roomAt(layout: HomeLayout, p: Vec2, slack = 0.02): Room | null {
  for (const room of layout.rooms) {
    const r = room.rect;
    if (p.x >= r.x0 - slack && p.x <= r.x1 + slack && p.z >= r.z0 - slack && p.z <= r.z1 + slack) return room;
  }
  return null;
}

/** Every slot of every thing, flat (for checks and the drawing). */
export function allSlots(layout: HomeLayout): { object: SmartObject; slot: ObjectSlot }[] {
  return layout.objects.flatMap((object) => object.slots.map((slot) => ({ object, slot })));
}

/** How thick the outer walls are (the layout's walls stand on lines this far in from D's body's sides, half of it). */
export const WALL_INSET = OUTER_THICK / 2;
