// ============================================================================
// selftest.ts: CHECKS FOR THE HOME, its porch and steps, its walls and front door, and the 🎒 bags, run on the computer
// (no browser): never part of the game. From the repo's folder:
//   npx esbuild src/world/home/selftest.ts --bundle --platform=node --loader:.css=empty --outfile=/tmp/home-selftest.cjs && node /tmp/home-selftest.cjs
//
// It builds stream D's REAL street on the REAL ground (the repo's terrain pictures, read by roads/nodeGround.ts, as
// roadsCheck.ts does), the home inside D's home house, and checks:
//   1. FLOORS     the porch at the house's floor height; down the steps the height changes smoothly (no jump of more
//                 than a few centimetres in 2 cm) and meets the ground at their foot; inside, the floor; every lot's
//                 porch and steps the same
//   2. WALLS      someone walks up the steps onto the porch to the door; can't step onto the porch over its rail, or
//                 through the house's walls; a shut door stops them; opened, they walk in to the hall
//   3. THE DOOR   no key: it stays shut ("Locked"); the key opens it; it shuts and LOCKS once they are through; from
//                 inside it opens (without a key too); walked out, it locks behind them again
//   4. THE BAGS   each starts with a house key; add / remove / has / onChange; the save round trip; an old save (from
//                 before the bag, and the v0.8 one) gets their keys; an item from a newer version is kept
//   5. THE ROOMS  the layout fits inside D's body; every thing's spot can be stood on (GDM's spotPush) and reached from
//                 the front door (GDM's walk grid, homeNav)
//   6. USING THEM the toilet empties them; the sofa seats them and GET UP lets them go; the fridge feeds them and its
//                 stock goes down; the mind's spots (every one inside the house, on its floor)
// ============================================================================
import * as THREE from 'three';
import { loadNodeGround } from '../roads/nodeGround';
import { createNeighbourhood } from '../lots/neighbourhood';
import { StreetFloors, houseLevel } from '../lots/floors';
import { worldToLot, type LotDetail } from '../lots/yards';
import { lotToWorld } from '../lots/street';
import { StreetWalls } from '../../game/streetWalls';
import { createHome } from './home';
import { spotPush, SPOT_REACH, HomeWalls, layoutBlocks, BODY_RADIUS } from './blocks';
import { roomAt } from './layout';
import { Inventory, INVENTORY_KEY } from '../../game/inventory/inventory';
import { LocalSaveStore, memoryStorage, SAVE_KEY, OLD_SAVE_KEY } from '../../game/core/saveStore';
import type { HomeBodies, Resident } from './life';
import { DOOR } from './door';

declare const process: { cwd(): string; exit(code: number): void };

let failed = 0, passed = 0;
function check(what: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  (${detail})` : ''}`);
  if (ok) passed++; else failed++;
}
const f2 = (n: number) => n.toFixed(2);

const { ground } = loadNodeGround(process.cwd());
const hood = createNeighbourhood(ground, 1, { x: 21902, z: -41 });
const lot = hood.lots.find((l) => l.id === 'home')! as LotDetail;
const level = houseLevel(lot, ground)!;
const floors = new StreetFloors(hood.lots, ground);
const house = lot.house!;
const W2 = (x: number, z: number) => lotToWorld(lot.frame, x * lot.ds, z);
const standY = (x: number, z: number) => floors.floorAt(x, z) ?? ground(x, z);

// ---- the couple, as the home sees them (a stand-in for the player: where they are, held or not, what they ate) ----
interface Body { x: number; z: number; yaw: number; held: boolean; sat: number; ate: number[]; relieved: number; rest: string | null }
const bodies: Record<Resident, Body> = {
  kimberly: { x: 0, z: 0, yaw: 0, held: false, sat: 0, ate: [], relieved: 0, rest: null },
  mark: { x: 0, z: 0, yaw: 0, held: false, sat: 0, ate: [], relieved: 0, rest: null },
};
const notices: string[] = [];
const fake: HomeBodies = {
  whereOf: (w) => bodies[w],
  hold: (w, pose) => { const b = bodies[w]; b.held = !!pose; if (pose) { b.x = pose.x; b.z = pose.z; b.yaw = pose.yaw; } },
  bodyOf: (w) => ({ sitFor: () => { bodies[w].sat = 1; }, sitShare: () => bodies[w].sat, lieOn: () => {}, lieInfo: () => 0 }),
  eatFor: (w, food, water) => { bodies[w].ate.push(food + water); },
  vitalsOf: (w) => ({ bathroomVisit: () => ({ seconds: 5, bowels: false }), relieve: () => { bodies[w].relieved++; } }),
  setRest: (w, r) => { bodies[w].rest = r; },
};
const inventory = new Inventory(null);
const home = createHome({ lot, level, roof: hood.homeRoof, bodies: fake, hasKey: (w) => inventory.has(w, 'houseKey'), notice: (t) => notices.push(t) });
const walls = new StreetWalls(hood.lots);
walls.then = home.walls;
const camera = new THREE.PerspectiveCamera();

