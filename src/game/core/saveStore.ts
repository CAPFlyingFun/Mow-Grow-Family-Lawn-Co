// ============================================================================
// saveStore.ts: THE ONE SAVED GAME (contracts.ts `SaveStore`), kept on the phone in localStorage under 'mg.save.v2'.
//
// Every part of the game that has something to keep (the money, the clock, the customers; later the mowers, the
// story...) REGISTERS a piece of it under its own key:
//     save.register('wallet', () => ({ money, ledger }), (data) => { money = data?.money ?? 0; ... });
// `write` is asked for the piece whenever the game is saved; `read` is handed what was saved last time, once (straight
// away, since the save is read as the store is made). A part never touches localStorage itself.
//
// SAVING IN BATCHES: a part that changed something calls `dirty()`. The store waits a moment (TUNING.save.batchMs, 1 s)
// and then writes everything at once, so twenty coins in one second are one write, not twenty: writing localStorage
// is slow on a phone and each write stalls a frame. It also saves at once when the page is being left (`pagehide`, or
// the tab hidden: `visibilitychange`), which on an iPhone is the last moment it is sure to get.
//
// SAFE:
//   - private browsing, or a full phone: localStorage may throw; then the game still plays, it just is not kept.
//   - a broken save (bad JSON, the wrong shape): the game starts fresh, and the broken text is kept aside under
//     'mg.save.v2.broken' so nothing is lost that could be rescued by hand.
//   - pieces of the save that no part registered this time (a part from a newer version, one switched off) are kept
//     and written back as they were, never thrown away.
//   - Mow & Grow's names all start 'mg.': GDM's 'gdm.*' are never read or written (DEVELOPMENT_PLAN.md 3.2).
//
// THE OLD SAVE (v0.8, game.ts): 'mg.game.v1' held only { money, paidAt }. If there is no v2 save yet, its money is
// carried into the v2 save's 'wallet' piece, once (the v2 save exists from then on, so it is never carried twice).
// The old key is left where it is: the old game.ts reads it until the integrator takes it out.
//
// Kept apart from the page (a `Storage`-like object and the page's events are handed in), so it can be tried in node.
// ============================================================================

import type { SaveStore } from '../contracts';
import { TUNING } from '../economy/tuning';

/** This save's own key, and its version (bumped when its shape changes; `migrate` then carries the old one over). */
export const SAVE_KEY = 'mg.save.v2';
export const SAVE_VERSION = 2;
const BROKEN_KEY = 'mg.save.v2.broken';
/** The first gameplay's save (v0.8: src/game/game.ts SAVE_KEY). */
export const OLD_SAVE_KEY = 'mg.game.v1';

/** What is written: the version, when (real time, ms), and each part's piece by its key. */
export interface SaveFile {
  version: number;
  savedAt: number;
  parts: Record<string, unknown>;
}

/** All the store needs of localStorage (so a test can hand in a plain object instead). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** localStorage if this page may use it, else nothing (private browsing on some browsers throws just for asking). */
export function pageStorage(): StorageLike | null {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    s.getItem(SAVE_KEY); // (some browsers throw here, not above)
    return s;
  } catch { return null; }
}

interface Piece { write: () => unknown; read: (data: unknown) => void }

export class LocalSaveStore implements SaveStore {
  /** What was loaded (or carried over from v1): each part's piece, by key. Kept up to date with every write. */
  private parts: Record<string, unknown> = {};
  private readonly pieces = new Map<string, Piece>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the save on the phone was last written (real ms), 0 never: the clock works out time away from its own. */
  lastSavedAt = 0;
  /** True if this game's save was carried over from the old 'mg.game.v1' just now. */
  readonly migratedFromV1: boolean = false;
  /** Writes made (for tests and the readout). */
  writes = 0;
  /** There was v2 text on the phone (good or broken). */
  private hadV2 = false;

