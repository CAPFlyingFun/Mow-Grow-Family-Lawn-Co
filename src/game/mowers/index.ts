// ============================================================================
// index.ts: STREAM B's ONE DOOR: `createMowerShop(...)` gives the game everything about mowers in one object.
//
//   shop.out()            the owned mower that is out of the shed (the one to put in the world)
//   shop.makeModel(m)     its 3D model: a MowerModel (model.ts), the same shape as today's Mower class (root, place(),
//                         handleSpot(), kind, pushedBy...), with its upgrades in `kind` and its own `grip`
//   shop.onTakeOut(fn)    told when a different mower comes out (taken out, the one out sold or traded in): the game
//                         swaps the model in the world
//   shop.atShed(x, z)     is this spot at the home shed? Then the game shows its prompt button with `shop.promptWord`
//                         ("SHED") and calls shop.open() when it is pressed
//   shop.open() / close() the shop panel (shop.ts)
//   shop.parkSpot()       where a mower out of the shed is set down, beside it
//   shedStandIn()         a little wooden tool shed to stand there until stream D's home has one (shed.ts)
// PHASE 2 (2026-11-28):
//   shop.outFor(who)      the mower Kimberly or Mark has out (null: none): EACH OF THEM CAN HAVE ONE OUT (Joshua: "You can
//                         either play him or her so she can do the larger mower and you can play him the smaller mower or
//                         the other way around")
//   shop.onTakeOut((who, owned) => …)   told for each one whose mower changed (owned null: they have none out now)
//   shop.parkSpotFor(who) where each one's mower is set down by the shed (side by side, never on top of each other)
//   shop.makeRiding(model) a ridden kind's model driven (riding.ts RidingMower: the contract's Driven); null for a
//                         walk-behind. Rider (rider.ts) sits the body on it with its hands on the controls.
//   shop.open(who?)       the shop opens FOR the one being played (`played` option), or for `who`
//   IslandShed            the proper shed (shed.ts), doors that fit a riding mower: replaces shedStandIn()
//
// Money and saving are stream A's (contracts.ts `Wallet`, `SaveStore`); until theirs are in, mocks.ts has stand-ins.
// ============================================================================
import type { OwnedMower, SaveStore, Wallet } from '../contracts';
import { Fleet, type Person } from './fleet';
import { MowerModel } from './model';
import { RidingMower } from './riding';
import type { Garage } from '../vehicles/garage';
import { buildParts } from './builders';
import { ShopPanel } from './shop';
import { MOWER_KINDS, mowerKind, type MowerKind } from './specs';
import { applyLevels, mowerStats, type MowerStats } from './upgrades';

export { HANDLE_REACH, type GripSpec, MowerModel } from './model';
export { MOWER_KINDS, mowerKind, kimberlyCanUse, isWalkBehind, PREFERS_RIDING_WEEK, type MowerKind } from './specs';
export { LocalSaveStore, MemorySaveStore, MemoryWallet } from './mocks';
export { shedStandIn, IslandShed } from './shed';
export { Fleet, PEOPLE, PERSON_NAME, type Person, type Outcome } from './fleet';
export { RidingMower, RobotMower, floorLocal, type Sweep, type Blocked } from './riding';
export { Rider, type Rideable, type RidePose, type RidePhase } from './rider';
export { SEAT_TOP, SEAT_BACK } from './riders';
export { MowerCrew, type CrewPlayer, type CrewOptions } from './crew';
export type { RideSpec, RideParts } from './model';
export type { MowerStats } from './upgrades';

/** You are "at the shed" within this many metres of its door. */
export const SHED_REACH = 2;

export interface MowerShopOptions {
  readonly wallet: Wallet;
  readonly save: SaveStore;
  /** Where the panel goes: the page's #ui (its `.gd-hud` inside is used, so Edit controls can move the panel). */
  readonly uiRoot: HTMLElement;
  /** GDM's notice (the HUD's `showNotice`): "Bought the gas push mower!" and the like. */
  readonly notice: (text: string) => void;
  /** The ground's height anywhere (the corded mower's cord lies on it). */
  readonly ground: (x: number, z: number) => number;
  /** The home shed's door (world metres), and the way it faces (a body's yaw: the mower is parked in front of it). */
  readonly shed: { readonly x: number; readonly z: number; readonly yaw?: number };
  /** How far along Kimberly is (player.ts `kimberlyWeek`; 0 not pregnant): for the shop's note. */
  readonly kimberlyWeek?: () => number;
  /** Who is being played (player.ts `who`): the shop opens for them. Unset: Kimberly. */
  readonly played?: () => Person;
  /** The couple's vehicles (vehicles/ `createVehicles(...).garage`): sold at the shed too. Unset: no vehicles part. */
  readonly garage?: Garage;
}