/** Walk `who` toward (tx, tz) world, 4 cm a step (a walk at 30 frames a second), the door updated as they go. */
function walk(who: Resident, tx: number, tz: number, steps = 600): { x: number; z: number; maxJump: number } {
  const b = bodies[who];
  let lastY = standY(b.x, b.z), maxJump = 0;
  for (let i = 0; i < steps; i++) {
    const dx = tx - b.x, dz = tz - b.z, d = Math.hypot(dx, dz);
    if (d < 0.03) break;
    const s = Math.min(0.04, d);
    const out = walls.move(b.x, b.z, (dx / d) * s, (dz / d) * s, { x: 0, z: 0 });
    b.x = out.x; b.z = out.z;
    const y = standY(b.x, b.z);
    maxJump = Math.max(maxJump, Math.abs(y - lastY));
    lastY = y;
    camera.position.set(b.x, y + 1.6, b.z);
    home.update(1 / 30, camera, who);
  }
  return { x: b.x, z: b.z, maxJump };
}
/** Stand still a while (the door does what it does). */
function wait(seconds: number, who: Resident = 'kimberly'): void { for (let t = 0; t < seconds; t += 1 / 30) home.update(1 / 30, camera, who); }
/** Put someone somewhere at once. */
function put(who: Resident, x: number, z: number): void { bodies[who].x = x; bodies[who].z = z; }
/** A spot in the house's own metres, in the world. */
const H = (x: number, z: number) => home.frame.toWorld(x, z);

// ======================================================================================== 1. FLOORS
console.log('\n== 1. floors ==');
const p = house.porch!, fy = level.floorY;
const porchMid = W2((p.x0 + p.x1) / 2 - 2, (p.z0 + p.z1) / 2);
check('the porch deck is at the house\'s floor height', Math.abs(standY(porchMid[0], porchMid[1]) - fy) < 1e-6, `${f2(standY(porchMid[0], porchMid[1]))} vs ${f2(fy)} m; ground ${f2(ground(porchMid[0], porchMid[1]))}`);
{
  // down the middle of the steps, from the porch to well past their foot, every 2 cm
  let last = NaN, jump = 0;
  const top = p.z1 - 0.3, foot = p.z1 + house.steps, past = foot + 1.0;
  for (let z = top; z <= past; z += 0.02) {
    const [x, wz] = W2(house.doorX, z), y = standY(x, wz);
    if (!Number.isNaN(last)) jump = Math.max(jump, Math.abs(y - last));
    last = y;
  }
  const [fx, fz] = W2(house.doorX, foot + 0.001);
  check('down the home\'s steps the floor changes smoothly (a ramp, no jumps)', jump < 0.03, `biggest change in 2 cm: ${(jump * 100).toFixed(1)} cm; the steps rise ${f2(fy - ground(fx, fz))} m`);
  check('the steps meet the ground at their foot', Math.abs(standY(fx, fz) - ground(fx, fz)) < 0.02);
}
{
  const c = home.frame.toWorld(4.9, 4.5);
  check('inside, the floor is the house\'s floor', Math.abs(standY(c.x, c.z) - fy) < 1e-6, `${f2(standY(c.x, c.z))} m`);
}
for (const l of hood.lots) {
  const s = l.house;
  if (!s || !(s.style === 'cottage' || s.style === 'beach' || s.style === 'family') ) continue;
  const lv = houseLevel(l, ground)!;
  const from = s.porch ? s.porch.z1 - 0.2 : s.body.z1 + 0.05, foot = (s.porch ? s.porch.z1 : s.body.z1) + s.steps;
  let last = NaN, jump = 0;
  for (let z = from; z <= foot + 0.5; z += 0.02) {
    const [x, wz] = lotToWorld(l.frame, s.doorX * l.ds, z), y = floors.floorAt(x, wz) ?? ground(x, wz);
    if (!Number.isNaN(last)) jump = Math.max(jump, Math.abs(y - last));
    last = y;
  }
  const [tx, tz] = lotToWorld(l.frame, s.doorX * l.ds, from);
  check(`${l.id} (${s.style}): its steps a smooth ramp from its floor`, jump < 0.04 && Math.abs((floors.floorAt(tx, tz) ?? 0) - lv.floorY) < 0.1, `${(jump * 100).toFixed(1)} cm`);
}

