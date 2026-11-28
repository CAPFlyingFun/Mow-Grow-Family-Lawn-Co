// ============================================================================
// jobs.ts: CUSTOMERS AND THEIR LAWNS: who you mow for, when each lawn is due, and what happens when it is done.
//
// Every lot on the street (D's `LotProvider`, contracts.ts `Lot`) has one customer record. A record goes:
//
//   prospect ──knock (yes)──▶ due ──first cut──▶ in progress ──95 % mown──▶ done (graded, paid) ──a week──▶ offer
//       ▲   └─knock (no): "try again tomorrow"   ▲                                  │                        │
//       │                                        └──────────── ACCEPT ◀─────────────┼────────────────────────┤
//       │                                                                  DECLINE (or left a week): next week's offer
//       └────────────── a poor job: they may stop booking you (TUNING.dropChance) ◀─┘
//
// JOBS ARE OFFERS (Joshua, 2026-11-28): when a customer's lawn comes due again it is an OFFER in the 📋 list, to ACCEPT
// or DECLINE. Only an accepted job pays: mowing a lawn not booked earns nothing ("not booked"). Declining, or leaving
// an offer a whole week, costs nothing but that week's income: the next offer comes the week after, and the reputation
// is not touched. There is no penalty for a lawn left late once accepted. A neighbour just won at the door has said yes
// already: their first job is booked at once. The couple's own lawn is never an offer (always booked).
//
// THE TUTORIAL (Joshua, 2026-11-28: "the couple's own lawn is the tutorial", unpaid, before the neighbours): the lot of
// kind 'home' is a customer from the start and due at once. Until it has been mown once, no neighbour can be knocked.
// After that it is still due weekly (their own lawn), graded, never paid, and left out of their reputation.
//
// DOOR-KNOCKING (GAME_DESIGN.md 5): walk up to a neighbour's `entry` (the end of its driveway) and `promptAt` says
// KNOCK; `act` knocks. They say yes by `knockChance` (60 % to start, better with a good reputation), else "try again
// tomorrow" (one knock a game day each).
//
// WATCHING THE MOWING: the lawns themselves are E's (`LawnPatch`, one per lawn of a lot: front, back...). Handed in
// with `attachLawns`, they are looked at a few times a second (not every frame: the jobs do not need it), their share
// mown weighed by their areas. A job STARTS the first time a due lawn gets cut, its TIMER runs while the mowing goes on
// (stopping after TUNING.idleGraceSeconds with nothing new cut: a break is not counted against you), and it ENDS once
// it is 95 % mown and the mowing stops for a moment (TUNING.finishGraceSeconds: time to tidy the last bits, which the
// coverage score rewards) or it is all but perfect. Then it is graded (quality.ts) and paid.
//
// LAWNS GROW BY GAME TIME: `update` grows every attached lawn by the game hours that passed (E's `grow`), and a lawn
// mown in an earlier game comes back as grown as it would be (`mownAgo`).
//
// Saved under 'jobs': each customer's record, whether the tutorial is done, the latest stars. A job half done when
// the game closes starts again as due (the grass's own cut state is E's).
//
// PHASE 2 (the 📱 business phone, 2026-11-28): the 📋 list became the phone's Jobs tab, and customers can also be won
// by PHONE (calls.ts: a flyer in their mailbox, or word of mouth after a good job): `winByCall` does what a "yes" at
// the door does. A regular who loved a 5★ job may phone to book next week there and then: `bookAhead` accepts next
// week's job early, so it never comes as an offer. Nothing in the 'jobs' save changed shape for this.
// ============================================================================

import type { Clock, LawnPatch, Lot, SaveStore, Wallet } from '../contracts';
import { TUNING, priceFor } from './tuning';
import { gradeJob, knockChance, payFor, reputation, starText, tipFor, type Grade } from './quality';

/** prospect: not a customer · offer: due, waiting for ACCEPT · due: booked, not started · inProgress · done: until next week. */
export type JobState = 'prospect' | 'offer' | 'due' | 'inProgress' | 'done';

