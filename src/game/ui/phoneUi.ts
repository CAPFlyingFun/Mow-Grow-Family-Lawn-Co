// ============================================================================
// phoneUi.ts: THE 📱 BUSINESS PHONE APP (Phase 2, stream A), in GDM's look (phone.css).
//
// GAME_DESIGN.md 5: "the 📱 business phone app (job board, accept/decline, map)". It took over Phase 1's 📋 button and
// job list (economyUi.ts): the 📱 button sits where the 📋 one was (the same Edit controls id, `mgJobsButton`, so a
// place Joshua gave it is kept), and the list became the Jobs tab, with three more tabs beside it:
//
//   📋 JOBS     OFFERS to ACCEPT or DECLINE (Joshua, 2026-11-28: jobs are offers; only accepted ones pay; declining costs
//               nothing but that week), BOOKED jobs with when they fell due and what they pay (and next week's, booked
//               ahead by a regular), DONE jobs with their ⭐ and what was paid, and when each is next due.
//   🗺️ MAP      the street from above (mapView.ts): roads, lawns, a pin per lot coloured by its job, the couple; tap a
//               pin for its card (ACCEPT / DECLINE there too, and 🧭 WAY THERE along the roads once C's are in).
//   💵 MONEY    the money now, today's and this week's in and out, the last 7 days as little bars, the ledger; and the
//               FLYERS: how many in hand, and PRINT a stack (calls.ts: 50 for $15, a guess for Joshua).
//   📞 CALLS    customers phoning with offers (from flyers, word of mouth and good grades: calls.ts), to ACCEPT or
//               DECLINE, and the calls before.
//
// The 📱 button has a gold dot counting what waits for an answer (offers + calls ringing), and wobbles while a call
// rings. Every piece is directly inside GDM's HUD root (`.gd-hud`), so Edit controls can move and size the button
// and the phone (economyUi.ts ECONOMY_CONTROLS). Buttons are at least 44 px for a thumb (the phone rule). In the
// lists a button answers when the finger LIFTS without moving (dom.ts `tapInList`), so scrolling never accepts a job.
//
// Kept cheap: a tab is built again only when what it says changes (a signature of its words, looked at 4 times a
// second while open); the map draws 15 times a second only while its tab is showing.
// The words are worked out by the pure functions at the bottom, which node tries (economy.selftest.ts).
// ============================================================================

import './phone.css';
import type { Lot, RoadNetwork, Route, Wallet } from '../contracts';
import type { GameClock } from '../core/clock';
import { timeText } from '../core/clock';
import type { CustomerView, JobRecord, Jobs } from '../economy/jobs';
import type { DayTotal, LedgerEntry } from '../economy/wallet';
import type { Calls, PhoneCall } from '../economy/calls';
import { callLine } from '../economy/calls';
import { starText } from '../economy/quality';
import { TUNING } from '../economy/tuning';
import { MapView, type MapPerson, type MapPin, type PinState } from './mapView';
import { button, make, tapButton, tapInList } from './dom';

export type PhoneTab = 'jobs' | 'map' | 'money' | 'calls';
const TABS: ReadonlyArray<{ id: PhoneTab; text: string; label: string }> = [
  { id: 'jobs', text: '📋 Jobs', label: 'Jobs' },
  { id: 'map', text: '🗺️ Map', label: 'Map' },
  { id: 'money', text: '💵 Money', label: 'Money' },
  { id: 'calls', text: '📞 Calls', label: 'Calls' },
];

/** How often an open tab is looked at again (real seconds). */
const REFRESH_SECONDS = 0.25;
/** The speed a WAY THERE route's ETA is worked out at, m/s (about 40 km/h on town streets), until B's auto-travel gives its own. */
const DRIVE_SPEED = 11;

/** What the phone needs of the money (the wallet's ledger and day totals). */
type PhoneWallet = Wallet & {
  readonly ledger: readonly LedgerEntry[];
  readonly days: readonly DayTotal[];
  totals(fromDay: number, toDay: number): { earned: number; spent: number };
};

export interface PhoneDeps {
  readonly clock: GameClock;
  readonly wallet: PhoneWallet;
  readonly jobs: Jobs;
  readonly calls: Calls;
  readonly lots: readonly Lot[];
}

