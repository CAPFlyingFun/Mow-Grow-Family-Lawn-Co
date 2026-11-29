// ============================================================================
// player.ts: PLAYING KIMBERLY AND MARK, moved the way GDM moves its characters.
//
// Made from GDM's own pieces (copied unchanged into vendor/gdm), linked up the way GDM's main.ts links them:
//   input/pace.ts            how far the stick is pushed picks the pace (walk, jog, run, sprint: its rings), each pace
//                            reached a moment after the last; slower the further along Kimberly is (`carrying`); and
//                            WINDED: out of stamina they stop, bent over, until their breathing has calmed
//   input/playerMotion.ts    where they stand and the way they are going (the stick taken relative to the camera)
//   input/bodyTurn.ts        which way each part of them faces: the head leads, the body catches up (Joshua's bands)
//   camera/cameraRig.ts      the follow camera: drag to turn it round them, pinch or the wheel to zoom; first person too
//   vitals/heroineVitals.ts  THEIR BODY: heart, breathing, stamina, energy, stress, heat, food, water... each their own,
//                            moved on by what they do (their speed) and read back each frame: it sets what their pace
//                            may do (`limits`), how their chest and belly breathe (`setVitals`) and the winded pose
//   audio/breathSound.ts     their breathing, heard, breath by breath from their own vitals (Joshua's ElevenLabs
//                            files; quieter the farther the camera is). Kimberly has GDM's 'female' voice; Mark has
//                            none yet (as GDM's John: the male files come later)
// THE TANK AND ITS TURRET (Joshua, 2026-11-27, as GDM since v0.2.171): the stick moves them relative to where the
// camera looks, and their body turns to go that way; the camera is turned by dragging, on its own.
//
// 🔄 SWAP: the other one is played. Each keeps their own pace, place, turning and vitals (their "kit", as GDM's), so
// swapping back finds them as they were. The one not played stands where they were left, still breathing and
// recovering (their mind comes later: GDM's household minds, renamed and given lawn work).
// LATER, MOWING: their work goes into the same vitals as `speed` (GDM turns a mind's workload into a walk or jog's
// worth of effort the same way), so a long afternoon pushing a mower tires them as running does.
// ============================================================================
import * as THREE from 'three';
import { Pace, PACE_TUNING, NO_LIMITS, type PaceLimits } from '../../vendor/gdm/src/input/pace';
import { BodyTurn, wrapAngle, type TurnInput } from '../../vendor/gdm/src/input/bodyTurn';
import { PlayerMotion, type Walls } from '../../vendor/gdm/src/input/playerMotion';
import { CameraRig } from '../../vendor/gdm/src/camera/cameraRig';
import { HeroineVitals, lungsOfSave, type VitalsReading } from '../../vendor/gdm/src/vitals/heroineVitals';
import { Sound } from '../../vendor/gdm/src/audio/sound';
import { BreathSound } from '../../vendor/gdm/src/audio/breathSound';
import { PregnancyPlan, weekText } from '../../vendor/gdm/src/heroine/pregnancyPlan';
import type { GroundPoint } from '../../vendor/gdm/src/world/collision';
import type { FastHeroine } from '../../vendor/gdm/src/heroine/fast/fastHeroine';
import { SMITH_LOOKS } from '../characters/smiths';

declare const __MG_VERSION__: string;

export type Who = 'kimberly' | 'mark';

/** Nothing to bump into: a step ends where it was asked to (until the game hands in the street's walls). */
const OPEN_GROUND: Walls = {
  move(x: number, z: number, stepX: number, stepZ: number, out: GroundPoint): GroundPoint {
    out.x = x + stepX; out.z = z + stepZ;
    return out;
  },
};

/** The camera eases back behind their head this long after the last drag (seconds), at this rate (1/s). */
const BACK_BEHIND_AFTER = 3, BACK_BEHIND_RATE = 2.5;

