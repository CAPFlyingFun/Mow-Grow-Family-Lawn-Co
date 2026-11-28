// ============================================================================
// fleet.ts: THE MOWERS THE COUPLE OWN, and buying, selling, trading in and upgrading them.
//
//   OWNED       each mower owned is an `OwnedMower` record (contracts.ts): an id of its own (`uid`), its kind, its
//               upgrade levels, and which fleet it is in: PERSONAL (the couple's own) or BUSINESS (the company's, for
//               staff later: GAME_DESIGN.md 7, "kept apart"). Only the personal fleet is used in Phase 1.
//   OUT         ONE MOWER OUT PER PERSON (Joshua, 2026-11-28: "You can either play him or her so she can do the larger
//               mower and you can play him the smaller mower or the other way around"): Kimberly and Mark can each have a
//               personal mower out of the shed at the same time (never the same one); the rest wait in the shed. A new
//               game starts with the old reel mower out for Kimberly, and Mark with none (he takes one at the shed).
//   SAVE v2     `out` is now one uid per person. A v1 save (Phase 1: a single `out`) is read as that mower out for
//               Kimberly (the one played when a game starts) and none for Mark, so old games carry on as they were.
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

/** The two of them (player.ts `Who`; kept here as its own type so the fleet needs nothing of the player's). */
export type Person = 'kimberly' | 'mark';
export const PEOPLE: readonly Person[] = ['kimberly', 'mark'];
/** Their names, for the shop's tags and the notices. */
export const PERSON_NAME: Readonly<Record<Person, string>> = { kimberly: 'Kimberly', mark: 'Mark' };

/** What is saved (plain JSON). `v` lets a later version read an older save: v1 had one `out` uid (Phase 1). */
interface FleetSaveV1 { v: 1; owned: OwnedMower[]; out: string; next: number }
interface FleetSaveV2 { v: 2; owned: OwnedMower[]; out: Record<Person, string>; next: number }
export type FleetSave = FleetSaveV1 | FleetSaveV2;

/** What an action did: done, or not and why (to show the player). */
export type Outcome = { ok: true; text: string } | { ok: false; text: string };

export class Fleet {
  private owned: OwnedMower[] = [];
  /** The uid each of them has out ('' none). Never the same mower for both. */
  private outUids: Record<Person, string> = { kimberly: '', mark: '' };
  private next = 1;
  private readonly listeners: Array<() => void> = [];

  constructor(private readonly wallet: Wallet, private readonly save: SaveStore) {
    this.startNew();
    save.register<FleetSave>(SAVE_KEY, () => ({ v: 2, owned: this.owned.map(copy), out: { ...this.outUids }, next: this.next }), (data) => this.read(data));
  }

  /** Told after every change (bought, sold, upgraded, taken out). */
  onChange(listener: () => void): void { this.listeners.push(listener); }

  /** All the mowers owned, personal first. */
  all(): readonly OwnedMower[] { return this.owned; }
  /** One fleet's mowers. */
  fleet(which: OwnedMower['fleet']): readonly OwnedMower[] { return this.owned.filter((m) => m.fleet === which); }
  /** One mower by its uid. */
  get(uid: string): OwnedMower | undefined { return this.owned.find((m) => m.uid === uid); }
  /** The mower this one of them has out of the shed, or null (they have none out). */
  outFor(who: Person): OwnedMower | null { return this.get(this.outUids[who]) ?? null; }
  /** Who has this mower out (null: it is in the shed). */
  whoHas(uid: string): Person | null {
    for (const p of PEOPLE) if (this.outUids[p] === uid) return p;
    return null;
  }
  /**
   * PHASE 1's ONE MOWER OUT (kept so game.ts works unchanged until it is wired for two): Kimberly's, else Mark's, else
   * the first personal mower. New code asks `outFor(who)`.
   */
  out(): OwnedMower { return this.outFor('kimberly') ?? this.outFor('mark') ?? this.fleet('personal')[0] ?? this.owned[0]; }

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
    const had = this.whoHas(uid);
    this.remove(uid);
    const fresh = this.add(kind.id, m.fleet);
    if (had) this.outUids[had] = fresh.uid; // (the new one is out for whoever had the old one out)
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