// ======================================================================================== 2. WALLS AND 3. THE DOOR
console.log('\n== 2. walls, and 3. the front door ==');
// in front of the steps, on the lawn (the stepping stones), facing the house
const [sx, sz] = W2(house.doorX, p.z1 + house.steps + 1.2);
const [doorOutX, doorOutZ] = W2(house.doorX, p.z0 + 0.45); // (on the porch, just in front of the door)
put('kimberly', sx, sz);
{
  const r = walk('kimberly', doorOutX, doorOutZ);
  check('up the steps onto the porch to the front door', Math.hypot(r.x - doorOutX, r.z - doorOutZ) < 0.08 && Math.abs(standY(r.x, r.z) - fy) < 1e-6, `${f2(Math.hypot(r.x - doorOutX, r.z - doorOutZ))} m off, at ${f2(standY(r.x, r.z))} m`);
  check('…smoothly (no jolt walking up)', r.maxJump < 0.06, `biggest step up ${(r.maxJump * 100).toFixed(1)} cm`);
}
{
  // beside the porch on the lawn, walking straight at the deck: the rail stops her
  const [ax, az] = W2(p.x0 + 1.0, p.z1 + 1.5), [bx, bz] = W2(p.x0 + 1.0, (p.z0 + p.z1) / 2);
  put('mark', ax, az);
  const r = walk('mark', bx, bz);
  const [lx, lz] = worldToLot(lot.frame, lot.ds, r.x, r.z);
  check('the porch rail stops someone stepping onto the deck from the lawn', lz > p.z1, `stopped ${f2(lz - p.z1)} m out from the porch's edge`);
  void lx;
}
{
  // round the side of the house, walking straight at its side wall: stopped outside it
  const side = W2(lot.house!.body.x0 - 1.5, (lot.house!.body.z0 + lot.house!.body.z1) / 2), mid = W2((lot.house!.body.x0 + lot.house!.body.x1) / 2, (lot.house!.body.z0 + lot.house!.body.z1) / 2);
  put('mark', side[0], side[1]);
  const r = walk('mark', mid[0], mid[1]);
  check('the house\'s walls stop someone walking into them from outside', !home.inside(r.x, r.z));
}
// THE DOOR, SHUT: she walks at it and stays on the porch
{
  const hall = H(4.9, 4.5);
  const r = walk('kimberly', hall.x, hall.z, 120);
  check('a shut door stops her', !home.inside(r.x, r.z) && home.door.state === 'shut');
}
// NO KEY: the prompt says OPEN DOOR, but it stays shut
inventory.remove('kimberly', 'houseKey');
check('her key out of her bag: she has none', !inventory.has('kimberly', 'houseKey'));
check('at the door the prompt is OPEN DOOR', home.prompt('kimberly', bodies.kimberly.x, bodies.kimberly.z) === 'OPEN DOOR', `${home.prompt('kimberly', bodies.kimberly.x, bodies.kimberly.z)}`);
notices.length = 0;
home.act('kimberly', bodies.kimberly.x, bodies.kimberly.z);
wait(1.5);
check('without the key it stays shut and locked', home.door.state === 'shut' && home.door.locked && home.door.door.angle === 0);
check('…and says why', notices.some((n) => n.startsWith('Locked 🔒')), notices.join(' | '));
// THE KEY: it opens
inventory.add('kimberly', 'houseKey');
home.act('kimberly', bodies.kimberly.x, bodies.kimberly.z);
wait(2.2);
check('with the key it opens (unlocked, swung open)', !home.door.locked && home.door.door.angle > DOOR.openTo * 0.9, `${(home.door.door.angle * 180 / Math.PI).toFixed(0)}°, ${home.door.state}`);
wait(3);
check('it stays open while she stands outside it (she has not gone through)', home.door.state === 'open');
notices.length = 0;
{
  const hall = H(4.9, 4.6);
  const r = walk('kimberly', hall.x, hall.z);
  check('through the open door, in to the hall', home.inside(r.x, r.z) && Math.hypot(r.x - hall.x, r.z - hall.z) < 0.1, `${f2(Math.hypot(r.x - hall.x, r.z - hall.z))} m off`);
}
wait(3);
check('once she is through, it shuts and LOCKS behind her', home.door.state === 'shut' && home.door.locked && home.door.door.angle === 0, `${home.door.state}, ${(home.door.door.angle * 180 / Math.PI).toFixed(1)}°`);
check('…and says so', notices.includes('Locked behind you 🔒'), notices.join(' | '));
{
  // walking out at the shut door from inside: stopped
  const out = W2(house.doorX, p.z0 + 1.2);
  const r = walk('kimberly', out[0], out[1], 150);
  check('from inside, the shut door stops her too', home.inside(r.x, r.z));
}
// FROM INSIDE: it opens (with her key), she walks out, it locks behind her
{
  check('inside at the door the prompt is OPEN DOOR', home.prompt('kimberly', bodies.kimberly.x, bodies.kimberly.z) === 'OPEN DOOR', `${home.prompt('kimberly', bodies.kimberly.x, bodies.kimberly.z)}`);
  // (she steps back out of its swing first: it opens toward her)
  const back = H(4.9, 1.6);
  walk('kimberly', back.x, back.z);
  home.act('kimberly', bodies.kimberly.x, bodies.kimberly.z);
  // (pressed from 1.6 m: within reach of the prompt? if not, step nearer)
  if (home.door.state === 'shut') { const n = H(4.9, 1.2); walk('kimberly', n.x, n.z); home.act('kimberly', bodies.kimberly.x, bodies.kimberly.z); }
  wait(2.2);
  check('from inside, OPEN DOOR opens it', home.door.state === 'open', home.door.state);
  const r = walk('kimberly', sx, sz);
  check('out the door, down the steps to the lawn', Math.hypot(r.x - sx, r.z - sz) < 0.1, `${f2(Math.hypot(r.x - sx, r.z - sz))} m off`);
  wait(3);
  check('it locks behind her going out too', home.door.state === 'shut' && home.door.locked);
}
{
  // inside with no key (Mark's key taken out, put inside): it still opens from inside, and says so
  inventory.remove('mark', 'houseKey');
  const n = H(4.9, 1.25);
  put('mark', n.x, n.z);
  notices.length = 0;
  home.act('mark', n.x, n.z);
  wait(2.2, 'mark');
  check('from inside without a key it still opens (nobody is shut in)', home.door.state === 'open' && notices.some((t) => t.startsWith('Opened from inside')), notices.join(' | '));
  const away = H(4.9, 4.5);
  walk('mark', away.x, away.z);
  wait(4, 'mark');
  check('…and, nobody going through, it shuts and locks after a while', home.door.state === 'shut' && home.door.locked, home.door.state);
  inventory.add('mark', 'houseKey');
}
{
  // a neighbour's house: no door to open, its walls and porch rail stand
  const n = hood.lots.find((l) => l.house?.style === 'cottage')!;
  const s = n.house!, [ox, oz] = lotToWorld(n.frame, s.doorX * n.ds, s.porch!.z1 + s.steps + 1), [ix, iz] = lotToWorld(n.frame, s.doorX * n.ds, (s.body.z0 + s.body.z1) / 2);
  put('mark', ox, oz);
  const r = walk('mark', ix, iz);
  const [, lz] = worldToLot(n.frame, n.ds, r.x, r.z);
  check(`a neighbour's house (${n.owner}): up its steps onto its porch, but never inside`, lz > s.body.z1 && Math.abs((floors.floorAt(r.x, r.z) ?? -99) - houseLevel(n, ground)!.floorY) < 1e-6, `${f2(lz - s.body.z1)} m in front of its wall`);
}

