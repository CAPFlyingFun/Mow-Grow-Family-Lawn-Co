// ============================================================================
// neighbourhood.ts: THE FIRST NEIGHBOURHOOD, ready to put in the world: `createNeighbourhood(ground, seed)`.
//
// It gives the game a `LotProvider` (contracts.ts): the street's lots (each a customer's yard with its real lawn
// outlines, what a mower must keep off, and where you arrive), and one group that draws it all. The work is split:
//   street.ts      where the street goes (from the ground alone)
//   yards.ts       each lot's house, driveway, beds, trees' rings, fences, and its front and back lawns
//   plan.ts        who lives where, paint, fences (all decided before drawing: no three.js)
//   houses.ts      the houses, near and far versions
//   streetMesh.ts  the road, driveways, beds and stones (flat), fences, mailboxes and plants (solid)
//
// DRAW CALLS (what costs the phone most): the flat mesh 1, the solid mesh 1, and one per house (its near OR its far
// version: never both) = 2 + 15 = 17 for the whole street, plus 1 while the debug outlines are on. Two materials, both
// plain vertex-coloured Lambert (the flat one drawn a hair nearer: see streetMesh.ts).
//
// LEVEL OF DETAIL (`update(camera)`, each frame): a house within NEAR metres of the camera shows its near version,
// past FAR its far one (between the two it keeps what it had, so one on the edge doesn't flicker back and forth);
// the solid mesh (fences, plants, mailboxes: small things) only within SMALL_THINGS metres of the street; nothing at
// all past GONE metres (out on the far side of the island the street is a speck).
//
// Where it sits: its group's position is the street's middle, and every mesh in it is built round that, so its numbers
// stay small (sharp on the graphics chip). Add the group to main.ts's `world` (the floating origin moves it with the
// rest). `camera.position` is read in island metres, as main.ts keeps it between frames.
// ============================================================================
import * as THREE from 'three';
import { detail } from '../../core/detail';
import { liftWithDistance } from '../groundLift';
import type { LotProvider } from '../../game/contracts';
import { Mesher } from './builder';
import { buildHouse } from './houses';
import { HOME_LOT, planNeighbourhood, type NeighbourhoodPlan } from './plan';
import { buildStreet } from './streetMesh';
import type { LotDetail } from './yards';
import { houseLevel, type HouseLevel } from './floors';

/** Level-of-detail distances (metres from the camera). */
const NEAR = 120, FAR = 140, SMALL_THINGS = 450, GONE = 3500;

/** What createNeighbourhood gives: the contract's LotProvider, and a few extras for the integrator. */
export interface Neighbourhood extends LotProvider {
  readonly lots: readonly LotDetail[];
  /** The street's centre line, a point every 2 m (world x, z), from the water end: for stream C's roads later. */
  readonly centreLine: ReadonlyArray<readonly [number, number]>;
  /** Where the couple start (on their own front lawn) and where their mower is parked (their driveway's end). */
  readonly home: NeighbourhoodPlan['home'];
  /** Anything that came out wrong (a rule the street had to break, a lawn outline that isn't proper): empty is good. */
  readonly problems: readonly string[];
  /** How much it draws: draw calls (with every house near) and triangles (near / far). */
  readonly stats: { readonly drawCalls: number; readonly nearTriangles: number; readonly farTriangles: number };
  /** The debug view: each lawn's outline as a thin line loop (green), its holes (orange). Off to begin with. */
  showOutlines(on: boolean): void;
  /**
   * THE COUPLE'S HOME'S ROOF, its own mesh (v0.11, the home stream): world/home fades it away while the camera is inside
   * (it is a child of the home's near house mesh, so it is drawn only with it). Null if the street has no home.
   */
  readonly homeRoof: THREE.Mesh | null;
  /** Each house's ground and floor height (floors.ts `houseLevel`), by lot id: what it is drawn on. */
  readonly levels: ReadonlyMap<string, HouseLevel>;
}

/**
 * BUILD THE NEIGHBOURHOOD on this ground. Same ground and `seed`, same street, every time. `home` is the couple's
 * home lot spot (terrain.json `places.home_lot`).
 */
