// ============================================================================
// roadsCheck.ts: A CHECK OF THE ROADS, run on the computer (no browser): never part of the game.
//
// Run it (from the repo; it reads public/terrain/ and tools/roads/ from the folder it is run in):
//   python3 tools/roads/bake_roads.py --input tools/roads/sample.osm.json --out tools/roads/sample.baked.json --report /tmp/sample-report.md
//   npx esbuild src/world/roads/roadsCheck.ts --bundle --platform=node --outfile=/tmp/roadsCheck.cjs && node /tmp/roadsCheck.cjs
//
// It uses the REAL ground (the repo's own terrain pictures, read by nodeGround.ts) and D's REAL street
// (createNeighbourhood, as game.ts makes it), and checks:
//   1. the map maths: the baker (Python) and format.ts put the same lon/lat on the same world spot
//   2. the baker on the hand-made sample (tools/roads/sample.osm.json): kinds, names shortened, lanes, speeds, the
//      bridge, the one-way slip road, the loop cut in two, the footpath left out
//   3. THE FALLBACK (no baked file: what the game has until Joshua runs the Action): the stand-in Kūhiō Hwy, D's
//      street joined to it, a route from home to its far end, nearest, onRoad, draw calls and triangles
//   4. THE SAMPLE as if it were the baked file: the side street through the yards cut, D's street joined to the
//      highway, routes along Kūhiō Hwy and Kuamoʻo Rd, the one-way kept, the bridge crossed, no way off the map
//   5. the near mesh following the camera (built a little a frame), and how fast it all is
// ============================================================================
import * as THREE from 'three';
import { loadNodeGround } from './nodeGround';
import { createNeighbourhood } from '../lots';
import { createRoads, type Roads } from './roads';
import { isBakedRoads, lonLatToWorld, worldToLonLat, type BakedRoads } from './format';
import { NEAR_R } from './roadMesh';
import { RoadGraph } from './graph';
import { roadInfo } from './network';

declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const process: { cwd(): string; exit(code: number): void };
const fs = require('fs');

let failed = 0;
function check(what: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}
const now = () => performance.now();
const f1 = (n: number) => n.toFixed(1);

const ROOT = process.cwd();
const { ground, heights } = loadNodeGround(ROOT);

// ---------------------------------------------------------------------------------------- 1. the map maths
console.log('\n== 1. the map maths ==');
const osm = JSON.parse(fs.readFileSync(`${ROOT}/tools/roads/sample.osm.json`, 'utf8'));
const baked: BakedRoads = JSON.parse(fs.readFileSync(`${ROOT}/tools/roads/sample.baked.json`, 'utf8'));
{
  // every baked junction must be some sample node's spot by format.ts's maths (to the baker's 0.1 m rounding)
  const spots = (osm.elements as Array<{ type: string; lat: number; lon: number }>).filter((e) => e.type === 'node').map((n) => lonLatToWorld(n.lon, n.lat));
  let worst = 0;
  for (let i = 0; i < baked.junctions.length; i += 2) {
    const x = baked.junctions[i], z = baked.junctions[i + 1];
    worst = Math.max(worst, Math.min(...spots.map((s) => Math.hypot(s.x - x, s.z - z))));
  }
  check('the baker (Python) and format.ts agree on every junction', worst <= 0.08, `worst ${worst.toFixed(3)} m`);
  const home = { x: 21902, z: -41 }, ll = worldToLonLat(home.x, home.z), back = lonLatToWorld(ll.lon, ll.lat);
  check('world -> lon/lat -> world comes back', Math.hypot(back.x - home.x, back.z - home.z) < 1e-6, `home lot = ${ll.lat.toFixed(5)}, ${ll.lon.toFixed(5)}`);
  const b = heights.detailBox, c0 = worldToLonLat(b.x0, b.z0), c1 = worldToLonLat(b.x1, b.z1);
  const req = JSON.parse(fs.readFileSync(`${ROOT}/tools/roads/request.json`, 'utf8')).bbox;
  check('the roads box (request.json) covers the whole 1 m lidar square', req.west <= c0.lon && req.east >= c1.lon && req.north >= c0.lat && req.south <= c1.lat,
    `lidar lat ${c1.lat.toFixed(3)}..${c0.lat.toFixed(3)}, lon ${c0.lon.toFixed(3)}..${c1.lon.toFixed(3)}`);
}