// ======================================================================================== 4. THE BAGS
console.log('\n== 4. the bags 🎒 ==');
{
  const fresh = new Inventory(null);
  check('a new game: each of them starts with a house key', fresh.has('kimberly', 'houseKey') && fresh.has('mark', 'houseKey') && fresh.count('mark', 'houseKey') === 1);
  let told = 0;
  fresh.onChange(() => told++);
  check('a second key does not fit (one each)', !fresh.add('kimberly', 'houseKey'));
  check('flyers go in (20) and come out (one)', fresh.add('mark', 'flyer', 20) && fresh.remove('mark', 'flyer') && fresh.count('mark', 'flyer') === 19);
  check('nothing that is not there comes out', !fresh.remove('kimberly', 'gasCan'));
  check('an unknown item is not put in', !fresh.add('kimberly', 'dragonEgg'));
  check('onChange is told each change', told === 2, `${told}`);
  check('their bags are their own', !fresh.has('kimberly', 'flyer'));
  // the save round trip, through the game's real save store
  const store = memoryStorage();
  const save1 = new LocalSaveStore(store, null);
  const inv1 = new Inventory(save1);
  inv1.add('kimberly', 'waterBottle', 2);
  inv1.remove('mark', 'houseKey');
  save1.flush();
  const inv2 = new Inventory(new LocalSaveStore(store, null));
  check('saved and read back: what each had', inv2.count('kimberly', 'waterBottle') === 2 && inv2.has('kimberly', 'houseKey') && !inv2.has('mark', 'houseKey'), JSON.stringify(inv2.toSave()));
  check('…not made fresh (Mark\'s key stays out of his bag)', !inv2.startedFresh);
  // an old v2 save, from before the bag (money, the clock: no 'inventory' piece)
  const old = memoryStorage({ [SAVE_KEY]: JSON.stringify({ version: 2, savedAt: 1, parts: { wallet: { money: 120, ledger: [] } } }) });
  const saveOld = new LocalSaveStore(old, null);
  const invOld = new Inventory(saveOld);
  check('an old save (from before the bag): each is given their house key', invOld.has('kimberly', 'houseKey') && invOld.has('mark', 'houseKey') && invOld.startedFresh);
  saveOld.flush();
  const written = JSON.parse(old.data[SAVE_KEY]);
  check('…and the old save\'s money is kept beside the new bags', written.parts.wallet.money === 120 && !!written.parts[INVENTORY_KEY], Object.keys(written.parts).join(', '));
  // the first save of all (v0.8's mg.game.v1)
  const v1 = memoryStorage({ [OLD_SAVE_KEY]: JSON.stringify({ money: 40 }) });
  const invV1 = new Inventory(new LocalSaveStore(v1, null));
  check('the v0.8 save too: keys for both', invV1.has('kimberly', 'houseKey') && invV1.has('mark', 'houseKey'));
  // a save from a NEWER version (an item this one does not know): kept, written back as it was
  const newer = memoryStorage({ [SAVE_KEY]: JSON.stringify({ version: 2, savedAt: 1, parts: { [INVENTORY_KEY]: { v: 1, bags: { kimberly: { houseKey: 1, jetpack: 1 }, mark: { houseKey: 1 } } } } }) });
  const saveNew = new LocalSaveStore(newer, null);
  const invNew = new Inventory(saveNew);
  saveNew.flush();
  check('an item from a newer version is kept', JSON.parse(newer.data[SAVE_KEY]).parts[INVENTORY_KEY].bags.kimberly.jetpack === 1 && invNew.list('kimberly').length === 2);
  // a broken piece: a fresh start for the bags, keys for both
  const broken = new Inventory(null);
  broken.fromSave({ v: 7 } as never);
  check('a broken bag piece: fresh bags, keys for both', broken.has('kimberly', 'houseKey') && broken.has('mark', 'houseKey'));
}