// ---- GDM's numbers, as its main.ts has them ----
/** Seconds to bend over once winded (GDM main.ts WINDED_IN). */
const WINDED_IN = 0.6;
/** Wet: fully for this long out of the water, then drying over WET_DRY (seconds; GDM main.ts). */
const WET_HOLD = 120, WET_DRY = 30;
/** Where the third-person zoom starts (GDM heroineSettings ZOOM_START_DEFAULT). */
const ZOOM_START = 0.17;
/** Their training, 0..1, until it is earned (GDM's Settings start: fitness 20, the rest 0; Settings -> TEST TOOLS). */
export interface Training { fitness: number; endurance: number; recovery: number; strength: number }
const TRAINING: Training = { fitness: 0.2, endurance: 0, recovery: 0, strength: 0 };
/** Sound: the whole game's volume, and their breathing's (GDM SOUND_START: 80 and 70; Settings -> SOUND). */
const MASTER_VOLUME = 0.8, BREATH_VOLUME = 0.7;
/** Riding is as much work as walking this fast (m/s) times the machine's effort (Phase 2: a starting point to tune). */
const RIDE_WORK = 1.3;
/** The sea's surface (world/ocean.ts WATER_Y): the water over the ground under them wets them. */
const SEA_Y = -0.4;
/**
 * WHO THEY ARE, TO THEIR VITALS. Their lungs and heart as their looks keep them (the builder's, read by `lungsOfSave`).
 * Their ages are GDM's for now (Blaze 28, John 32) until the story says; Mark is male (his own organs, never pregnant).
 * Breathing voices: who has one (GDM's 'female' files; Mark gets his when the male files are made).
 */
const AGE: Record<Who, number> = { kimberly: 28, mark: 32 };
const VOICE: Partial<Record<Who, string>> = { kimberly: 'female' };

/** What the player did this frame (GDM's Controls, read in main.ts): the MOVE stick or keys, the look, the zoom. */
export interface PlayInput {
  moveX: number; moveY: number;
  lookX: number; lookY: number;
  zoom: number;
  /** The TOP PACE picked over the MOVE stick (1 walk .. 4 sprint): the stick builds up to it and no further. */
  paceCap: number;
}

/** One character's own movement and body: kept through a swap. */
interface Kit {
  readonly body: FastHeroine;
  readonly pace: Pace;
  readonly motion: PlayerMotion;
  readonly turn: BodyTurn;
  readonly turnInput: { view: 'first' | 'third'; look: number | null; move: number | null; hold: number | null; grip: boolean };
  readonly vitals: HeroineVitals;
  /** What their body allowed last frame (their stamina, their share of full speed): the pace reads it. */
  limits: PaceLimits;
  /** How far bent over, winded (0..1). */
  windedWeight: number;
  /** Seconds since they were last in the water. */
  wetFor: number;
  breath: BreathSound | null;
  /** WHAT THEY ARE PUSHING (a mower: game/mower.ts), or null: it caps their pace and makes the work harder. */
  load: { topPace: number; effort: number } | null;
  /** RIDING (Phase 2: stream B's rider.ts): held here each frame (their feet on what they ride; its yaw), or null. */
  held: { x: number; y: number; z: number; yaw: number } | null;
  /** How hard riding it is on them (a mower's effort: sitting on one is lighter than walking). */
  heldEffort: number;
  /** What they are eating or drinking now (Settings -> FOOD & DRINK, GDM main.ts `eating`): millilitres still to go
   *  in, over the seconds left. */
  eating: { food: number; water: number; seconds: number };
  /** Seconds left squatting at the bathroom (Settings -> FOOD & DRINK -> Bathroom), held still; and the bowels too. */
  squatLeft: number;
  squatBowels: boolean;
  /**
   * THEIR MIND'S STICK (src/mind/companion.ts), for the one NOT played: walk the way `heading` (yaw) at `pace` (1 walk
   * .. 4 sprint), or stand (null). Read in `update` as the played one's stick is.
   */
  auto: { heading: number; pace: number; face: number | null } | null;
  /** RESTING (the home: world/home/life.ts): sitting on the sofa or the toilet, or lying asleep in bed; their vitals
   *  recover as GDM's do seated or asleep (heroineVitals.ts `seated`, `asleep`). Null: up and about. */
  rest: 'seated' | 'asleep' | null;
}