/** What the job list shows of one customer. */
export interface CustomerView {
  readonly lotId: string;
  readonly owner: string;
  readonly isHome: boolean;
  readonly price: number;
  readonly state: JobState;
  /** Game hours when it is (or was) due. */
  readonly dueAt: number;
  /** Stars last time (null: never mown). */
  readonly lastStars: number | null;
  readonly jobs: number;
  /** Share mown now (in progress) or when last looked at. */
  readonly progress: number;
  /** Lawns handed in for it (no lawns: it cannot be mown yet). */
  readonly mowable: boolean;
  /** Lawn area, m² (shown on an offer). */
  readonly area: number;
  /** Mowing it now would be paid for (or is the couple's own): false shows "not booked". */
  readonly booked: boolean;
  /** Next week's mow is booked already (a regular who phoned ahead after a 5★ job: calls.ts). */
  readonly bookedAhead: boolean;
}

/** A finished job (for the job-done card). */
export interface JobResult {
  readonly lotId: string;
  readonly owner: string;
  readonly isHome: boolean;
  readonly grade: Grade;
  /** The full price, and what was paid of it (less for 1★ and 2★: TUNING.payShare). 0 for the couple's own. */
  readonly price: number;
  readonly pay: number;
  readonly tip: number;
  readonly seconds: number;
  readonly damage: number;
  /** They will not book again (a poor job). */
  readonly dropped: boolean;
}

/**
 * A prompt the game can show at a spot (GDM's prompt button): KNOCK at a neighbour's door, or (Phase 2) FLYER at
 * their mailbox (calls.ts). `metres`: how far the spot is, so the nearer of two wins (a mailbox stands ~2 m from the
 * door's spot by the driveway).
 */
export interface EconomyPrompt {
  readonly kind: 'knock' | 'flyer';
  readonly lotId: string;
  readonly label: string;
  readonly metres?: number;
}

export type KnockResult = 'won' | 'refused' | 'tomorrow' | 'notYet' | 'already';

interface CustomerSave {
  won: boolean;
  /** This due date's job was accepted (the couple's own always is). */
  accepted: boolean;
  dueAt: number;
  lastDoneAt: number | null;
  lastStars: number | null;
  jobs: number;
  /** The game day of the last "no" (null: none). */
  knockFailDay: number | null;
}
/** One finished job, kept for the phone's Jobs tab ("done: ⭐⭐⭐⭐, paid $27 + $4"). New in Phase 2. */
export interface JobRecord { readonly lotId: string; readonly owner: string; readonly stars: number; readonly pay: number; readonly tip: number; readonly at: number }
/** `history` is new in Phase 2: a Phase 1 save has none (the list starts from the next job). */
interface JobsSave { customers: Record<string, CustomerSave>; tutorialDone: boolean; recent: number[]; history?: JobRecord[] }

/** While a job is being done (not saved). */
interface Run { seconds: number; idle: number; lastCov: number; damage: number }

interface Customer {
  readonly lot: Lot;
  readonly price: number;
  rec: CustomerSave;
  patches: LawnPatch[];
  areas: number;
  run: Run | null;
  /** Coverage when it was last looked at, and when it fell due (a start needs more cut than that). */
  cov: number;
  baseline: number | null;
  /** Damage before the job's first cut (it still counts). */
  pendingDamage: number;
  /** Its state when last looked at (to tell when it changes: "due again"). */
  last: JobState | null;
}

export interface JobsOptions {
  readonly save: SaveStore;
  readonly lots: readonly Lot[];
  readonly clock: Clock;
  readonly wallet: Wallet;
  readonly notice: (text: string) => void;
  /** The cut width of the mower being used now (metres): for the expected time. Default: the reel mower's 0.45. */
  readonly cutWidth?: () => number;
  /** 0..1 at random (a test hands in its own). */
  readonly random?: () => number;
  /** Grow the attached lawns by game time (default true; false if something else grows them). */
  readonly growLawns?: boolean;
}

