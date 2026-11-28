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
import { BodyTurn, type TurnInput } from '../../vendor/gdm/src/input/bodyTurn';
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

/** Nothing to bump into yet (no houses, fences or trees): a step ends where it was asked to. */
const OPEN_GROUND: Walls = {
  move(x: number, z: number, stepX: number, stepZ: number, out: GroundPoint): GroundPoint {
    out.x = x + stepX; out.z = z + stepZ;
    return out;
  },
};

// ---- GDM's numbers, as its main.ts has them ----
/** Seconds to bend over once winded (GDM main.ts WINDED_IN). */
const WINDED_IN = 0.6;
/** Wet: fully for this long out of the water, then drying over WET_DRY (seconds; GDM main.ts). */
const WET_HOLD = 120, WET_DRY = 30;
/** Where the third-person zoom starts (GDM heroineSettings ZOOM_START_DEFAULT). */
const ZOOM_START = 0.17;
/** Their training, 0..1, until it is earned (GDM's Settings start: fitness 20, the rest 0). */
const TRAINING = { fitness: 0.2, endurance: 0, recovery: 0, strength: 0 };
/** Sound: the whole game's volume, and their breathing's (GDM SOUND_START: 80 and 70). */
const MASTER_VOLUME = 0.8, BREATH_VOLUME = 0.7;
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
}

export class Player {
  readonly rig = new CameraRig();
  private kits: Partial<Record<Who, Kit>> = {};
  /** Who is played now. */
  who: Who = 'kimberly';
  private readonly sound = new Sound();
  /** Kimberly's pregnancy chart (her look's): her belly % -> her week, for her vitals. */
  private readonly plan = new PregnancyPlan((SMITH_LOOKS.kimberly.body as { pregnancy?: unknown }).pregnancy);
  private readonly eyeAt = new THREE.Vector3();
  /** The stick's way last frame (to tell a turn right round: GDM's `turnedBack`, a pace lost). */
  private lastMoveX = 0;
  private lastMoveY = 0;
  /** Game hours that pass each real second (hunger, thirst, sleepiness...): GDM's own pace until our clock sets it. */
  gameHoursPerSecond = 6 / 3600;

  constructor(private readonly ground: (x: number, z: number) => number) {
    this.rig.groundAt = ground;
    this.rig.setZoom(ZOOM_START);
    this.sound.setVolume(MASTER_VOLUME);
  }

  /** Hand a character over to be played (once their body is made), standing at (x, z) facing `yaw`. */
  add(who: Who, body: FastHeroine, x: number, z: number, yaw: number): void {
    const motion = new PlayerMotion(OPEN_GROUND);
    motion.x = x; motion.z = z;
    const turn = new BodyTurn();
    turn.reset(yaw);
    body.setFacing?.(turn); // (a body that turns its parts apart reads its turning every frame)
    const look = SMITH_LOOKS[who].body as { model?: string; lungs?: unknown; heart?: unknown };
    const vitals = new HeroineVitals({ age: AGE[who], weeks: 0, male: who === 'mark', ...lungsOfSave(look) });
    vitals.fitness = TRAINING.fitness; vitals.endurance = TRAINING.endurance;
    vitals.recovery = TRAINING.recovery; vitals.strength = TRAINING.strength;
    this.kits[who] = {
      body, pace: new Pace(), motion, turn, turnInput: { view: 'third', look: null, move: null, hold: null, grip: false },
      vitals, limits: NO_LIMITS, windedWeight: 0, wetFor: Infinity, breath: null,
    };
    if (who === this.who) this.rig.faceAtOnce(yaw);
  }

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
      k.pace.ceiling = f.paceCap;
      if (played && turnedBack) k.pace.turnedBack();
      k.pace.step(dt, played ? push : 0, k.limits);
      // (the stick relative to the camera: up is away from it; first person, where they look)
      if (played && !drone) k.motion.update(dt, f.moveX, f.moveY, rig.mode === 'first' ? rig.yaw : rig.viewYaw, k.pace.speed);
      else k.motion.update(dt, 0, 0, k.turn.base, 0);
      // 2. WINDED: bent over through the pace's winded hold, eased in over WINDED_IN, straightened up after (GDM)
      const left = k.pace.holdLeft, rise = PACE_TUNING.windedRiseSeconds;
      k.windedWeight = left > 0 ? Math.min(1, k.pace.windedFor / WINDED_IN) * (k.pace.riseLeft >= 0 ? Math.min(1, k.pace.riseLeft / rise) : 1) : 0;
      k.body.setWinded?.(k.windedWeight, k.pace.windedCalm);
      // 3. THEIR TURNING: first person their head looks where the camera looks; otherwise it leads the way they go
      const ti = k.turnInput;
      ti.view = played ? rig.mode : 'third';
      ti.move = k.motion.heading;
      ti.look = played && rig.mode === 'first' ? rig.yaw : null;
      k.turn.step(dt, ti as TurnInput);
      if (played && rig.mode === 'first') k.turn.headPitch = rig.pitch;
      const y = this.ground(k.motion.x, k.motion.z);
      k.body.setPosition(k.motion.x, k.motion.z, y);
      k.body.setYaw(k.body.setFacing || !(played && rig.mode === 'first') ? k.turn.base : k.turn.head);
      k.body.setWalk(k.motion.speed);
      // 4. THEIR VITALS: what they just did moves them on; their body breathes by them; their pace reads them next frame
      k.vitals.gameHoursPerSecond = this.gameHoursPerSecond;
      const waterDepth = Math.max(0, SEA_Y - y);
      k.wetFor = waterDepth > 0.02 ? 0 : k.wetFor + dt;
      const wet = k.wetFor <= WET_HOLD ? 1 : Math.max(0, 1 - (k.wetFor - WET_HOLD) / WET_DRY);
      k.vitals.step(dt, { speed: k.motion.speed, firing: false, ground: { x: k.motion.x, z: k.motion.z, y }, waterDepth, wet });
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
      k.breath.update(k.vitals.reading, metres, BREATH_VOLUME);
    }
  }
}
