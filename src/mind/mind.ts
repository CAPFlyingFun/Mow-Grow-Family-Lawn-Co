// ============================================================================
// mind/mind.ts: ONE CHARACTER'S MIND: it reads their needs and feelings, scores what they could do, chooses, and runs
// the plan of what it chose through their body, step by step; and it remembers, and logs why.
//
// COPIED from GDM's mind (`Game/src/mind/mind.ts`, commit 94eec0d) and trimmed: GDM's home things (reserving a chair,
// the fridge's food, the toilet, talks asked across the house, the player's own asks) are gone; the loop, the
// commitment and the decision log are GDM's own. Joshua's brief there, section 3: read the needs and feelings, find
// what can be done, score it, choose, go there, do it, choose again; "Avoid constantly interrupting activities because
// another need changes slightly. An emergency should be able to interrupt a normal activity, but ordinary activities
// should generally be completed." Section 14: "Do not evaluate every AI decision every rendered frame. Evaluate needs
// approximately once per second... Stagger AI updates across multiple characters." So on Joshua's phone a mind costs
// a few sums a frame and a handful of scores once a second (the 55+ FPS budget: DEVELOPMENT_PLAN.md 3.5).
//
// HOW (each frame, `tick`):
//   1. their FEELINGS move on by the game time that passed (emotions.ts);
//   2. in MANUAL mode (the one you are playing) that is all;
//   3. once a second (each mind at its own moment in the second), or at once when a plan ends or fails, they DECIDE:
//      every activity scores itself (activities.ts); the best is chosen if nothing is running; if something is
//      running it is HELD TO (COMMITMENT): only an EMERGENCY stops a need half done (a meal, a drink); the work (mowing)
//      gives way to a need that beats it clearly, or a rest that does (their stamina run down); a pastime the same;
//   4. the running PLAN moves on: walk, pose, work (activities.ts Step), through the body.
// Everything chosen, switched, failed or finished goes in the DECISION LOG (memory.ts), with the scores beside it.
// ============================================================================
import type { ActivityId, ActorId, ControlMode, GameTime, NeedsSnapshot } from './types';
import type { CharacterProfile, NeedLevels } from './profile';
import type { MindBody, MindWorld } from './world';
import { Emotions, type EmotionState, type StoryPush } from './emotions';
import { Memory } from './memory';
import { trait } from './traits';
import { seededRng, seedOf, type Rng } from './random';
import { ACTIVITIES, ACTIVITY_BY_ID, ACTIVITY_SHORT, foodUrgency, levelsNow, restUrgency, waterUrgency, type ActivityDef, type Choice, type MindContext, type Step } from './activities';

/** Seconds (real) between decisions. */
const THINK_EVERY = 1;
/** A running activity gives way only to one scoring at least this ratio of it, plus this margin (GDM's). */
const SWITCH_RATIO = 1.3, SWITCH_MARGIN = 8;
/** A need must score at least this to stop the work or a pastime at all (GDM's). */
const NEED_INTERRUPTS_FROM = 55;
/** Real seconds a walk may take before it is given up as stuck; a pose, before it is given up. */
const WALK_GIVE_UP = 120, POSE_GIVE_UP = 10;
/** A need that keeps failing lets the next one in (GDM's, Joshua 2026-11-26): each failure in the last 30 game minutes x0.6. */
const FRUSTRATION_MINUTES = 30, FRUSTRATION_DAMP = 0.6;

/** What is running: the activity, its choice, its plan and where it has got to. */
interface Running {
  readonly def: ActivityDef;
  readonly choice: Choice;
  readonly steps: Step[];
  index: number;
  stepReal: number;
  stepGame: number;
  begun: boolean;
  readonly from: number;
  /** what it scored when chosen: held to (commitment) */
  readonly score: number;
}

/** Everything a debug panel shows of a mind. */
export interface MindDebug {
  readonly name: string;
  readonly mode: ControlMode;
  readonly activity: string | null;
  readonly reason: string;
  readonly step: string;
  readonly scores: readonly { readonly activity: ActivityId; readonly short: string; readonly score: number; readonly reason: string }[];
  readonly needs: NeedsSnapshot;
  readonly feel: Readonly<EmotionState>;
  readonly levels: NeedLevels;
}

const NO_NEEDS: NeedsSnapshot = { food: 0.6, water: 0.6, energy: 1, fatigue: 0, stamina: 1, mood: 0.7, asleep: false };