  constructor(
    private readonly storage: StorageLike | null = pageStorage(),
    /** The page, to save when it is left (pass null in tests). */
    page: { addEventListener(type: string, fn: () => void): void; visibilityState?: string } | null =
      typeof document !== 'undefined' ? document : null,
  ) {
    const loaded = this.load();
    if (loaded) { this.parts = loaded.parts; this.lastSavedAt = loaded.savedAt; }
    // (the old save is carried over only into a game that never had a v2 save: a broken v2 one is not "none")
    else if (!this.hadV2) {
      const old = this.readV1();
      if (old) {
        this.parts = old;
        this.migratedFromV1 = true;
        this.dirty(); // (written soon, so it is carried over only this once)
      }
    }
    if (page) {
      // (leaving the page, or the app sent to the background: write now; there may be no later)
      const leave = () => this.flush();
      if (typeof window !== 'undefined') window.addEventListener('pagehide', leave);
      page.addEventListener('visibilitychange', () => { if (page.visibilityState === 'hidden') leave(); });
    }
  }

  register<T>(key: string, write: () => T, read: (data: T | undefined) => void): void {
    this.pieces.set(key, { write, read: read as (data: unknown) => void });
    // (the save is already loaded: handed over at once. A part that throws on odd data is given a fresh start.)
    try { read(this.parts[key] as T | undefined); }
    catch (e) { console.warn(`[save] the '${key}' piece could not be read; starting it fresh`, e); read(undefined); }
  }

  dirty(): void {
    if (this.timer !== null) return; // (a write is already on its way: this change goes with it)
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, TUNING.save.batchMs);
  }

  /** Write everything now (also what `dirty` ends in). */
  flush(): void {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    for (const [key, piece] of this.pieces) {
      try { this.parts[key] = piece.write(); }
      catch (e) { console.warn(`[save] the '${key}' piece could not be written; its last one is kept`, e); }
    }
    const file: SaveFile = { version: SAVE_VERSION, savedAt: Date.now(), parts: this.parts };
    if (!this.storage) return;
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(file));
      this.lastSavedAt = file.savedAt;
      this.writes++;
    } catch { /* (private browsing, or the phone is full: the game plays on unsaved) */ }
  }

  /** A whole new game: every piece read again as if there were no save (Settings may offer it later). */
  reset(): void {
    this.parts = {};
    for (const piece of this.pieces.values()) piece.read(undefined);
    this.flush();
  }

  /** The v2 save, if there is a good one. A broken one is kept aside, and null returned (a fresh start). */
  private load(): SaveFile | null {
    if (!this.storage) return null;
    let raw: string | null = null;
    try { raw = this.storage.getItem(SAVE_KEY); } catch { return null; }
    if (!raw) return null;
    this.hadV2 = true;
    try {
      const f = JSON.parse(raw) as Partial<SaveFile>;
      if (!f || typeof f !== 'object' || typeof f.parts !== 'object' || f.parts === null || Array.isArray(f.parts)) throw new Error('not a save');
      // (a save from a NEWER version than this game: read what we know; its other pieces are kept, as above)
      return { version: Number(f.version) || SAVE_VERSION, savedAt: Number(f.savedAt) || 0, parts: f.parts as Record<string, unknown> };
    } catch {
      try { this.storage.setItem(BROKEN_KEY, raw); } catch { /* (nothing more to do) */ }
      console.warn('[save] the saved game could not be read: starting fresh (the old text is kept under ' + BROKEN_KEY + ')');
      return null;
    }
  }

  /** The v0.8 save, made into v2 pieces: { money } becomes the wallet's piece. */
  private readV1(): Record<string, unknown> | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(OLD_SAVE_KEY);
      if (!raw) return null;
      const old = JSON.parse(raw) as { money?: unknown; paidAt?: unknown };
      const money = Math.max(0, Math.round(Number(old.money) || 0));
      return {
        wallet: { money, ledger: money ? [{ amount: money, why: 'Carried over from the first lawns (v0.8)', at: TUNING.clock.startHour }] : [] },
      };
    } catch { return null; }
  }
}

/** A store kept only in memory (tests; or when the game should not save). */
export function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
}