// ======================================================================================== 5. THE ROOMS
console.log('\n== 5. the rooms ==');
const L = home.layout, Wd = L.size.w, Dd = L.size.d;
check('D\'s home body is the size the rooms were laid out for (10 x 9 m)', Math.abs(home.frame.bodyW - 10) < 0.05 && Math.abs(home.frame.bodyD - 9) < 0.05, `${f2(home.frame.bodyW)} x ${f2(home.frame.bodyD)} m`);
check('the rooms fill the inside of its walls (9.8 x 8.8 m)', Math.abs(Wd - (home.frame.bodyW - 0.2)) < 0.06 && Math.abs(Dd - (home.frame.bodyD - 0.2)) < 0.06, `${f2(Wd)} x ${f2(Dd)}`);
check('two bedrooms (ours and the nursery), a bathroom, a kitchen, a living room, a hall', ['mainBedroom', 'nursery', 'bathroom', 'kitchen', 'living', 'hall', 'entry'].every((k) => L.rooms.some((r) => r.kind === k)) && L.rooms.filter((r) => r.kind === 'bathroom').length === 1);
check('every room inside the walls', L.rooms.every((r) => r.rect.x0 >= -1e-6 && r.rect.z0 >= -1e-6 && r.rect.x1 <= Wd + 1e-6 && r.rect.z1 <= Dd + 1e-6));
{
  const fd = L.doors.find((d) => d.id === 'front-door')!;
  const [dwx, dwz] = W2(house.doorX, house.body.z1), dw = home.frame.toWorld(fd.at.x, fd.at.z);
  // (the door stands on the front wall's line, WALL_INSET in from D's body's face)
  check('the front door is where D\'s porch steps come up', Math.abs(Math.hypot(dw.x - dwx, dw.z - dwz) - 0.1) < 0.02, `${f2(Math.hypot(dw.x - dwx, dw.z - dwz))} m in from the body's face`);
}
check('every thing inside the walls, in a room', L.objects.every((o) => o.at.x > 0 && o.at.x < Wd && o.at.z > 0 && o.at.z < Dd && !!roomAt(L, o.at)));
{
  const probe = new HomeWalls(layoutBlocks(L), { x: Wd / 2, z: Dd / 2 }, L.objects);
  const bad: string[] = [];
  for (const o of L.objects) {
    if (o.type === 'window') continue;
    for (const s of o.slots) {
      const push = spotPush(probe, o.id, s.use);
      if (push > SPOT_REACH) bad.push(`${o.id}/${s.id} ${f2(push)}`);
    }
  }
  check('every thing\'s spot can be stood on (GDM\'s spotPush)', bad.length === 0, bad.join(', ') || `${L.objects.length} things`);
  const start = { x: L.doors.find((d) => d.id === 'front-door')!.at.x, z: 0.6 };
  const unreached: string[] = [];
  for (const o of L.objects) {
    if (o.type === 'window') continue;
    for (const s of o.slots) {
      const to = home.nav.path(start, s.approach) && home.nav.path(s.approach, s.use, o.id, s.use);
      if (!to) unreached.push(`${o.id}/${s.id}`);
    }
  }
  check('every thing\'s spot reached from the front door (GDM\'s walk grid)', unreached.length === 0, unreached.join(', ') || 'all');
  const counts = home.nav.counts();
  console.log(`     walk grid: ${counts.cells} squares, ${counts.walls} walls, ${counts.furniture} furniture; body ${BODY_RADIUS} m`);
}

