// ============================================================================
// roads.ts: STREAM C's ROADS for the game: `createRoads(ground, opts)` gives the contract's RoadNetwork.
//
//   the graph      network.ts (the baked real roads or the stand-in, D's street, the connector) and graph.ts (A*,
//                  nearest, on the road)
//   the drawing    roadMesh.ts: TWO draw calls for the whole network, a near mesh (in detail, round the camera) and
//                  a far one (simple, everything)
//
// THE NEAR MESH FOLLOWS THE CAMERA: it covers NEAR_R (450 m) round where it was built. When the camera has gone
// 150 m from there, a new one is built round the camera a few milliseconds a frame (`budgetMs`, so no frame stalls),
// and swapped in when it is done; the old one stays on screen until then (it still reaches 300 m past the camera).
// The far mesh is told, in its shader, not to draw inside the near mesh's circle, so the two never overlap.
//
// Where it sits: the group's position is the network's middle (rounded), and its meshes are built round that, so
// their numbers stay small (sharp on the graphics chip). Add `group` to main.ts's `world` (the floating origin moves
// it with the rest). `camera.position` is read in island metres, as main.ts keeps it between frames.
// ============================================================================
import * as THREE from 'three';
import type { Lot, RoadNetwork, Route, XZ } from '../../game/contracts';
import type { BakedRoads } from './format';
import { roadLabel, type RoadGraph } from './graph';
import { buildNetwork, type StreetIn } from './network';
import { nearR, NearBuilder, buildFar } from './roadMesh';
import { detailChanges } from '../../core/detail';
import { liftWithDistance } from '../groundLift';
import { highGround } from '../lots/streetMesh';

export interface RoadsOptions {
  /** The baked real roads (format.ts `loadBakedRoads`): null or left out = the stand-in Kūhiō Hwy for now. */
  readonly baked?: BakedRoads | null;
  /** The procedural streets (D's `centreLine`), joined into the graph; D draws them itself. */
  readonly streets?: readonly StreetIn[];
  /** D's lots (so no real side street is put through a yard). */
  readonly lots?: readonly Lot[];
  /** Where the near mesh is built first (the couple's home): the rest follows the camera. */
  readonly start?: XZ;
  /** Milliseconds a frame for building the next near mesh (default 2). */
  readonly budgetMs?: number;
}

/** What createRoads gives: the contract's RoadNetwork, and a few extras for the integrator and other streams. */
export interface Roads extends RoadNetwork {
  /** The graph itself (for B's auto-travel, G's cars: junctions, edges, speed limits). */
  readonly graph: RoadGraph;
  /** Every road as a line (always filled here; optional in the contract). */
  readonly lines: NonNullable<RoadNetwork['lines']>;
  /** True while the stand-in is used (no baked roads yet: Joshua hasn't run the Action). */
  readonly standIn: boolean;
  /** Where D's street was joined on. */
  readonly joins: ReadonlyArray<{ readonly street: string; readonly to: string; readonly metres: number }>;
  /** Anything that came out wrong: empty is good. */
  readonly problems: readonly string[];
  /** Worth knowing, not wrong (side streets cut round the yards). */
  readonly notes: readonly string[];
  /** How much it draws, now. */
  readonly stats: { readonly drawCalls: number; readonly nearTriangles: number; readonly farTriangles: number;
    readonly edges: number; readonly junctions: number; readonly km: number };
  /** The ground changed (the 🔍 1 m lidar switched on or off): build both meshes again on the new heights. */
  refresh(): void;
}

/** How far the camera goes from the near mesh's middle before a new one is built (metres). */
const REBUILD = 150;
/** Past this far from the network's edge, or this high up, nothing is drawn (from the whole-island view the roads
 *  are thinner than a pixel and would only shimmer). */
const GONE = 9000, HIGH = 4000;