export class PhoneUi {
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
  readonly map: MapView;
  private readonly dot: HTMLElement;
  private readonly timeEl: HTMLElement;
  private readonly tabButtons = new Map<PhoneTab, { b: HTMLButtonElement; badge: HTMLElement }>();
  private readonly body: HTMLElement;
  private readonly mapBox: HTMLElement;
  private readonly mapInfo: HTMLElement;
  private readonly mapCard: HTMLElement;
  private tab: PhoneTab = 'jobs';
  private shown = '';
  private shownDot = '';
  private shownCard = '';
  private refreshIn = 0;
  private dirty = true;
  private picked: string | null = null;
  private roads: RoadNetwork | null = null;
  private people: () => readonly MapPerson[] = () => [];
  private route: Route | null = null;
  private routeText = '';
  private readonly travelListeners: ((lotId: string, route: Route) => void)[] = [];

  constructor(layer: HTMLElement, private readonly d: PhoneDeps) {
    // ---- the 📱 button ----
    this.button = button('mg-btn mg-phone-btn', '📱', layer, 'Business phone');
    this.dot = make('span', 'mg-dot', this.button);
    this.dot.hidden = true;
    // ---- the phone ----
    this.panel = make('div', 'mg-panel mg-phone', layer);
    this.panel.hidden = true;
    const head = make('div', 'mg-phone-head', this.panel);
    make('b', 'mg-phone-name', head).textContent = 'SMITH FAMILY LAWN CO.';
    this.timeEl = make('span', 'mg-phone-time', head);
    const close = button('mg-btn mg-phone-close', '✕', head, 'Close the phone');
    const tabs = make('div', 'mg-phone-tabs', this.panel);
    for (const t of TABS) {
      const b = button('mg-tab', t.text, tabs, t.label);
      const badge = make('span', 'mg-tab-badge', b);
      badge.hidden = true;
      this.tabButtons.set(t.id, { b, badge });
      tapButton(b, () => this.show(t.id));
    }
    this.body = make('div', 'mg-phone-body', this.panel);
    this.mapBox = make('div', 'mg-phone-mapbox', this.panel);
    this.map = new MapView(this.mapBox, d.lots);
    this.mapInfo = make('div', 'mg-map-info', this.mapBox);
    this.mapCard = make('div', 'mg-map-card', this.mapBox);
    this.mapCard.hidden = true;
    this.map.onPin((id) => this.pick(id));
    // (taps: as the finger lands, as GDM's HUD buttons do; a finger on the phone never turns the camera under it)
    tapButton(this.button, () => this.setOpen(this.panel.hidden));
    tapButton(close, () => this.setOpen(false));
    this.panel.addEventListener('pointerdown', (e) => e.stopPropagation());
    d.jobs.onChange(() => { this.dirty = true; });
    d.calls.onChange(() => { this.dirty = true; });
    d.wallet.onChange(() => { this.dirty = true; });
    this.show('jobs', false); // (the first tab, the phone still shut)
    this.update(0);
  }

  // ---------------------------------------------------------------------------------------------- the integrator's

  get isOpen(): boolean { return !this.panel.hidden; }

  /** Open or shut (shut: the map stops drawing). */
  setOpen(open: boolean): void {
    this.panel.hidden = !open;
    this.button.classList.toggle('is-on', open);
    // (opened while a call rings and nothing else waits: straight to the Calls tab)
    if (open && this.d.calls.ringing > 0 && !this.offers()) this.show('calls');
    this.dirty = true;
    this.refreshIn = 0;
    this.update(0);
  }

  /** Show a tab (the phone is opened too). */
  show(tab: PhoneTab, open = true): void {
    this.tab = tab;
    for (const [id, t] of this.tabButtons) t.b.classList.toggle('is-on', id === tab);
    this.body.hidden = tab === 'map';
    this.mapBox.hidden = tab !== 'map';
    this.shown = '';
    this.dirty = true;
    if (open && this.panel.hidden) this.setOpen(true); // (as it says: the phone is opened too)
  }