/** How often (real seconds) the lawns are looked at. */
const POLL_SECONDS = 0.2;
/** The same damage on the same lot within this many real seconds is one event (a mower sitting on a bed). */
const DAMAGE_SECONDS = 3;
const RECENT_KEPT = 20;

export class Jobs {
  private readonly customers = new Map<string, Customer>();
  private tutorialDone = false;
  private recent: number[] = [];
  private history: JobRecord[] = [];
  private readonly listeners: (() => void)[] = [];
  private readonly finishedListeners: ((r: JobResult) => void)[] = [];
  private pollIn = 0;
  private realTime = 0;
  private readonly damageAt = new Map<string, number>();
  private readonly random: () => number;
  private readonly cutWidth: () => number;
  private readonly home: Customer | null;

  constructor(private readonly o: JobsOptions) {
    this.random = o.random ?? Math.random;
    this.cutWidth = o.cutWidth ?? (() => 0.45);
    for (const lot of o.lots) {
      this.customers.set(lot.id, {
        lot, price: priceFor(lot.lawnArea), rec: fresh(lot, o.clock.hours), patches: [], areas: 0,
        run: null, cov: 0, baseline: null, pendingDamage: 0, last: null,
      });
    }
    this.home = [...this.customers.values()].find((c) => c.lot.kind === 'home') ?? null;
    // (records of lots not on the street this time are kept in the save untouched)
    let kept: Record<string, CustomerSave> = {};
    o.save.register<JobsSave>('jobs', () => {
      const customers: Record<string, CustomerSave> = { ...kept };
      for (const [id, c] of this.customers) customers[id] = c.rec;
      return { customers, tutorialDone: this.tutorialDone, recent: this.recent, history: this.history };
    }, (d) => {
      kept = d && typeof d.customers === 'object' && d.customers ? { ...d.customers } : {};
      this.tutorialDone = !!d?.tutorialDone || !this.home; // (no home lot: no tutorial to do)
      this.recent = Array.isArray(d?.recent) ? d.recent.filter((s) => Number.isFinite(s)).slice(-RECENT_KEPT) : [];
      this.history = Array.isArray(d?.history) ? d.history.filter((h) => h && typeof h.lotId === 'string' && Number.isFinite(h.at)).slice(-RECENT_KEPT) : [];
      for (const [id, c] of this.customers) {
        const s = kept[id];
        c.rec = s ? { ...fresh(c.lot, o.clock.hours), ...s } : fresh(c.lot, o.clock.hours);
        if (c.lot.kind === 'home') { c.rec.won = true; c.rec.accepted = true; }
        c.run = null; c.baseline = null; c.last = null;
      }
    });
  }

  // ---------------------------------------------------------------------------------------------- reading it

  /** The couple's own lawn has been mown once: the neighbours can be knocked. */
  get tutorial(): { done: boolean; lotId: string | null } { return { done: this.tutorialDone, lotId: this.home?.lot.id ?? null }; }

  /** Average of the latest stars (null: no paid job yet). */
  get reputation(): number | null { return reputation(this.recent); }

  private stateOf(c: Customer): JobState {
    if (!c.rec.won) return 'prospect';
    if (c.run) return 'inProgress';
    if (this.o.clock.hours < c.rec.dueAt) return 'done';
    return c.rec.accepted ? 'due' : 'offer';
  }

