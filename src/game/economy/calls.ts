// ============================================================================
// calls.ts: FLYERS AND PHONE CALLS: how new work finds the couple once they have a 📱 business phone (Phase 2).
//
// GAME_DESIGN.md 5: "customers come from door-knocking and flyers early, then the 📱 business phone app (job board,
// accept/decline, map)". Knocking is jobs.ts. This file is everything that ends in the phone ringing:
//
//   FLYERS      Print a stack on the phone's Money tab (TUNING.flyers: 50 for $15, a guess for Joshua to tune). Walk up
//               to a neighbour's MAILBOX (D's LotDetail `mailbox`, by the driveway's mouth) and the prompt says FLYER;
//               tap it and one goes in. That neighbour may PHONE with an offer a game day or two later (a 45 % chance
//               with no reputation yet, more with good stars: `flyerChance`). A mailbox with your flyer in it can't
//               take another for 3 game days (TUNING.flyers.againAfter).
//   WORD OF MOUTH   After a paid 4★ or 5★ job, the nearest neighbour who is not a customer yet may phone: "the Akanas
//               told us about you" (TUNING.calls.wordChance).
//   REGULARS    After a 5★ job, the customer may phone to book NEXT week's mow there and then (`Jobs.bookAhead`): it
//               then never comes as an offer. The "repeat bookings" of GAME_DESIGN.md 5.
//
// A CALL: it rings in the daytime only (8 am to 7 pm: one due at night rings next morning), shows in the phone's Calls
// tab with ACCEPT / DECLINE, and waits 36 game hours (a voicemail) before it is missed. Accepting a neighbour's call
// makes them a customer with their first mow booked (`Jobs.winByCall`, as a yes at the door does). Declining or
// missing one costs nothing but that job (Joshua, 2026-11-28: jobs are offers; no penalty), and their mailbox can take
// a flyer again.
//
// TIME AWAY: calls planned for while the game was closed ring when it opens (timers keep running while away, then wait
// for the player: GAME_DESIGN.md 6), and a call already ringing does not tick toward "missed" while away (`away`).
//
// Saved under 'calls' (new in Phase 2: a Phase 1 save simply has none, and starts with no flyers and no calls).
// Pure numbers and the interfaces in contracts.ts: no page, no 3D (node tries it: economy.selftest.ts).
// ============================================================================

import type { Clock, Lot, SaveStore, Wallet } from '../contracts';
import type { EconomyPrompt, JobResult, Jobs } from './jobs';
import { possessive } from './jobs';
import { starText } from './quality';
import { TUNING } from './tuning';

const F = TUNING.flyers;
const C = TUNING.calls;

/** A lot as the calls need it: the contract's Lot, and D's mailbox if it has one (LotDetail has; mocks too). */
export type MailboxLot = Lot & { readonly mailbox?: { readonly x: number; readonly z: number } | null };

/** Why they are calling. */
export type CallSource = 'flyer' | 'word' | 'regular';
/** ringing: waiting for an answer · the rest: answered or missed (kept a while in the list). */
export type CallState = 'ringing' | 'accepted' | 'declined' | 'missed';

/** One call, as the phone shows it. */
export interface PhoneCall {
  readonly id: number;
  readonly lotId: string;
  readonly owner: string;
  readonly source: CallSource;
  /** For word of mouth: who told them about you. */
  readonly via: string | null;
  /** What the job pays (the lawn's price). */
  readonly price: number;
  /** Game hours when it rang. */
  rangAt: number;
  state: CallState;
  /** Game hours when it was answered or missed. */
  endedAt: number | null;
}

/** A call that will come (not shown yet). */
interface Planned { lotId: string; source: CallSource; via: string | null; at: number }

interface CallsSave {
  flyers: number;
  /** When each mailbox last had a flyer (game hours). */
  flyered: Record<string, number>;
  planned: Planned[];
  calls: PhoneCall[];
  nextId: number;
}

export type FlyerResult = 'dropped' | 'noFlyers' | 'already' | 'notProspect' | 'notYet';

export interface CallsOptions {
  readonly save: SaveStore;
  readonly clock: Clock;
  readonly wallet: Wallet;
  readonly jobs: Jobs;
  readonly lots: readonly MailboxLot[];
  readonly notice: (text: string) => void;
  /** 0..1 at random (tests hand in their own). */
  readonly random?: () => number;
}