export class Player {
  /**
   * What they cannot walk through (GDM's `Walls`): open ground until the game hands in the street's (game.ts: the
   * houses, fences, hedges, trees and mailboxes D lists in each lot's `obstacles`).
   */
  walls: Walls = OPEN_GROUND;
  /**
   * WHAT THEY STAND ON THAT IS NOT THE GROUND (v0.11, the home stream; Joshua, 2026-11-28: "I wasn't able to walk up or
   * down the stairs and access the house"): the floor's height at a spot (a porch, its steps as a smooth ramp, a lanai,
   * the floor inside the home: world/lots/floors.ts and world/home), or null for the ground. Null: the ground everywhere.
   */
  floorAt: ((x: number, z: number) => number | null) | null = null;
  readonly rig = new CameraRig();
  private kits: Partial<Record<Who, Kit>> = {};
  /** Who is played now. */
  who: Who = 'kimberly';
  private readonly sound = new Sound();
  /** Kimberly's pregnancy chart (her look's): her belly % -> her week, for her vitals. */
  private readonly plan = new PregnancyPlan((SMITH_LOOKS.kimberly.body as { pregnancy?: unknown }).pregnancy);
  private readonly eyeAt = new THREE.Vector3();
  /** Where their (hidden) guns are put down: kept, never drawn. */
  private readonly gunsPutAway = new THREE.Group();
  /**
   * 🔒 FIRST PERSON CAMERA LOCK (Joshua, 2026-11-28). On: the MOVE stick drives them like a car (v0.10.4: main.ts
   * turns its left and right into the camera stick's turn of their head, and walks them ahead or back by its forward
   * and back; here it is GDM's own first person). Off: GDM's own first person with the stick moving them across the
   * view. The 🔒 button: GDM's AUTO / MANUAL rail button, in first person (main.ts).
   */
  cameraLock = true;
  /** Seconds since the camera was last dragged (BACK_BEHIND_AFTER). */
  private sinceLook = 0;
  /** The stick's way last frame (to tell a turn right round: GDM's `turnedBack`, a pace lost). */
  private lastMoveX = 0;
  private lastMoveY = 0;
  /** Game hours that pass each real second (hunger, thirst, sleepiness...): Settings -> WORLD -> Game speed (6x). */
  gameHoursPerSecond = 6 / 3600;
  /** Their breathing's loudness, 0..1 (Settings -> SOUND -> Breathing volume: read every frame, as GDM). */
  breathVolume = BREATH_VOLUME;
  /** The first-person eye moved forward and up from her eyes, metres (Settings -> CAMERA: read every frame, as GDM). */
  eyeForward = 0;
  eyeHigher = 0;
  /** Their training (Settings -> TEST TOOLS): both of them, until it is earned. */
  private training: Training = { ...TRAINING };

  constructor(private readonly ground: (x: number, z: number) => number) {
    // (the camera kept above the floor too: on the porch or inside, not just above the ground under the house)
    this.rig.groundAt = (x, z) => this.standY(x, z);
    // THE DRONE flies anywhere near them (GDM keeps it within 70 m of the map's middle, its dome city: here the middle
    // of the island is 22 km away, so it was pulled under the ground there: Joshua, 2026-11-28, "underground, lol")
    this.rig.droneLimit = Infinity;
    this.rig.setZoom(ZOOM_START);
    this.sound.setVolume(MASTER_VOLUME);
  }