// ---------------------------------------------------------------------------------------- 2. the baker on the sample
console.log('\n== 2. the baker on the sample ==');
{
  check('the file is a roads file', isBakedRoads(baked));
  const names = new Set(baked.roads.map((r) => r.n));
  check('names shortened as signs do', names.has('Kūhiō Hwy') && names.has('Kuamoʻo Rd') && names.has('Loop Ln'), [...names].join(', '));
  check('the footpath left out', !names.has('Beach Path'));
  const hw = baked.roads.filter((r) => r.n === 'Kūhiō Hwy');
  check('Kūhiō Hwy: primary, route 56, 35 mph = 56 km/h, 2 and 4 lanes', hw.every((r) => r.k === 'primary' && r.ref === '56' && r.s === 56) && hw.some((r) => r.l === 4) && hw.some((r) => r.l === 2));
  check('one bridge edge', baked.edges.filter((e) => e[4] === 1).length === 1);
  check('the slip road: a one-way link', baked.roads.some((r) => r.k === 'link' && r.o === 1));
  check('no edge runs from a junction back to itself (the loop cut in two)', baked.edges.every((e) => e[1] !== e[2]));
  check('unnamed road kept, with no name', baked.roads.some((r) => r.k === 'unclassified' && r.n === ''));
  check('16 edges, 15 junctions', baked.edges.length === 16 && baked.junctions.length / 2 === 15, `${baked.edges.length} edges, ${baked.junctions.length / 2} junctions`);
}

// ---------------------------------------------------------------------------------------- D's street, as the game makes it
const t0 = now();
const hood = createNeighbourhood(ground, 1, { x: 21902, z: -41 });
console.log(`\n(D's street: ${hood.centreLine.length} points, ${hood.lots.length} lots, built in ${f1(now() - t0)} ms)`);
const STREET = 'Pua Lane';
const streets = [{ name: STREET, centre: hood.centreLine }];
const spawn = hood.home.spawn;
const cam = new THREE.PerspectiveCamera();
const camAt = (x: number, z: number, up = 1.7) => { cam.position.set(x, ground(x, z) + up, z); return cam; };

/** The things every network must do. */
function common(r: Roads, label: string): void {
  const c = hood.centreLine, mid = c[Math.floor(c.length / 2)];
  check(`${label}: D's street is on the road`, r.onRoad(mid[0], mid[1]) && r.nearest(mid[0], mid[1]).road === STREET);
  const [ax, az] = c[10], [bx, bz] = c[11], len = Math.hypot(bx - ax, bz - az), nx = (bz - az) / len, nz = -(bx - ax) / len;
  check(`${label}: 2.9 m from its middle still on it, 5 m off not`, r.onRoad(ax + nx * 2.9, az + nz * 2.9, 0) && !r.onRoad(ax + nx * 5, az + nz * 5, 0.3));
  const lawnsOnRoad = hood.lots.filter((l) => r.onRoad(l.center.x, l.center.z)).length;
  check(`${label}: no lot's middle is on a road`, lawnsOnRoad === 0, `${lawnsOnRoad} of ${hood.lots.length}`);
  const n = r.nearest(spawn.x, spawn.z);
  check(`${label}: the nearest road to the couple's spawn is their street, close by`, n.road === STREET && n.metres < 30, `${n.road}, ${f1(n.metres)} m`);
  const names = new Set(r.lines.map((l) => l.name));
  check(`${label}: the map's lines: every road, D's street and the connector`, r.lines.length === r.stats.edges && names.has(STREET) && r.lines.every((l) => l.points.length >= 2 && (l.halfWidth ?? 0) > 0), `${r.lines.length} lines: ${[...names].join(', ')}`);
  const s = r.stats;
  check(`${label}: draw calls within the budget (6)`, s.drawCalls <= 6, `${s.drawCalls} draws, near ${s.nearTriangles} tris, far ${s.farTriangles} tris`);
  check(`${label}: nothing wrong`, r.problems.length === 0, r.problems.join(' | ') || 'none');
}