/** The chance a flyer brings a call, with this reputation (null: none yet). */
export function flyerChance(rep: number | null): number {
  const c = F.callChance + (rep === null ? 0 : (rep - 3) * F.perStar);
  return Math.min(F.maxChance, Math.max(F.minChance, c));
}

/** The first daytime moment at or after `hours` (a call due at 2 am rings next morning, a little after 8). */
export function daytime(hours: number, random: () => number): number {
  const day = Math.floor(hours / 24), hod = hours - day * 24;
  if (hod >= C.dayFrom && hod < C.dayTo) return hours;
  const nextDay = hod < C.dayFrom ? day : day + 1;
  return nextDay * 24 + C.dayFrom + random() * 2; // (not all on the stroke of eight)
}

export class Calls {
  private stock = 0;
  private flyered: Record<string, number> = {};
  private planned: Planned[] = [];
  private calls: PhoneCall[] = [];
  private nextId = 1;
  private readonly listeners: (() => void)[] = [];
  private readonly random: () => number;
  private readonly byId = new Map<string, MailboxLot>();

  constructor(private readonly o: CallsOptions) {
    this.random = o.random ?? Math.random;
    for (const l of o.lots) this.byId.set(l.id, l);
    o.save.register<CallsSave>('calls', () => ({
      flyers: this.stock, flyered: this.flyered, planned: this.planned, calls: this.calls, nextId: this.nextId,
    }), (d) => {
      this.stock = Math.max(0, Math.floor(Number(d?.flyers) || 0));
      this.flyered = d && typeof d.flyered === 'object' && d.flyered ? { ...d.flyered } : {};
      this.planned = Array.isArray(d?.planned) ? d.planned.filter((p) => p && typeof p.lotId === 'string' && Number.isFinite(p.at)) : [];
      this.calls = Array.isArray(d?.calls) ? d.calls.filter((c) => c && typeof c.lotId === 'string' && Number.isFinite(c.rangAt)) : [];
      this.nextId = Math.max(1, Math.floor(Number(d?.nextId) || 1), ...this.calls.map((c) => c.id + 1));
    });
    // (a finished job may lead to word of mouth, or a regular's call)
    o.jobs.onFinished((r) => this.afterJob(r));
  }

  // ---------------------------------------------------------------------------------------------- reading it

  /** Flyers in hand. */
  get flyers(): number { return this.stock; }
  /** Every call, ringing ones first, then the newest. */
  list(): readonly PhoneCall[] {
    return [...this.calls].sort((a, b) => (a.state === 'ringing' ? 0 : 1) - (b.state === 'ringing' ? 0 : 1) || b.rangAt - a.rangAt);
  }
  /** Calls waiting for an answer (the 📱 button's dot). */
  get ringing(): number { return this.calls.filter((c) => c.state === 'ringing').length; }
  /** A flyer is in this mailbox now (it can't take another yet): the map shows it. */
  hasFlyer(lotId: string): boolean {
    const at = this.flyered[lotId];
    return at !== undefined && this.o.clock.hours - at < F.againAfter;
  }
  /** Told when anything here changes (flyers, a call ringing, answered, missed). */
  onChange(fn: () => void): void { this.listeners.push(fn); }

  // ---------------------------------------------------------------------------------------------- flyers

  /** Print a stack of flyers (TUNING.flyers: 50 for $15). False: not enough money. */
  buyFlyers(): boolean {
    if (!this.o.wallet.spend(F.packPrice, `Flyers printed (${F.packSize})`)) {
      this.o.notice(`💵 Not enough for flyers ($${F.packPrice})`);
      return false;
    }
    this.stock += F.packSize;
    this.o.notice(`🖨️ ${F.packSize} flyers printed: put them in the neighbours' mailboxes (FLYER)`);
    this.o.save.dirty();
    this.changed();
    return true;
  }