export function createRoads(ground: (x: number, z: number) => number, opts: RoadsOptions = {}): Roads {
  const net = buildNetwork({ baked: opts.baked, streets: opts.streets, lots: opts.lots, ground });
  const g = net.graph;
  const b = g.bounds;
  const ox = Math.round((b.x0 + b.x1) / 2), oz = Math.round((b.z0 + b.z1) / 2);
  // (the roads stand on the highest of the ground a metre round each point: bumps between points poked through)
  const roadGround = highGround(ground);
  const group = new THREE.Group();
  group.name = 'roads';
  group.position.set(ox, 0, oz);

  // ---- the materials: plain vertex-coloured Lambert, drawn a hair nearer than the ground (as D's street) ----
  const nearMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const farMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16 });
  // (the near roads lifted with distance from the camera, so the simpler ground further out never pokes through: v0.10.6)
  liftWithDistance(nearMat, 'roads-near');
  // (the far mesh's "hole": a circle where the near mesh is, in the mesh's own metres: x, z and the radius)
  const cut = { value: new THREE.Vector3(0, 0, 0) };
  farMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoadCut = cut;
    shader.vertexShader = 'varying vec2 vRoadXZ;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRoadXZ = position.xz;');
    shader.fragmentShader = 'uniform vec3 uRoadCut;\nvarying vec2 vRoadXZ;\n' + shader.fragmentShader.replace('void main() {',
      'void main() {\n  if (distance(vRoadXZ, uRoadCut.xy) < uRoadCut.z) discard; // (the near mesh draws here)');
  };
  farMat.customProgramCacheKey = () => 'mg-roads-far';

  const mesh = (name: string, mat: THREE.Material): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    m.name = name;
    m.matrixAutoUpdate = false; // (it never moves inside the group)
    m.updateMatrix();
    m.frustumCulled = true;
    group.add(m);
    return m;
  };
  const far = mesh('roads-far', farMat);
  const near = mesh('roads-near', nearMat);
  let farTris = 0, nearTris = 0;
  let nearAt = { x: 0, z: 0 };
  let building: NearBuilder | null = null;
  let detailSeen = 0;

  const buildFarNow = () => {
    const s = buildFar(g, roadGround, ox, oz);
    far.geometry.dispose();
    far.geometry = s.geometry();
    farTris = s.triangles;
  };
  const swapIn = (nb: NearBuilder) => {
    near.geometry.dispose();
    // (its ball: round where it was built, out past its edge, high enough for any hill in Wailua and the bridges)
    near.geometry = nb.strips.geometry({ x: nb.cx - ox, z: nb.cz - oz, r: nearR() + 120 });
    nearTris = nb.strips.triangles;
    nearAt = { x: nb.cx, z: nb.cz };
    cut.value.set(nb.cx - ox, nb.cz - oz, nearR() + 9); // (the near mesh reaches NEAR_R + 10..12: a hair of overlap, no gap)
  };
  const start = opts.start ?? (opts.streets?.[0]?.centre[0] ? { x: opts.streets[0].centre[0][0], z: opts.streets[0].centre[0][1] } : { x: ox, z: oz });
  const buildNearNow = (x: number, z: number) => {
    const nb = new NearBuilder(g, roadGround, x, z, ox, oz);
    nb.step(Infinity);
    swapIn(nb);
  };
  buildFarNow();
  buildNearNow(start.x, start.z);

  let km = 0;
  for (const e of g.live()) km += e.len / 1000;
  // THE ROADS AS LINES for the phone's map (contracts.ts `lines`): every piece of road, D's street and the connectors
  // too, a point every few metres as the graph has them, with its name and half its asphalt's width
  const lines = g.live().map((e) => {
    const points: XZ[] = [];
    for (let i = 0; i < e.pts.length; i += 2) points.push({ x: e.pts[i], z: e.pts[i + 1] });
    return { name: roadLabel(e.road), points, halfWidth: e.road.half };
  });
  const budget = opts.budgetMs ?? 2;

  const roads: Roads = {
    group, graph: g, lines, standIn: net.standIn, joins: net.joins, problems: net.problems, notes: net.notes,
    get stats() {
      return { drawCalls: (nearTris > 0 ? 1 : 0) + (farTris > 0 ? 1 : 0), nearTriangles: nearTris, farTriangles: farTris,
        edges: g.live().length, junctions: g.nodes.length, km };
    },
    nearest(x: number, z: number) {
      const s = g.nearestSpot(x, z);
      if (!s) return { x, z, metres: Infinity, road: '' };
      return { x: s.x, z: s.z, metres: s.d, road: roadLabel(s.edge.road) };
    },
    route(from: XZ, to: XZ): Route | null {
      return g.route(from, to);
    },
    onRoad(x: number, z: number, margin?: number): boolean {
      return g.onRoad(x, z, margin);
    },
    update(camera: THREE.Camera): void {
      const cx = camera.position.x, cz = camera.position.z;
      // (out past the network, or high over the island: nothing to see)
      const out = Math.max(b.x0 - cx, cx - b.x1, b.z0 - cz, cz - b.z1, 0);
      group.visible = out < GONE && camera.position.y - ground(cx, cz) < HIGH;
      if (!group.visible) return;
      // the next near mesh: carry on building it, or start one when the camera has moved on far enough
      // (the Detail setting changed: a near mesh of the new reach built from here, core/detail.ts)
      if (detailSeen !== detailChanges()) { detailSeen = detailChanges(); building = new NearBuilder(g, roadGround, cx, cz, ox, oz); }
      if (building) {
        if (building.step(budget)) { swapIn(building); building = null; }
      } else if (Math.hypot(cx - nearAt.x, cz - nearAt.z) > REBUILD) {
        building = new NearBuilder(g, roadGround, cx, cz, ox, oz);
      }
    },
    refresh(): void {
      building = null;
      buildFarNow();
      buildNearNow(nearAt.x, nearAt.z);
    },
  };
  return roads;
}
