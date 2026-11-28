// ============================================================================
// selftest2.ts: PHASE 2's CHECKS (2026-11-28), run by selftest.ts after Phase 1's (same command, see there):
//   two mowers out (one each), the save carried over from v1, every model built (and what it costs to draw), riding
//   (steer and throttle move it, a zero-turn spins on the spot, the slope limit, the deck's sweep), the rider sat on it
//   with its hands on the controls, the pickup's driving, the trailer's hitch angle on turns and backing up, loading and
//   unloading, auto-travel's ETA and progress on a made-up route, the garage and its save.
// All on flat or made-up ground, without a browser: three.js builds the models in node just as in the game.
// ============================================================================
import * as THREE from 'three';
import type { Route } from '../contracts';
import { Fleet, SAVE_KEY } from './fleet';
import { MemorySaveStore, MemoryWallet } from './mocks';
import { MOWER_KINDS, mowerKind } from './specs';
import { mowerStats, noLevels } from './upgrades';
import { buildParts } from './builders';
import { MowerModel } from './model';
import { RidingMower, RobotMower, MAX_SPIN } from './riding';
import { Rider } from './rider';
import { SEAT_TOP, SEAT_BACK } from './riders';
import { IslandShed, shedStandIn } from './shed';
import { Pickup, TOP_SPEED } from '../vehicles/pickup';
import { Trailer, mowerCargo, MAX_HITCH, DECK_Y } from '../vehicles/trailer';
import { AutoTravel, AutoDriver, TRAVEL_SPEED } from '../vehicles/travel';
import { Garage } from '../vehicles/garage';
import { createVehicles } from '../vehicles/index';
import { MowerCrew, type CrewPlayer } from './crew';
import type { MowerShop } from './index';
import type { Person } from './fleet';
import { RidingMower as RM } from './riding';

type Check = (ok: boolean, what: string) => void;
const flat = () => 0;
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const deg = (r: number) => (r * 180) / Math.PI;

/** Draws (meshes) and triangles in a model. */
function cost(root: THREE.Object3D): { draws: number; tris: number } {
  let draws = 0, tris = 0;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) { draws++; const g = o.geometry as THREE.BufferGeometry; tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3; }
  });
  return { draws, tris };
}

function model(id: string, ground: (x: number, z: number) => number = flat): MowerModel {
  const k = mowerKind(id);
  return new MowerModel({ uid: id, kind: id, levels: noLevels(), fleet: 'personal' }, mowerStats(k, noLevels()), buildParts(k), ground);
}

function riding(id: string, ground: (x: number, z: number) => number = flat): RidingMower {
  const m = model(id, ground);
  const r = new RidingMower(m, ground);
  r.setPose(0, 0, 0);
  return r;
}

/** Drive for `seconds` at 60 frames a second. */
function run(d: { drive(dt: number, s: number, t: number): void; tick(dt: number): void }, seconds: number, steer: number, throttle: number): void {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) { d.drive(dt, steer, throttle); d.tick(dt); }
}

