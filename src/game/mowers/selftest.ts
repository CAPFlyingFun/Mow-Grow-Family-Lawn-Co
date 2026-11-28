// ============================================================================
// selftest.ts: CHECKS for the mower sums and the fleet, run on their own (no browser, no game). The game never imports
// this file. To run it (from the repo's folder):
//   npx esbuild src/game/mowers/selftest.ts --bundle --platform=node --outfile=/tmp/mowers-selftest.mjs --format=esm
//   node /tmp/mowers-selftest.mjs
// It prints each check and the upgrade price table, and stops at the first one that is wrong. Phase 2's checks (two
// mowers out, riding, the pickup, the trailer, auto-travel, the crew) are in selftest2.ts and run after these. (If the
// bundle complains about a .css file, add --loader:.css=empty: the shop's styles are not needed in node.)
// ============================================================================
import { MOWER_KINDS, mowerKind, kimberlyCanUse } from './specs';
import { TRACKS, UPGRADE_LEVELS, mowerStats, noLevels, sellValue, tradeInValue, upgradeCost, upgradesSpent } from './upgrades';
import { Fleet, SAVE_KEY } from './fleet';
import { MemorySaveStore, MemoryWallet } from './mocks';
import { phase2 } from './selftest2';

let checks = 0;
function check(ok: boolean, what: string): void {
  checks++;
  if (!ok) throw new Error(`✗ ${what}`);
  console.log(`✓ ${what}`);
}

// ---- the list ----
check(MOWER_KINDS.length === 13, 'thirteen mowers');
check(new Set(MOWER_KINDS.map((k) => k.id)).size === 13, 'each id once');
check(MOWER_KINDS.every((k) => k.hasModel), 'every mower has a model now (Phase 2)');
check(mowerKind('nonsense').id === 'reel', 'an unknown id falls back to the reel mower');
const prices: Record<string, number> = { reel: 0, corded: 500, gasPush: 1000, selfPropelled: 2000, cordless: 3500, wideWalk: 6000, tractor: 10000, zeroTurn: 20000, standOn: 35000, cloudNine: 60000, zeroTurn72: 80000, robot: 25000, batwing: 150000 };
check(MOWER_KINDS.every((k) => prices[k.id] === k.price), 'prices as approved (GAME_DESIGN.md 7)');

// ---- her weeks ----
const reel = mowerKind('reel'), tractor = mowerKind('tractor'), cloud = mowerKind('cloudNine'), robot = mowerKind('robot');
check(kimberlyCanUse(reel, 0) && kimberlyCanUse(reel, 27.9) && !kimberlyCanUse(reel, 28), 'the reel until 28 weeks (Joshua 2026-11-28)');
check(kimberlyCanUse(mowerKind('gasPush'), 35.9) && !kimberlyCanUse(mowerKind('gasPush'), 36), 'powered push mowers until 36 weeks');
check(!kimberlyCanUse(mowerKind('zeroTurn'), 28) && kimberlyCanUse(mowerKind('cloudNine'), 35), 'riding until 28, the Cloud Nine until 36');
check(kimberlyCanUse(tractor, 5) && kimberlyCanUse(tractor, 27) && !kimberlyCanUse(tractor, 28), 'riding until 28');
check(kimberlyCanUse(cloud, 35) && !kimberlyCanUse(cloud, 36), 'Cloud Nine until 36');
check(kimberlyCanUse(robot, 38), 'the robot is not field work');

// ---- prices of upgrades ----
const gas = mowerKind('gasPush');
check(upgradeCost(gas, 1) === 50, 'gas push level 1 = 5 % of $1,000');
check(upgradeCost(gas, 2) === 70, 'level 2 = 40 % more');
check(upgradeCost(reel, 1) === 15, 'the free reel mower: level 1 $15');
for (const k of MOWER_KINDS.slice(0, 4)) {
  const row: number[] = [];
  for (let l = 1; l <= UPGRADE_LEVELS; l++) row.push(upgradeCost(k, l));
  console.log(`   ${k.name.padEnd(18)} ${row.map((c) => `$${c}`).join(' ')}  (a track: $${row.reduce((a, b) => a + b, 0)})`);
}

