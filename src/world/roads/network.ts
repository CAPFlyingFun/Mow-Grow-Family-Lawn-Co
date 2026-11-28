// ============================================================================
// network.ts: PUTTING THE ROAD GRAPH TOGETHER from what there is (no three.js: the node check runs it too).
//
//   1. THE MAIN ROADS: Wailua's real roads from the baked file (format.ts), or, until Joshua has run the "Fetch
//      roads" Action, a STAND-IN Kūhiō Hwy past the street's water end (standIn.ts).
//   2. THE PROCEDURAL STREETS (hybrid, decided 2026-11-27): stream D's street, from its centre line. D draws its own
//      asphalt, so here it is only added to the graph (for routes, `nearest` and `onRoad`), never drawn again.
//   3. A CONNECTOR: a short piece of road we DO draw, from the end of D's street nearest a main road to that road
//      (the main road is cut in two there, so the graph has a junction to turn at).
//
// D'S STREET WAS PLACED BEFORE THE REAL ROADS EXISTED (it finds its spot from the ground's flatness alone), so once the
// real roads come in, a real side street could run straight through somebody's yard. Side streets (residential,
// unclassified, slip roads) that do are cut where they cross a lot or D's street (their cut ends become dead ends);
// a main road that does is kept and written in `problems` (then D's street should move: a question for D).
// ============================================================================
import type { Lot } from '../../game/contracts';
import type { BakedRoads, RoadKind } from './format';
import { RoadGraph, type Edge, type RoadInfo } from './graph';
import { standInHighway } from './standIn';

/** Each kind's usual numbers when OpenStreetMap doesn't say: lanes, metres of shoulder past the lanes, grass verge,
 *  speed (km/h). Lanes are 3.4 m on the main roads (Hawaiʻi's highways), 3 m on side streets. */
export const KIND: Record<RoadKind, { lanes: number; lane: number; shoulder: number; verge: number; kmh: number }> = {
  primary: { lanes: 2, lane: 3.4, shoulder: 0.9, verge: 1.8, kmh: 56 },     // (Kūhiō Hwy: 35 mph through town)
  secondary: { lanes: 2, lane: 3.3, shoulder: 0.6, verge: 1.6, kmh: 48 },   // (Kuamoʻo Rd)
  tertiary: { lanes: 2, lane: 3.2, shoulder: 0.4, verge: 1.4, kmh: 40 },
  residential: { lanes: 2, lane: 3.0, shoulder: 0, verge: 1.2, kmh: 40 },  // (25 mph)
  unclassified: { lanes: 2, lane: 2.8, shoulder: 0, verge: 1.0, kmh: 40 },
  link: { lanes: 1, lane: 3.4, shoulder: 0.8, verge: 1.2, kmh: 40 },
  procedural: { lanes: 2, lane: 3.0, shoulder: 0, verge: 1.5, kmh: 40 },    // (D's street: 6 m of asphalt, street.ts)
  connector: { lanes: 2, lane: 3.0, shoulder: 0, verge: 1.2, kmh: 24 },
};

/** The kinds that are "main roads" (lines painted, never cut, what D's street is joined to). */
export const MAIN: ReadonlySet<RoadKind> = new Set<RoadKind>(['primary', 'secondary', 'tertiary']);

export function roadInfo(kind: RoadKind, name: string, extra: Partial<RoadInfo> = {}): RoadInfo {
  const k = KIND[kind];
  const lanes = extra.lanes ?? k.lanes;
  return {
    name, kind, lanes,
    oneway: extra.oneway ?? false,
    speed: (extra.speed ?? k.kmh / 3.6),
    ref: extra.ref,
    half: extra.half ?? (lanes * k.lane) / 2 + k.shoulder,
    verge: extra.verge ?? k.verge,
    drawn: extra.drawn ?? true,
    standIn: extra.standIn,
  };
}

/** A procedural street handed in: its name and its centre line (world x, z, a point every few metres). */
export interface StreetIn {
  readonly name: string;
  readonly centre: ReadonlyArray<readonly [number, number]>;
  /** Half its asphalt's width (D's: 3 m). */
  readonly half?: number;
  /** Who draws it (D draws its own: false, the default). */
  readonly drawn?: boolean;
}

export interface NetworkIn {
  readonly baked?: BakedRoads | null;
  readonly streets?: readonly StreetIn[];
  /** The lots (D's), so no side street is put through a yard. */
  readonly lots?: readonly Lot[];
  /** The ground (only the stand-in needs it: it keeps out of the sea). */
  readonly ground: (x: number, z: number) => number;
}

export interface Network {
  readonly graph: RoadGraph;
  /** Using the stand-in (no baked roads yet)? */
  readonly standIn: boolean;
  /** Where D's streets were joined on (the connectors' far ends), for the check and the readout. */
  readonly joins: ReadonlyArray<{ readonly street: string; readonly to: string; readonly metres: number }>;
  readonly problems: readonly string[];
  /** Things worth knowing that are not wrong (side streets cut round the yards). */
  readonly notes: readonly string[];
}

