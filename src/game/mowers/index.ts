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
//
// Money and saving are stream A's (contracts.ts `Wallet`, `SaveStore`); until theirs are in, mocks.ts has stand-ins.
// ============================================================================
import type { OwnedMower, SaveStore, Wallet } from '../contracts';
import { Fleet } from './fleet';
import { MowerModel } from './model';
import { buildParts } from './builders';
import { ShopPanel } from './shop';
import { MOWER_KINDS, mowerKind, type MowerKind } from './specs';
import { applyLevels, mowerStats, type MowerStats } from './upgrades';

export { HANDLE_REACH, type GripSpec, MowerModel } from './model';
export { MOWER_KINDS, mowerKind, kimberlyCanUse, isWalkBehind, PREFERS_RIDING_WEEK, type MowerKind } from './specs';
export { LocalSaveStore, MemorySaveStore, MemoryWallet } from './mocks';
export { shedStandIn } from './shed';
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
}

export interface MowerShop {
  readonly kinds: readonly MowerKind[];
  /** The fleet itself (buy, sell, tradeIn, upgrade, takeOut can be called from code too: the console, the story). */
  readonly fleet: Fleet;
  owned(): readonly OwnedMower[];
  out(): OwnedMower;
  /** Its numbers now (upgrades worked in). */
  stats(owned: OwnedMower): MowerStats;
  /** A new 3D model of this mower (add `.root` to the world; `.dispose()` it when it goes). */
  makeModel(owned: OwnedMower): MowerModel;
  onTakeOut(listener: (owned: OwnedMower) => void): void;
  atShed(x: number, z: number): boolean;
  readonly promptWord: string;
  /** Where a mower taken out is set down (beside the shed door, facing out). */
  parkSpot(): { x: number; z: number; yaw: number };
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

export function createMowerShop(o: MowerShopOptions): MowerShop {
  const fleet = new Fleet(o.wallet, o.save);
  const layer = o.uiRoot.querySelector<HTMLElement>('.gd-hud') ?? o.uiRoot;
  const panel = new ShopPanel(layer, fleet, o.wallet, o.notice, o.kimberlyWeek ?? (() => 0));
  // the models made, so an upgrade bought reaches them at once (their `kind` is changed in place)
  const live = new Set<MowerModel>();
  const takeOut: Array<(owned: OwnedMower) => void> = [];
  let lastOut = fleet.out().uid;
  fleet.onChange(() => {
    for (const m of live) {
      const now = fleet.get(m.owned.uid);
      if (!now) continue; // (sold or traded: the game swaps it out when it hears of the new one)
      m.owned = now;
      applyLevels(m.kind, mowerKind(now.kind), now.levels);
    }
    const out = fleet.out();
    if (out.uid !== lastOut) { lastOut = out.uid; for (const l of takeOut) l(out); }
  });
  const yaw = o.shed.yaw ?? 0;
  return {
    kinds: MOWER_KINDS,
    fleet,
    owned: () => fleet.all(),
    out: () => fleet.out(),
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
    onTakeOut: (l) => { takeOut.push(l); },
    atShed: (x, z) => Math.hypot(x - o.shed.x, z - o.shed.z) < SHED_REACH,
    promptWord: 'SHED',
    // (1.5 m out from the door, facing away from it, and 2.2 m to one side: out of the doorway, and its handle far enough
    //  from the door that PUSH MOWER and SHED are mostly asked in different spots)
    parkSpot: () => ({
      x: o.shed.x + Math.sin(yaw) * 1.5 + Math.cos(yaw) * 2.2,
      z: o.shed.z + Math.cos(yaw) * 1.5 - Math.sin(yaw) * 2.2,
      yaw,
    }),
    open: () => panel.open(),
    close: () => panel.close(),
    get isOpen() { return panel.isOpen; },
  };
}