  /** Every lot, customers first (in progress, then due soonest, then done), then the prospects. */
  list(): CustomerView[] {
    const order: Record<JobState, number> = { inProgress: 0, due: 1, offer: 2, done: 3, prospect: 4 };
    return [...this.customers.values()].map((c): CustomerView => ({
      lotId: c.lot.id, owner: c.lot.owner, isHome: c.lot.kind === 'home', price: c.price, state: this.stateOf(c),
      dueAt: c.rec.dueAt, lastStars: c.rec.lastStars, jobs: c.rec.jobs, progress: c.cov, mowable: c.patches.length > 0,
      area: Math.round(c.areas || c.lot.lawnArea), booked: c.rec.won && c.rec.accepted && this.o.clock.hours >= c.rec.dueAt,
      bookedAhead: c.rec.won && c.rec.accepted && c.lot.kind !== 'home' && this.o.clock.hours < c.rec.dueAt && !c.run,
    })).sort((a, b) => order[a.state] - order[b.state] || a.dueAt - b.dueAt || (a.isHome ? -1 : b.isHome ? 1 : 0));
  }

  view(lotId: string): CustomerView | null { return this.list().find((v) => v.lotId === lotId) ?? null; }

  /** The latest finished jobs, oldest first (Phase 2: the phone's Jobs tab). */
  get recentJobs(): readonly JobRecord[] { return this.history; }
  /** A lot's latest finished job, if any is kept. */
  lastJob(lotId: string): JobRecord | null {
    for (let i = this.history.length - 1; i >= 0; i--) if (this.history[i].lotId === lotId) return this.history[i];
    return null;
  }

  /** Told when anything in the list changes (a state, a knock). */
  onChange(fn: () => void): void { this.listeners.push(fn); }
  /** Told when a job is finished (the job-done card). */
  onFinished(fn: (r: JobResult) => void): void { this.finishedListeners.push(fn); }

  // ---------------------------------------------------------------------------------------------- the lawns

  /**
   * Hand in a lot's lawns (E's `Grass.makeLawn`, one per `Lot.lawns` outline). A lot mown in an earlier game has them
   * grown back as far as they would have (`mownAgo`).
   */
  attachLawns(lotId: string, patches: readonly LawnPatch[]): void {
    const c = this.customers.get(lotId);
    if (!c) { console.warn(`[jobs] no lot '${lotId}'`); return; }
    c.patches = [...patches];
    c.areas = patches.reduce((a, p) => a + Math.max(0, p.area), 0);
    if (c.rec.lastDoneAt !== null) for (const p of patches) p.mownAgo(Math.max(0, this.o.clock.hours - c.rec.lastDoneAt));
    c.cov = this.coverage(c);
    c.baseline = null;
    this.changed();
  }

  /** Every attached lawn grows `hours` game hours (also after time away: economy.ts). */
  grow(hours: number): void {
    if (!(hours > 0)) return;
    for (const c of this.customers.values()) for (const p of c.patches) p.grow(hours);
  }

  /** Each frame: `dt` real seconds and the game hours that passed with them. */
  update(dt: number, gameHours: number): void {
    this.realTime += dt;
    if (this.o.growLawns !== false) this.grow(gameHours);
    this.pollIn -= dt;
    if (this.pollIn > 0) return;
    const step = POLL_SECONDS - this.pollIn; // (the time since the last look)
    this.pollIn = POLL_SECONDS;
    let changed = false;
    const nowDue: Customer[] = [];
    for (const c of this.customers.values()) {
      this.expire(c);
      if (c.patches.length) this.watch(c, step);
      const now = this.stateOf(c);
      if (c.last === 'done' && (now === 'due' || now === 'offer')) nowDue.push(c);
      if (c.last !== now) { changed = true; c.last = now; }
    }
    // (Phase 2: the offers live in the 📱 phone's Jobs tab, which took over Phase 1's 📋 list)
    if (nowDue.length === 1) {
      const c = nowDue[0];
      this.o.notice(c.lot.kind === 'home' ? '🌱 Your own lawn is due again'
        : c.rec.accepted ? `✅ ${possessive(c.lot.owner)} lawn is due: booked already, $${c.price}`
          : `📱 ${c.lot.owner} would like their lawn mowed ($${c.price}): accept it on the phone`);
    } else if (nowDue.length > 1) this.o.notice(`📱 ${nowDue.length} lawns are due: see the offers on the phone`);
    if (changed) this.changed();
  }