// ---------------------------------------------------------------------------------------- 3. the fallback
console.log('\n== 3. the fallback (no baked file yet) ==');
{
  const t = now();
  const r = createRoads(ground, { streets, lots: hood.lots, start: spawn });
  console.log(`(built in ${f1(now() - t)} ms: ${r.stats.edges} edges, ${r.stats.junctions} junctions, ${r.stats.km.toFixed(2)} km)`);
  check('using the stand-in', r.standIn);
  const hw = r.graph.live().filter((e) => e.road.name === 'Kūhiō Hwy');
  const hwLen = hw.reduce((a, e) => a + e.len, 0);
  check('the stand-in Kūhiō Hwy is there and marked as a stand-in', hw.length >= 1 && hw.every((e) => e.road.standIn === true), `${hw.length} pieces, ${f1(hwLen)} m`);
  check('it stays out of the sea (every point on ground over 0.8 m)', hw.every((e) => { for (let i = 0; i < e.pts.length; i += 2) if (ground(e.pts[i], e.pts[i + 1]) < 0.79) return false; return true; }));
  check('D\'s street joined on by one short connector', r.joins.length >= 1 && r.joins[0].metres < 20, r.joins.map((j) => `${j.street} -> ${j.to}, ${f1(j.metres)} m`).join('; '));
  common(r, 'fallback');
  // a route from home to the far end of the stand-in
  const ends = hw.flatMap((e) => [r.graph.nodes[e.a], r.graph.nodes[e.b]]).filter((nd) => nd.edges.length === 1);
  const far = ends.sort((a, b) => Math.hypot(b.x - spawn.x, b.z - spawn.z) - Math.hypot(a.x - spawn.x, a.z - spawn.z))[0];
  const tt = now();
  const route = r.route(spawn, { x: far.x, z: far.z });
  const ms = now() - tt;
  check('a route from home to the far end of the highway', !!route, route ? `${f1(route.metres)} m by ${route.roads.join(' -> ')}, ${route.points.length} points, ${ms.toFixed(2)} ms` : 'none');
  if (route) {
    const straight = Math.hypot(far.x - spawn.x, far.z - spawn.z);
    check('it is no shorter than the straight line, and not silly long', route.metres >= straight - 0.01 && route.metres < straight * 1.8, `straight ${f1(straight)} m`);
    check('it goes by the street, then the highway', route.roads[0] === STREET && route.roads[route.roads.length - 1] === 'Kūhiō Hwy');
    let gap = 0;
    for (let i = 1; i < route.points.length; i++) gap = Math.max(gap, Math.hypot(route.points[i].x - route.points[i - 1].x, route.points[i].z - route.points[i - 1].z));
    const first = route.points[0], last = route.points[route.points.length - 1];
    check('from the spawn exactly, to the end exactly, a point every 3 m or less on the roads', first.x === spawn.x && first.z === spawn.z && Math.hypot(last.x - far.x, last.z - far.z) < 0.01 && gap <= Math.max(3.05, r.nearest(spawn.x, spawn.z).metres + 0.01), `largest gap ${f1(gap)} m`);
    const onIt = route.points.slice(1, -1).filter((p) => r.onRoad(p.x, p.z, 0.05)).length;
    check('every point between is on a road', onIt === route.points.length - 2, `${onIt} of ${route.points.length - 2}`);
  }
}