  /**
   * The FLYER prompt at this spot: at the mailbox of a neighbour who is not a customer, once the couple's own lawn is
   * done (as for knocking: "mow your own first"), and not if their mailbox already has a flyer or they are about to
   * call. Shown even with no flyers in hand: tapping it then says where to get some (so the idea is found).
   */
  promptAt(x: number, z: number): EconomyPrompt | null {
    if (!this.o.jobs.tutorial.done) return null;
    let best: MailboxLot | null = null, bestD: number = F.reach;
    for (const l of this.o.lots) {
      const m = l.mailbox;
      if (!m) continue; // (no mailbox, e.g. the church: knock instead)
      const d = Math.hypot(m.x - x, m.z - z);
      if (d > bestD || !this.o.jobs.isProspect(l.id) || this.hasFlyer(l.id) || this.waiting(l.id)) continue;
      best = l; bestD = d;
    }
    return best ? { kind: 'flyer', lotId: best.id, label: 'FLYER', metres: bestD } : null;
  }

  /** A flyer in their mailbox (see the top). */
  drop(lotId: string): FlyerResult {
    const lot = this.byId.get(lotId);
    if (!lot || !this.o.jobs.isProspect(lotId)) return 'notProspect';
    if (!this.o.jobs.tutorial.done) { this.o.notice('🏡 Mow your own lawn first: then the neighbours will know you can do it'); return 'notYet'; }
    if (this.hasFlyer(lotId) || this.waiting(lotId)) { this.o.notice(`📬 ${possessive(lot.owner)} mailbox has your flyer already`); return 'already'; }
    if (this.stock <= 0) { this.o.notice('📬 No flyers left: print a stack on the 📱 phone (Money)'); return 'noFlyers'; }
    const now = this.o.clock.hours;
    this.stock--;
    this.flyered[lotId] = now;
    // (decided now, so taking the flyer out and putting it back changes nothing: it is saved as planned)
    if (this.random() < flyerChance(this.o.jobs.reputation)) {
      const [a, b] = F.callAfter;
      this.plan({ lotId, source: 'flyer', via: null, at: daytime(now + a + this.random() * (b - a), this.random) });
    }
    this.o.notice(`📬 Flyer in ${possessive(lot.owner)} mailbox (${this.stock} left). They may call in a day or two.`);
    this.o.save.dirty();
    this.changed();
    return 'dropped';
  }

  // ---------------------------------------------------------------------------------------------- calls

  /** ACCEPT a ringing call: a new customer booked (flyer, word of mouth), or next week booked (a regular). */
  accept(id: number): boolean {
    const c = this.calls.find((k) => k.id === id);
    if (!c || c.state !== 'ringing') return false;
    const ok = c.source === 'regular' ? this.o.jobs.bookAhead(c.lotId) : this.o.jobs.winByCall(c.lotId);
    // (if it can't be done any more, e.g. they were won at the door meanwhile, the call is simply over)
    this.end(c, ok ? 'accepted' : 'missed');
    return ok;
  }

  /** DECLINE a ringing call: no job; nothing else lost (their mailbox can take a flyer again). */
  decline(id: number): boolean {
    const c = this.calls.find((k) => k.id === id);
    if (!c || c.state !== 'ringing') return false;
    this.end(c, 'declined');
    delete this.flyered[c.lotId];
    this.o.notice(`👋 You let ${c.owner} know you can't take it on`);
    return true;
  }

  /** The game was away for `gameHours`: a ringing call does not count that time toward "missed" (see the top). */
  away(gameHours: number): void {
    if (!(gameHours > 0)) return;
    for (const c of this.calls) if (c.state === 'ringing') c.rangAt += gameHours;
  }

  /** Each frame (cheap: a few numbers compared). Calls ring when their time comes; old ones are missed. */
  update(): void {
    const now = this.o.clock.hours;
    let changed = false;
    const rang: PhoneCall[] = [];
    // planned calls whose time has come ring (if they still make sense)
    if (this.planned.some((p) => p.at <= now)) {
      const due = this.planned.filter((p) => p.at <= now);
      this.planned = this.planned.filter((p) => p.at > now);
      for (const p of due) {
        if (!this.stillWanted(p.source, p.lotId)) continue;
        const lot = this.byId.get(p.lotId);
        if (!lot) continue;
        const call: PhoneCall = {
          id: this.nextId++, lotId: p.lotId, owner: lot.owner, source: p.source, via: p.via,
          price: this.o.jobs.priceOf(p.lotId), rangAt: now, state: 'ringing', endedAt: null,
        };
        this.calls.push(call);
        rang.push(call);
      }
      changed = true;
    }
    for (const c of this.calls) {
      if (c.state !== 'ringing') continue;
      // a call that no longer makes sense (won at the door meanwhile; a regular whose lawn is due already) just ends
      if (!this.stillWanted(c.source, c.lotId)) { this.end(c, 'missed', true); changed = true; continue; }
      if (now - c.rangAt >= C.waitHours) { this.end(c, 'missed', true); delete this.flyered[c.lotId]; changed = true; }
    }
    if (rang.length === 1) this.o.notice(`📞 ${callLine(rang[0])}: answer on the 📱 phone`);
    else if (rang.length > 1) this.o.notice(`📞 ${rang.length} calls: answer them on the 📱 phone`);
    if (changed) { this.trim(); this.o.save.dirty(); this.changed(); }
  }