  /** Hand a character over to be played (once their body is made), standing at (x, z) facing `yaw`. */
  add(who: Who, body: FastHeroine, x: number, z: number, yaw: number): void {
    // (their walls go through `this.walls`, so the game can hand in the street's houses, fences and trees later)
    const motion = new PlayerMotion({ move: (x0, z0, sx, sz, out) => this.walls.move(x0, z0, sx, sz, out) });
    motion.x = x; motion.z = z;
    const turn = new BodyTurn();
    turn.reset(yaw);
    body.setFacing?.(turn); // (a body that turns its parts apart reads its turning every frame)
    // NO GUNS IN THEIR HANDS (GDM's bodies start holding Blaze's two pistols, hidden here): put down, out of the world,
    // so their hands are free to hold a mower's handle (and anything else later) and their arms hang naturally
    if (body.hands) for (const hand of ['left', 'right'] as const) if (body.hands.hasGun(hand)) body.hands.releaseGun(hand, this.gunsPutAway);
    const look = SMITH_LOOKS[who].body as { model?: string; lungs?: unknown; heart?: unknown };
    const vitals = new HeroineVitals({ age: AGE[who], weeks: 0, male: who === 'mark', ...lungsOfSave(look) });
    this.train(vitals);
    this.kits[who] = {
      body, pace: new Pace(), motion, turn, turnInput: { view: 'third', look: null, move: null, hold: null, grip: false },
      vitals, limits: NO_LIMITS, windedWeight: 0, wetFor: Infinity, breath: null, load: null, held: null, heldEffort: 0, eating: { food: 0, water: 0, seconds: 0 },
      squatLeft: 0, squatBowels: false, auto: null, rest: null,
    };
    if (who === this.who) this.rig.faceAtOnce(yaw);
  }

  private train(v: HeroineVitals): void {
    v.fitness = this.training.fitness; v.endurance = this.training.endurance;
    v.recovery = this.training.recovery; v.strength = this.training.strength;
  }

  // ---- SETTINGS (GDM's rows, wired as GDM's main.ts does: main.ts `onGraphicsChange`) ----
  /** SOUND -> Master volume, 0..1. */
  setVolume(v: number): void { this.sound.setVolume(v); }
  /** TEST TOOLS -> Fitness, Endurance, Recovery, Strength (0..1): both of them. */
  setTraining(t: Training): void {
    this.training = { ...t };
    for (const k of Object.values(this.kits)) if (k) this.train(k.vitals);
  }
  /** Paused (the phone held upright: GDM's pauseMenu.ts): the sound stops with the game and carries on with it. */
  setPaused(on: boolean): void { this.sound.setPaused(on); }
  /** TEST TOOLS -> Get wet: the one played soaked (shiny skin for 2 minutes, then drying: GDM `wet`). */
  soak(): void {
    const k = this.kits[this.who];
    if (!k) return;
    k.body.soakSkin?.();
    k.wetFor = 0;
  }
  /** FOOD & DRINK: the one played eats and drinks this much (mL), evenly over these seconds (GDM main.ts `intake`). */
  eat(food: number, water: number, seconds: number): void {
    const e = this.kits[this.who]?.eating;
    if (!e) return;
    e.food += food; e.water += water;
    e.seconds = Math.max(e.seconds, 0) + seconds;
  }
  /** FOOD & DRINK -> Make hungry / thirsty / tired, Need to go (#2): the one played (GDM main.ts `intake`). */
  setNeed(need: 'hungry' | 'thirsty' | 'tired' | 'needToGo' | 'needToGo2'): void {
    const v = this.kits[this.who]?.vitals;
    if (!v) return;
    if (need === 'hungry') v.setFoodBar(0.25);
    else if (need === 'thirsty') v.setWaterBar(0.25);
    else if (need === 'needToGo') v.setBladder(350);
    else if (need === 'needToGo2') v.setRectum(200);
    else v.setEnergy(0.1);
  }
  /**
   * FOOD & DRINK -> Bathroom: the one played squats where they stand (GDM's squat, where no toilet fits) for as long as
   * their visit takes (GDM's `bathroomVisit`: 12 s with the bowels to go, else 5 s), held still, then emptied
   * (`relieve`).
   */
  bathroom(): void {
    const k = this.kits[this.who];
    if (!k || k.squatLeft > 0) return;
    const visit = k.vitals.bathroomVisit();
    k.squatLeft = visit.seconds;
    k.squatBowels = visit.bowels;
    k.body.squatFor?.(visit.seconds);
  }
  /** FOOD & DRINK -> Sleep 8 hours: both sleep through it where they stand (GDM, until there are beds). */
  sleep(gameHours: number): void {
    for (const k of Object.values(this.kits)) k?.vitals.passTime(gameHours, true);
  }

  /** WHERE THE ONE PLAYED IS (the game's jobs read it): their spot, the way their body faces, their speed. */
  spot(): { who: Who; x: number; z: number; yaw: number; speed: number } | null {
    const k = this.kits[this.who];
    return k ? { who: this.who, x: k.motion.x, z: k.motion.z, yaw: k.turn.base, speed: k.motion.speed } : null;
  }