// ---------------------------------------------------------------------------------------- 4. the sample as the baked file
console.log('\n== 4. the sample as if it were the baked file ==');
let sampleRoads: Roads;
{
  const t = now();
  const r = (sampleRoads = createRoads(ground, { baked, streets, lots: hood.lots, start: spawn }));
  console.log(`(built in ${f1(now() - t)} ms: ${r.stats.edges} edges, ${r.stats.junctions} junctions, ${r.stats.km.toFixed(2)} km)`);
  check('using the baked roads, no stand-in', !r.standIn && r.graph.live().every((e) => !e.road.standIn));
  const cut = r.notes.filter((p) => p.includes('cut'));
  check('the sample\'s side street through the yards was cut round them (a note, not a problem)', cut.length === 1 && !hood.lots.some((l) => r.graph.live().some((e) => e.road.name === 'Sample St' && (() => { for (let i = 0; i < e.pts.length; i += 2) if (Math.hypot(e.pts[i] - l.center.x, e.pts[i + 1] - l.center.z) < 8) return true; return false; })())), cut[0] ?? 'not cut');
  check('D\'s street joined to a real road (the highway, or a side street much nearer)', r.joins.length >= 1 && r.joins.every((j) => j.to !== 'Kūhiō Hwy' || j.metres < 400), r.joins.map((j) => `${j.street} -> ${j.to}, ${f1(j.metres)} m`).join('; '));
  // home -> the west end of Kuamoʻo Rd
  const kua = r.graph.live().filter((e) => e.road.name === 'Kuamoʻo Rd');
  const west = kua.flatMap((e) => [r.graph.nodes[e.a], r.graph.nodes[e.b]]).sort((a, b) => a.x - b.x)[0];
  const route = r.route(spawn, { x: west.x, z: west.z });
  check('home -> up Kuamoʻo Rd: by the street, Kūhiō Hwy, then Kuamoʻo Rd', !!route && route.roads[0] === STREET && route.roads.includes('Kūhiō Hwy') && route.roads[route.roads.length - 1] === 'Kuamoʻo Rd',
    route ? `${f1(route.metres)} m: ${route.roads.join(' -> ')}` : 'none');
  // the one-way slip road in the sample: never driven against its way
  const link = r.graph.live().find((e) => e.road.kind === 'link')!;
  const A = r.graph.nodes[link.a], B = r.graph.nodes[link.b];
  const against = r.route({ x: B.x, z: B.z }, { x: A.x, z: A.z });
  check('the sample\'s one-way slip road is never driven against its way', !!against && !against.roads.includes('a slip road'), `${f1(against?.metres ?? -1)} m by ${against?.roads.join(' -> ')}`);
  // and on a tiny made-up graph: a one-way 100 m short cut from P to Q, and a two-way 300 m way round
  {
    const t = new RoadGraph();
    const P = t.addNode(0, 0), Q = t.addNode(100, 0), M = t.addNode(50, 140);
    t.addEdge(roadInfo('link', 'Short Cut', { oneway: true }), P, Q, [0, 0, 100, 0]);
    t.addEdge(roadInfo('residential', 'Round Rd'), P, M, [0, 0, 50, 140]);
    t.addEdge(roadInfo('residential', 'Round Rd'), M, Q, [50, 140, 100, 0]);
    t.index();
    const go = t.route({ x: 0, z: 0 }, { x: 100, z: 0 }), back = t.route({ x: 100, z: 0 }, { x: 0, z: 0 });
    check('one-way: taken its way (100 m), round the other way back (~297 m)', !!go && !!back && Math.abs(go.metres - 100) < 0.01 && go.roads.join() === 'Short Cut' && back.metres > 290 && back.roads.join() === 'Round Rd',
      `${f1(go?.metres ?? -1)} m by ${go?.roads.join(' -> ')}; back ${f1(back?.metres ?? -1)} m by ${back?.roads.join(' -> ')}`);
  }
  // over the bridge
  const bridge = r.graph.live().find((e) => e.bridge)!;
  const south = r.graph.nodes[bridge.a], north = r.graph.nodes[bridge.b];
  const over = r.route({ x: south.x - 0, z: south.z + 40 }, { x: north.x, z: north.z - 40 });
  check('across the river: over the bridge', !!over && over.metres < bridge.len + 100, over ? `${f1(over.metres)} m, the bridge ${f1(bridge.len)} m` : 'none');
  check('no way from the far side of the island (off the map)', r.route(spawn, { x: -20000, z: 5000 }) === null);
  common(r, 'sample');
}