  /** C's roads, when they are made (the map draws them; WAY THERE routes along them). */
  setRoads(roads: RoadNetwork | null): void { this.roads = roads; this.map.setRoads(roads); this.shownCard = ''; }
  /** D's street centre line(s), drawn until there are roads (Neighbourhood `centreLine`). */
  setStreets(lines: ReadonlyArray<ReadonlyArray<readonly [number, number]>>): void { this.map.setStreets(lines); }
  /** Where Kimberly and Mark are, asked each time the map draws. */
  setPeople(fn: () => readonly MapPerson[]): void { this.people = fn; this.map.setPeople(fn); }

  /**
   * A route to show on the map (auto-travel later: B hands in the pickup's way), with its own ETA words if it has them
   * ("🛻 arriving 9:40 am"); otherwise the length and an ETA at town-street speed are written. null: none.
   */
  setRoute(route: Route | null, eta?: string): void {
    this.route = route;
    this.routeText = route ? (eta ?? routeLine(route, DRIVE_SPEED)) : '';
    this.map.setRoute(route);
    this.mapInfo.textContent = this.routeText || MAP_HINT;
  }

  /** Told when WAY THERE is tapped on a pin's card and a route was found (for auto-travel later). */
  onTravel(fn: (lotId: string, route: Route) => void): void { this.travelListeners.push(fn); }

  /** Each frame (cheap: see the top). */
  update(dt: number): void {
    if (this.isOpen && this.tab === 'map') this.map.render(dt);
    this.refreshIn -= dt;
    if (this.refreshIn > 0 && !this.dirty) return;
    this.refreshIn = REFRESH_SECONDS;
    this.dirty = false;
    // the dot: offers and calls waiting; the button wobbles while a call rings
    const offers = this.offers(), ringing = this.d.calls.ringing, waiting = offers + ringing;
    const dotText = waiting ? String(waiting) : '';
    if (dotText !== this.shownDot) { this.shownDot = dotText; this.dot.textContent = dotText; this.dot.hidden = !waiting; }
    this.button.classList.toggle('is-ringing', ringing > 0 && !this.isOpen);
    if (!this.isOpen) return;
    this.timeEl.textContent = this.d.clock.timeText;
    this.badge('jobs', offers);
    this.badge('calls', ringing);
    if (this.tab === 'map') { this.refreshMap(); return; }
    const sig = this.tab + '|' + this.signature();
    if (sig === this.shown) return;
    this.shown = sig;
    if (this.tab === 'jobs') this.renderJobs();
    else if (this.tab === 'money') this.renderMoney();
    else this.renderCalls();
  }

  // ---------------------------------------------------------------------------------------------- inside

  private offers(): number { return this.d.jobs.list().filter((v) => v.state === 'offer').length; }

  private badge(tab: PhoneTab, n: number): void {
    const t = this.tabButtons.get(tab)!;
    const text = n ? String(n) : '';
    if (t.badge.textContent !== text) { t.badge.textContent = text; t.badge.hidden = !n; }
  }

  /** What the open tab would say now, in one string (to tell whether it changed). */
  private signature(): string {
    const d = this.d;
    if (this.tab === 'jobs') return JSON.stringify(this.jobLines());
    if (this.tab === 'money') return JSON.stringify(moneyTabLines(d.wallet, d.clock.day, d.calls.flyers));
    return JSON.stringify(callsTabLines(d.calls.list(), d.clock.hours));
  }

  private jobLines(): TabLines {
    const d = this.d;
    return jobsTabLines(d.jobs.list(), (id) => d.jobs.lastJob(id), d.clock.day, d.jobs.tutorial.done, d.jobs.reputation, d.calls.flyers);
  }

  private renderJobs(): void {
    const b = this.body;
    b.textContent = '';
    const lines = this.jobLines();
    if (lines.hint) make('small', 'mg-note', b).textContent = lines.hint;
    for (const s of lines.sections) {
      make('h2', 'mg-part', b).textContent = s.title;
      if (!s.rows.length && s.empty) make('small', 'mg-note', b).textContent = s.empty;
      for (const row of s.rows) this.renderRow(b, row);
    }
    if (lines.footer) make('small', 'mg-note mg-foot', b).textContent = lines.footer;
  }