  // ---------------------------------------------------------------------------------------------- inside

  /** After a finished job: word of mouth (4★ and 5★ paid jobs), and a regular's call (5★). */
  private afterJob(r: JobResult): void {
    if (r.isHome || r.dropped) return;
    const now = this.o.clock.hours;
    const word = C.wordChance[r.grade.stars] ?? 0;
    if (word > 0 && this.random() < word) {
      const who = this.nearestProspect(r.lotId);
      if (who) {
        const [a, b] = C.wordAfter;
        this.plan({ lotId: who.id, source: 'word', via: r.owner, at: daytime(now + a + this.random() * (b - a), this.random) });
      }
    }
    if (r.grade.stars >= 5 && this.random() < C.regularChance) {
      const [a, b] = C.regularAfter;
      this.plan({ lotId: r.lotId, source: 'regular', via: null, at: daytime(now + a + this.random() * (b - a), this.random) });
    }
    this.o.save.dirty();
  }

  /** The nearest lot to `lotId` that is not a customer and not already going to call (within TUNING.calls.wordReach). */
  private nearestProspect(lotId: string): MailboxLot | null {
    const from = this.byId.get(lotId);
    if (!from) return null;
    let best: MailboxLot | null = null, bestD: number = C.wordReach;
    for (const l of this.o.lots) {
      if (l.id === lotId || !this.o.jobs.isProspect(l.id) || this.waiting(l.id)) continue;
      const d = Math.hypot(l.center.x - from.center.x, l.center.z - from.center.z);
      if (d < bestD) { bestD = d; best = l; }
    }
    return best;
  }

  /** Does a call of this kind still make sense for this lot? */
  private stillWanted(source: CallSource, lotId: string): boolean {
    return source === 'regular' ? this.o.jobs.canBookAhead(lotId) : this.o.jobs.isProspect(lotId);
  }

  /** A call is planned or ringing for this lot already. */
  private waiting(lotId: string): boolean {
    return this.planned.some((p) => p.lotId === lotId) || this.calls.some((c) => c.lotId === lotId && c.state === 'ringing');
  }

  private plan(p: Planned): void {
    if (this.planned.some((q) => q.lotId === p.lotId && q.source === p.source)) return;
    this.planned.push(p);
  }

  private end(c: PhoneCall, state: CallState, quiet = false): void {
    c.state = state;
    c.endedAt = this.o.clock.hours;
    if (!quiet) { this.trim(); this.o.save.dirty(); this.changed(); }
  }

  /** Only the newest TUNING.calls.keep answered or missed calls are kept (ringing ones always). */
  private trim(): void {
    const over = this.calls.filter((c) => c.state !== 'ringing').length - C.keep;
    if (over <= 0) return;
    const old = this.calls.filter((c) => c.state !== 'ringing').sort((a, b) => a.rangAt - b.rangAt).slice(0, over);
    this.calls = this.calls.filter((c) => !old.includes(c));
  }

  private changed(): void { for (const fn of this.listeners) fn(); }
}

/** What a call says, in a line: "The Akanas saw your flyer", "Mrs. Lee heard about you from the Silvas". */
export function callLine(c: PhoneCall): string {
  if (c.source === 'flyer') return `${c.owner} saw your flyer`;
  if (c.source === 'word') return `${c.owner} heard about you${c.via ? ` from ${c.via}` : ''}`;
  return `${c.owner} loved the last mow ${starText(5)} and want${/^the\s/i.test(c.owner) ? '' : 's'} next week booked`;
}
