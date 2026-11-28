// ============================================================================
// wallet.ts: THE MONEY (contracts.ts `Wallet`), and a short LEDGER of where it came from and went.
//
// One purse for now (the business's and the couple's are kept apart later: DEVELOPMENT_PLAN.md B, "personal fleet and
// business fleet kept apart"). Every change is written in the ledger: how much (+ earned, − spent), why ("The Akanas'
// lawn", "Gas push mower") and when (game hours, from the clock), keeping only the latest TUNING.save.ledgerEntries
// (50): enough to show "where did my money go?", small enough to save in a blink.
//
// Money is always whole dollars and never below zero: `spend` takes it only if there is enough, so a shop can never
// leave the couple in debt by mistake.
// Saved through the SaveStore under 'wallet' (the old v0.8 money is carried in by saveStore.ts).
//
// DAY TOTALS (Phase 2, for the 📱 phone's Money tab: "today" and "this week"): the ledger keeps only 50 entries, so a
// busy week would lose its first days. So each game day's money in and out is also added up as it happens and kept
// for TUNING.save.daysKept (14) days, under 'days' in the same piece. A Phase 1 save has no 'days': they are worked out
// once from its ledger as it loads (what the ledger still holds), so nothing in the old save is lost or needs changing.
// ============================================================================

import type { SaveStore, Wallet } from '../contracts';
import { TUNING } from './tuning';

export interface LedgerEntry { readonly amount: number; readonly why: string; readonly at: number }
/** One game day's money: in (earned) and out (spent), whole dollars. */
export interface DayTotal { readonly day: number; earned: number; spent: number }
/** `days` is new in Phase 2 (missing in a Phase 1 save: worked out from the ledger). */
interface WalletSave { money: number; ledger: LedgerEntry[]; days?: DayTotal[] }

export class GameWallet implements Wallet {
  private _money = 0;
  private _ledger: LedgerEntry[] = [];
  private _days: DayTotal[] = [];
  private readonly listeners: ((money: number) => void)[] = [];

  /** `now` gives game hours (the clock), for the ledger. */
  constructor(private readonly save: SaveStore, private readonly now: () => number) {
    save.register<WalletSave>('wallet', () => ({ money: this._money, ledger: this._ledger, days: this._days }), (d) => {
      this._money = Math.max(0, Math.round(Number(d?.money) || 0));
      this._ledger = Array.isArray(d?.ledger)
        ? d.ledger.filter((e) => e && Number.isFinite(e.amount)).slice(-TUNING.save.ledgerEntries)
        : [];
      if (Array.isArray(d?.days)) {
        this._days = d.days.filter((t) => t && Number.isFinite(t.day))
          .map((t) => ({ day: Math.floor(t.day), earned: Math.max(0, Number(t.earned) || 0), spent: Math.max(0, Number(t.spent) || 0) }));
      } else {
        // (a Phase 1 save: the days added up from the ledger it kept)
        this._days = [];
        for (const e of this._ledger) this.addToDay(e.amount, e.at);
      }
      this.trimDays();
    });
  }

  get money(): number { return this._money; }
  /** The latest entries, oldest first. */
  get ledger(): readonly LedgerEntry[] { return this._ledger; }

  /**
   * Money in and out over game days `fromDay`..`toDay` (both counted; day 0 is the first). Today:
   * `totals(day, day)`; this week (the last 7 days, today too): `totals(day - 6, day)`.
   */
  totals(fromDay: number, toDay: number): { earned: number; spent: number } {
    let earned = 0, spent = 0;
    for (const t of this._days) if (t.day >= fromDay && t.day <= toDay) { earned += t.earned; spent += t.spent; }
    return { earned, spent };
  }

  /** The kept days, oldest first (the Money tab's little bars). */
  get days(): readonly DayTotal[] { return this._days; }

  private addToDay(amount: number, at: number): void {
    const day = Math.floor((Number(at) || 0) / 24);
    let t = this._days.find((d) => d.day === day);
    if (!t) { t = { day, earned: 0, spent: 0 }; this._days.push(t); this._days.sort((a, b) => a.day - b.day); }
    if (amount >= 0) t.earned += amount; else t.spent -= amount;
  }

  /** Only the latest TUNING.save.daysKept days are kept. */
  private trimDays(): void {
    if (!this._days.length) return;
    const last = this._days[this._days.length - 1].day;
    this._days = this._days.filter((t) => t.day > last - TUNING.save.daysKept);
  }

  canAfford(amount: number): boolean { return amount <= this._money; }

  spend(amount: number, why: string): boolean {
    const a = Math.round(amount);
    if (!(a >= 0) || a > this._money) return false;
    this.change(-a, why);
    return true;
  }

  earn(amount: number, why: string): void {
    const a = Math.round(amount);
    if (!(a > 0)) return;
    this.change(a, why);
  }

  onChange(listener: (money: number) => void): void { this.listeners.push(listener); }

  private change(by: number, why: string): void {
    this._money += by;
    const at = this.now();
    this._ledger.push({ amount: by, why, at });
    this.addToDay(by, at);
    this.trimDays();
    if (this._ledger.length > TUNING.save.ledgerEntries) this._ledger.splice(0, this._ledger.length - TUNING.save.ledgerEntries);
    this.save.dirty();
    for (const l of this.listeners) l(this._money);
  }
}