// ======================================================================================== 6. USING THINGS
console.log('\n== 6. using the things ==');
const useAt = (type: string, who: Resident = 'kimberly') => {
  const o = L.objects.find((t) => t.type === type)!, s = o.slots[0], w = home.frame.toWorld(s.use.x, s.use.z);
  put(who, w.x, w.z);
  return { o, s, w };
};
{
  useAt('toilet');
  check('at the toilet the prompt is USE TOILET', home.prompt('kimberly', bodies.kimberly.x, bodies.kimberly.z) === 'USE TOILET', `${home.prompt('kimberly', bodies.kimberly.x, bodies.kimberly.z)}`);
  home.act('kimberly', bodies.kimberly.x, bodies.kimberly.z);
  check('…she sits (held on its spot, seated)', bodies.kimberly.held && bodies.kimberly.rest === 'seated');
  bodies.kimberly.sat = 0; // (the stand-in body is up again as soon as asked)
  wait(9);
  check('…her visit done, she is emptied and let go', bodies.kimberly.relieved === 1 && !bodies.kimberly.held && bodies.kimberly.rest === null, `relieved ${bodies.kimberly.relieved}`);
}
{
  const { w } = useAt('sofa');
  check('at the sofa the prompt is SIT DOWN', home.prompt('kimberly', w.x, w.z) === 'SIT DOWN');
  home.act('kimberly', w.x, w.z);
  wait(1);
  check('…seated, GET UP', bodies.kimberly.held && home.prompt('kimberly', bodies.kimberly.x, bodies.kimberly.z) === 'GET UP');
  home.act('kimberly', bodies.kimberly.x, bodies.kimberly.z);
  bodies.kimberly.sat = 0;
  wait(1);
  check('…GET UP lets her go', !bodies.kimberly.held && !home.life.busy('kimberly'));
}
{
  const bed = L.objects.find((t) => t.type === 'bed')!, mine = bed.slots.find((s) => s.owner === 'mark')!, aw = home.frame.toWorld(mine.approach.x, mine.approach.z);
  put('mark', aw.x, aw.z);
  check('by the bed the prompt is LIE DOWN', home.prompt('mark', aw.x, aw.z) === 'LIE DOWN');
  home.act('mark', aw.x, aw.z);
  wait(1, 'mark');
  check('…he lies down on his side of it (held at its edge, asleep), GET UP', bodies.mark.held && bodies.mark.rest === 'asleep' && home.prompt('mark', bodies.mark.x, bodies.mark.z) === 'GET UP' && home.life.using('mark')?.objectId === bed.id);
  home.act('mark', bodies.mark.x, bodies.mark.z);
  bodies.mark.sat = 0;
  wait(1, 'mark');
  check('…GET UP: he is up and let go, beside the bed', !bodies.mark.held && !home.life.busy('mark') && home.inside(bodies.mark.x, bodies.mark.z));
}
{
  const { o, w } = useAt('fridge');
  check('at the fridge the prompt is FRIDGE', home.prompt('kimberly', w.x, w.z) === 'FRIDGE');
  home.act('kimberly', w.x, w.z);
  check('…its panel opens', home.life.panelAt?.object.id === o.id && home.prompt('kimberly', w.x, w.z) === 'CLOSE');
  const before = home.life.items(o.id).find((e) => e.item.id === 'sandwich')!.count;
  home.life.eat('kimberly', home.life.items(o.id).find((e) => e.item.id === 'sandwich')!.item);
  check('…a sandwich eaten: into her vitals (400 mL), one fewer in the fridge', bodies.kimberly.ate.at(-1) === 400 && home.life.items(o.id).find((e) => e.item.id === 'sandwich')!.count === before - 1);
  const sink = L.objects.find((t) => t.type === 'sink' && t.room === 'kitchen')!, sw = home.frame.toWorld(sink.slots[0].use.x, sink.slots[0].use.z);
  put('kimberly', sw.x, sw.z);
  check('at the kitchen sink: DRINK WATER', home.prompt('kimberly', sw.x, sw.z) === 'DRINK WATER');
  home.act('kimberly', sw.x, sw.z);
  check('…250 mL of water', bodies.kimberly.ate.at(-1) === 250);
  const stock = home.life.stockSave();
  home.life.stockLoad(undefined);
  home.life.stockLoad(stock);
  check('the fridge\'s stock saved and read back', home.life.items(o.id).find((e) => e.item.id === 'sandwich')!.count === before - 1);
}
{
  const spots = home.spots();
  const kinds = new Set(spots.map((s) => s.kind));
  check('the mind\'s spots: eat, drink, toilet, shower, sit, sleep (each in the world, inside the house, on its floor)', ['eat', 'drink', 'toilet', 'shower', 'sit', 'sleep'].every((k) => kinds.has(k as never)) && spots.every((s) => home.inside(s.use.x, s.use.z) && Math.abs(standY(s.use.x, s.use.z) - s.y) < 1e-6), `${spots.length} spots`);
  const beds = spots.filter((s) => s.kind === 'sleep');
  check('…the bed has a side each (Kimberly\'s and Mark\'s)', beds.some((s) => s.owner === 'kimberly') && beds.some((s) => s.owner === 'mark'));
}
console.log(`\n     the inside draws ${home.stats.drawCalls} draw calls (and D's roof 1), ${home.stats.triangles} triangles; the street ${hood.stats.drawCalls} draws, ${hood.stats.nearTriangles} triangles near`);
console.log(`\n${failed ? `${failed} FAILED, ${passed} passed` : `all ${passed} checks passed`}`);
if (failed) process.exit(1);