  // ---- THE ONE NOT PLAYED, moved by their mind (src/mind/companion.ts: DEVELOPMENT_PLAN.md F) ----
  /** Walk them the way `heading` at `pace` (1 walk .. 4 sprint), or stand (null): their own pace builds to it. */
  /** The mind walks them: `heading` the way to go, `pace`, and `face` the way to keep facing (pulling a mower back). */
  steer(who: Who, heading: number | null, pace: number, face: number | null = null): void {
    const k = this.kits[who];
    if (k) k.auto = heading === null ? null : { heading, pace, face };
  }
  /** Put them here facing `yaw`, at once (taking hold of a mower squarely; stepping round it as it turns on the spot). */
  put(who: Who, x: number, z: number, yaw: number): void {
    const k = this.kits[who];
    if (!k) return;
    // (through their walls, as a step would be: their mind's turn of a mower set them down inside a fence, v0.10.6)
    const to = this.walls.move(k.motion.x, k.motion.z, x - k.motion.x, z - k.motion.z, { x: 0, z: 0 });
    k.motion.x = to.x; k.motion.z = to.z;
    k.turn.reset(yaw);
  }
  /** Where one of them is (either one, played or not). */
  whereOf(who: Who): { x: number; z: number; yaw: number; speed: number } | null {
    const k = this.kits[who];
    return k ? { x: k.motion.x, z: k.motion.z, yaw: k.turn.base, speed: k.motion.speed } : null;
  }
  /** One of them's vitals now (their mind reads their needs from it: mind/bridge.ts). */
  readingOf(who: Who): VitalsReading | null { return this.kits[who]?.vitals.reading ?? null; }
  /** One of them eats and drinks this much (mL) over these seconds (as `eat`, for either one). */
  eatFor(who: Who, food: number, water: number, seconds: number): void {
    const e = this.kits[who]?.eating;
    if (!e) return;
    e.food += food; e.water += water;
    e.seconds = Math.max(e.seconds, 0) + seconds;
  }

  /** Where one of them is (played or not), or null before their body is made: the phone's map shows both. */
  spotOf(who: Who): { who: Who; x: number; z: number; yaw: number } | null {
    const k = this.kits[who];
    return k ? { who, x: k.motion.x, z: k.motion.z, yaw: k.turn.base } : null;
  }

  /** One of them's body (for their hands: game/game.ts holds the mower's handle with them). */
  bodyOf(who: Who): FastHeroine | null { return this.kits[who]?.body ?? null; }

  /** Give one of them something to push (a mower's top pace and effort), or take it away (null). */
  setLoad(who: Who, load: { topPace: number; effort: number } | null): void {
    const k = this.kits[who];
    if (k) k.load = load;
  }

  /**
   * RIDING (Phase 2, stream B: src/game/mowers/rider.ts): hold one of them at `pose` (their feet on what they ride, world,
   * y their floor there; its yaw) at once and every frame until let go; null: they walk again from where they were last
   * held. While held the stick does not move them (main.ts gives it to what they drive), their body faces the machine's
   * way, and riding works their body as `effort` says (a mower's: under 1, sitting is lighter than walking).
   */
  hold(who: Who, pose: { x: number; y: number; z: number; yaw: number } | null, effort = 0.6): void {
    const k = this.kits[who];
    if (!k) return;
    k.held = pose ? { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw } : null;
    k.heldEffort = effort;
    if (!pose) return;
    // (at once, too: game.update runs after player.update, before their bodies are drawn, so there is no frame's lag)
    k.motion.x = pose.x; k.motion.z = pose.z;
    k.turn.reset(pose.yaw);
    k.body.setPosition(pose.x, pose.z, pose.y);
    k.body.setYaw(pose.yaw);
  }

  /** The height they stand at, at (x, z): the floor there (`floorAt`) if there is one, else the ground (v0.11). */
  standY(x: number, z: number): number {
    const f = this.floorAt?.(x, z);
    return f === null || f === undefined ? this.ground(x, z) : f;
  }

