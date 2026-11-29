// ============================================================================
// inventory.ts: EACH OF THEM'S OWN BAG 🎒 (Joshua, 2026-11-28: "maybe can work on that with a personal inventory with
// a house key 🔑 that lets you go in and out").
//
// PER PERSON: Kimberly and Mark each have their own bag, and each starts with a HOUSE KEY 🔑 (it opens the home's front
// door: world/home/door.ts). Built to hold more later (his list: flyers, a water bottle, snacks, a gas can): an item is
// just an id from ITEMS below and a count, so adding one is a line in that list.
//
// THE SMALL API the rest of the game uses:
//     inventory.has('kimberly', 'houseKey')        does she hold one?
//     inventory.add('mark', 'flyer', 20)           20 flyers into his bag (false if it would not fit)
//     inventory.remove('mark', 'flyer')            one out (false if he had none)
//     inventory.count(who, item), list(who)        how many; everything in it, in ITEMS' order
//     inventory.onChange((who) => ...)             told after every change (the 🎒 panel draws itself again)
//
// SAVED in the game's one save (game/core/saveStore.ts) as its own piece, 'inventory':
//     { v: 1, bags: { kimberly: { houseKey: 1 }, mark: { houseKey: 1, flyer: 20 } } }
// OLD SAVES (from before the bag, v0.10 and earlier: no 'inventory' piece at all) are carried over by giving each of them
// their house key, as a new game does; a piece with an item this version does not know keeps it (a newer save read by
// an older game loses nothing when written back). Kept apart from the page, so selftest.ts tries it in node.
// ============================================================================
import type { SaveStore } from '../contracts';

/** Who has a bag. */
export type BagOwner = 'kimberly' | 'mark';
export const BAG_OWNERS: readonly BagOwner[] = ['kimberly', 'mark'];

/** One kind of thing a bag can hold. */
export interface ItemSpec {
  readonly id: string;
  readonly name: string;
  /** its picture on the panel (an emoji: nothing to download, as GDM's food panel) */
  readonly emoji: string;
  /** a line about it, shown when it is tapped */
  readonly about: string;
  /** the most of it one bag holds */
  readonly most: number;
  /** each starts with this many in a new game (and an old save is given them) */
  readonly start?: number;
  /** not in the game yet (shown nowhere until it is given out): Joshua's list for later */
  readonly later?: boolean;
}

/** EVERY ITEM, in the order the panel shows them. */
export const ITEMS: readonly ItemSpec[] = [
  { id: 'houseKey', name: 'House key', emoji: '🔑', about: 'Opens the front door at home. The door locks itself behind you.', most: 1, start: 1 },
  // (Joshua's "designed to hold more later": not given out yet)
  { id: 'flyer', name: 'Flyers', emoji: '📄', about: 'Hand one out to a neighbour to find new customers.', most: 50, later: true },
  { id: 'waterBottle', name: 'Water bottle', emoji: '💧', about: 'A drink on the job (500 mL).', most: 2, later: true },
  { id: 'snack', name: 'Snack', emoji: '🍫', about: 'Something to keep going on (150 mL of food).', most: 5, later: true },
  { id: 'gasCan', name: 'Gas can', emoji: '⛽', about: 'Fuel for the gas mowers.', most: 1, later: true },
];

const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));
/** An item's spec (undefined for an unknown id). */
export function itemSpec(id: string): ItemSpec | undefined { return BY_ID.get(id); }

/** The save piece's key and its shape. */
export const INVENTORY_KEY = 'inventory';
export interface InventorySave {
  readonly v: 1;
  readonly bags: Partial<Record<BagOwner, Record<string, number>>>;
}

export class Inventory {
  private bags: Record<BagOwner, Map<string, number>> = { kimberly: new Map(), mark: new Map() };
  private readonly listeners: Array<(who: BagOwner) => void> = [];
  /** True when this game's bags were made just now from an old save (or a new game): for the tests and the readout. */
  startedFresh = false;

  constructor(private readonly save: SaveStore | null = null) {
    if (save) save.register<InventorySave>(INVENTORY_KEY, () => this.toSave(), (data) => this.fromSave(data));
    else this.fromSave(undefined);
  }

  /** Does `who` hold at least one `item`? */
  has(who: BagOwner, item: string): boolean { return this.count(who, item) > 0; }

  /** How many `item` `who` holds. */
  count(who: BagOwner, item: string): number { return this.bags[who]?.get(item) ?? 0; }

  /** Put `n` of `item` into `who`'s bag: false (and nothing put in) for an unknown item or one it has no room for. */
  add(who: BagOwner, item: string, n = 1): boolean {
    const spec = itemSpec(item), bag = this.bags[who];
    if (!spec || !bag || n <= 0 || !Number.isFinite(n)) return false;
    const now = bag.get(item) ?? 0;
    if (now + n > spec.most) return false;
    bag.set(item, now + Math.round(n));
    this.changed(who);
    return true;
  }

  /** Take `n` of `item` out of `who`'s bag: false (and nothing taken) if they hold fewer. */
  remove(who: BagOwner, item: string, n = 1): boolean {
    const bag = this.bags[who];
    if (!bag || n <= 0) return false;
    const now = bag.get(item) ?? 0;
    if (now < n) return false;
    if (now === n) bag.delete(item); else bag.set(item, now - n);
    this.changed(who);
    return true;
  }

  /** Everything in `who`'s bag, in ITEMS' order (items this version does not know at the end). */
  list(who: BagOwner): Array<{ readonly item: ItemSpec; readonly count: number }> {
    const bag = this.bags[who], out: Array<{ item: ItemSpec; count: number }> = [];
    for (const item of ITEMS) { const n = bag.get(item.id) ?? 0; if (n > 0) out.push({ item, count: n }); }
    for (const [id, n] of bag) if (!BY_ID.has(id) && n > 0) out.push({ item: { id, name: id, emoji: '❔', about: 'From a newer version of the game.', most: n }, count: n });
    return out;
  }

  /** Told after every change, with whose bag it was. */
  onChange(listener: (who: BagOwner) => void): void { this.listeners.push(listener); }

  private changed(who: BagOwner): void {
    this.save?.dirty();
    for (const l of this.listeners) l(who);
  }

  /** The save's piece. */
  toSave(): InventorySave {
    const bags: Partial<Record<BagOwner, Record<string, number>>> = {};
    for (const who of BAG_OWNERS) bags[who] = Object.fromEntries(this.bags[who]);
    return { v: 1, bags };
  }

  /** From the save's piece: undefined (a new game, or a save from before the bag) gives each their start items. */
  fromSave(data: InventorySave | undefined): void {
    this.bags = { kimberly: new Map(), mark: new Map() };
    const ok = !!data && typeof data === 'object' && data.v === 1 && !!data.bags && typeof data.bags === 'object';
    this.startedFresh = !ok;
    for (const who of BAG_OWNERS) {
      const saved = ok ? data!.bags[who] : undefined;
      if (saved && typeof saved === 'object') {
        for (const [id, n] of Object.entries(saved)) {
          const count = Math.floor(Number(n));
          if (count > 0) this.bags[who].set(id, count);
        }
      } else {
        // (no bag saved for them: a new game, or a save from before the bag: their start items)
        for (const item of ITEMS) if (item.start) this.bags[who].set(item.id, item.start);
      }
    }
    for (const who of BAG_OWNERS) for (const l of this.listeners) l(who);
  }
}