  /** An offer left a whole week lapses: the next one is the week after (no other cost: Joshua, 2026-11-28). */
  private expire(c: Customer): void {
    if (!c.rec.won || c.rec.accepted || c.run) return;
    const late = this.o.clock.hours - c.rec.dueAt;
    if (late >= TUNING.repeatHours) c.rec.dueAt += Math.floor(late / TUNING.repeatHours) * TUNING.repeatHours;
  }

  // ---------------------------------------------------------------------------------------------- offers

  /** ACCEPT an offer: the job is booked (mowing it now pays). */
  accept(lotId: string): boolean {
    const c = this.customers.get(lotId);
    if (!c || this.stateOf(c) !== 'offer') return false;
    c.rec.accepted = true;
    c.baseline = null; // (the job starts with the next cut from here)
    this.o.notice(`✅ Booked: ${lawnOf(c.lot)}, $${c.price}`);
    this.o.save.dirty();
    this.changed();
    return true;
  }

  /** DECLINE an offer: no job this week; the next offer comes the week after. Nothing else is lost. */
  decline(lotId: string): boolean {
    const c = this.customers.get(lotId);
    if (!c || this.stateOf(c) !== 'offer') return false;
    c.rec.dueAt += TUNING.repeatHours;
    this.o.notice(`👋 Not this week: ${possessive(c.lot.owner)} next offer comes in a week`);
    this.o.save.dirty();
    this.changed();
    return true;
  }

  private coverage(c: Customer): number {
    if (!c.patches.length || c.areas <= 0) return 0;
    let cut = 0;
    for (const p of c.patches) cut += p.cutShare * Math.max(0, p.area);
    return cut / c.areas;
  }

  /** One look at a customer's lawns (see the top: start, timer, end). */
  private watch(c: Customer, step: number): void {
    const cov = this.coverage(c);
    c.cov = cov;
    const state = this.stateOf(c);
    if (state === 'due') {
      if (c.baseline === null) c.baseline = cov;
      if (cov > c.baseline + 0.002) {
        c.run = { seconds: step, idle: 0, lastCov: cov, damage: c.pendingDamage };
        c.pendingDamage = 0;
      }
      return;
    }
    if (state !== 'inProgress' || !c.run) return;
    const r = c.run;
    if (cov > r.lastCov + 1e-4) { r.idle = 0; r.lastCov = cov; } else r.idle += step;
    if (r.idle < TUNING.idleGraceSeconds) r.seconds += step;
    if (cov >= TUNING.doneAt && (cov >= TUNING.perfectAt || r.idle >= TUNING.finishGraceSeconds)) this.finish(c, cov);
  }

