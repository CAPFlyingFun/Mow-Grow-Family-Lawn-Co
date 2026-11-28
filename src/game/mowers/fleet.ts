// ============================================================================
// fleet.ts: THE MOWERS THE COUPLE OWN, and buying, selling, trading in and upgrading them.
//
//   OWNED       each mower owned is an `OwnedMower` record (contracts.ts): an id of its own (`uid`), its kind, its
//               upgrade levels, and which fleet it is in: PERSONAL (the couple's own) or BUSINESS (the company's, for
//               staff later: GAME_DESIGN.md 7, "kept apart"). Only the personal fleet is used in Phase 1.
//   IN THE SHED one personal mower is OUT (the one in the world, that they push); the rest wait in the shed. A new game
//               starts with the old reel mower, out.
//   MONEY       through A's `Wallet` (contracts.ts): buying spends, selling earns, trading in does both at once (the
//               old one's trade-in value comes off the new one's price, and only the difference is spent).
//   SAVED       through A's `SaveStore`, under the key SAVE_KEY: the records, and which one is out. Each change says
//               `dirty()` so the store saves soon.
//
// Like upgrades.ts this has no screen and no 3D in it (the shop and the models use it), so selftest.ts can run it alone.
// Every action answers with a short message saying why not when it can't be done (the shop shows it as a notice).
// ============================================================================
import type { OwnedMower, SaveStore, UpgradeTrack, Wallet } from '../contracts';
import { MOWER_BY_ID, mowerKind } from './specs';
import { TRACKS, UPGRADE_LEVELS, noLevels, sellValue, tradeInValue, upgradeCost } from './upgrades';

/** The fleet's piece of the save. */
export const SAVE_KEY = 'mowers';

/** What is saved (plain JSON). `v` lets a later version read an older save. */
interface FleetSave {
  v: 1;
  owned: OwnedMower[];
  out: string;
  next: number;
}

/** What an action did: done, or not and why (to show the player). */
export type Outcome = { ok: true; text: string } | { ok: false; text: string };

export class Fleet {
  private owned: OwnedMower[] = [];
  private outUid = '';
  private next = 1;
  private readonly listeners: Array<() => void> = [];

  constructor(private readonly wallet: Wallet, private readonly save: SaveStore) {
    this.startNew();
    save.register<FleetSave>(SAVE_KEY, () => ({ v: 1, owned: this.owned.map(copy), out: this.outUid, next: this.next }), (data) => this.read(data));
  }

  /** Told after every change (bought, sold, upgraded, taken out). */
  onChange(listener: () => void): void { this.listeners.push(listener); }

  /** All the mowers owned, personal first. */
  all(): readonly OwnedMower[] { return this.owned; }
  /** One fleet's mowers. */
  fleet(which: OwnedMower['fleet']): readonly OwnedMower[] { return this.owned.filter((m) => m.fleet === which); }
  /** One mower by its uid. */
  get(uid: string): OwnedMower | undefined { return this.owned.find((m) => m.uid === uid); }
  /** The personal mower that is out (in the world); there always is one. */
  out(): OwnedMower { return this.get(this.outUid) ?? this.owned[0]; }

  /** Buy a new one of this kind (into the personal fleet, in the shed). */
  buy(kindId: string): Outcome {
    const kind = MOWER_BY_ID[kindId];
    if (!kind) return { ok: false, text: 'No such mower.' };
    if (!kind.hasModel) return { ok: false, text: `${kind.name}: coming soon.` };
    if (!this.wallet.spend(kind.price, kind.name)) return { ok: false, text: `${kind.name} costs $${kind.price.toLocaleString()}: not enough money yet.` };
    this.add(kind.id);
    this.changed();
    return { ok: true, text: `🛒 Bought the ${kind.name}! It's in the shed.` };
  }

  /** Sell one (not the only personal mower: they need something to mow with). */
  sell(uid: string): Outcome {
    const m = this.get(uid);
    if (!m) return { ok: false, text: 'No such mower.' };
    if (m.fleet === 'personal' && this.fleet('personal').length <= 1) return { ok: false, text: 'You can\'t sell your only mower.' };
    const kind = mowerKind(m.kind);
    const pay = sellValue(kind, m.levels);
    this.remove(uid);
    if (pay > 0) this.wallet.earn(pay, `Sold ${kind.name}`);
    this.changed();
    return { ok: true, text: `💵 Sold the ${kind.name} for $${pay.toLocaleString()}.` };
  }

