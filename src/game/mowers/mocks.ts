// ============================================================================
// mocks.ts: STAND-INS for stream A's wallet and save (contracts.ts `Wallet`, `SaveStore`), so the mowers and the shop
// can be tried before A's real ones are in (DEVELOPMENT_PLAN.md 4: each stream works against the interfaces, with a
// small stand-in of its own). They keep everything in memory: nothing is saved on the phone. The game uses A's real
// ones; selftest.ts and a quick try in the browser's console use these.
// ============================================================================
import type { SaveStore, Wallet } from '../contracts';

/** A purse in memory. */
export class MemoryWallet implements Wallet {
  private value: number;
  private readonly listeners: Array<(money: number) => void> = [];
  /** What it was spent and earned on, newest last (as A's ledger will keep). */
  readonly ledger: Array<{ amount: number; why: string }> = [];

  constructor(money = 0) { this.value = money; }

  get money(): number { return this.value; }
  canAfford(amount: number): boolean { return amount <= this.value; }
  spend(amount: number, why: string): boolean {
    if (amount > this.value) return false;
    this.value -= amount;
    this.ledger.push({ amount: -amount, why });
    this.tell();
    return true;
  }
  earn(amount: number, why: string): void {
    this.value += amount;
    this.ledger.push({ amount, why });
    this.tell();
  }
  onChange(listener: (money: number) => void): void { this.listeners.push(listener); }
  private tell(): void { for (const l of this.listeners) l(this.value); }
}

/** A save in memory: `snapshot()` is what would be written, and a new store made from it reads it back (a reload). */
export class MemorySaveStore implements SaveStore {
  private readonly writers = new Map<string, () => unknown>();
  /** How many times something said it changed (selftest checks the fleet says so). */
  dirtyCount = 0;

  constructor(private readonly loaded: Record<string, unknown> = {}) {}

  register<T>(key: string, write: () => T, read: (data: T | undefined) => void): void {
    this.writers.set(key, write);
    // (the "save" is already loaded: handed over at once, as the contract says)
    read(this.loaded[key] as T | undefined);
  }
  dirty(): void { this.dirtyCount++; }

  /** Everything registered, as plain JSON (through JSON, as a real save would be). */
  snapshot(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, w] of this.writers) out[k] = w();
    return JSON.parse(JSON.stringify(out)) as Record<string, unknown>;
  }
}