  /** THE JOB IS DONE: graded, paid (not the couple's own), due again in a week. */
  private finish(c: Customer, cov: number): void {
    const r = c.run!;
    const stripes = c.areas > 0 ? c.patches.reduce((a, p) => a + p.stripeScore * Math.max(0, p.area), 0) / c.areas : 0;
    const grade = gradeJob({ area: c.areas || c.lot.lawnArea, coverage: cov, stripes, seconds: r.seconds, cutWidth: this.cutWidth(), damage: r.damage });
    const isHome = c.lot.kind === 'home';
    const now = this.o.clock.hours;
    c.run = null;
    c.baseline = null;
    c.rec.lastDoneAt = now;
    c.rec.dueAt = now + TUNING.repeatHours;
    c.rec.lastStars = grade.stars;
    c.rec.jobs++;
    c.rec.accepted = isHome; // (next week's job is an offer again: the couple's own needs none)
    let tip = 0, pay = 0, dropped = false;
    if (isHome) {
      const first = !this.tutorialDone;
      this.tutorialDone = true;
      this.o.notice(first
        ? `🏡 Your own lawn looks great (${starText(grade.stars)})! Now knock on the neighbours' doors 🚪`
        : `🏡 Your own lawn is done (${starText(grade.stars)})`);
    } else {
      pay = payFor(c.price, grade.stars);
      tip = tipFor(c.price, grade.stars);
      this.o.wallet.earn(pay + tip, `${possessive(c.lot.owner)} lawn ${starText(grade.stars)}${pay < c.price ? ` (paid $${pay} of $${c.price})` : ''}${tip ? ` (+$${tip} tip)` : ''}`);
      this.recent.push(grade.stars);
      if (this.recent.length > RECENT_KEPT) this.recent.splice(0, this.recent.length - RECENT_KEPT);
      const drop = TUNING.dropChance[grade.stars] ?? 0;
      if (drop > 0 && this.random() < drop) {
        dropped = true;
        c.rec.won = false;
        c.rec.knockFailDay = this.o.clock.day;
      }
    }
    // (kept for the phone's Jobs tab: the couple's own too, unpaid)
    this.history.push({ lotId: c.lot.id, owner: c.lot.owner, stars: grade.stars, pay, tip, at: now });
    if (this.history.length > RECENT_KEPT) this.history.splice(0, this.history.length - RECENT_KEPT);
    this.o.save.dirty();
    const result: JobResult = { lotId: c.lot.id, owner: c.lot.owner, isHome, grade, price: isHome ? 0 : c.price, pay, tip, seconds: r.seconds, damage: r.damage, dropped };
    for (const fn of this.finishedListeners) fn(result);
    if (dropped) this.o.notice(`😕 ${c.lot.owner} ${plural(c.lot.owner) ? "weren't" : "wasn't"} happy and won't book again. Knock another day to win them back.`);
    this.changed();
  }

  /** Something was damaged on a lot while mowing ("a flower bed"): counts against the job's care. */
  recordDamage(lotId: string, what: string): void {
    const c = this.customers.get(lotId);
    if (!c || !c.rec.won) return;
    const key = `${lotId}|${what}`;
    const at = this.damageAt.get(key);
    if (at !== undefined && this.realTime - at < DAMAGE_SECONDS) return;
    this.damageAt.set(key, this.realTime);
    const state = this.stateOf(c);
    if (state === 'inProgress' && c.run) c.run.damage++;
    else if (state === 'due') c.pendingDamage++;
    else return;
    this.o.notice(`⚠️ Careful: ${what}! ${c.lot.kind === 'home' ? '' : `${c.lot.owner} will notice.`}`.trim());
  }

  // ---------------------------------------------------------------------------------------------- knocking

  /** The prompt at this spot, if any: KNOCK at a neighbour's entry (once the tutorial is done). */
  promptAt(x: number, z: number): EconomyPrompt | null {
    if (!this.tutorialDone) return null;
    let best: Customer | null = null, bestD: number = TUNING.knock.reach;
    for (const c of this.customers.values()) {
      if (c.rec.won) continue;
      const d = Math.hypot(c.lot.entry.x - x, c.lot.entry.z - z);
      if (d <= bestD) { bestD = d; best = c; }
    }
    return best ? { kind: 'knock', lotId: best.lot.id, label: 'KNOCK', metres: bestD } : null;
  }

  // ---------------------------------------------------------------------------------------------- calls (Phase 2)
  // The 📱 phone's calls (calls.ts) win customers and book jobs the way a knock does, through these.

  /** The lot, if it is on the street. */
  lot(lotId: string): Lot | null { return this.customers.get(lotId)?.lot ?? null; }

  /** Not a customer (yet, or any more): a flyer can go in their mailbox, and they may phone. */
  isProspect(lotId: string): boolean { const c = this.customers.get(lotId); return !!c && !c.rec.won; }

  /** The price of a lot's lawn (whole dollars). */
  priceOf(lotId: string): number { return this.customers.get(lotId)?.price ?? 0; }