  /** One row of a list: who, what it pays, how it stands, and its two answers if it has them. */
  private renderRow(parent: HTMLElement, row: PhoneRow): void {
    const r = make('div', `mg-job is-${row.tone}`, parent);
    make('b', '', r).textContent = row.who;
    make('span', 'mg-price', r).textContent = row.price;
    make('span', 'mg-state', r).textContent = row.status;
    if (row.answer) {
      const act = make('div', 'mg-offer', r);
      const yes = button('mg-pill is-yes', 'ACCEPT', act);
      const no = button('mg-pill', 'DECLINE', act);
      if (row.answer === 'offer') {
        // (ACCEPT books it; DECLINE lets this week go, nothing else lost: jobs.ts)
        tapInList(yes, () => this.d.jobs.accept(row.lotId));
        tapInList(no, () => this.d.jobs.decline(row.lotId));
      } else if (row.callId !== undefined) {
        const id = row.callId;
        tapInList(yes, () => this.d.calls.accept(id));
        tapInList(no, () => this.d.calls.decline(id));
      }
    }
    // (a row with a lot: "📍" shows it on the map)
    if (row.lotId && row.where) {
      const pin = button('mg-pill mg-where', '📍', r, 'Show on the map');
      tapInList(pin, () => { this.show('map'); this.pick(row.lotId); });
    }
  }

  private renderMoney(): void {
    const b = this.body;
    b.textContent = '';
    const m = moneyTabLines(this.d.wallet, this.d.clock.day, this.d.calls.flyers);
    make('div', 'mg-balance', b).textContent = m.balance;
    const grid = make('div', 'mg-totals', b);
    for (const t of [m.today, m.week]) {
      const cell = make('div', 'mg-total', grid);
      make('small', '', cell).textContent = t.title;
      make('span', 'is-in', cell).textContent = t.earned;
      make('span', 'is-out', cell).textContent = t.spent;
    }
    // the last 7 days, a bar each (earned teal up, spent red down), today on the right
    const bars = make('div', 'mg-bars', b);
    const top = Math.max(1, ...m.bars.map((x) => Math.max(x.earned, x.spent)));
    for (const x of m.bars) {
      const col = make('div', 'mg-bar', bars);
      const up = make('i', 'is-in', col); up.style.height = `${Math.round((x.earned / top) * 100)}%`;
      const down = make('i', 'is-out', col); down.style.height = `${Math.round((x.spent / top) * 100)}%`;
      make('small', '', col).textContent = x.label;
      col.title = `${x.label}: +$${x.earned} −$${x.spent}`;
    }
    // flyers
    make('h2', 'mg-part', b).textContent = '📬 FLYERS';
    const fl = make('div', 'mg-flyers', b);
    make('span', '', fl).textContent = m.flyers;
    const print = button('mg-pill is-yes', m.printText, fl);
    print.disabled = !this.d.wallet.canAfford(TUNING.flyers.packPrice);
    tapInList(print, () => { this.d.calls.buyFlyers(); });
    make('small', 'mg-note', b).textContent = 'Walk up to a neighbour\'s mailbox and tap FLYER. They may call in a day or two (📞).';
    // the ledger
    make('h2', 'mg-part', b).textContent = 'LATELY';
    if (!m.ledger.length) make('small', 'mg-note', b).textContent = 'Nothing yet: mow a neighbour\'s lawn to earn your first dollars.';
    const ul = make('ul', 'mg-ledger', b);
    for (const e of m.ledger) {
      const li = make('li', '', ul);
      make('span', '', li).textContent = `${e.when} · ${e.why}`;
      make('span', e.amount >= 0 ? 'is-in' : 'is-out', li).textContent = e.amountText;
    }
  }

  private renderCalls(): void {
    const b = this.body;
    b.textContent = '';
    const lines = callsTabLines(this.d.calls.list(), this.d.clock.hours);
    for (const s of lines.sections) {
      make('h2', 'mg-part', b).textContent = s.title;
      if (!s.rows.length && s.empty) make('small', 'mg-note', b).textContent = s.empty;
      for (const row of s.rows) this.renderRow(b, row);
    }
    if (lines.footer) make('small', 'mg-note mg-foot', b).textContent = lines.footer;
  }