export function phase2(check: Check): void {
  console.log('\n---- Phase 2 ----');

  // ---- one mower out per person (Joshua, 2026-11-28) ----
  const w = new MemoryWallet(50000);
  const save = new MemorySaveStore();
  const f = new Fleet(w, save);
  check(f.outFor('kimberly')?.kind === 'reel' && f.outFor('mark') === null, 'a new game: the reel out for Kimberly, none for Mark');
  check(f.buy('tractor').ok && f.buy('gasPush').ok, 'bought a lawn tractor and a gas push mower');
  const tr = f.all().find((m) => m.kind === 'tractor')!, gp = f.all().find((m) => m.kind === 'gasPush')!;
  check(f.takeOut(tr.uid, 'kimberly').ok && f.takeOut(gp.uid, 'mark').ok, 'Kimberly takes the tractor, Mark the gas push mower');
  check(f.outFor('kimberly')!.uid === tr.uid && f.outFor('mark')!.uid === gp.uid && f.whoHas(tr.uid) === 'kimberly', 'two mowers out at once, one each');
  const hand = f.takeOut(tr.uid, 'mark');
  check(hand.ok && f.outFor('mark')!.uid === tr.uid && f.outFor('kimberly') === null && hand.text.includes('hands'), 'taking the other\'s: handed over (never the same mower for both)');
  check(f.putAway('mark').ok && f.outFor('mark') === null, 'put away: none out for Mark');
  f.takeOut(tr.uid, 'kimberly'); f.takeOut(gp.uid, 'mark');
  const again = new Fleet(new MemoryWallet(0), new MemorySaveStore(save.snapshot()));
  check(again.outFor('kimberly')?.uid === tr.uid && again.outFor('mark')?.uid === gp.uid, 'saved (v2) and reloaded: both still out');
  check((save.snapshot()[SAVE_KEY] as { v: number }).v === 2, 'the save is version 2');
  // a Phase 1 (v1) save: its one `out` is Kimberly's
  const v1 = { [SAVE_KEY]: { v: 1, owned: [{ uid: 'm1', kind: 'reel', levels: {}, fleet: 'personal' }, { uid: 'm2', kind: 'gasPush', levels: { engine: 3 }, fleet: 'personal' }], out: 'm2', next: 3 } };
  const old = new Fleet(new MemoryWallet(0), new MemorySaveStore(v1));
  check(old.outFor('kimberly')?.uid === 'm2' && old.outFor('mark') === null && old.get('m2')!.levels.engine === 3, 'a v1 save: its mower out is Kimberly\'s, upgrades kept');
  check(old.out().uid === 'm2', 'Phase 1\'s out() still answers (game.ts unchanged until wired)');
  const sold = new Fleet(new MemoryWallet(0), new MemorySaveStore(v1));
  sold.sell('m2');
  check(sold.outFor('kimberly') === null && sold.out().kind === 'reel', 'selling the one out: none out for her, out() falls back to the reel');
  const traded = new Fleet(new MemoryWallet(50000), new MemorySaveStore(v1));
  traded.tradeIn('m2', 'zeroTurn');
  check(traded.outFor('kimberly')?.kind === 'zeroTurn', 'trading in the one out: the new one is out for her');

  // ---- every model, and its cost to draw ----
  console.log('   model                  draws  triangles');
  let worst = 0;
  for (const k of MOWER_KINDS) {
    const parts = buildParts(k);
    const c = cost(parts.root);
    worst = Math.max(worst, c.draws);
    console.log(`   ${k.name.padEnd(24)} ${String(c.draws).padStart(3)}  ${String(c.tris).padStart(7)}`);
    const ridden = k.style === 'riding' || k.style === 'standOn' || k.style === 'tractor';
    check(ridden === !!parts.ride, `${k.name}: ${ridden ? 'ridden (a seat and controls)' : 'not ridden'}`);
  }
  check(worst <= 10, `every mower 10 draws or fewer (most: ${worst})`);
  for (const [name, root] of [['Pickup', new Pickup(flat).root], ['Trailer', new Trailer(flat).root], ['Island shed', new IslandShed().root], ['Shed stand-in', shedStandIn()]] as const) {
    const c = cost(root);
    console.log(`   ${name.padEnd(24)} ${String(c.draws).padStart(3)}  ${String(c.tris).padStart(7)}`);
  }
  // the footboards are where GDM's sit puts the feet (SEAT_TOP under and SEAT_BACK ahead of the hips)
  const tSpec = buildParts(mowerKind('tractor')).ride!.spec;
  check(near(tSpec.seat[1] - SEAT_TOP, 0.295, 0.01) && near(tSpec.seat[2] + SEAT_BACK, 0.05, 0.01), 'tractor: feet on the footboards at 0.3 m up');

  // ---- driving a lawn tractor (car steering) ----
  const t1 = riding('tractor');
  run(t1, 4, 0, 1);
  check(t1.z > 5 && near(t1.x, 0, 0.01) && near(t1.speed, t1.topSpeed, 0.05), `tractor, full throttle 4 s: ${t1.z.toFixed(1)} m ahead at ${t1.speed.toFixed(2)} m/s (top ${t1.topSpeed})`);
  run(t1, 3, 1, 1);
  check(t1.yaw < -0.5 && t1.x < -0.5, `steering right turns it toward -x (yaw ${deg(t1.yaw).toFixed(0)}°)`);
  const t2 = riding('tractor');
  run(t2, 2, 1, 0);
  check(near(t2.yaw, 0, 1e-6) && near(t2.x, 0, 1e-6), 'a tractor can\'t turn standing still');
  run(t2, 3, 0, -1);
  check(t2.z < -1 && t2.speed < 0 && near(-t2.speed, t2.topSpeed * 0.45, 0.05), `backs up at ${(-t2.speed).toFixed(2)} m/s`);
  run(t2, 0.5, 0, 0);
  for (let i = 0; i < 120; i++) t2.tick(1 / 60);
  check(t2.speed === 0, 'let go: it rolls to a stop');
  // the deck's sweep: as far as the deck went, as wide as the cut
  const t3 = riding('tractor');
  t3.sweep();
  run(t3, 2, 0, 1);
  const sw = t3.sweep();
  check(near(sw.z1 - sw.z0, t3.z, 0.01) && near(sw.width, 1.07, 0.001), `deck sweep: ${(sw.z1 - sw.z0).toFixed(2)} m long, ${sw.width} m wide`);
  // the slope limit: a bank of 25 degrees ahead (past the tractor's 15 + 0)
  const bank = (_x: number, z: number) => (z > 3 ? (z - 3) * Math.tan((25 * Math.PI) / 180) : 0);
  const t4 = riding('tractor', bank);
  let steep = false;
  for (let i = 0; i < 600; i++) { t4.drive(1 / 60, 0, 1); steep ||= t4.tooSteep; t4.tick(1 / 60); }
  check(steep && t4.z < 4, `a 25° bank: it stops at its foot (${t4.z.toFixed(2)} m, tooSteep)`);
  const gentle = (_x: number, z: number) => (z > 3 ? (z - 3) * Math.tan((8 * Math.PI) / 180) : 0);
  const t5 = riding('tractor', gentle);
  run(t5, 8, 0, 1);
  check(t5.z > 10 && !t5.tooSteep, `an 8° slope: it climbs (${t5.z.toFixed(1)} m)`);

  // ---- a zero-turn (levers) ----
  const z1 = riding('zeroTurn');
  run(z1, 1.5, 1, 0);
  check(Math.hypot(z1.x, z1.z) < 0.05 && Math.abs(z1.yaw) > 1.5, `the stick only sideways: it spins on the spot (moved ${Math.hypot(z1.x, z1.z).toFixed(3)} m, turned ${deg(Math.abs(z1.yaw)).toFixed(0)}°)`);
  check(Math.abs(z1.turnRate) <= MAX_SPIN + 1e-9, `spin held to ${MAX_SPIN} rad/s`);
  const z2 = riding('zeroTurn');
  run(z2, 3, 0, 1);
  check(near(z2.speed, z2.topSpeed, 0.05) && near(z2.x, 0, 1e-6), `both levers forward: straight ahead at ${z2.speed.toFixed(2)} m/s`);
  run(z2, 2, -0.5, 1);
  check(z2.yaw > 0.3, 'stick up and left: it arcs to the left (+x)');
  const so = riding('standOn');
  run(so, 1, -1, 0);
  check(Math.hypot(so.x, so.z) < 0.05 && so.yaw > 1, 'the stand-on spins on the spot too');
  // the robot follows a path by itself
  const rb = new RobotMower(model('robot'), flat);
  rb.follow([{ x: 0, z: 2 }, { x: 2, z: 2 }, { x: 2, z: 0 }]);
  for (let i = 0; i < 60 * 20 && rb.busy; i++) rb.tick(1 / 60);
  check(!rb.busy && near(rb.x, 2, 0.2) && near(rb.z, 0, 0.2), 'the robot mows its path and stops at the end');

  // ---- the rider: sat on it, hands on the controls, off again ----
  const calls = { gripPose: 0, reach: 0, hold: 0, sit: 0, ground: [] as unknown[] };
  const root = new THREE.Object3D();
  let sitShare = 0;
  const body = {
    root,
    setGround: (g: unknown) => calls.ground.push(g),
    seatFor: () => ({ top: 0.51, back: 0.38 }),
    sitFor: () => { calls.sit++; sitShare = 1; },
    sitShare: () => sitShare,
    hands: {
      hasGun: () => false,
      gripPose: (_h: unknown, _a: unknown, _b: unknown, _c: unknown, _d: unknown, _r: number, out: THREE.Matrix4) => { calls.gripPose++; return out; },
      reach: () => { calls.reach++; }, moveReach: () => { /* */ }, hold: () => { calls.hold++; },
    },
  };
  const z3 = riding('zeroTurn');
  root.position.set(1.2, 0, -0.2);
  const rider = new Rider('mark', body as never, z3, flat);
  for (let i = 0; i < 40; i++) { z3.tick(1 / 60); rider.update(1 / 60); }
  const spec = z3.spec;
  check(rider.phase === 'riding' && near(rider.pose.y, spec.seat[1] - 0.51, 0.005) && near(rider.pose.z, spec.seat[2] + 0.38, 0.005), `on the zero-turn: feet at ${rider.pose.y.toFixed(3)} m, ${(rider.pose.z - spec.seat[2]).toFixed(2)} m ahead of the seat (his own seatFor)`);
  check(calls.sit > 0 && calls.gripPose >= 2 && calls.ground[0] === null, 'sitting, both hands posed onto the levers, the footplate as their floor');
  run(z3, 1, 0, 1);
  rider.update(1 / 60);
  check(near(rider.pose.z, z3.z + spec.seat[2] + 0.38, 0.02), 'riding: the body goes where the mower goes');
  rider.getOff();
  sitShare = 0;
  for (let i = 0; i < 60; i++) rider.update(1 / 60);
  const door = { x: 0, z: 0 };
  z3.doorSpot(door);
  check(rider.phase === 'done' && near(rider.pose.x, door.x, 0.01) && calls.ground[calls.ground.length - 1] === flat, 'off again: beside it, on the island\'s ground');

  // ---- the pickup ----
  const pk = new Pickup(flat);
  pk.setPose(0, 0, 0);
  run(pk, 5, 0, 1);
  const v5 = pk.speed;
  run(pk, 40, 0, 1);
  check(v5 > 8 && v5 < 16 && pk.speed < TOP_SPEED && pk.speed > TOP_SPEED * 0.9, `pickup: ${v5.toFixed(1)} m/s after 5 s, ${pk.speed.toFixed(1)} m/s after 45 s (top ${TOP_SPEED})`);
  const before = pk.z;
  run(pk, 4, 0, -1);
  check(pk.speed === 0 || pk.speed < 0, `brakes from ${TOP_SPEED.toFixed(0)} m/s to a stop in about 4 s (went ${(pk.z - before).toFixed(0)} m)`);
  run(pk, 2, 0, -1);
  check(pk.speed < 0, 'then reverses');
  pk.setPose(0, 0, 0);
  pk.onRoad = (x) => x < 10;
  pk.setPose(20, 0, 0);
  run(pk, 20, 0, 1);
  check(pk.speed <= 9.01, `off the road: held to ${pk.speed.toFixed(1)} m/s`);

  // ---- the trailer on its hitch ----
  const truck = new Pickup(flat);
  truck.setPose(0, 0, 0);
  const trl = new Trailer(flat);
  trl.setPose(0, -6.2, 0);
  trl.hitchTo(truck);
  trl.snapBehind();
  let most = 0;
  const dt = 1 / 60;
  // a slow full-lock circle, a minute
  for (let t = 0; t < 60; t += dt) { truck.drive(dt, 1, 0.25); truck.tick(dt); trl.follow(); most = Math.max(most, Math.abs(trl.hitchAngle)); }
  const circle = Math.abs(trl.hitchAngle);
  check(most < MAX_HITCH - 0.05 && circle > 0.3, `a full-lock circle: the hitch angle settles at ${deg(circle).toFixed(0)}° (most ${deg(most).toFixed(0)}°, never at the ${deg(MAX_HITCH).toFixed(0)}° stop)`);
  for (let t = 0; t < 30; t += dt) { truck.drive(dt, 0, 0.6); truck.tick(dt); trl.follow(); }
  check(Math.abs(trl.hitchAngle) < 0.02, `then straight: it lines up behind (${deg(trl.hitchAngle).toFixed(2)}°)`);
  // the ball and the coupler stay together
  const ball = truck.hitchPoint({ x: 0, y: 0, z: 0 }), cp = trl.coupler({ x: 0, z: 0 });
  check(Math.hypot(ball.x - cp.x, ball.z - cp.z) < 1e-6, 'the coupler stays on the ball');
  // backing up with the wheel turned: it folds, but never past the stop
  most = 0;
  for (let t = 0; t < 20; t += dt) { truck.drive(dt, 1, -0.6); truck.tick(dt); trl.follow(); most = Math.max(most, Math.abs(trl.hitchAngle)); }
  check(most <= MAX_HITCH + 1e-9, `backing up turned: jackknifes no further than ${deg(MAX_HITCH).toFixed(0)}° (${deg(most).toFixed(0)}°)`);

  // ---- loading and unloading ----
  const t6 = new Pickup(flat);
  t6.setPose(0, 0, 0);
  const tl = new Trailer(flat);
  const world = new THREE.Group();
  world.add(t6.root, tl.root);
  tl.setPose(0, -6.2, 0); tl.hitchTo(t6); tl.snapBehind();
  const push = model('gasPush');
  world.add(push.root);
  const foot = tl.rampFoot({ x: 0, z: 0 });
  push.place(foot.x + 0.3, foot.z - 0.5, Math.PI, 0);
  check(tl.atRamp(push.x, push.z), 'the push mower is at the ramp\'s foot (LOAD MOWER)');
  let loaded = false;
  const cargo = mowerCargo(push, flat);
  check(tl.load(cargo, () => { loaded = true; }).ok && push.carried, 'load: it starts rolling up');
  for (let i = 0; i < 60 * 10 && !loaded; i++) tl.tick(1 / 60);
  check(loaded && push.root.parent === tl.root && near(push.root.position.y, DECK_Y, 0.001), `on the deck (${push.root.position.y.toFixed(2)} m up), carried by the trailer`);
  const zt = riding('zeroTurn');
  zt.setPose(foot.x - 0.4, foot.z - 1.5, 0.3);
  world.add(zt.root);
  let loaded2 = false;
  check(tl.load(mowerCargo(zt, flat), () => { loaded2 = true; }).ok, 'and a zero-turn behind it');
  for (let i = 0; i < 60 * 10 && !loaded2; i++) { tl.tick(1 / 60); zt.tick(1 / 60); }
  check(loaded2 && zt.carried && tl.cargo.length === 2, 'both on: the push mower at the front, the zero-turn behind');
  check(!tl.load(mowerCargo(riding('zeroTurn72'), flat)).ok, 'the 72" zero-turn is too wide for a 6 × 12');
  // drive off 20 m: they go with it
  const w0 = push.root.getWorldPosition(new THREE.Vector3());
  for (let t = 0; t < 4; t += dt) { t6.drive(dt, 0, 1); t6.tick(dt); tl.follow(); tl.tick(dt); }
  world.updateMatrixWorld(true);
  const w1 = push.root.getWorldPosition(new THREE.Vector3());
  check(w1.z - w0.z > 5, `driven off: the mower goes with the trailer (${(w1.z - w0.z).toFixed(1)} m)`);
  let off: unknown = null;
  check(tl.unload((c) => { off = c; }).ok, 'unload: the last on first (the zero-turn)');
  for (let i = 0; i < 60 * 10 && !off; i++) { tl.tick(1 / 60); zt.tick(1 / 60); }
  const f2 = tl.rampFoot({ x: 0, z: 0 });
  check(!!off && !zt.carried && zt.root.parent === world && zt.z < f2.z && near(zt.x, f2.x, 0.05), `off: on the ground behind the ramp (${(f2.z - zt.z).toFixed(2)} m back)`);

  // ---- auto-travel on a made-up route (C's roads: just the type) ----
  const pts: { x: number; z: number }[] = [];
  for (let i = 0; i <= 100; i++) pts.push({ x: 0, z: i * 6.7 });          // 670 m north
  for (let i = 1; i <= 100; i++) pts.push({ x: i * 6.7, z: 670 });        // then 670 m east
  const route: Route = { points: pts, metres: 1340, roads: ['Kūhiō Hwy', 'Kuamoʻo Rd'] };
  const trip = new AutoTravel(route);
  check(near(trip.length, 1340, 0.01) && near(trip.etaSeconds, 1340 / TRAVEL_SPEED, 0.01), `ETA ${trip.etaText} for 1.34 km at ${TRAVEL_SPEED} m/s`);
  trip.tick(50);
  check(near(trip.progress, (50 * TRAVEL_SPEED) / 1340, 1e-6) && near(trip.etaSeconds, 1340 / TRAVEL_SPEED - 50, 1e-6), `50 s on: ${(trip.progress * 100).toFixed(0)} % there, ${trip.etaText} to go`);
  const at = trip.position({ x: 0, z: 0, yaw: 0 });
  check(near(at.x, 0, 1e-6) && near(at.z, 670, 1e-6) && near(Math.abs(at.yaw), Math.PI / 4, 0.3), 'at the corner, turning east');
  trip.speedUp(30);
  check(near(trip.etaSeconds, 1340 / TRAVEL_SPEED - 80, 1e-6), 'a 30 s speed-up: 30 s off the ETA');
  const kept = trip.save();
  const back = AutoTravel.restore(route, JSON.parse(JSON.stringify(kept)));
  check(near(back.metres, trip.metres, 1e-9) && back.state === 'going', 'saved and restored mid-drive');
  trip.recall();
  check(trip.state === 'returning' && near(trip.etaSeconds, 80, 1e-6), `recall: turns round, ${trip.etaText} back home`);
  trip.elapse(3600);
  check(trip.state === 'home' && trip.metres === 0, 'away an hour: it waits at home');
  // the pickup driven by it, the trailer following
  const t7 = new Pickup(flat), tl7 = new Trailer(flat);
  t7.setPose(0, 0, 0); tl7.setPose(0, -6.2, 0); tl7.hitchTo(t7); tl7.snapBehind();
  const drive = new AutoDriver(new AutoTravel(route), t7, tl7);
  let worstHitch = 0, arrived = false;
  let took = 0, gap = 0;
  const onRoute = { x: 0, z: 0, yaw: 0 };
  for (let t = 0; t < 200 && !(arrived && drive.done); t += dt) {
    arrived = drive.tick(dt) || arrived; tl7.tick(dt); took = t;
    worstHitch = Math.max(worstHitch, Math.abs(tl7.hitchAngle));
    drive.travel.position(onRoute); gap = Math.max(gap, Math.hypot(onRoute.x - t7.x, onRoute.z - t7.z));
  }
  check(arrived && drive.done && near(t7.x, 670, 0.6) && near(t7.z, 670, 0.6), `auto-driven there: pulled up at the end after ${took.toFixed(0)} s (the ETA said ${(1340 / TRAVEL_SPEED).toFixed(0)} s); never more than ${gap.toFixed(1)} m from the map's 🛻`);
  check(worstHitch < 1.0, `the trailer followed round the corner (hitch at most ${deg(worstHitch).toFixed(0)}°)`);

  // ---- the garage ----
  const gw = new MemoryWallet(9000), gs = new MemorySaveStore();
  const g = new Garage(gw, gs);
  check(!g.buy('trailer').ok, 'the trailer needs the pickup first');
  check(g.buy('pickup').ok && gw.money === 1000, 'bought the pickup: $8,000');
  check(!g.buy('trailer').ok && gw.money === 1000, 'the trailer: $1,200, not with $1,000');
  gw.earn(500, 'test');
  check(g.buy('trailer').ok && g.has('trailer'), 'bought the trailer');
  g.park('pickup', { x: 5, z: 6, yaw: 1 }); g.setHitched(true);
  const g2 = new Garage(new MemoryWallet(0), new MemorySaveStore(gs.snapshot()));
  check(g2.has('pickup') && g2.has('trailer') && g2.hitched && g2.parked('pickup')?.x === 5, 'garage saved and reloaded (parked spot, hitched)');

  crewCheck(check);
}

