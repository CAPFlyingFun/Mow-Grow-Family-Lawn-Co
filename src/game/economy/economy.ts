// ============================================================================
// economy.ts: THE BUSINESS, PUT TOGETHER: `createEconomy` makes the save, the clock, the money, the customers and
// their jobs, and their pieces of screen, and joins them up. The game (game.ts, the integrator's) makes one and calls
// its `update(dt)` each frame.
//
//   save      core/saveStore.ts   one saved game, 'mg.save.v2' (or the one handed in)
//   clock     core/clock.ts       Fast / Relaxed / Real Hawaiʻi time; saved under 'clock'
//   wallet    wallet.ts           the money and its ledger; saved under 'wallet'
//   jobs      jobs.ts             a customer per lot, door-knocking, weekly lawns, grading and pay; saved under 'jobs'
//   calls     calls.ts            (Phase 2) flyers in mailboxes, and customers phoning with offers; saved under 'calls'
//   ui        ui/economyUi.ts     the 📱 business phone (Jobs, Map, Money, Calls: ui/phoneUi.ts), the clock, the
//                                 job-done card (none if no `uiRoot`)
//
// PROMPTS: at a neighbour's door the prompt says KNOCK (jobs.ts), at their mailbox FLYER (calls.ts); where both could
// show (the mailbox stands ~2 m from the door's spot by the driveway) the nearer one wins. `act` does either.
//
// AWAY FROM THE GAME (GAME_DESIGN.md 6): as it opens, the clock moves on by the time since it was last saved (the
// clock's `catchUp`: at the mode's rate, capped at 8 real hours), and the game says "while you were away...". The same
// happens when the game comes back from the background (the phone locked, another app) after more than
// TUNING.clock.awayAtLeastSeconds: the frame loop only ever moves on by a tenth of a second at a time, so without this
// an hour in someone's pocket would be lost. The lawns grow by what passed, so lawns fall due as they would have.
//
// Nothing here draws in 3D or needs the page except the ui, so with `uiRoot: null` it all runs in node (the self test).
// ============================================================================

import type { ClockMode, LawnPatch, RoadNetwork, Route, SaveStore } from '../contracts';
import { LocalSaveStore } from '../core/saveStore';
import { GameClock, spanText, type AwayReport } from '../core/clock';
import { GameWallet } from './wallet';
import { Jobs, type EconomyPrompt } from './jobs';
import { Calls, type MailboxLot } from './calls';
import { TUNING } from './tuning';
import { EconomyUi } from '../ui/economyUi';
import type { MapPerson } from '../ui/mapView';

export interface EconomyOptions {
  /** The save (default: Mow & Grow's own, 'mg.save.v2' in localStorage). */
  readonly save?: SaveStore;
  /**
   * The lots on the street (D's LotProvider `lots`; mocks.ts MOCK_LOTS until then). D's own `LotDetail`s carry their
   * `mailbox`, where the FLYER prompt shows; a lot without one (the church) takes no flyer.
   */
  readonly lots: readonly MailboxLot[];
  /** GDM's notice line (hud.showNotice). */
  readonly notice: (text: string) => void;
  /** The page's HUD host (`#ui`, or its `.gd-hud`): the pieces of screen go in it. null: no screen (tests). */
  readonly uiRoot: HTMLElement | null;
  /** The cut width of the mower in use (metres): for the time a lawn should take. Default the reel mower's 0.45. */
  readonly cutWidth?: () => number;
  /** 0..1 at random (tests). */
  readonly random?: () => number;
  /** Real time, ms (tests). */
  readonly now?: () => number;
  // ---- for the 📱 phone's map (Phase 2): all optional; each can also be handed in later (`phone...` below) ----
  /** C's roads (null or missing: D's street is drawn from `streets`, or from the lots). */
  readonly roads?: RoadNetwork | null;
  /** D's street centre line(s): the Neighbourhood's `centreLine`. */
  readonly streets?: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  /** Where Kimberly and Mark are now (asked as the map draws). */
  readonly positions?: () => readonly MapPerson[];
}

