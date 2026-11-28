// ============================================================================
// economyUi.ts: THE BUSINESS ON SCREEN, in GDM's look (economy.css): four pieces inside GDM's HUD.
//
//   📋 button   opens and shuts the job list. A gold dot on it counts the OFFERS waiting for an answer.
//   job list    the OFFERS first (Joshua, 2026-11-28: jobs are offers you accept or decline): whose, what they pay, how
//               big, their stars last time, and ACCEPT / DECLINE. Then the booked lawns and where each stands (booked,
//               being mown 40 %, done until Day 8). The couple's own lawn first while it is the tutorial; how many doors are
//               left to knock on; their reputation; the latest money in and out (the wallet's ledger).
//   clock       the day and time ("Day 1 · 7:05 am"), beside the money, with the clock's mode as a sign
//               (⏩ Fast, ☕ Relaxed, 🌺 Real Hawaiʻi time).
//   job card    when a job is done: "The Akanas · ⭐⭐⭐⭐ · $27 + $4 tip", and under it how each part was judged.
//               It goes after a few seconds, or at a tap.
//
// Every piece is an element directly inside the HUD's root (`.gd-hud`), as GDM's own controls are, so the integrator
// can hand them all to GDM's Edit controls (`addControls(ECONOMY_CONTROLS)`: layoutEditor.ts) to be moved and sized.
// The list is built again only when what it shows changes (and its progress 4 times a second while open): touching the
// page costs a phone more than working the numbers out.
// The words themselves are made by pure functions at the bottom (no page needed: they can be tried in node).
// ============================================================================

import './economy.css';
import type { Clock, ClockMode, Wallet } from '../contracts';
import type { CustomerView, JobResult, Jobs } from '../economy/jobs';
import type { LedgerEntry } from '../economy/wallet';
import { starText } from '../economy/quality';

/** The pieces, for GDM's Edit controls (layoutEditor.ts `addControls`). */
export const ECONOMY_CONTROLS = [
  { id: 'mgJobsButton', selector: '.mg-jobs-btn', label: 'Jobs button (📋)' },
  { id: 'mgClock', selector: '.mg-clock', label: 'Clock (day and time)' },
  { id: 'mgJobs', selector: '.mg-jobs', label: 'Job list', whenNeeded: true },
  { id: 'mgJobCard', selector: '.mg-jobcard', label: 'Job done card', whenNeeded: true },
] as const;

/** How long the job card stays (real seconds). */
const CARD_SECONDS = 6;
/** How often the clock and an open list are looked at again (real seconds). */
const REFRESH_SECONDS = 0.25;

export class EconomyUi {
  readonly button: HTMLButtonElement;
  readonly clockEl: HTMLElement;
  readonly list: HTMLElement;
  readonly card: HTMLElement;
  private readonly dot: HTMLElement;
  private readonly body: HTMLElement;
  private shownClock = '';
  private shownList = '';
  private shownDot = '';
  private refreshIn = 0;
  private cardLeft = 0;
  private listDirty = true;

  constructor(
    root: HTMLElement,
    private readonly clock: Clock & { readonly text: string },
    private readonly wallet: Wallet & { readonly ledger: readonly LedgerEntry[] },
    private readonly jobs: Jobs,
  ) {
    const layer = root.querySelector<HTMLElement>('.gd-hud') ?? root;
    this.button = make('button', 'mg-btn mg-jobs-btn', layer) as HTMLButtonElement;
    this.button.type = 'button';
    this.button.textContent = '📋';
    this.button.setAttribute('aria-label', 'Jobs');
    this.dot = make('span', 'mg-dot', this.button);
    this.dot.hidden = true;
    this.clockEl = make('div', 'mg-clock', layer);
    this.list = make('div', 'mg-panel mg-jobs', layer);
    this.list.hidden = true;
    const close = make('button', 'mg-btn mg-close', this.list) as HTMLButtonElement;
    close.type = 'button';
    close.textContent = '✕';
    close.setAttribute('aria-label', 'Close the job list');
    this.body = make('div', 'mg-jobs-body', this.list);
    this.card = make('div', 'mg-panel mg-jobcard', layer);
    this.card.hidden = true;
    this.card.innerHTML = '<div class="mg-title">The Akanas · ⭐⭐⭐⭐ · <span class="mg-money-in">$27 + $4 tip</span></div><div class="mg-lines">Job done card</div>';
    // (taps: answered as the finger lands, even with a thumb on the MOVE stick: GDM's tapButton, below)
    tapButton(this.button, () => this.setOpen(this.list.hidden));
    tapButton(close, () => this.setOpen(false));
    tapButton(this.card, () => { this.card.hidden = true; });
    // (a finger on the list scrolls it, and never turns the camera under it)
    for (const el of [this.list, this.card]) el.addEventListener('pointerdown', (e) => e.stopPropagation());
    jobs.onChange(() => { this.listDirty = true; });
    jobs.onFinished((r) => this.showCard(r));
    wallet.onChange(() => { this.listDirty = true; });
    this.update(0);
  }

