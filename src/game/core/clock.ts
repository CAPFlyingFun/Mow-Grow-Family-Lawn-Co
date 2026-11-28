// ============================================================================
// clock.ts: THE GAME CLOCK (contracts.ts `Clock`; GAME_DESIGN.md 6): what day it is and what time of day.
//
// Game time is one number, `hours`: game hours since the game began, which only ever goes forward. The day and the
// time of day are worked out from it (Day 0 is the first; the game begins at 7:00 am). Lawns grow by it, jobs fall due
// by it (a week is 168 of these hours), and the money's ledger is stamped with it.
//
// THREE SPEEDS (Joshua's, GAME_DESIGN.md 6; set in Settings):
//   fast      1 game hour each real minute: a day in 24 minutes (a week's lawn cycle in under 3 hours of play)
//   relaxed   a day in about an hour
//   real      Hawaiʻi time (HST, UTC−10, no daylight saving): one hour an hour, and the clock's time of day IS the time
//             in Hawaiʻi now. Switching to it moves the clock FORWARD to the next moment that matches (never back:
//             what has been done stays done), and it is kept matched as it runs.
//
// AWAY (`catchUp`): when the game opens again, or comes back from the background, time moves on by the real time
// that passed, at the mode's rate, but no more than TUNING.clock.offlineCapRealHours (8) real hours of it: the idle cap
// (GAME_DESIGN.md 6: "idle income capped at about 8 hours"). It returns how much passed, so the game can say "while
// you were away...". In Real mode the clock is matched to Hawaiʻi again afterwards (that part can be more than the cap:
// it is the clock face, not income; `cappedHours` says how much of it the cap allowed).
//
// GDM has a clock too (Game/src/core/gameClock.ts, day + second of day + a speed); this one is Mow & Grow's own, made
// for its three modes and offline time, but keeps GDM's idea: a pure class, advanced each frame by real seconds.
// Pure numbers: no page, no 3D (so node can try it).
// ============================================================================

import type { Clock, ClockMode } from '../contracts';
import { TUNING } from '../economy/tuning';

const T = TUNING.clock;

/** What the clock keeps in the save. `realAt` is when it was written (real ms): how long the game was away. */
export interface ClockSave { hours: number; mode: ClockMode; realAt: number }

/** The hour of day in Hawaiʻi (0..24) at real time `ms`. */
export function hawaiiHour(ms: number): number {
  const h = (ms / 3_600_000 + T.hstOffsetHours) % 24;
  return h < 0 ? h + 24 : h;
}

/** What passed while away. */
export interface AwayReport {
  /** Real seconds the game was away. */
  realSeconds: number;
  /** Game hours the clock moved on in all (what lawns grow by). */
  gameHours: number;
  /** Of those, the game hours the idle cap allowed (what idle income should count, later). */
  cappedHours: number;
  /** True if the cap cut the time short. */
  capped: boolean;
}

export class GameClock implements Clock {
  private _hours: number = T.startHour;
  private _mode: ClockMode = 'fast';

  /** `now` gives real time in ms (Date.now; a test hands in its own). */
  constructor(private readonly now: () => number = Date.now) {}

  get hours(): number { return this._hours; }
  get day(): number { return Math.floor(this._hours / 24); }
  get hourOfDay(): number { return this._hours - this.day * 24; }
  get hoursPerSecond(): number { return T.hoursPerSecond[this._mode]; }

  get mode(): ClockMode { return this._mode; }
  set mode(m: ClockMode) {
    if (!(m in T.hoursPerSecond)) return;
    this._mode = m;
    if (m === 'real') this.matchHawaii();
  }

  /** One frame: `realSeconds` of real time pass (the game is not paused). Returns the game hours that passed. */
  advance(realSeconds: number): number {
    if (!(realSeconds > 0)) return 0;
    const before = this._hours;
    this._hours += realSeconds * this.hoursPerSecond;
    // (frames longer than main.ts's 0.1 s cap lose a little time: Real mode catches up to Hawaiʻi as it goes)
    if (this._mode === 'real') this.matchHawaii(0.25);
    return this._hours - before;
  }

  /** Move on by `hours` game hours (a sleep, a story skip, a test). Never back. */
  skip(hours: number): void { if (hours > 0) this._hours += hours; }

  /**
   * THE GAME WAS AWAY for `realSeconds`: time moves on at this mode's rate, up to the idle cap (see the top).
   */
  catchUp(realSeconds: number): AwayReport {
    const away = Math.max(0, realSeconds);
    const counted = Math.min(away, T.offlineCapRealHours * 3600);
    const before = this._hours;
    this._hours += counted * this.hoursPerSecond;
    const cappedHours = this._hours - before;
    if (this._mode === 'real') this.matchHawaii();
    return { realSeconds: away, gameHours: this._hours - before, cappedHours, capped: counted < away };
  }

  /**
   * Real mode: move forward to the time of day it is in Hawaiʻi now. `within` (hours): only if the clock is behind by
   * no more than that (while playing, small drifts; on switching or coming back, any amount up to a day).
   */
  private matchHawaii(within = 24): void {
    const ahead = hawaiiHour(this.now()) - this.hourOfDay;
    const behind = ((ahead % 24) + 24) % 24; // (0..24: how far forward the next matching moment is)
    if (behind > 1e-6 && behind < within && behind < 23.99) this._hours += behind;
  }

  save(): ClockSave { return { hours: this._hours, mode: this._mode, realAt: this.now() }; }

  /** From the save (nothing: a new game, Day 0 at 7:00 am, Fast). Returns the real seconds since it was saved. */
  load(data: Partial<ClockSave> | undefined): number {
    const h = Number(data?.hours);
    this._hours = Number.isFinite(h) && h >= 0 ? h : T.startHour;
    const m = data?.mode;
    this._mode = m === 'fast' || m === 'relaxed' || m === 'real' ? m : 'fast';
    const at = Number(data?.realAt);
    return Number.isFinite(at) && at > 0 ? Math.max(0, (this.now() - at) / 1000) : 0;
  }

  /** "7:05 am". */
  get timeText(): string { return timeText(this.hourOfDay); }
  /** "Day 1 · 7:05 am" (shown counting from 1, as people do; `day` itself counts from 0). */
  get text(): string { return `Day ${this.day + 1} · ${this.timeText}`; }
}

/** An hour of day as "7:05 am", "12:30 pm". */
export function timeText(hourOfDay: number): string {
  const total = Math.floor(hourOfDay * 60 + 1e-6);
  const h24 = Math.floor(total / 60) % 24, m = total % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m < 10 ? '0' : ''}${m} ${h24 < 12 ? 'am' : 'pm'}`;
}

/** A length of game time in words: "45 min", "3 h 10 min", "2 days 4 h". */
export function spanText(hours: number): string {
  const mins = Math.round(hours * 60);
  if (mins < 60) return `${mins} min`;
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  if (d > 0) return `${d} day${d > 1 ? 's' : ''}${h ? ` ${h} h` : ''}`;
  return `${h} h${m ? ` ${m} min` : ''}`;
}