  /**
   * Trade one in for a new kind: its trade-in value comes off the new one's price (any left over is paid back), and the
   * new one takes its place (out, if the old one was out).
   */
  tradeIn(uid: string, kindId: string): Outcome {
    const m = this.get(uid);
    const kind = MOWER_BY_ID[kindId];
    if (!m || !kind) return { ok: false, text: 'No such mower.' };
    if (!kind.hasModel) return { ok: false, text: `${kind.name}: coming soon.` };
    const oldKind = mowerKind(m.kind);
    const off = tradeInValue(oldKind, m.levels);
    const owe = kind.price - off;
    if (owe > 0 && !this.wallet.spend(owe, `${kind.name} (trading in the ${oldKind.name})`)) {
      return { ok: false, text: `${kind.name}: $${owe.toLocaleString()} after the trade-in: not enough money yet.` };
    }
    if (owe < 0) this.wallet.earn(-owe, `Traded in the ${oldKind.name}`);
    const wasOut = this.outUid === uid;
    this.remove(uid);
    const fresh = this.add(kind.id, m.fleet);
    if (wasOut) this.outUid = fresh.uid;
    this.changed();
    return { ok: true, text: `🔁 Traded the ${oldKind.name} ($${off.toLocaleString()} off) for the ${kind.name}!` };
  }

  /** What the next level of a track costs on this mower (null: already at the top). */
  nextCost(uid: string, track: UpgradeTrack): number | null {
    const m = this.get(uid);
    if (!m) return null;
    const level = m.levels[track] ?? 0;
    return level >= UPGRADE_LEVELS ? null : upgradeCost(mowerKind(m.kind), level + 1);
  }

  /** Buy the next level of a track. */
  upgrade(uid: string, track: UpgradeTrack): Outcome {
    const m = this.get(uid);
    if (!m) return { ok: false, text: 'No such mower.' };
    const cost = this.nextCost(uid, track);
    if (cost === null) return { ok: false, text: 'Already at the top level.' };
    const kind = mowerKind(m.kind);
    if (!this.wallet.spend(cost, `${kind.name}: ${track} upgrade`)) return { ok: false, text: `That upgrade costs $${cost.toLocaleString()}: not enough money yet.` };
    const levels = { ...m.levels, [track]: (m.levels[track] ?? 0) + 1 };
    this.replace({ ...m, levels });
    this.changed();
    return { ok: true, text: `⬆️ ${kind.name}: ${track} level ${levels[track]}!` };
  }

  /** Take this one out of the shed (the one out goes back in). */
  takeOut(uid: string): Outcome {
    const m = this.get(uid);
    if (!m) return { ok: false, text: 'No such mower.' };
    if (m.fleet !== 'personal') return { ok: false, text: 'That one is the business\'s.' };
    if (this.outUid === uid) return { ok: true, text: '' };
    this.outUid = uid;
    this.changed();
    return { ok: true, text: `🚜 The ${mowerKind(m.kind).name} is out.` };
  }

  // ---- inside ----

  /** A new game: the shed's old reel mower, out. */
  private startNew(): void {
    this.owned = [];
    this.next = 1;
    this.outUid = this.add('reel').uid;
  }

  private add(kind: string, fleet: OwnedMower['fleet'] = 'personal'): OwnedMower {
    const m: OwnedMower = { uid: `m${this.next++}`, kind, levels: noLevels(), fleet };
    this.owned.push(m);
    return m;
  }

  private remove(uid: string): void {
    this.owned = this.owned.filter((m) => m.uid !== uid);
    if (this.outUid === uid) this.outUid = this.fleet('personal')[0]?.uid ?? '';
  }

  /** (records are read-only, as the contract says: a change is a new record in the old one's place) */
  private replace(m: OwnedMower): void {
    const i = this.owned.findIndex((o) => o.uid === m.uid);
    if (i >= 0) this.owned[i] = m;
  }

  private changed(): void {
    this.save.dirty();
    for (const l of this.listeners) l();
  }

  /** A saved game: kept only if it makes sense (unknown kinds dropped, levels clamped, always one personal mower). */
  private read(data: FleetSave | undefined): void {
    if (!data || data.v !== 1 || !Array.isArray(data.owned)) return;
    const owned: OwnedMower[] = [];
    for (const o of data.owned) {
      if (!o || typeof o.uid !== 'string' || !MOWER_BY_ID[o.kind]) continue;
      const levels = noLevels();
      for (const t of TRACKS) levels[t] = Math.max(0, Math.min(UPGRADE_LEVELS, Math.floor(Number(o.levels?.[t]) || 0)));
      owned.push({ uid: o.uid, kind: o.kind, levels, fleet: o.fleet === 'business' ? 'business' : 'personal' });
    }
    if (!owned.some((m) => m.fleet === 'personal')) return; // (nothing usable: keep the new game's reel mower)
    this.owned = owned;
    this.next = Math.max(Number(data.next) || 1, ...owned.map((m) => Number(m.uid.slice(1)) + 1 || 1));
    this.outUid = this.get(data.out)?.fleet === 'personal' ? data.out : this.fleet('personal')[0].uid;
    for (const l of this.listeners) l();
  }
}

function copy(m: OwnedMower): OwnedMower { return { ...m, levels: { ...m.levels } }; }
