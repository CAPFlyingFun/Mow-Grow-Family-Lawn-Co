// ============================================================================
// garage.ts: THE VEHICLES THE COUPLE OWN (Phase 2, 2026-11-28): the pickup and the trailer, bought and sold at the shed's
// shop beside the mowers (shop.ts draws them), kept in the saved game with where each was left parked, whether the
// trailer is hitched, and an auto-travel under way.
//
//   THE LIST   VEHICLE_KINDS. The prices are GUESSES for Joshua to change (he set the mowers' prices, not these yet):
//              a used pickup $8,000, a 6 x 12 utility trailer with a ramp gate $1,200. Later kinds (dump truck, box
//              truck, flatbed: DEVELOPMENT_PLAN.md B) go on the end; an id is never renamed (it is in saved games).
//   RULES      one of each for now (the couple's own: the business's fleet comes with staff); the trailer needs the pickup
//              (nothing else can tow it). Selling the pickup leaves the trailer standing where it was (unhitched), and
//              not while it is out on an auto-travel. Selling pays half, as for mowers (upgrades.ts SELL_PRICE_SHARE).
//   SAVED      through A's `SaveStore` under SAVE_KEY, like the fleet: owned, parked spots, hitched, the drive.
// ============================================================================
import type { SaveStore, Wallet } from '../contracts';
import type { TravelSave } from './travel';

export const SAVE_KEY = 'vehicles';

export type VehicleKindId = 'pickup' | 'trailer';

export interface VehicleKind {
  readonly id: VehicleKindId;
  readonly name: string;
  /** Dollars. GUESSES (2026-11-28) for Joshua to change. */
  readonly price: number;
  readonly blurb: string;
  /** Needs this one owned first (the trailer needs the pickup). */
  readonly needs?: VehicleKindId;
}

export const VEHICLE_KINDS: readonly VehicleKind[] = [
  // (a used mid-size pickup, as a young couple starting out would buy: a guess, $8,000)
  { id: 'pickup', name: 'Pickup truck (used)', price: 8000, blurb: 'Drive to jobs across town; tows the trailer.' },
  // (a 6 x 12 landscaper's trailer with a ramp gate: a guess, $1,200)
  { id: 'trailer', name: 'Utility trailer (6 × 12, ramp)', price: 1200, blurb: 'Roll a mower up the ramp and take it to the job.', needs: 'pickup' },
];
export const VEHICLE_BY_ID: Readonly<Record<string, VehicleKind>> = Object.fromEntries(VEHICLE_KINDS.map((k) => [k.id, k]));

/** Where something was left (world metres, its yaw). */
export interface Parked { x: number; z: number; yaw: number }

interface GarageSave {
  v: 1;
  owned: VehicleKindId[];
  parked: Partial<Record<VehicleKindId, Parked>>;
  hitched: boolean;
  travel: TravelSave | null;
}

export type GarageOutcome = { ok: true; text: string } | { ok: false; text: string };

export class Garage {
  private ownedIds = new Set<VehicleKindId>();
  private parkedAt: Partial<Record<VehicleKindId, Parked>> = {};
  /** The trailer is on the pickup's hitch. */
  hitched = false;
  /** A drive under way (auto-travel), kept for the saved game; the integrator restores it with C's route. */
  travel: TravelSave | null = null;
  private readonly listeners: Array<() => void> = [];

  constructor(private readonly wallet: Wallet, private readonly save: SaveStore) {
    save.register<GarageSave>(SAVE_KEY, () => ({
      v: 1, owned: [...this.ownedIds], parked: { ...this.parkedAt }, hitched: this.hitched, travel: this.travel,
    }), (data) => this.read(data));
  }

  onChange(listener: () => void): void { this.listeners.push(listener); }
  has(id: VehicleKindId): boolean { return this.ownedIds.has(id); }
  owned(): readonly VehicleKindId[] { return [...this.ownedIds]; }

  /** Where it was left (null: never moved: the integrator parks it at home). */
  parked(id: VehicleKindId): Parked | null { return this.parkedAt[id] ?? null; }
  /** Say where it is now (on getting out, at the end of a drive, now and then while it moves): saved soon. */
  park(id: VehicleKindId, p: Parked): void {
    this.parkedAt[id] = { x: p.x, z: p.z, yaw: p.yaw };
    this.save.dirty();
  }
  setHitched(on: boolean): void { if (this.hitched !== on) { this.hitched = on; this.changed(); } }
  setTravel(t: TravelSave | null): void { this.travel = t; this.save.dirty(); }

  buy(id: VehicleKindId): GarageOutcome {
    const k = VEHICLE_BY_ID[id];
    if (!k) return { ok: false, text: 'No such vehicle.' };
    if (this.has(id)) return { ok: false, text: `You already have the ${k.name.toLowerCase()}.` };
    if (k.needs && !this.has(k.needs)) return { ok: false, text: `The ${k.name.toLowerCase()} needs the ${VEHICLE_BY_ID[k.needs].name.toLowerCase()} to tow it first.` };
    if (!this.wallet.spend(k.price, k.name)) return { ok: false, text: `${k.name} costs $${k.price.toLocaleString()}: not enough money yet.` };
    this.ownedIds.add(id);
    this.changed();
    return { ok: true, text: `🛻 Bought the ${k.name.toLowerCase()}! It's parked at home.` };
  }

  /** Sell it for half its price (the trailer left hitched comes off first). */
  sell(id: VehicleKindId): GarageOutcome {
    const k = VEHICLE_BY_ID[id];
    if (!k || !this.has(id)) return { ok: false, text: 'No such vehicle.' };
    if (this.travel && id === 'pickup') return { ok: false, text: 'It is out on a drive: recall it first.' };
    const pay = Math.round(k.price * 0.5);
    this.ownedIds.delete(id);
    delete this.parkedAt[id];
    if (id === 'trailer' || id === 'pickup') this.hitched = false;
    this.wallet.earn(pay, `Sold the ${k.name.toLowerCase()}`);
    this.changed();
    return { ok: true, text: `💵 Sold the ${k.name.toLowerCase()} for $${pay.toLocaleString()}.` };
  }

  /** What selling it would pay. */
  sellValue(id: VehicleKindId): number { return Math.round((VEHICLE_BY_ID[id]?.price ?? 0) * 0.5); }

  private changed(): void {
    this.save.dirty();
    for (const l of this.listeners) l();
  }

  /** A saved game: only known kinds, numbers that are numbers. */
  private read(data: GarageSave | undefined): void {
    if (!data || data.v !== 1 || !Array.isArray(data.owned)) return;
    this.ownedIds = new Set(data.owned.filter((id): id is VehicleKindId => !!VEHICLE_BY_ID[id]));
    this.parkedAt = {};
    for (const id of this.ownedIds) {
      const p = data.parked?.[id];
      if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) this.parkedAt[id] = { x: p.x, z: p.z, yaw: Number(p.yaw) || 0 };
    }
    this.hitched = !!data.hitched && this.has('pickup') && this.has('trailer');
    this.travel = data.travel && this.has('pickup') ? data.travel : null;
    for (const l of this.listeners) l();
  }
}