/** THE CREW (crew.ts): both out at once, Kimberly drives her tractor while Mark pushes his mower, the trailer loads. */
function crewCheck(check: Check): void {
  const w = new MemoryWallet(100000), save = new MemorySaveStore();
  const fleet = new Fleet(w, save);
  fleet.buy('tractor'); fleet.buy('gasPush');
  const tr = fleet.all().find((m) => m.kind === 'tractor')!, gp = fleet.all().find((m) => m.kind === 'gasPush')!;
  fleet.takeOut(tr.uid, 'kimberly'); fleet.takeOut(gp.uid, 'mark');
  const listeners: Array<(who: Person, o: unknown) => void> = [];
  const spotFor = (who: Person) => ({ x: who === 'mark' ? 4.6 : 2.2, z: 1.5, yaw: 0 });
  const shop = {
    outFor: (who: Person) => fleet.outFor(who),
    makeModel: (o: { kind: string; uid: string; levels: Record<string, number> }) => model(o.kind),
    parkSpotFor: spotFor,
    makeRiding: (m: MowerModel) => (m.ride ? new RM(m, flat) : null),
    onTakeOut: (l: (who: Person, o: unknown) => void) => { listeners.push(l); },
  } as unknown as MowerShop;
  // the two of them: where each stands, held or not, their bodies (enough of GDM's body for the rider and the grips)
  const at: Record<Person, { x: number; z: number; yaw: number }> = { kimberly: { x: 0, z: 0, yaw: 0 }, mark: { x: 0, z: 0, yaw: 0 } };
  const held: Record<Person, unknown> = { kimberly: null, mark: null };
  let played: Person = 'kimberly';
  const bodies: Record<Person, unknown> = { kimberly: null, mark: null };
  for (const who of ['kimberly', 'mark'] as const) {
    const root = new THREE.Object3D();
    bodies[who] = {
      root, setGround: () => { /* */ }, seatFor: () => ({ top: 0.505, back: 0.37 }), sitFor: () => { /* */ }, sitShare: () => 0,
      hands: { hasGun: () => false, gripPose: (_a: unknown, _b: unknown, _c: unknown, _d: unknown, _e: unknown, _r: number, out: THREE.Matrix4) => out, reach: () => { /* */ }, moveReach: () => { /* */ }, hold: () => { /* */ } },
    };
  }
  const player: CrewPlayer = {
    spot: () => ({ who: played, ...at[played], speed: 0 }),
    bodyOf: (who) => bodies[who] as never,
    setLoad: () => { /* */ },
    hold: (who, pose) => { held[who] = pose; if (pose) { at[who].x = pose.x; at[who].z = pose.z; at[who].yaw = pose.yaw; } },
    kimberlyWeek: 0,
  };
  let cutArea = 0;
  const notices: string[] = [];
  const world = new THREE.Group();
  const vw = new MemoryWallet(20000);
  const vehicles = createVehicles({ wallet: vw, save: new MemorySaveStore(), world, ground: flat, home: { x: 0, z: -12, yaw: 0 } });
  vehicles.garage.buy('pickup'); vehicles.garage.buy('trailer');
  const crew = new MowerCrew({ shop, world, ground: flat, player, notice: (t) => notices.push(t), vehicles, cut: (x0, z0, x1, z1, wd) => { cutArea += Math.hypot(x1 - x0, z1 - z0) * wd; } });
  check(crew.mowerOf('kimberly')?.kind.id === 'tractor' && crew.mowerOf('mark')?.kind.id === 'gasPush', 'the crew: her tractor and his gas mower both out, parked side by side');
  // Kimberly: to her tractor's seat, SIT, drive 3 s
  const door = { x: 0, z: 0 };
  crew.ridingOf('kimberly')!.doorSpot(door);
  at.kimberly = { x: door.x, z: door.z, yaw: 0 };
  check(crew.prompt() === 'SIT' && crew.act(), 'beside her tractor: SIT');
  for (let i = 0; i < 30; i++) crew.update(1 / 60, 'kimberly');
  check(crew.driving && crew.prompt() === 'GET OFF', 'sat on it: the stick drives it, GET OFF offered');
  crew.setStick(0, 1);
  const z0 = crew.ridingOf('kimberly')!.z;
  for (let i = 0; i < 180; i++) crew.update(1 / 60, 'kimberly');
  const rode = crew.ridingOf('kimberly')!.z - z0;
  check(rode > 4 && cutArea > 4 && held.kimberly !== null, `she drove ${rode.toFixed(1)} m, cutting ${cutArea.toFixed(1)} m², held on its seat`);
  crew.setStick(0, 0);
  crew.prompt(); crew.act();
  for (let i = 0; i < 90; i++) crew.update(1 / 60, 'kimberly');
  check(!crew.driving && held.kimberly === null, 'GET OFF: she steps down, walking again');
  // Mark: swap, to his mower's handle, PUSH MOWER
  played = 'mark';
  const m = crew.mowerOf('mark')!;
  m.handleSpot(door);
  at.mark = { x: door.x, z: door.z, yaw: 0 };
  check(crew.prompt() === 'PUSH MOWER' && crew.act() && m.pushedBy === 'mark', 'Mark, at his gas mower: PUSH MOWER');
  at.mark.z += 1;
  crew.update(1 / 60, 'mark');
  check(near(m.z, at.mark.z + 1.1, 1e-6) && crew.prompt() === 'LET GO', 'it rolls 1.1 m ahead of him; LET GO');
  // walk it to the trailer's ramp: LOAD MOWER (he lets go, it rolls up)
  const t = vehicles.trailer!, f = t.rampFoot({ x: 0, z: 0 });
  at.mark = { x: f.x, z: f.z + 1.1, yaw: Math.PI };
  crew.update(1 / 60, 'mark');
  check(crew.prompt() === 'LOAD MOWER' && crew.act(), 'pushed to the ramp: LOAD MOWER');
  for (let i = 0; i < 60 * 8; i++) crew.update(1 / 60, 'mark');
  check(m.carried && t.cargo.length === 1 && m.pushedBy === '', 'his mower is on the trailer');
  // Mark drives the pickup away: the mower goes with it
  vehicles.pickup!.doorSpot(door);
  at.mark = { x: door.x, z: door.z, yaw: 0 };
  check(crew.prompt() === 'DRIVE' && crew.act(), 'at the pickup\'s door: DRIVE');
  for (let i = 0; i < 30; i++) crew.update(1 / 60, 'mark');
  crew.setStick(0, 1);
  const before = new THREE.Vector3(); m.root.getWorldPosition(before);
  for (let i = 0; i < 240; i++) crew.update(1 / 60, 'mark');
  world.updateMatrixWorld(true);
  const after = new THREE.Vector3(); m.root.getWorldPosition(after);
  check(after.z - before.z > 8 && Math.abs(t.hitchAngle) < 0.05, `he drove off ${(after.z - before.z).toFixed(1)} m, mower and trailer with him`);
  void notices; void listeners; void spotFor;
}