  // ---- the map tab: pins, and the picked pin's card ----

  private refreshMap(): void {
    const d = this.d;
    const views = d.jobs.list();
    const ringing = new Set(d.calls.list().filter((c) => c.state === 'ringing').map((c) => c.lotId));
    this.map.setPins(pinsFor(views, d.lots, ringing, (id) => d.calls.hasFlyer(id)));
    if (!this.mapInfo.textContent) this.mapInfo.textContent = this.routeText || MAP_HINT;
    // the card of the picked pin (built again only if its words changed)
    const v = this.picked ? views.find((x) => x.lotId === this.picked) ?? null : null;
    const call = this.picked ? d.calls.list().find((c) => c.lotId === this.picked && c.state === 'ringing') ?? null : null;
    const row = v ? (call ? callRow(call, d.clock.hours) : rowFor(v, d.jobs.lastJob(v.lotId), d.clock.day)) : null;
    const canRoute = !!this.roads && !!this.people().find((p) => p.playing);
    const sig = JSON.stringify([row, canRoute, v?.state === 'prospect' && d.calls.hasFlyer(v.lotId)]);
    if (sig === this.shownCard) return;
    this.shownCard = sig;
    const card = this.mapCard;
    card.textContent = '';
    card.hidden = !row;
    if (!row || !v) return;
    const x = button('mg-btn mg-card-close', '✕', card, 'Close the card');
    tapButton(x, () => this.pick(null));
    if (v.state === 'prospect') {
      // (not a customer: say how to win them)
      make('b', '', card).textContent = v.owner;
      make('span', 'mg-price', card).textContent = `$${v.price}`;
      make('small', 'mg-state', card).textContent = d.calls.hasFlyer(v.lotId)
        ? `📬 your flyer is in their mailbox · ${v.area} m²` : `🚪 not a customer yet: KNOCK at their door, or a FLYER in their mailbox · ${v.area} m²`;
    } else this.renderRow(card, { ...row, where: false });
    if (canRoute) {
      const go = button('mg-pill mg-go', '🧭 WAY THERE', card);
      tapInList(go, () => this.wayThere(v.lotId));
    }
  }

  private pick(lotId: string | null): void {
    this.picked = lotId;
    this.map.setPicked(lotId);
    this.shownCard = '';
    this.dirty = true;
  }

  /** The way from the one played to a lot's driveway end, along C's roads, drawn on the map. */
  private wayThere(lotId: string): void {
    const me = this.people().find((p) => p.playing);
    const lot = this.d.lots.find((l) => l.id === lotId);
    if (!me || !lot || !this.roads) return;
    const r = this.roads.route({ x: me.x, z: me.z }, lot.entry);
    if (!r) { this.mapInfo.textContent = '🧭 No way found there on the roads'; return; }
    this.setRoute(r);
    for (const fn of this.travelListeners) fn(lotId, r);
  }
}

const MAP_HINT = 'Tap a pin for its card · drag to move · pinch or + − to zoom';

// ---------------------------------------------------------------------------------------------- the words (pure)

/** One row of a list on the phone. `tone` colours it (the job's state, or the call's). */
export interface PhoneRow {
  readonly lotId: string;
  readonly who: string;
  readonly price: string;
  readonly status: string;
  readonly tone: string;
  /** Its ACCEPT / DECLINE answer: a weekly offer (jobs) or a call. */
  readonly answer?: 'offer' | 'call';
  readonly callId?: number;
  /** Show a 📍 to find it on the map. */
  readonly where?: boolean;
}
export interface PhoneSection { readonly title: string; readonly rows: PhoneRow[]; readonly empty?: string }
export interface TabLines { readonly hint: string; readonly sections: PhoneSection[]; readonly footer: string }

/** "Day 3, 9:00 am" (days counted from 1, as people do). */
export function whenText(hours: number): string {
  const day = Math.floor(hours / 24);
  return `Day ${day + 1}, ${timeText(hours - day * 24)}`;
}

/** "today", "tomorrow", "Day 9". */
function dayWord(hours: number, today: number): string {
  const d = Math.floor(hours / 24);
  return d === today ? 'later today' : d === today + 1 ? 'tomorrow' : `Day ${d + 1}`;
}