/** A rough circle round each lot (its middle, out to its furthest lawn corner or obstacle). */
function lotCircles(lots: readonly Lot[]): Array<{ x: number; z: number; r: number }> {
  return lots.map((l) => {
    let r = 6;
    for (const lawn of l.lawns) for (const [x, z] of lawn.outer) r = Math.max(r, Math.hypot(x - l.center.x, z - l.center.z));
    for (const o of l.obstacles) r = Math.max(r, Math.hypot(o.x - l.center.x, o.z - l.center.z) + o.r);
    return { x: l.center.x, z: l.center.z, r: r * 0.92 }; // (a little in: a circle round a rectangle reaches past its sides)
  });
}

/** Distance from a spot to a polyline (x, z pairs). */
function distToLine(x: number, z: number, line: ReadonlyArray<readonly [number, number]>): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

export function buildNetwork(inp: NetworkIn): Network {
  const g = new RoadGraph();
  const problems: string[] = [];
  const notes: string[] = [];
  const streets = inp.streets ?? [];
  const circles = lotCircles(inp.lots ?? []);
  /** Is this spot in a lot, or on one of D's streets (`pad` metres more round it)? */
  const blocked = (x: number, z: number, pad: number): string | null => {
    for (const c of circles) if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return 'a lot';
    for (const s of streets) if (distToLine(x, z, s.centre) < (s.half ?? 3) + 1.5 + pad) return `${s.name}`;
    return null;
  };

  // ---- 1. the main roads: baked, or the stand-in ----
  const baked = inp.baked ?? null;
  if (baked) {
    const infos = baked.roads.map((r) => roadInfo(r.k, r.n, { lanes: r.l, oneway: r.o === 1, speed: r.s / 3.6, ref: r.ref }));
    const J = baked.junctions;
    const junction: number[] = [];
    for (let i = 0; i < J.length; i += 2) junction.push(g.addNode(J[i], J[i + 1]));
    let cutCount = 0;
    const mainHits = new Set<string>();
    for (const [ri, a, b, pts, br] of baked.edges) {
      const road = infos[ri];
      let p = pts as number[];
      if (MAIN.has(road.kind)) {
        // (a main road is never cut: if it runs through a yard, D's street is in the wrong place: said in problems)
        for (let i = 0; i < p.length; i += 2) if (blocked(p[i], p[i + 1], -1) === 'a lot') { mainHits.add(road.name || road.kind); break; }
        g.addEdge(road, junction[a], junction[b], p, br === 1);
        continue;
      }
      // a side street: kept in the runs of points that stay clear of the lots and D's streets (first given a point
      // every 2 m: a straight street may have only its two ends, which could both be clear of a yard it crosses)
      const p2: number[] = [p[0], p[1]];
      for (let i = 2; i < p.length; i += 2) {
        const n = Math.max(1, Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 2));
        for (let k = 1; k <= n; k++) p2.push(p[i - 2] + ((p[i] - p[i - 2]) * k) / n, p[i - 1] + ((p[i + 1] - p[i - 1]) * k) / n);
      }
      const crosses = p2.some((v, i) => i % 2 === 0 && blocked(v, p2[i + 1], road.half) !== null);
      if (!crosses) { g.addEdge(road, junction[a], junction[b], p, br === 1); continue; } // (clear all along: kept as it was)
      p = p2;
      let run: number[] = [];
      let runStart = -1; // (its start junction: -1 for a new dead end)
      const flush = (endNode: number) => {
        if (run.length >= 4) {
          const s0 = runStart >= 0 ? runStart : g.addNode(run[0], run[1]);
          const e0 = endNode >= 0 ? endNode : g.addNode(run[run.length - 2], run[run.length - 1]);
          g.addEdge(road, s0, e0, run, br === 1);
        }
        run = [];
      };
      let wasClear = false;
      for (let i = 0; i < p.length; i += 2) {
        const clear = blocked(p[i], p[i + 1], road.half) === null;
        if (clear) {
          if (!wasClear) runStart = i === 0 ? junction[a] : -1;
          run.push(p[i], p[i + 1]);
        } else {
          if (wasClear) { flush(-1); cutCount++; }
        }
        wasClear = clear;
      }
      if (wasClear) flush(junction[b]);
    }
    if (cutCount) notes.push(`${cutCount} side-street piece(s) cut where they ran through a yard or D's street (dead ends now)`);
    for (const n of mainHits) problems.push(`the real ${n} runs through one of D's lots: D's street should move clear of it`);
  } else {
    // the stand-in: needs a street to stand beside
    const s = streets[0];
    if (s) {
      const hw = standInHighway(inp.ground, s.centre);
      problems.push(...hw.problems);
      const a = g.addNode(hw.points[0], hw.points[1]);
      const b = g.addNode(hw.points[hw.points.length - 2], hw.points[hw.points.length - 1]);
      g.addEdge(roadInfo('primary', 'Kūhiō Hwy', { standIn: true, ref: '56' }), a, b, hw.points);
    } else problems.push('no baked roads and no street to put the stand-in beside: the network is empty');
  }

  // ---- which real roads join up: the biggest joined-up group is "the network"; a bit left on its own (a side street
  //      cut off by the yards, a road that leaves the box and comes back) is drawn but never joined onto ----
  const group = new Int32Array(g.nodes.length).fill(-1);
  const groupLen: number[] = [];
  for (let n0 = 0; n0 < g.nodes.length; n0++) {
    if (group[n0] >= 0) continue;
    const id = groupLen.length, stack = [n0];
    let len = 0;
    group[n0] = id;
    while (stack.length) {
      const n = stack.pop()!;
      for (const ei of g.nodes[n].edges) {
        const e = g.edges[ei];
        if (e.dead) continue;
        if (e.a === n) len += e.len; // (each edge counted once, from its a end)
        for (const m of [e.a, e.b]) if (group[m] < 0) { group[m] = id; stack.push(m); }
      }
    }
    groupLen.push(len);
  }
  const mainGroup = groupLen.indexOf(Math.max(...groupLen, 0));
  // (a junction made later, where a connector cut a road in two, is past the end of `group`: its edge's other end
  //  says which group it is in)
  const inNetwork = (e: Edge) => {
    const n = e.a < group.length ? e.a : e.b < group.length ? e.b : -1;
    return n >= 0 && group[n] === mainGroup;
  };

  // ---- 2. the procedural streets (D's): in the graph, not drawn by us ----
  const streetEdges: Edge[] = [];
  for (const s of streets) {
    if (s.centre.length < 2) continue;
    const pts = s.centre.flatMap(([x, z]) => [x, z]);
    const a = g.addNode(pts[0], pts[1]), b = g.addNode(pts[pts.length - 2], pts[pts.length - 1]);
    streetEdges.push(g.addEdge(roadInfo('procedural', s.name, { half: s.half ?? 3, drawn: s.drawn ?? false }), a, b, pts));
  }
  g.index();

  // ---- 3. a connector from each street to the nearest main road ----
  const joins: Array<{ street: string; to: string; metres: number }> = [];
  const isReal = (e: Edge) => inNetwork(e) && !streetEdges.includes(e) && e.road.kind !== 'connector' && e.road.kind !== 'procedural';
  const isMain = (e: Edge) => isReal(e) && MAIN.has(e.road.kind);
  // (a main road, unless a real side street is much nearer: then that, as a real street would join the nearest road)
  const nearestJoin = (x: number, z: number) => {
    const m = g.nearestSpot(x, z, isMain), any = g.nearestSpot(x, z, isReal);
    if (!m) return any;
    if (!any || m.d < 80 || m.d < any.d * 1.5 + 20) return m;
    return any;
  };
  for (const se of streetEdges) {
    const ends = [
      { node: se.a, x: se.pts[0], z: se.pts[1], dx: se.pts[0] - se.pts[2], dz: se.pts[1] - se.pts[3] },
      { node: se.b, x: se.pts[se.pts.length - 2], z: se.pts[se.pts.length - 1], dx: se.pts[se.pts.length - 2] - se.pts[se.pts.length - 4], dz: se.pts[se.pts.length - 1] - se.pts[se.pts.length - 3] },
    ].map((end) => ({ ...end, spot: nearestJoin(end.x, end.z) }));
    const ok = ends.filter((e) => e.spot).sort((p, q) => p.spot!.d - q.spot!.d);
    if (!ok.length) { problems.push(`${se.road.name}: no main road to join it to`); continue; }
    // the nearer end always; the other too if it is close (a street open at both ends, as most are)
    const use = ok.filter((e, i) => i === 0 || e.spot!.d < 60);
    for (const end of use) {
      const spot = end.spot!;
      // the way out: straight on from the street's end a few metres (so it leaves its end square, as a real street
      // does, never cutting across the corner lot), then to the main road
      const L = Math.hypot(end.dx, end.dz) || 1, ux = end.dx / L, uz = end.dz / L;
      const ext = Math.min(6, spot.d * 0.4);
      const pts = [end.x, end.z];
      if (ext > 1) pts.push(end.x + ux * ext, end.z + uz * ext);
      const lastX = pts[pts.length - 2], lastZ = pts[pts.length - 1];
      const rest = Math.hypot(spot.x - lastX, spot.z - lastZ);
      const n = Math.max(1, Math.ceil(rest / 4));
      for (let i = 1; i <= n; i++) pts.push(lastX + ((spot.x - lastX) * i) / n, lastZ + ((spot.z - lastZ) * i) / n);
      for (let i = 2; i < pts.length; i += 2) {
        let inLot = false;
        for (const c of circles) if (Math.hypot(pts[i] - c.x, pts[i + 1] - c.z) < c.r) inLot = true;
        if (inLot) { problems.push(`${se.road.name}: its connector crosses a lot`); break; }
      }
      const to = g.split(spot);
      g.addEdge(roadInfo('connector', se.road.name), end.node, to, pts);
      joins.push({ street: se.road.name, to: spot.edge.road.name || spot.edge.road.kind, metres: Math.hypot(spot.x - end.x, spot.z - end.z) });
      g.index(); // (the split changed the graph: file it again before the next street looks)
    }
  }
  g.index();
  return { graph: g, standIn: !baked, joins, problems, notes };
}