export class Mind {
  readonly id: ActorId;
  readonly emotions: Emotions;
  readonly memory = new Memory();
  readonly rng: Rng;
  mode: ControlMode;
  private running: Running | null = null;
  private scores: Choice[] = [];
  private thinkIn: number;
  private needsNow: NeedsSnapshot = NO_NEEDS;
  private time: GameTime = { day: 0, hour: 8, seconds: 0 };
  private lastSeconds = -1;

  constructor(
    readonly profile: CharacterProfile,
    readonly body: MindBody,
    readonly world: MindWorld,
    options: { seed?: number; mode?: ControlMode } = {},
  ) {
    this.id = profile.id;
    this.rng = seededRng(options.seed ?? seedOf(profile.id));
    this.emotions = new Emotions(profile.base);
    this.mode = options.mode ?? 'autonomous';
    // (each mind thinks at its own moment in the second: staggered)
    this.thinkIn = this.rng() * THINK_EVERY;
  }

  // ---- what others can see ------------------------------------------------------------------------------------------

  get activity(): ActivityId | null { return this.running?.def.id ?? null; }
  get choice(): Choice | null { return this.running?.choice ?? null; }
  get needs(): NeedsSnapshot { return this.needsNow; }
  /** seeing to a need: not to be bothered */
  get busy(): boolean { return this.running?.def.category === 'need'; }
  /** the step running now, in words ("mowing lot-3", "resting in the shade") */
  get doing(): string {
    const r = this.running;
    if (!r) return this.mode === 'autonomous' ? 'deciding' : 'played';
    const s = r.steps[r.index];
    return s ? s.what : r.def.label.toLowerCase();
  }
  /** "Resting in the shade: tired (stamina 22%, energy 80%)" */
  get thought(): string {
    const r = this.running;
    return r ? `${capital(this.doing)}: ${r.choice.reason}` : capital(this.doing);
  }

  // ---- control ------------------------------------------------------------------------------------------------------

  /**
   * Who drives them now (the 🔄 swap: companion.ts). Taken over by the player, whatever they were doing is stopped
   * (its `end` runs: the mower is let go, unless the companion is handing it over still held).
   */
  setMode(mode: ControlMode): void {
    if (mode === this.mode) return;
    const was = this.mode;
    this.mode = mode;
    this.memory.note(this.time, this.when(), 'mode', this.activity, `${was} -> ${mode}`);
    if (mode === 'manual' && this.running) this.stop('interrupted', 'the player took over');
    this.thinkIn = 0;
  }

  /** A STORY EVENT reaches them (later, the story stream): worries, sorrow or news, logged. */
  storyEvent(push: StoryPush, why: string): void {
    this.emotions.storyEvent(push);
    this.memory.note(this.time, this.when(), 'story', this.activity, why);
  }

  /** Think again at once. */
  wake(): void { this.thinkIn = 0; }

  // ---- each frame ---------------------------------------------------------------------------------------------------

  /** One frame: `realDt` real seconds; the game clock now; their needs now (from their vitals). */
  tick(realDt: number, time: GameTime, needs: NeedsSnapshot): void {
    const gameDt = this.lastSeconds < 0 ? 0 : Math.max(0, time.seconds - this.lastSeconds);
    this.lastSeconds = time.seconds;
    this.time = time;
    this.needsNow = needs;
    // 1. FEELINGS
    this.feel(gameDt);
    if (!this.running && this.mode === 'autonomous') this.memory.day(time.day).idleMinutes += gameDt / 60;
    // 2. THE PLAYER has them: nothing more
    if (this.mode === 'manual') return;
    // 3. DECIDE, once a second (staggered), or at once when asked
    this.thinkIn -= realDt;
    if (this.thinkIn <= 0) { this.thinkIn = THINK_EVERY; this.decide(); }
    // 4. THE PLAN moves on
    if (this.running) this.runStep(realDt, gameDt);
  }

  private feel(gameDt: number): void {
    const n = this.needsNow, lv = this.levels();
    const unmet = Math.max(foodUrgency(n.food, lv.eatBelow), waterUrgency(n.water, lv.drinkBelow), 0.7 * restUrgency(n, lv));
    const step = this.running?.steps[this.running.index];
    const work = step?.kind === 'work' ? step : null;
    const restful = work?.restful ?? (this.body.motion() === 'sit' ? 0.65 : 0.45);
    const other = this.world.other(this.id);
    const here = this.body.position();
    const near = !!other && Math.hypot(other.at.x - here.x, other.at.z - here.z) < 15;
    this.emotions.update(gameDt / 3600, {
      unmetNeeds: Math.min(1, unmet * 0.9), mood: n.mood, fear: 0,
      // (the other one out of sight, far off on another job: missed, as GDM's partner away, but gently)
      partnerAway: false,
      talking: this.running?.def.id === 'chat' && !!work,
      company: near,
      restful, enjoying: work?.enjoying ?? 0, asleep: n.asleep,
      social: Math.max(trait(this.profile.traits, 'social'), trait(this.profile.traits, 'affectionate')),
    });
  }