/** A customer as a row (the Jobs tab and a pin's card). */
export function rowFor(v: CustomerView, last: JobRecord | null, today: number): PhoneRow {
  const who = v.isHome ? '🏡 Your own lawn' : v.owner;
  const price = v.isHome ? 'free' : `$${v.price}`;
  const stars = v.lastStars !== null ? ` · ${starText(v.lastStars)} last time` : '';
  const noLawn = !v.mowable && v.state !== 'done' && v.state !== 'prospect' ? ' · (no lawn here yet)' : '';
  let status: string, answer: PhoneRow['answer'];
  if (v.state === 'inProgress') status = `🟢 being mown · ${Math.floor(v.progress * 100)}%`;
  else if (v.state === 'offer') { status = `📋 offer · ${v.area} m²${stars}`; answer = 'offer'; }
  else if (v.state === 'due') status = v.isHome ? '🌱 due: mow it any time' : `✅ booked · due since ${whenText(v.dueAt)} · mow it any time`;
  else if (v.state === 'done' && v.bookedAhead) status = `📅 booked for ${whenText(v.dueAt)}`;
  else if (v.state === 'done') {
    const paid = !last ? '' : v.isHome ? '' : ` · paid $${last.pay}${last.tip ? ` + $${last.tip} tip` : ''}`;
    status = `✓ ${last ? starText(last.stars) : v.lastStars !== null ? starText(v.lastStars) : 'done'}${paid} · next ${dayWord(v.dueAt, today)}`;
  } else status = `🚪 not a customer yet · ${v.area} m²`;
  return { lotId: v.lotId, who, price, status: status + noLawn, tone: v.state === 'done' && v.bookedAhead ? 'due' : v.state, answer, where: true };
}

/**
 * THE JOBS TAB: offers, booked, done (see the top). Prospects are only counted (they are won at the door, by a flyer,
 * or by word of mouth). The couple's own lawn is listed while it is the tutorial and after.
 */
export function jobsTabLines(views: readonly CustomerView[], lastJob: (lotId: string) => JobRecord | null, today: number,
  tutorialDone: boolean, rep: number | null, flyers: number): TabLines {
  const offers: PhoneRow[] = [], booked: PhoneRow[] = [], done: PhoneRow[] = [];
  for (const v of views) {
    if (v.state === 'prospect') continue;
    const row = rowFor(v, lastJob(v.lotId), today);
    if (v.state === 'offer') offers.push(row);
    else if (v.state === 'due' || v.state === 'inProgress' || v.bookedAhead) booked.push(row);
    else done.push(row);
  }
  const prospects = views.filter((v) => v.state === 'prospect').length;
  const hint = !tutorialDone ? '🏡 First, mow your own lawn: the neighbours will see what you can do. (Push the mower over it to 95 %.)' : '';
  const footer = [
    tutorialDone && prospects ? `🚪 ${prospects} more ${prospects === 1 ? 'house' : 'houses'} to win: KNOCK at the door, or a FLYER in the mailbox${flyers ? ` (${flyers} in hand)` : ' (print some in 💵 Money)'}.` : '',
    rep !== null ? `Reputation ${starText(rep)} ${rep.toFixed(1)} (better stars: more yeses, more calls)` : '',
  ].filter(Boolean).join('\n');
  return {
    hint,
    sections: [
      { title: `OFFERS · Day ${today + 1}`, rows: offers, empty: 'No offers waiting. Lawns come back as offers a week after they are mown.' },
      { title: 'BOOKED', rows: booked, empty: 'Nothing booked.' },
      { title: 'DONE', rows: done, empty: tutorialDone ? '' : 'Nothing done yet.' },
    ],
    footer,
  };
}