export function createNeighbourhood(ground: (x: number, z: number) => number, seed = 1, home: { x: number; z: number } = HOME_LOT): Neighbourhood {
  const plan = planNeighbourhood(ground, seed, home);
  const { street, lots } = plan;
  // the group sits at the street's middle (rounded: a tidy number)
  const mid = street.centre[Math.floor(street.centre.length / 2)];
  const ox = Math.round(mid[0]), oz = Math.round(mid[1]);
  const group = new THREE.Group();
  group.name = 'neighbourhood';
  group.position.set(ox, 0, oz);

  const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const flatMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  // (the street, driveways and beds lifted with distance from the camera: the simpler ground out there poked through)
  liftWithDistance(flatMat, 'street-flat');
  const add = (g: THREE.BufferGeometry | null, mat: THREE.Material, name: string, x = 0, z = 0): THREE.Mesh | null => {
    if (!g) return null;
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.position.set(x, 0, z);
    m.matrixAutoUpdate = false; // (it never moves inside the group: its matrix is worked out once)
    m.updateMatrix();
    group.add(m);
    return m;
  };

  // ---- the street: flat things and small solid things ----
  const s = buildStreet(street, lots, ground, ox, oz);
  const flat = add(s.flat.geometry(), flatMat, 'street-flat');
  const solid = add(s.solid.geometry(), solidMat, 'street-solid');
  let nearTris = s.flat.triangles + s.solid.triangles, farTris = s.flat.triangles;

  // ---- the houses, near and far ----
  interface HouseLod { near: THREE.Mesh; far: THREE.Mesh; x: number; z: number; isNear: boolean }
  const houses: HouseLod[] = [];
  const levels = new Map<string, HouseLevel>();
  let homeRoof: THREE.Mesh | null = null;
  for (const lot of lots) {
    const spec = lot.house;
    if (!spec) continue;
    const f = lot.frame;
    // the ground under it: its lowest and highest, read at its corners and middle (body and porch: floors.ts)
    const level = houseLevel(lot, ground)!;
    levels.set(lot.id, level);
    const { low, high } = level;
    const near = new Mesher().frame(0, 0, f.yaw, lot.ds), far = new Mesher().frame(0, 0, f.yaw, lot.ds);
    // (the couple's home is hollow: its roof its own mesh, so world/home can fade it while the camera is inside)
    const roof = lot.hollow ? new Mesher().frame(0, 0, f.yaw, lot.ds) : null;
    buildHouse(near, far, spec, low, high, roof);
    nearTris += near.triangles + (roof?.triangles ?? 0); farTris += far.triangles;
    const n = add(near.geometry(), solidMat, `house-${lot.id}`, f.cx - ox, f.cz - oz);
    const fm = add(far.geometry(), solidMat, `house-${lot.id}-far`, f.cx - ox, f.cz - oz);
    if (n && fm) { fm.visible = false; houses.push({ near: n, far: fm, x: f.cx, z: f.cz, isNear: true }); }
    const rg = roof?.geometry();
    if (n && rg) {
      // (its own material, so it can fade without fading the rest of the street)
      homeRoof = new THREE.Mesh(rg, new THREE.MeshLambertMaterial({ vertexColors: true }));
      homeRoof.name = `house-${lot.id}-roof`;
      homeRoof.matrixAutoUpdate = false;
      homeRoof.updateMatrix();
      n.add(homeRoof);
    }
  }

  // ---- the debug view: the lawns' outlines as line loops ----
  let outlines: THREE.LineSegments | null = null;
  const makeOutlines = (): THREE.LineSegments => {
    const pos: number[] = [], col: number[] = [];
    const ring = (r: ReadonlyArray<readonly [number, number]>, c: THREE.Color) => {
      for (let i = 0; i < r.length; i++) {
        const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length];
        pos.push(x0 - ox, ground(x0, z0) + 0.3, z0 - oz, x1 - ox, ground(x1, z1) + 0.3, z1 - oz);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    };
    const green = new THREE.Color('#39ff6a'), orange = new THREE.Color('#ffa630');
    for (const lot of lots) for (const lawn of lot.lawns) { ring(lawn.outer, green); for (const h of lawn.holes) ring(h, orange); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
    l.renderOrder = 10; // (drawn over everything, so an outline under the grass still shows)
    l.name = 'lawn-outlines';
    return l;
  };

  const problems = [...street.problems, ...lots.flatMap((l) => l.problems.map((p) => `${l.id}: ${p}`))];
  const [mx, mz] = mid;

  return {
    lots, group, problems, home: plan.home, homeRoof, levels,
    centreLine: street.centre,
    stats: { drawCalls: 2 + houses.length + (homeRoof ? 1 : 0), nearTriangles: nearTris, farTriangles: farTris },
    update(camera: THREE.Camera): void {
      const cx = camera.position.x, cz = camera.position.z;
      const far = Math.hypot(cx - mx, cz - mz);
      group.visible = far < GONE + street.length / 2;
      if (!group.visible) return;
      if (solid) solid.visible = far < SMALL_THINGS + street.length / 2;
      if (flat) flat.visible = true;
      // (how far a house is drawn in detail: the Detail setting's share of NEAR / FAR, core/detail.ts)
      const sh = detail().houses, near = NEAR * sh, farOut = FAR * sh;
      for (const h of houses) {
        const d2 = (cx - h.x) * (cx - h.x) + (cz - h.z) * (cz - h.z);
        if (h.isNear && d2 > farOut * farOut) h.isNear = false;
        else if (!h.isNear && d2 < near * near) h.isNear = true;
        h.near.visible = h.isNear;
        h.far.visible = !h.isNear;
      }
    },
    showOutlines(on: boolean): void {
      if (on && !outlines) { outlines = makeOutlines(); group.add(outlines); }
      if (outlines) outlines.visible = on;
    },
  };
}
