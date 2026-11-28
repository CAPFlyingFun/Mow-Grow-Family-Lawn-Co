// ============================================================================
// economyUi.ts: THE BUSINESS ON SCREEN, in GDM's look (economy.css, phone.css): its pieces inside GDM's HUD.
//
//   📱 phone    the business phone app (phoneUi.ts): its button, and the phone with its Jobs, Map, Money and Calls tabs.
//               PHASE 2 (2026-11-28): it took over Phase 1's 📋 button and job list. The button keeps the 📋 one's Edit
//               controls id (`mgJobsButton`), so where Joshua put it is where the 📱 is.
//   clock       the day and time ("Day 1 · 7:05 am"), beside the money, with the clock's mode as a sign
//               (⏩ Fast, ☕ Relaxed, 🌺 Real Hawaiʻi time).
//   job card    when a job is done: "The Akanas · ⭐⭐⭐⭐ · $27 + $4 tip", and under it how each part was judged.
//               It goes after a few seconds, or at a tap.
//
// Every piece is an element directly inside the HUD's root (`.gd-hud`), as GDM's own controls are, so the integrator
// can hand them all to GDM's Edit controls (`addControls(ECONOMY_CONTROLS)`: layoutEditor.ts) to be moved and sized.
// The words themselves are made by pure functions (here and in phoneUi.ts: no page needed, so node tries them).
// ============================================================================

import './economy.css';
import type { ClockMode, Lot } from '../contracts';
import type { GameClock } from '../core/clock';
import type { JobResult, Jobs } from '../economy/jobs';
import type { GameWallet } from '../economy/wallet';
import type { Calls } from '../economy/calls';
import { starText } from '../economy/quality';
import { PhoneUi } from './phoneUi';
import { make, tapButton } from './dom';

/**
 * The pieces, for GDM's Edit controls (layoutEditor.ts `addControls`). Phase 1's 'mgJobs' (the 📋 list) is gone: the
 * phone 'mgPhone' is a different size, so a place saved for the list would not suit it (that saved place is simply
 * never read again, as GDM does with its own retired controls).
 */
export const ECONOMY_CONTROLS = [
  { id: 'mgJobsButton', selector: '.mg-phone-btn', label: 'Business phone button (📱)' },
  { id: 'mgClock', selector: '.mg-clock', label: 'Clock (day and time)' },
  { id: 'mgPhone', selector: '.mg-phone', label: 'Business phone (Jobs, Map, Money, Calls)', whenNeeded: true },
  { id: 'mgJobCard', selector: '.mg-jobcard', label: 'Job done card', whenNeeded: true },
] as const;

/** How long the job card stays (real seconds). */
const CARD_SECONDS = 6;
/** How often the clock is looked at again (real seconds). */
const REFRESH_SECONDS = 0.25;

export class EconomyUi {
  readonly phone: PhoneUi;
  readonly clockEl: HTMLElement;
  readonly card: HTMLElement;
  private shownClock = '';
  private refreshIn = 0;
  private cardLeft = 0;

  constructor(
    root: HTMLElement,
    private readonly clock: GameClock,
    wallet: GameWallet,
    jobs: Jobs,
    calls: Calls,
    lots: readonly Lot[],
  ) {
    const layer = root.querySelector<HTMLElement>('.gd-hud') ?? root;
    this.phone = new PhoneUi(layer, { clock, wallet, jobs, calls, lots });
    this.clockEl = make('div', 'mg-clock', layer);
    this.card = make('div', 'mg-panel mg-jobcard', layer);
    this.card.hidden = true;
    this.card.innerHTML = '<div class="mg-title">The Akanas · ⭐⭐⭐⭐ · <span class="mg-money-in">$27 + $4 tip</span></div><div class="mg-lines">Job done card</div>';
    tapButton(this.card, () => { this.card.hidden = true; });
    this.card.addEventListener('pointerdown', (e) => e.stopPropagation());
    jobs.onFinished((r) => this.showCard(r));
    this.update(0);
  }

  /** Each frame (cheap: looks at the clock only REFRESH_SECONDS apart, and writes the page only if a word changed). */
  update(dt: number): void {
    this.phone.update(dt);
    if (!this.card.hidden && this.cardLeft > 0 && (this.cardLeft -= dt) <= 0) this.card.hidden = true;
    this.refreshIn -= dt;
    if (this.refreshIn > 0) return;
    this.refreshIn = REFRESH_SECONDS;
    const ct = `${MODE_SIGN[this.clock.mode]} ${this.clock.text}`;
    if (ct !== this.shownClock) { this.shownClock = ct; this.clockEl.textContent = ct; }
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