  /**
   * Take this one out of the shed FOR ONE OF THEM (Kimberly when not said: Phase 1's callers). The one they had out goes
   * back in; if the other one had this mower out, it is handed over (they then have none: one mower, one person).
   */
  takeOut(uid: string, who: Person = 'kimberly'): Outcome {
    const m = this.get(uid);
    if (!m) return { ok: false, text: 'No such mower.' };
    if (m.fleet !== 'personal') return { ok: false, text: 'That one is the business\'s.' };
    if (this.outUids[who] === uid) return { ok: true, text: '' };
    const other = this.whoHas(uid);
    if (other) this.outUids[other] = '';
    this.outUids[who] = uid;
    this.changed();
    const name = mowerKind(m.kind).name;
    return { ok: true, text: other ? `🔁 ${PERSON_NAME[other]} hands the ${name} to ${PERSON_NAME[who]}.` : `🚜 The ${name} is out for ${PERSON_NAME[who]}.` };
  }

  /** Put the mower this one has out back in the shed (they then have none out). */
  putAway(who: Person): Outcome {
    const m = this.outFor(who);
    if (!m) return { ok: true, text: '' };
    this.outUids[who] = '';
    this.changed();
    return { ok: true, text: `🏚 The ${mowerKind(m.kind).name} is back in the shed.` };
  }

  // ---- inside ----

  /** A new game: the shed's old reel mower, out for Kimberly; Mark has none out yet. */
  private startNew(): void {
    this.owned = [];
    this.next = 1;
    this.outUids = { kimberly: this.add('reel').uid, mark: '' };
  }

  private add(kind: string, fleet: OwnedMower['fleet'] = 'personal'): OwnedMower {
    const m: OwnedMower = { uid: `m${this.next++}`, kind, levels: noLevels(), fleet };
    this.owned.push(m);
    return m;
  }

  private remove(uid: string): void {
    this.owned = this.owned.filter((m) => m.uid !== uid);
    // (whoever had it out has none now: they take another at the shed. Phase 1 put the first one out at once; with two
    //  people a mower appearing in someone's hands by itself would be odd)
    for (const p of PEOPLE) if (this.outUids[p] === uid) this.outUids[p] = '';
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

  /**
   * A saved game: kept only if it makes sense (unknown kinds dropped, levels clamped, always one personal mower). A v1
   * save's one `out` becomes Kimberly's (the MIGRATION: Phase 1's games carry on with the same mower in her hands).
   */
  private read(data: FleetSave | undefined): void {
    if (!data || (data.v !== 1 && data.v !== 2) || !Array.isArray(data.owned)) return;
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
    const wanted: Record<Person, string> = data.v === 1
      ? { kimberly: String(data.out ?? ''), mark: '' }
      : { kimberly: String(data.out?.kimberly ?? ''), mark: String(data.out?.mark ?? '') };
    // (only personal mowers that exist, never the same one twice; Kimberly keeps hers if both claim one)
    const ok = (uid: string) => this.get(uid)?.fleet === 'personal';
    this.outUids = { kimberly: ok(wanted.kimberly) ? wanted.kimberly : '', mark: '' };
    if (ok(wanted.mark) && wanted.mark !== this.outUids.kimberly) this.outUids.mark = wanted.mark;
    // (a v1 save always had one out: if it pointed nowhere, Kimberly gets the first, as Phase 1 did)
    if (data.v === 1 && !this.outUids.kimberly) this.outUids.kimberly = this.fleet('personal')[0].uid;
    for (const l of this.listeners) l();
  }
}

function copy(m: OwnedMower): OwnedMower { return { ...m, levels: { ...m.levels } }; }