  /** The list open or shut. */
  setOpen(open: boolean): void {
    this.list.hidden = !open;
    this.button.classList.toggle('is-on', open);
    if (open) { this.listDirty = true; this.refreshIn = 0; this.update(0); }
  }

  /** Each frame (cheap: looks at anything only REFRESH_SECONDS apart, and writes the page only if a word changed). */
  update(dt: number): void {
    if (!this.card.hidden && this.cardLeft > 0 && (this.cardLeft -= dt) <= 0) this.card.hidden = true;
    this.refreshIn -= dt;
    if (this.refreshIn > 0 && !this.listDirty) return;
    this.refreshIn = REFRESH_SECONDS;
    const ct = `${MODE_SIGN[this.clock.mode]} ${this.clock.text}`;
    if (ct !== this.shownClock) { this.shownClock = ct; this.clockEl.textContent = ct; }
    const views = this.jobs.list();
    const due = views.filter((v) => v.state === 'offer').length;
    const dt_ = due ? String(due) : '';
    if (dt_ !== this.shownDot) { this.shownDot = dt_; this.dot.textContent = dt_; this.dot.hidden = !due; }
    this.listDirty = false;
    if (this.list.hidden) return;
    const lines = jobListLines(views, this.clock, this.jobs.tutorial.done, this.jobs.reputation);
    const ledger = this.wallet.ledger.slice(-5).reverse();
    const sig = JSON.stringify(lines) + ledger.length + (ledger[0]?.at ?? '') + this.wallet.money;
    if (sig === this.shownList) return;
    this.shownList = sig;
    this.render(lines, ledger);
  }

  private render(lines: JobListLines, ledger: readonly LedgerEntry[]): void {
    const b = this.body;
    b.textContent = '';
    make('h2', '', b).textContent = lines.title;
    if (lines.hint) make('small', 'mg-note', b).textContent = lines.hint;
    for (const row of lines.rows) {
      const r = make('div', `mg-job is-${row.state}`, b);
      make('b', '', r).textContent = row.owner;
      make('span', 'mg-price', r).textContent = row.price;
      make('span', 'mg-state', r).textContent = row.status;
      if (row.state === 'offer') {
        // (ACCEPT books it; DECLINE lets this week go, nothing else lost: jobs.ts)
        const act = make('div', 'mg-offer', r);
        const yes = make('button', 'mg-pill is-yes', act) as HTMLButtonElement;
        yes.type = 'button'; yes.textContent = 'ACCEPT';
        const no = make('button', 'mg-pill', act) as HTMLButtonElement;
        no.type = 'button'; no.textContent = 'DECLINE';
        tapButton(yes, () => this.jobs.accept(row.lotId));
        tapButton(no, () => this.jobs.decline(row.lotId));
      }
    }
    if (lines.footer) make('small', 'mg-note', b).textContent = lines.footer;
    if (ledger.length) {
      make('h2', 'mg-part', b).textContent = `💵 $${this.wallet.money.toLocaleString()} · LATELY`;
      const ul = make('ul', 'mg-ledger', b);
      for (const e of ledger) {
        const li = make('li', '', ul);
        make('span', '', li).textContent = e.why;
        make('span', e.amount >= 0 ? 'is-in' : 'is-out', li).textContent = `${e.amount >= 0 ? '+' : '−'}$${Math.abs(e.amount).toLocaleString()}`;
      }
    }
  }

  /** The job-done card (see the top). */
  showCard(r: JobResult): void {
    const c = cardText(r);
    this.card.textContent = '';
    const title = make('div', 'mg-title', this.card);
    title.append(`${c.who} · ${c.stars} · `);
    make('span', 'mg-money-in', title).textContent = c.pay;
    make('div', 'mg-lines', this.card).textContent = c.lines.join('\n');
    (this.card.lastChild as HTMLElement).style.whiteSpace = 'pre-line';
    this.card.hidden = false;
    this.cardLeft = CARD_SECONDS;
  }
}

/** The clock's mode as a sign. */
export const MODE_SIGN: Record<ClockMode, string> = { fast: '⏩', relaxed: '☕', real: '🌺' };

// ---------------------------------------------------------------------------------------------- the words (pure)

