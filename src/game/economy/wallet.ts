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
// ============================================================================

import type { SaveStore, Wallet } from '../contracts';
import { TUNING } from './tuning';

export interface LedgerEntry { readonly amount: number; readonly why: string; readonly at: number }
interface WalletSave { money: number; ledger: LedgerEntry[] }

export class GameWallet implements Wallet {
  private _money = 0;
  private _ledger: LedgerEntry[] = [];
  private readonly listeners: ((money: number) => void)[] = [];

  /** `now` gives game hours (the clock), for the ledger. */
  constructor(private readonly save: SaveStore, private readonly now: () => number) {
    save.register<WalletSave>('wallet', () => ({ money: this._money, ledger: this._ledger }), (d) => {
      this._money = Math.max(0, Math.round(Number(d?.money) || 0));
      this._ledger = Array.isArray(d?.ledger)
        ? d.ledger.filter((e) => e && Number.isFinite(e.amount)).slice(-TUNING.save.ledgerEntries)
        : [];
    });
  }

  get money(): number { return this._money; }
  /** The latest entries, oldest first. */
  get ledger(): readonly LedgerEntry[] { return this._ledger; }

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
    this._ledger.push({ amount: by, why, at: this.now() });
    if (this._ledger.length > TUNING.save.ledgerEntries) this._ledger.splice(0, this._ledger.length - TUNING.save.ledgerEntries);
    this.save.dirty();
    for (const l of this.listeners) l(this._money);
  }
}