/** A call as a row. */
export function callRow(c: PhoneCall, now: number): PhoneRow {
  const ago = Math.max(0, now - c.rangAt);
  const when = ago < 1 ? 'just now' : ago < 24 ? `${Math.floor(ago)} h ago` : whenText(c.rangAt);
  const end = c.state === 'accepted' ? '✅ accepted' : c.state === 'declined' ? '👋 declined' : c.state === 'missed' ? '📵 missed' : '📞 ringing';
  const left = c.state === 'ringing' ? ` · waits ${Math.max(0, Math.ceil(TUNING.calls.waitHours - ago))} h more` : '';
  return {
    lotId: c.lotId, who: c.owner, price: `$${c.price}`, status: `${end} · ${callLine(c)} · ${when}${left}`,
    tone: c.state === 'ringing' ? 'offer' : 'done', answer: c.state === 'ringing' ? 'call' : undefined, callId: c.id, where: true,
  };
}

/** THE CALLS TAB: calls ringing (to answer), then the calls before. */
export function callsTabLines(calls: readonly PhoneCall[], now: number): TabLines {
  const ringing = calls.filter((c) => c.state === 'ringing').map((c) => callRow(c, now));
  const before = calls.filter((c) => c.state !== 'ringing').map((c) => callRow(c, now));
  return {
    hint: '',
    sections: [
      { title: '📞 CALLING NOW', rows: ringing, empty: 'No calls waiting.' },
      { title: 'EARLIER', rows: before, empty: '' },
    ],
    footer: 'Calls come from flyers in mailboxes, and from neighbours who hear about good work (4★ and 5★). A 5★ customer may call to book next week ahead.',
  };
}

/** THE MONEY TAB's words and numbers. */
export function moneyTabLines(wallet: PhoneWallet, today: number, flyers: number) {
  const money = (n: number) => `$${Math.round(n).toLocaleString()}`;
  const t = wallet.totals(today, today), w = wallet.totals(today - 6, today);
  const bars: { label: string; earned: number; spent: number }[] = [];
  for (let d = today - 6; d <= today; d++) {
    const x = wallet.totals(d, d);
    bars.push({ label: d === today ? 'today' : d < 0 ? '' : `D${d + 1}`, earned: x.earned, spent: x.spent });
  }
  const F = TUNING.flyers;
  return {
    balance: `💵 ${money(wallet.money)}`,
    today: { title: 'TODAY', earned: `+${money(t.earned)}`, spent: `−${money(t.spent)}` },
    week: { title: 'THIS WEEK', earned: `+${money(w.earned)}`, spent: `−${money(w.spent)}` },
    bars,
    flyers: `${flyers} in hand`,
    printText: `🖨️ PRINT ${F.packSize} · $${F.packPrice}`,
    ledger: wallet.ledger.slice(-12).reverse().map((e) => ({
      why: e.why, amount: e.amount, when: whenText(e.at).replace(/, .*/, ''),
      amountText: `${e.amount >= 0 ? '+' : '−'}${money(Math.abs(e.amount))}`,
    })),
  };
}

/** The map's pins (see mapView.ts): a pin on each lot's middle, by its job's state; a ringing call wins. */
export function pinsFor(views: readonly CustomerView[], lots: readonly Lot[], ringing: ReadonlySet<string>, hasFlyer: (lotId: string) => boolean): MapPin[] {
  const at = new Map(lots.map((l) => [l.id, l]));
  const pins: MapPin[] = [];
  for (const v of views) {
    const l = at.get(v.lotId);
    if (!l) continue;
    const state: PinState = ringing.has(v.lotId) ? 'call' : v.isHome ? 'home' : v.state === 'done' && v.bookedAhead ? 'due' : v.state;
    pins.push({ lotId: v.lotId, x: l.center.x, z: l.center.z, state, flyer: v.state === 'prospect' && hasFlyer(v.lotId) });
  }
  return pins;
}

/** "🛻 1.2 km · about 2 min · Kūhiō Hwy → Kuamoʻo Rd" (an ETA at `speed` m/s, real minutes). */
export function routeLine(r: Route, speed: number): string {
  const km = r.metres >= 1000 ? `${(r.metres / 1000).toFixed(1)} km` : `${Math.round(r.metres)} m`;
  const mins = Math.max(1, Math.round(r.metres / Math.max(0.1, speed) / 60));
  const roads = r.roads.filter((x, i) => x && x !== r.roads[i - 1]).slice(0, 3).join(' → ');
  return `🛻 ${km} · about ${mins} min driving${roads ? ` · ${roads}` : ''}`;
}