  /** Their levels now (Kimberly's weeks counted in). */
  levels(): NeedLevels { return levelsNow(this.profile, this.world.week()); }

  private context(): MindContext {
    return {
      id: this.id, profile: this.profile, needs: this.needsNow, feel: this.emotions.state, memory: this.memory,
      world: this.world, body: this.body, rng: this.rng,
      day: this.time.day, hour: this.time.hour, now: this.time.seconds,
      levels: this.levels(), running: this.activity,
    };
  }

  // ---- deciding -----------------------------------------------------------------------------------------------------

  private decide(): void {
    const c = this.context();
    const choices: Choice[] = [];
    for (const def of ACTIVITIES) {
      const ch = def.evaluate(c);
      if (!ch || !Number.isFinite(ch.score) || ch.score <= 0) continue;
      const failures = this.memory.failuresSince(def.id, c.now, FRUSTRATION_MINUTES);
      choices.push(failures ? { ...ch, score: ch.score * FRUSTRATION_DAMP ** failures, reason: `${ch.reason} (failed ${failures}x)` } : ch);
    }
    choices.sort((a, b) => b.score - a.score);
    this.scores = choices;
    const best = choices.find((ch) => ch.emergency) ?? choices[0];
    if (!best) return;
    const r = this.running;
    if (!r) { this.start(best, 'choose'); return; }
    // (the same activity, still the best: carry on with it; a different lawn to mow is not a reason to stop this one)
    if (best.activity === r.def.id && !best.emergency) return;
    const bestDef = ACTIVITY_BY_ID[best.activity];
    // AN EMERGENCY stops anything but another emergency
    if (best.emergency && !(r.choice.emergency && r.def.id === best.activity)) {
      if (r.choice.emergency && r.def.category === 'need') return;
      this.memory.day(this.time.day).emergencies++;
      this.stop('interrupted', `emergency: ${best.reason}`);
      this.start(best, 'emergency');
      return;
    }
    // A NEED half done is seen through
    if (r.def.category === 'need') return;
    // THE WORK, A REST OR A PASTIME gives way to what clearly beats it: a need (55 or more), a rest (their stamina run
    // down: it is a need's worth when it is that low), or anything at all when they are only pausing. A rest gives way
    // only to a need: it ends by itself once they are rested.
    // (the work and pastimes are held to what they score NOW, not when chosen: mowing appeals less as they tire, so
    //  the rest can win once they are spent; a meal or a rest is held to its first score, so it is seen through)
    const held = r.def.category === 'work' || r.def.category === 'social'
      ? Math.min(r.score, choices.find((ch) => ch.activity === r.def.id)?.score ?? 0)
      : r.score;
    const clearly = best.score >= held * SWITCH_RATIO + SWITCH_MARGIN;
    const yields = r.def.category === 'idle'
      || (bestDef.category === 'need' && best.score >= NEED_INTERRUPTS_FROM)
      || (r.def.category !== 'rest' && bestDef.category === 'rest' && best.score >= NEED_INTERRUPTS_FROM)
      || (r.def.category === 'social' && bestDef.category === 'work');
    if (clearly && yields) {
      this.memory.day(this.time.day).switches++;
      this.stop('interrupted', `${bestDef.label.toLowerCase()} came first: ${best.reason}`);
      this.start(best, 'switch');
    }
  }

  private start(choice: Choice, kind: 'choose' | 'switch' | 'emergency'): void {
    const def = ACTIVITY_BY_ID[choice.activity];
    const steps = def.plan(this.context(), choice);
    const top: Record<string, number> = {};
    for (const ch of this.scores.slice(0, 5)) top[ch.activity] = Math.round(ch.score);
    this.memory.note(this.time, this.when(), kind, def.id, `${def.label}: ${choice.reason}`, top);
    if (!steps.length) { this.memory.note(this.time, this.when(), 'fail', def.id, 'no plan'); return; }
    this.running = { def, choice, steps, index: 0, stepReal: 0, stepGame: 0, begun: false, from: this.time.seconds, score: choice.score };
    if (def.category === 'social' || def.category === 'idle') {
      const d = this.memory.day(this.time.day);
      d.pastimes[def.id] = (d.pastimes[def.id] ?? 0) + 1;
    }
  }