  /** RESTING (the home, v0.11): seated or asleep (their vitals recover so), or up and about (null). */
  setRest(who: Who, rest: 'seated' | 'asleep' | null): void {
    const k = this.kits[who];
    if (k) k.rest = rest;
  }

  /** One of them's vitals (the home's toilet empties them through it: `bathroomVisit`, `relieve`; v0.11). */
  vitalsOf(who: Who): HeroineVitals | null { return this.kits[who]?.vitals ?? null; }

  /** Kimberly's week now (0 not pregnant), for what she may still do (game/mower.ts `pregnantUntilWeek`). */
  get kimberlyWeek(): number { return this.kits.kimberly?.vitals.weeksPregnant ?? 0; }

  /** Has this one been handed over yet? */
  has(who: Who): boolean { return !!this.kits[who]; }
  /** Both are here (🔄 can swap). */
  get both(): boolean { return !!this.kits.kimberly && !!this.kits.mark; }
  /** The one played now has a body. */
  get ready(): boolean { return !!this.kits[this.who]; }

  /** 🔄 Play the other one (the camera goes to them, facing the way they face). */
  swap(): void {
    const other: Who = this.who === 'kimberly' ? 'mark' : 'kimberly';
    const k = this.kits[other];
    if (!k) return;
    this.kits[this.who]?.body.setFirstPerson(false); // (the one left is seen whole again)
    this.who = other;
    this.rig.faceAtOnce(k.turn.base);
    k.body.setFirstPerson(this.rig.mode === 'first');
  }

  /** 👁️ First person (their eyes) or third (behind them). */
  toggleView(): void {
    this.rig.setMode(this.rig.mode === 'third' ? 'first' : 'third');
    // (first person: their own head is hidden from their eyes, as GDM's `applyView`)
    this.kits[this.who]?.body.setFirstPerson(this.rig.mode === 'first');
  }

  /** The ring the thumb is in now (GDM's HUD `setPace` lights it). */
  get paceRing(): number { return this.kits[this.who]?.pace.ring ?? 0; }
  /** The one played is winded (out of stamina, bent over): the MOVE stick's lock lets go (GDM). */
  get winded(): boolean { return (this.kits[this.who]?.pace.holdLeft ?? 0) > 0; }

  /** The pace's name now ('' standing; 'Winded' while bent over), for the readout. */
  get paceName(): string { return this.kits[this.who]?.pace.name ?? ''; }

  /** Kimberly's belly as words: "not pregnant", or the percent and the week it stands for (GDM's `bellyText`). */
  bellyText(belly: number, pregnant: boolean): string {
    return pregnant ? `${belly}% · ${weekText(this.plan.weekFor(belly))}` : 'Not pregnant';
  }

  /** What the vitals panel shows (GDM's VitalsPanel.show): the played one's reading, speed, her week, winded. */
  panel(): { reading: VitalsReading; speed: number; week: number | null; winded: boolean } | null {
    const k = this.kits[this.who];
    if (!k) return null;
    const weeks = k.vitals.weeksPregnant;
    return { reading: k.vitals.reading, speed: k.motion.speed, week: weeks > 0 ? weeks : null, winded: k.pace.holdLeft > 0 };
  }