// ---- what upgrades do ----
const base = mowerStats(gas, noLevels());
const maxed = mowerStats(gas, { engine: 10, blades: 10, deck: 10, tires: 10, fuel: 10 });
check(Math.abs(base.cutWidth - 0.53) < 1e-9 && maxed.cutWidth > base.cutWidth, 'blades widen the cut');
check(maxed.topPace > base.topPace && maxed.topPace <= 4, 'engine: faster, never past a sprint');
check(maxed.quality > 0 && base.quality === 0, 'deck: a quality bonus');
check(maxed.effort < base.effort && maxed.effort >= 1, 'tires: easier, never easier than walking');
check(maxed.runtimeMinutes > base.runtimeMinutes, 'fuel tank: runs longer');
check(mowerStats(mowerKind('corded'), { ...noLevels(), fuel: 4 }).cordLength === 25, 'cord: 15 m + 2.5 a level');
check(mowerStats(reel, { ...noLevels(), fuel: 10 }).effort < reel.effort, 'reel bearings: easier to push');

// ---- selling ----
const lv = { ...noLevels(), engine: 2 };
check(upgradesSpent(gas, lv) === 120, 'spent: $50 + $70');
check(sellValue(gas, lv) === 560, 'sell: 50 % of $1,000 + 50 % of $120');
check(tradeInValue(gas, lv) === 660, 'trade in: 60 % + 50 %');

// ---- the fleet, the wallet and the save ----
const wallet = new MemoryWallet(1200);
const save = new MemorySaveStore();
const fleet = new Fleet(wallet, save);
check(fleet.all().length === 1 && fleet.out().kind === 'reel', 'a new game: the reel mower, out');
check(!fleet.sell(fleet.out().uid).ok, "can't sell your only mower");
check(!fleet.buy('tractor').ok && wallet.money === 1200, "the $10,000 tractor: not with $1,200");
check(fleet.buy('gasPush').ok && wallet.money === 200, 'bought the gas push mower: $200 left');
const g = fleet.all().find((m) => m.kind === 'gasPush')!;
check(fleet.upgrade(g.uid, 'engine').ok && wallet.money === 150, 'engine level 1: $50');
check(fleet.upgrade(g.uid, 'engine').ok && wallet.money === 80, 'engine level 2: $70');
check(fleet.get(g.uid)!.levels.engine === 2, 'levels kept');
check(fleet.takeOut(g.uid).ok && fleet.out().uid === g.uid, 'took the gas mower out');
check(save.dirtyCount >= 4, 'each change asks for a save');
// a reload: a new store made from what was saved
const reloaded = new Fleet(new MemoryWallet(0), new MemorySaveStore(save.snapshot()));
check(reloaded.all().length === 2 && reloaded.out().uid === g.uid && reloaded.get(g.uid)!.levels.engine === 2, 'reloaded as it was');
check(fleet.sell(g.uid).ok && wallet.money === 80 + 560 && fleet.out().kind === 'reel', 'sold it: $560 back, the reel mower out again');
// trade-in: the reel mower ($0, upgrades) for a corded one
const w2 = new MemoryWallet(520);
const f2 = new Fleet(w2, new MemorySaveStore());
check(f2.upgrade(f2.out().uid, 'blades').ok && w2.money === 505, 'reel blades level 1: $15');
check(f2.tradeIn(f2.out().uid, 'corded').ok && w2.money === 505 - (500 - 8) && f2.out().kind === 'corded', 'traded the reel in for the corded one ($8 off)');
// a broken save is not trusted
const f3 = new Fleet(new MemoryWallet(0), new MemorySaveStore({ [SAVE_KEY]: { v: 1, owned: [{ uid: 'm9', kind: 'nope', levels: {}, fleet: 'personal' }], out: 'm9', next: 3 } }));
check(f3.all().length === 1 && f3.out().kind === 'reel', 'a save with nothing usable: a new game');
check(TRACKS.length === 5, 'five tracks');

phase2(check);
console.log(`\nAll ${checks} checks passed.`);