  /**
   * A NEIGHBOUR PHONED WITH AN OFFER AND IT WAS ACCEPTED (a flyer, or word of mouth): they are a customer now and the
   * first mow is booked and due at once, just as if they had said yes at the door. False if they are one already.
   */
  winByCall(lotId: string): boolean {
    const c = this.customers.get(lotId);
    if (!c || c.rec.won) return false;
    c.rec.won = true;
    c.rec.accepted = true;
    c.rec.dueAt = this.o.clock.hours;
    c.rec.knockFailDay = null;
    c.baseline = null;
    this.o.notice(`🤝 ${c.lot.owner}: booked! First mow $${c.price} (📱 Jobs)`);
    this.o.save.dirty();
    this.changed();
    return true;
  }

  /**
   * A REGULAR PHONED TO BOOK NEXT WEEK NOW (after a 5★ job) and it was accepted: next week's mow is booked already, so
   * it never comes as an offer. Only while their lawn is done and waiting (not the couple's own, which needs no booking).
   */
  bookAhead(lotId: string): boolean {
    const c = this.customers.get(lotId);
    if (!c || !c.rec.won || c.lot.kind === 'home' || this.stateOf(c) !== 'done' || c.rec.accepted) return false;
    c.rec.accepted = true;
    this.o.notice(`✅ ${possessive(c.lot.owner)} next mow is booked (Day ${Math.floor(c.rec.dueAt / 24) + 1}, $${c.price})`);
    this.o.save.dirty();
    this.changed();
    return true;
  }

  /** Their next mow is waiting to be booked ahead (a regular's call makes sense now). */
  canBookAhead(lotId: string): boolean {
    const c = this.customers.get(lotId);
    return !!c && c.rec.won && c.lot.kind !== 'home' && this.stateOf(c) === 'done' && !c.rec.accepted;
  }

  /** Do what a prompt says (a knock; FLYER prompts are the calls' own: economy.ts sends them there). */
  act(p: EconomyPrompt): void { if (p.kind === 'knock') this.knock(p.lotId); }

  /** Knock on a neighbour's door. */
  knock(lotId: string): KnockResult {
    const c = this.customers.get(lotId);
    if (!c) return 'notYet';
    const who = c.lot.owner;
    if (c.rec.won) return 'already';
    if (!this.tutorialDone) { this.o.notice('🏡 Mow your own lawn first: then the neighbours will know you can do it'); return 'notYet'; }
    if (c.rec.knockFailDay === this.o.clock.day) { this.o.notice(`🚪 Nobody's answering at ${possessive(who)}. Try again tomorrow.`); return 'tomorrow'; }
    if (this.random() < knockChance(this.reputation)) {
      c.rec.won = true;
      c.rec.accepted = true; // (they said yes at the door: the first job is booked)
      c.rec.dueAt = this.o.clock.hours; // (due now: their first mow)
      c.rec.knockFailDay = null;
      c.baseline = null;
      this.o.notice(`🤝 ${who} said yes! First mow booked, $${c.price} (📱 Jobs)`);
      this.o.save.dirty();
      this.changed();
      return 'won';
    }
    c.rec.knockFailDay = this.o.clock.day;
    this.o.notice(`🚪 ${who}: "Not today, thanks." Try again tomorrow.`);
    this.o.save.dirty();
    this.changed();
    return 'refused';
  }

  private changed(): void { for (const fn of this.listeners) fn(); }
}

/** A new record: the home lot is a customer due at once; a neighbour is a prospect. */
function fresh(lot: Lot, now: number): CustomerSave {
  return { won: lot.kind === 'home', accepted: lot.kind === 'home', dueAt: now, lastDoneAt: null, lastStars: null, jobs: 0, knockFailDay: null };
}

/** "your own lawn", "the Akanas' lawn". */
function lawnOf(lot: Lot): string { return lot.kind === 'home' ? 'Your own lawn' : `${possessive(lot.owner)} lawn`; }

/** "The Akanas" are many; "Mrs. Lee" is one. */
function plural(owner: string): boolean { return /^the\s/i.test(owner); }

/** "The Akanas'", "Mrs. Lee's". */
export function possessive(name: string): string { return name.endsWith('s') ? `${name}'` : `${name}'s`; }