  /** Each frame: move the played one by the stick, keep the other standing, step both bodies' vitals, place the camera. */
  update(dt: number, f: PlayInput, kimberlyBelly: number, pregnant: boolean): void {
    const rig = this.rig;
    rig.applyLook(f.lookX, f.lookY);
    // BEHIND THEM, ON ITS OWN (Joshua, 2026-11-28: follow and shoulder "lock directly behind the player and link to the
    // head ... manual camera override but after 3s, will default back behind"): a drag turns the camera; BACK_BEHIND_AFTER
    // seconds after the last drag it eases round behind their head again.
    if (f.lookX || f.lookY) this.sinceLook = 0; else this.sinceLook += dt;
    const behindOf = this.kits[this.who];
    if (behindOf && rig.mode === 'third' && (rig.style === 'follow' || rig.style === 'shoulder') && this.sinceLook > BACK_BEHIND_AFTER) {
      rig.yaw += wrapAngle(behindOf.turn.head - rig.yaw) * (1 - Math.exp(-dt * BACK_BEHIND_RATE));
    }
    if (rig.mode === 'third' && f.zoom) rig.applyZoom(f.zoom);
    // THE DRONE CAMERA (a camera style: CAM on the right): the stick flies the camera and they stand (GDM)
    const drone = rig.mode === 'third' && rig.style === 'drone';
    rig.droneStick.x = drone ? f.moveX : 0;
    rig.droneStick.y = drone ? f.moveY : 0;
    const push = drone ? 0 : Math.min(1, Math.hypot(f.moveX, f.moveY));
    // (turning right round, the stick pointing more than about 120 degrees from where it pointed: a pace lost: GDM)
    let turnedBack = false;
    if (push > PACE_TUNING.ringsFrom[0]) {
      const x = f.moveX / push, y = f.moveY / push;
      turnedBack = x * this.lastMoveX + y * this.lastMoveY < -0.5;
      this.lastMoveX = x; this.lastMoveY = y;
    }
    for (const who of ['kimberly', 'mark'] as const) {
      const k = this.kits[who];
      if (!k) continue;
      const played = who === this.who;
      // HER PREGNANCY, to her pace and her vitals, only while it is on (GDM: "not pregnant: her belly is only her
      // shape, and does not slow her"). How far along: 0 at her START, 1 at her BIGGEST (her own chart: GDM's arc).
      if (who === 'kimberly') {
        k.pace.carrying = pregnant ? Math.min(1, Math.max(0, (kimberlyBelly - this.plan.start) / Math.max(1, this.plan.biggest - this.plan.start))) : 0;
        k.vitals.setWeeks(pregnant ? this.plan.weekFor(kimberlyBelly) : 0); // (does nothing if unchanged)
      }
      // 1. THEIR PACE (from what their body allowed last frame: GDM's order), up to the TOP PACE, then where it takes them
      // (pushing a mower: no faster than it can be pushed: GDM's TOP PACE, lowered)
      // (the one not played: their mind's stick, `auto`, at its own pace)
      const auto = played ? null : k.auto;
      const cap = auto ? auto.pace : f.paceCap;
      k.pace.ceiling = k.load ? Math.min(cap, k.load.topPace) : cap;
      if (played && turnedBack) k.pace.turnedBack();
      // (squatting at the bathroom: held still until they are done, then emptied)
      const squatting = k.squatLeft > 0;
      if (squatting) { k.squatLeft -= dt; if (k.squatLeft <= 0) { k.squatLeft = 0; k.vitals.relieve(k.squatBowels); } }
      k.pace.step(dt, squatting ? 0 : played ? push : auto ? 1 : 0, k.limits);
      // (the stick relative to the camera: up is away from it; first person, where they look)
      const ahead = rig.mode === 'first' ? rig.yaw : rig.viewYaw;
      if (played && !drone && !squatting && !k.held) k.motion.update(dt, f.moveX, f.moveY, ahead, k.pace.speed);
      else if (auto && !squatting && !k.held) k.motion.update(dt, 0, 1, auto.heading, k.pace.speed); // (stick up, "ahead" = their way)
      else k.motion.update(dt, 0, 0, k.turn.base, 0);
      // 2. WINDED: bent over through the pace's winded hold, eased in over WINDED_IN, straightened up after (GDM)
      const left = k.pace.holdLeft, rise = PACE_TUNING.windedRiseSeconds;
      k.windedWeight = left > 0 ? Math.min(1, k.pace.windedFor / WINDED_IN) * (k.pace.riseLeft >= 0 ? Math.min(1, k.pace.riseLeft / rise) : 1) : 0;
      k.body.setWinded?.(k.windedWeight, k.pace.windedCalm);
      // 3. THEIR TURNING: first person their head looks where the camera looks; otherwise it leads the way they go
      const ti = k.turnInput;
      // WHERE THEIR HEAD LOOKS (GDM main.ts `turnInput`):
      //   first person          where the camera looks (their head is the view)
      //   third person standing  where the camera looks (GDM, aimed by hand: turn the camera and their head turns to it,
      //                          their shoulders, belly and legs following past their head's reach: Joshua, 2026-11-28)
      //   third person moving    nothing (their head leads the way they go: the body a tank, the camera its turret)
      const moving = k.motion.heading !== null;
      ti.view = played ? rig.mode : 'third';
      ti.move = k.motion.heading;
      ti.look = !played || drone ? null : rig.mode === 'first' ? rig.yaw : moving ? null : rig.yaw;
      // (pushing a mower: their body stays square to it, their head alone turns: GDM's `grip`, as holding a rail)
      ti.grip = !!k.load;
      // (their mind pulling a mower back: they keep facing it, stepping backwards: GDM's `hold`)
      ti.hold = auto ? auto.face : null;
      k.turn.step(dt, ti as TurnInput);
      if (k.held) k.turn.reset(k.held.yaw); // (riding: facing the way the machine faces)
      if (played && rig.mode === 'first') k.turn.headPitch = rig.pitch;
      if (k.held) { k.motion.x = k.held.x; k.motion.z = k.held.z; }
      const y = k.held ? k.held.y : this.standY(k.motion.x, k.motion.z);
      k.body.setPosition(k.motion.x, k.motion.z, y);
      k.body.setYaw(k.body.setFacing || !(played && rig.mode === 'first') ? k.turn.base : k.turn.head);
      k.body.setWalk(k.motion.speed);
      // 4. THEIR VITALS: what they just did moves them on; their body breathes by them; their pace reads them next frame
      k.vitals.gameHoursPerSecond = this.gameHoursPerSecond;
      const waterDepth = Math.max(0, SEA_Y - y);
      k.wetFor = waterDepth > 0.02 ? 0 : k.wetFor + dt;
      const wet = k.wetFor <= WET_HOLD ? 1 : Math.max(0, 1 - (k.wetFor - WET_HOLD) / WET_DRY);
      // (their work: pushing a mower takes more out of them than walking does, as if they went that much faster)
      // (riding: as hard as a slow walk times the machine's effort)
      const work = k.held ? RIDE_WORK * k.heldEffort : k.motion.speed * (k.load ? k.load.effort : 1);
      k.vitals.step(dt, { speed: work, firing: false, ground: { x: k.motion.x, z: k.motion.z, y }, waterDepth, wet, seated: k.rest !== null, asleep: k.rest === 'asleep' });
      // (what they are eating or drinking goes in a little each frame, evenly over its seconds: GDM main.ts)
      const e = k.eating;
      if (e.seconds > 0) {
        const share = Math.min(1, dt / e.seconds);
        const food = e.food * share, water = e.water * share;
        k.vitals.consume(food, water);
        e.food -= food; e.water -= water; e.seconds -= dt;
        if (e.seconds <= 0) { e.food = 0; e.water = 0; e.seconds = 0; }
      }
      // (the first-person eye where Settings -> CAMERA puts it: GDM reads it every frame)
      if (played) k.body.setEyeOffset?.(this.eyeForward, this.eyeHigher);
      k.body.setWaterDepth?.(waterDepth);
      k.body.setVitals?.(k.vitals.reading);
      k.limits = k.vitals.reading;
    }
    this.playBreaths();
  }

  /** Put the camera where it belongs: call after their bodies have updated this frame (characters/couple.ts). */
  placeCamera(dt: number): void {
    const k = this.kits[this.who];
    if (k) this.rig.update(dt, k.body);
  }

  /** THEIR BREATHING, HEARD (GDM main.ts `playBreaths`): each with a voice, by the camera's distance from them. */
  private playBreaths(): void {
    if (!this.sound.start()) return; // (no Web Audio here: silent; a phone lets it play from the first touch)
    for (const who of ['kimberly', 'mark'] as const) {
      const k = this.kits[who], voice = VOICE[who];
      if (!k || !voice) continue;
      if (!k.breath) k.breath = new BreathSound(this.sound, voice, __MG_VERSION__);
      const metres = who === this.who && this.rig.mode === 'first' ? 0 : k.body.eye(this.eyeAt).distanceTo(this.rig.camera.position);
      k.breath.update(k.vitals.reading, metres, this.breathVolume);
    }
  }
}