export interface JobListLines {
  title: string;
  hint: string;
  rows: { lotId: string; owner: string; price: string; status: string; state: string }[];
  footer: string;
}

/**
 * What the job list says: the customers (and the couple's own lawn), what each needs now. Prospects are counted, not
 * listed (knocking is done at their door).
 */
export function jobListLines(views: readonly CustomerView[], clock: Clock, tutorialDone: boolean, rep: number | null): JobListLines {
  const today = clock.day;
  const rows: JobListLines['rows'] = [];
  for (const v of views) {
    if (v.state === 'prospect') continue;
    const last = v.lastStars !== null ? ` · ${starText(v.lastStars)} last time` : '';
    let status: string;
    if (v.state === 'inProgress') status = `🟢 being mown · ${Math.floor(v.progress * 100)}%`;
    else if (v.state === 'offer') status = `📋 offer · ${v.area} m²${last}`;
    else if (v.state === 'due') status = `${v.isHome ? '🌱 due' : '✅ booked: mow it any time'}${last}`;
    else {
      const d = Math.floor(v.dueAt / 24);
      status = `✓ done · next ${d === today ? 'later today' : d === today + 1 ? 'tomorrow' : `Day ${d + 1}`}${last}`;
    }
    if (!v.mowable && v.state !== 'done') status += ' · (no lawn here yet)';
    rows.push({ lotId: v.lotId, owner: v.isHome ? '🏡 Your own lawn' : v.owner, price: v.isHome ? 'free' : `$${v.price}`, status, state: v.state });
  }
  const prospects = views.filter((v) => v.state === 'prospect').length;
  const hint = !tutorialDone
    ? '🏡 First, mow your own lawn: the neighbours will see what you can do. (Push the mower over it to 95 %.)'
    : '';
  const footer = [
    tutorialDone && prospects ? `🚪 ${prospects} more ${prospects === 1 ? 'house' : 'houses'} to knock on: walk up to the door and tap KNOCK.` : '',
    rep !== null ? `Reputation ${starText(rep)} ${rep.toFixed(1)} (better stars, more yeses)` : '',
  ].filter(Boolean).join('\n');
  return { title: `📋 JOBS · Day ${today + 1}`, hint, rows, footer };
}

/** What the job-done card says. */
export function cardText(r: JobResult): { who: string; stars: string; pay: string; lines: string[] } {
  const g = r.grade, pct = (v: number) => `${Math.round(v * 100)}%`;
  return {
    who: r.isHome ? '🏡 Your own lawn' : r.owner,
    stars: starText(g.stars),
    pay: r.isHome ? 'well done!' : `$${r.pay}${r.tip ? ` + $${r.tip} tip` : ''}`,
    lines: [
      // (poor work pays less: say so, and of what)
      ...(r.pay < r.price ? [`Paid $${r.pay} of $${r.price}: ${r.grade.stars === 1 ? 'a poor' : 'an untidy'} job pays less`] : []),
      `Coverage ${pct(g.coverage)} · Stripes ${pct(g.stripes)} · Speed ${pct(g.speed)} · Care ${pct(g.care)}`,
      `${minutes(r.seconds)} (about ${minutes(g.expectedSeconds)} expected)${r.damage ? ` · ${r.damage} damaged` : ''}`,
      ...(r.dropped ? ['😕 They won\'t book again for now'] : []),
    ],
  };
}

/** Real seconds as "3 min 20 s". */
function minutes(s: number): string {
  const t = Math.round(s), m = Math.floor(t / 60), sec = t % 60;
  return m ? `${m} min${sec ? ` ${sec} s` : ''}` : `${sec} s`;
}

// ---------------------------------------------------------------------------------------------- the page

function make(tag: string, cls: string, parent: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  parent.appendChild(e);
  return e;
}

/**
 * A TAP that answers as the finger lands, even while another finger holds the MOVE stick (a phone sends no `click`
 * for a second finger's tap). Copied from GDM's `tapButton` (vendor/gdm/src/ui/hud.ts, GDM commit c07b6b0;
 * Joshua, 2026-11-17: "While moving holding the joystick forward, I can't switch between cameras"): the phone's own
 * click that follows a one-finger tap is ignored, a click with no finger behind it (the keyboard) is answered.
 */
function tapButton(button: HTMLElement, tap: () => void): void {
  let answeredAt = -Infinity;
  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    answeredAt = performance.now();
    event.stopPropagation(); // (a tap on our piece never also turns the camera)
    tap();
  });
  button.addEventListener('click', (event) => {
    if (event.detail === 0 && performance.now() - answeredAt > 700) tap();
  });
}