export interface Economy {
  readonly save: SaveStore;
  readonly clock: GameClock;
  readonly wallet: GameWallet;
  readonly jobs: Jobs;
  readonly calls: Calls;
  readonly ui: EconomyUi | null;
  /** What passed while the game was closed (null: a new game, or not long enough to count). */
  readonly away: AwayReport | null;
  /** Settings -> Game clock. Saved. */
  setClockMode(mode: ClockMode): void;
  /** Hand in a lot's lawns (E's Grass.makeLawn, one per outline). */
  attachLawns(lotId: string, patches: readonly LawnPatch[]): void;
  /** The prompt that applies at this spot (KNOCK at a neighbour's door, FLYER at their mailbox), or null. */
  promptAt(x: number, z: number): EconomyPrompt | null;
  /** Act on a prompt (the prompt button, or E): knock, or put a flyer in. */
  act(prompt: EconomyPrompt): void;
  /** C's roads, once they exist (the phone's map draws them; its WAY THERE routes along them). */
  setRoads(roads: RoadNetwork | null): void;
  /** A route to show on the phone's map (auto-travel), with its own ETA words if it has them. null: none. */
  showRoute(route: Route | null, eta?: string): void;
  /** Something was damaged while mowing a lot ("a flower bed"). */
  recordDamage(lotId: string, what: string): void;
  /** Jump game time on (a night's sleep, a story skip): the clock moves on and the lawns grow by it. */
  skip(hours: number): void;
  /** Each frame the game is playing (not paused): `dt` real seconds. */
  update(dt: number): void;
}

export function createEconomy(o: EconomyOptions): Economy {
  const now = o.now ?? Date.now;
  const save = o.save ?? new LocalSaveStore();
  const clock = new GameClock(now);
  // ---- the clock first: everything else is stamped with its time ----
  let awaySeconds = 0;
  save.register('clock', () => clock.save(), (d) => { awaySeconds = clock.load(d as Parameters<GameClock['load']>[0]); });
  let away: AwayReport | null = null;
  if (awaySeconds >= TUNING.clock.awayAtLeastSeconds) away = clock.catchUp(awaySeconds);
  const wallet = new GameWallet(save, () => clock.hours);
  const jobs = new Jobs({ save, lots: o.lots, clock, wallet, notice: o.notice, cutWidth: o.cutWidth, random: o.random });
  const calls = new Calls({ save, clock, wallet, jobs, lots: o.lots, notice: o.notice, random: o.random });
  const ui = o.uiRoot ? new EconomyUi(o.uiRoot, clock, wallet, jobs, calls, o.lots) : null;
  if (ui) {
    if (o.roads) ui.phone.setRoads(o.roads);
    if (o.streets) ui.phone.setStreets(o.streets);
    if (o.positions) ui.phone.setPeople(o.positions);
  }
  if (away) {
    calls.away(away.gameHours); // (a call ringing when the game closed waits for the player: calls.ts)
    o.notice(awayText(away, clock.text));
    save.dirty();
  }

  // ---- coming back from the background (see the top) ----
  if (typeof document !== 'undefined' && o.uiRoot) {
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { hiddenAt = now(); return; }
      if (!hiddenAt) return;
      const s = (now() - hiddenAt) / 1000;
      hiddenAt = 0;
      if (s < TUNING.clock.awayAtLeastSeconds) return;
      const r = clock.catchUp(s);
      jobs.grow(r.gameHours);
      calls.away(r.gameHours);
      o.notice(awayText(r, clock.text));
      save.dirty();
    });
  }

  let clockSaveIn: number = TUNING.save.clockEverySeconds;
  return {
    save, clock, wallet, jobs, calls, ui, away,
    setClockMode(mode) { clock.mode = mode; save.dirty(); },
    attachLawns: (lotId, patches) => jobs.attachLawns(lotId, patches),
    promptAt(x, z) {
      // (KNOCK at the door or FLYER at the mailbox: the nearer; a tie goes to the knock)
      const k = jobs.promptAt(x, z), f = calls.promptAt(x, z);
      if (!k || !f) return k ?? f;
      return (f.metres ?? Infinity) < (k.metres ?? Infinity) ? f : k;
    },
    act(p) { if (p.kind === 'flyer') calls.drop(p.lotId); else jobs.act(p); },
    setRoads(roads) { ui?.phone.setRoads(roads); },
    showRoute(route, eta) { ui?.phone.setRoute(route, eta); },
    recordDamage: (lotId, what) => jobs.recordDamage(lotId, what),
    skip(hours) { if (hours > 0) { clock.skip(hours); jobs.grow(hours); save.dirty(); } },
    update(dt) {
      const hours = clock.advance(dt);
      jobs.update(dt, hours);
      calls.update();
      ui?.update(dt);
      // (the clock is kept every little while, even when nothing else changes: a crash loses at most that much)
      if ((clockSaveIn -= dt) <= 0) { clockSaveIn = TUNING.save.clockEverySeconds; save.dirty(); }
    },
  };
}

/** "⏰ While you were away: 3 h 10 min passed · Day 2 · 9:10 am". */
export function awayText(r: AwayReport, nowText: string): string {
  return `⏰ While you were away: ${spanText(r.gameHours)} passed${r.capped ? ' (up to 8 hours count)' : ''} · ${nowText}`;
}