// ---------------------------------------------------------------------------------------- 5. following the camera, and speed
console.log('\n== 5. the near mesh following the camera; speed ==');
{
  const r = sampleRoads;
  const before = r.stats.nearTriangles;
  // walk the camera north up Kūhiō Hwy 600 m in 20 m steps, a frame each, timing every update
  const hw = r.graph.live().filter((e) => e.road.name === 'Kūhiō Hwy').sort((a, b) => b.len - a.len)[0];
  let worst = 0, frames = 0, swaps = 0, lastTris = before;
  const times: number[] = [];
  for (let s = 0; s < Math.min(600, hw.len); s += 20) {
    const [x, z] = r.graph.pointAt(hw, s);
    for (let k = 0; k < 3; k++) { // (three frames at each spot)
      const t = now();
      r.update(camAt(x, z));
      const dt = now() - t;
      worst = Math.max(worst, dt);
      times.push(dt);
      frames++;
      if (r.stats.nearTriangles !== lastTris) { swaps++; lastTris = r.stats.nearTriangles; }
    }
  }
  check('the near mesh was built again as the camera went on', swaps >= 1, `${swaps} new near meshes over ${frames} frames; near ${before} -> ${r.stats.nearTriangles} tris`);
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)], median = times[Math.floor(times.length / 2)];
  // (the worst single frame is printed but not judged: node's garbage collector now and then adds a few ms of its own;
  //  the phone's own numbers come from the preview's FPS line)
  check('frames spent little on the roads (budget 2 ms a frame: 95 % of frames under 6 ms)', p95 < 6, `median ${median.toFixed(2)} ms, 95 % ${p95.toFixed(2)} ms, worst ${f1(worst)} ms`);
  check('still 2 draws', r.stats.drawCalls === 2);
  r.update(camAt(9000, 26000, 26000));
  check('from the whole-island view, nothing drawn', !r.group.visible);
  r.update(camAt(spawn.x, spawn.z));
  check('back home, drawn again', r.group.visible);
  // speed
  let t = now();
  for (let i = 0; i < 10000; i++) r.nearest(21000 + (i % 100) * 20, -1500 + Math.floor(i / 100) * 30);
  const nearestUs = ((now() - t) / 10000) * 1000;
  t = now();
  for (let i = 0; i < 10000; i++) r.onRoad(21000 + (i % 100) * 20, -1500 + Math.floor(i / 100) * 30);
  const onRoadUs = ((now() - t) / 10000) * 1000;
  t = now();
  let n = 0;
  for (let i = 0; i < 200; i++) if (r.route(spawn, { x: 21000 + (i % 20) * 60, z: -800 + Math.floor(i / 20) * 120 })) n++;
  const routeMs = (now() - t) / 200;
  check('nearest and onRoad are cheap (under 50 µs)', nearestUs < 50 && onRoadUs < 50, `nearest ${f1(nearestUs)} µs, onRoad ${f1(onRoadUs)} µs`);
  check('a route takes under 5 ms', routeMs < 5, `${routeMs.toFixed(2)} ms each, ${n} of 200 found`);
  // a full near build's cost at home (what a rebuild spreads over frames)
  t = now();
  const fresh = createRoads(ground, { baked, streets, lots: hood.lots, start: spawn });
  console.log(`     (a whole network made at once, far and near: ${f1(now() - t)} ms; near circle ${NEAR_R} m: ${fresh.stats.nearTriangles} tris)`);
}

console.log(failed ? `\n${failed} FAILED` : '\nall ok');
if (failed) process.exit(1);