  // ---- running the plan ---------------------------------------------------------------------------------------------

  private runStep(realDt: number, gameDt: number): void {
    const r = this.running!;
    const step = r.steps[r.index];
    if (!step) { this.stop('finished', ''); return; }
    r.stepReal += realDt;
    r.stepGame += gameDt;
    switch (step.kind) {
      case 'go': {
        if (this.body.motion() !== 'stand' && this.body.pose('stand') !== 'ready') return;
        const status = this.body.goTo(step.to, step.within);
        if (status === 'arrived') { this.body.stopMoving(); this.next(); }
        else if (status === 'blocked') this.fail('no way there');
        else if (r.stepReal > WALK_GIVE_UP) this.fail(`stuck ${step.what}`);
        return;
      }
      case 'pose': {
        if (this.body.pose(step.motion) === 'ready') this.next();
        else if (r.stepReal > POSE_GIVE_UP) this.fail(`could not manage ${step.what}`);
        return;
      }
      case 'work': {
        const c = this.context();
        if (!r.begun) { r.begun = true; step.start?.(c); this.body.lookAt(step.look ?? null); }
        if (step.each?.(c, gameDt, realDt) === false) { step.end?.(c, false); this.fail(`${step.what} did not work`); return; }
        const timedOut = (step.gameSeconds !== undefined && r.stepGame >= step.gameSeconds) || (step.realSeconds !== undefined && r.stepReal >= step.realSeconds);
        const untilDone = step.until ? step.until(c) && r.stepReal >= (step.atLeastReal ?? 0) : false;
        const plain = !step.until && step.gameSeconds === undefined && step.realSeconds === undefined;
        if (untilDone || plain) { step.end?.(c, true); this.next(); }
        // (a step with `until` that ran out of time: given up, not finished; one with only a time: done)
        else if (timedOut) {
          if (step.until && r.def.category === 'work') { step.end?.(c, false); this.fail(`${step.what} took too long`); }
          else { step.end?.(c, true); this.next(); }
        }
        return;
      }
    }
  }

  private next(): void {
    const r = this.running!;
    r.index++;
    r.stepReal = 0;
    r.stepGame = 0;
    r.begun = false;
    if (r.index >= r.steps.length) this.stop('finished', '');
  }

  private fail(why: string): void {
    this.memory.day(this.time.day).failures++;
    // (the step's own `end` has run where it needed to; the rest of stopping is `stop`'s)
    const r = this.running;
    if (r) r.begun = false;
    this.stop('failed', why);
  }

  /** The plan ends (finished, interrupted, failed): what the step holds let go, remembered, logged. */
  private stop(how: 'finished' | 'interrupted' | 'failed', why: string): void {
    const r = this.running;
    if (!r) return;
    const step = r.steps[r.index];
    if (step?.kind === 'work' && r.begun) step.end?.(this.context(), false);
    this.body.stopMoving();
    this.body.lookAt(null);
    this.running = null;
    this.memory.did({ activity: r.def.id, from: r.from, to: this.time.seconds, how });
    this.memory.note(this.time, this.when(), how === 'finished' ? 'finish' : how === 'failed' ? 'fail' : 'interrupt', r.def.id, `${r.def.label}${why ? `: ${why}` : ''}`);
    this.thinkIn = how === 'failed' ? 0.5 : 0;
  }

  // ---- reading out --------------------------------------------------------------------------------------------------

  /** "D2 07:42" */
  when(): string {
    const m = Math.floor(this.time.hour * 60);
    return `D${this.time.day} ${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }

  debug(): MindDebug {
    const r = this.running;
    return {
      name: this.profile.name, mode: this.mode, activity: r?.def.label ?? null, reason: r?.choice.reason ?? '', step: this.doing,
      scores: this.scores.slice(0, 7).map((ch) => ({ activity: ch.activity, short: ACTIVITY_SHORT[ch.activity], score: Math.round(ch.score), reason: ch.reason })),
      needs: this.needsNow, feel: this.emotions.state, levels: this.levels(),
    };
  }

  /** What is kept between games (the plan running is not: they choose again). */
  save(): unknown {
    return { id: this.id, emotions: this.emotions.save(), memory: this.memory.save() };
  }

  load(saved: unknown): void {
    const s = saved as { emotions?: Parameters<Emotions['load']>[0]; memory?: unknown } | undefined;
    if (!s) return;
    if (s.emotions) this.emotions.load(s.emotions);
    if (s.memory) this.memory.load(s.memory);
  }
}

function capital(s: string): string { return s ? s[0].toUpperCase() + s.slice(1) : s; }