export interface MowerShop {
  readonly kinds: readonly MowerKind[];
  /** The fleet itself (buy, sell, tradeIn, upgrade, takeOut can be called from code too: the console, the story). */
  readonly fleet: Fleet;
  owned(): readonly OwnedMower[];
  /** Phase 1's one mower out (Kimberly's, else Mark's): kept until game.ts is wired for two. */
  out(): OwnedMower;
  /** The mower this one has out (null: none). */
  outFor(who: Person): OwnedMower | null;
  /** Its numbers now (upgrades worked in). */
  stats(owned: OwnedMower): MowerStats;
  /** A new 3D model of this mower (add `.root` to the world; `.dispose()` it when it goes). */
  makeModel(owned: OwnedMower): MowerModel;
  /** A ridden kind's model, driven (RidingMower); null for a walk-behind or the robot (riding.ts RobotMower for that). */
  makeRiding(model: MowerModel): RidingMower | null;
  /** Told for each of them whose mower out changed (taken out, put away, handed over, sold, traded in): null, none now. */
  onTakeOut(listener: (who: Person, owned: OwnedMower | null) => void): void;
  atShed(x: number, z: number): boolean;
  readonly promptWord: string;
  /** Where a mower taken out is set down (beside the shed door, facing out): Kimberly's spot (Phase 1's). */
  parkSpot(): { x: number; z: number; yaw: number };
  /** Where each one's mower is set down: Kimberly's as Phase 1's, Mark's 2.4 m further from the door. */
  parkSpotFor(who: Person): { x: number; z: number; yaw: number };
  /** Open the shop for `who` (the one being played when not said). */
  open(who?: Person): void;
  close(): void;
  readonly isOpen: boolean;
}

export function createMowerShop(o: MowerShopOptions): MowerShop {
  const fleet = new Fleet(o.wallet, o.save);
  const layer = o.uiRoot.querySelector<HTMLElement>('.gd-hud') ?? o.uiRoot;
  const panel = new ShopPanel(layer, fleet, o.wallet, o.notice, o.kimberlyWeek ?? (() => 0), o.played, o.garage ?? null);
  // the models made, so an upgrade bought reaches them at once (their `kind` is changed in place)
  const live = new Set<MowerModel>();
  const takeOut: Array<(who: Person, owned: OwnedMower | null) => void> = [];
  // (what each one had out last time: a change for either is told, one call each)
  const lastOut: Record<Person, string> = { kimberly: fleet.outFor('kimberly')?.uid ?? '', mark: fleet.outFor('mark')?.uid ?? '' };
  fleet.onChange(() => {
    for (const m of live) {
      const now = fleet.get(m.owned.uid);
      if (!now) continue; // (sold or traded: the game swaps it out when it hears of the new one)
      m.owned = now;
      applyLevels(m.kind, mowerKind(now.kind), now.levels);
    }
    for (const who of ['kimberly', 'mark'] as const) {
      const now = fleet.outFor(who);
      if ((now?.uid ?? '') === lastOut[who]) continue;
      lastOut[who] = now?.uid ?? '';
      for (const l of takeOut) l(who, now);
    }
  });
  const yaw = o.shed.yaw ?? 0;
  // (Kimberly's spot as Phase 1's: 1.5 m out from the door, facing away from it, 2.2 m to one side; Mark's 2.4 m
  //  further along that side, so two riding mowers (1.6 m across their decks) stand side by side with room between)
  const spot = (aside: number) => ({
    x: o.shed.x + Math.sin(yaw) * 1.5 + Math.cos(yaw) * aside,
    z: o.shed.z + Math.cos(yaw) * 1.5 - Math.sin(yaw) * aside,
    yaw,
  });
  return {
    kinds: MOWER_KINDS,
    fleet,
    owned: () => fleet.all(),
    out: () => fleet.out(),
    outFor: (who) => fleet.outFor(who),
    stats: (m) => mowerStats(mowerKind(m.kind), m.levels),
    makeModel(m) {
      const kind = mowerKind(m.kind);
      const model = new MowerModel(m, mowerStats(kind, m.levels), buildParts(kind), o.ground);
      live.add(model);
      // (let go of it from the list when it is disposed)
      const dispose = model.dispose.bind(model);
      model.dispose = () => { live.delete(model); dispose(); };
      return model;
    },
    makeRiding: (model) => (model.ride ? new RidingMower(model, o.ground) : null),
    onTakeOut: (l) => { takeOut.push(l); },
    atShed: (x, z) => Math.hypot(x - o.shed.x, z - o.shed.z) < SHED_REACH,
    promptWord: 'SHED',
    // (1.5 m out from the door, facing away from it, and 2.2 m to one side: out of the doorway, and its handle far enough
    //  from the door that PUSH MOWER and SHED are mostly asked in different spots)
    parkSpot: () => spot(2.2),
    parkSpotFor: (who) => spot(who === 'mark' ? 4.6 : 2.2),
    open: (who) => panel.open(who),
    close: () => panel.close(),
    get isOpen() { return panel.isOpen; },
  };
}
