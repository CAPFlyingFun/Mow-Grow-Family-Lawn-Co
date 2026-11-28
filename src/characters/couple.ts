// ============================================================================
// couple.ts: THE COUPLE, KIMBERLY AND MARK SMITH (characters/smiths.ts).
//   Kimberly: her baked look, with her LIVE BODY (the Character Builder's whole hidden body run every frame: baby,
//             womb, organs, springs; only her skin is drawn: vendor/gdm/src/heroine/fast/liveBody.ts)
//   Mark:     his baked look, as GDM makes its man (GDM main.ts for John): one light detail level for his body, his
//             face and hands sharper (1 %, head 100 %, hands 15 %)
//
// Made by GDM's own code (vendor/gdm, vendor/charb: copied, never edited); their files are this game's own
// (public/heroines/, public/charb/). ONE HEAVY THING AT A TIME, as GDM learned on the iPhone (GDM v0.2.151): her
// body, then her live body, then him, a second apart (GDM's spacing, kinder to memory); the loading screen waits
// for all three (main.ts), so the game opens with them already there.
//
// FOR NOW A TEST: they stand on the home lot, or (👫 Walk them) walk a slow circle round it, and her belly can be
// set (🤰 −1% / +1%, held to keep going) to see her live body and milk follow it. Quests and the story will set her belly later.
// ============================================================================
import * as THREE from 'three';
import type { FastHeroine } from '../../vendor/gdm/src/heroine/fast/fastHeroine';
import type { LiveBody } from '../../vendor/gdm/src/heroine/fast/liveBody';
import type { BuilderRoom } from '../../vendor/gdm/src/heroine/builderRoom';
import type { DetailChoice } from '../../vendor/gdm/src/heroine/heroineSettings';
import type { TargetFps } from '../../vendor/gdm/src/heroine/fast/autoDetail';
import { KIMBERLY, KIMBERLY_START_BELLY, MARK, milkForBelly, registerSmiths } from './smiths';

/** The couple's three big loads, in order (the loading screen names them). */
export type CoupleStage = 'kimberly' | 'live' | 'mark';

export interface CoupleOptions {
  /** What their bodies are put in (main.ts's shifted world: the floating origin); the scene if not given. */
  holder?: THREE.Object3D;
  /** A pause between one big load and the next (ms). GDM found a gap like this kinder to the phone's memory. */
  gapMs?: number;
  /** Each load as it starts (done = false) and as it finishes (done = true). */
  onStage?: (stage: CoupleStage, done: boolean) => void;
  /** Kimberly's detail and the frame rate it holds (Settings -> HEROINE: GDM's Detail and Target FPS). */
  detail?: DetailChoice;
  targetFps?: TargetFps;
  /** How shiny their bare skin is, -1 dry .. 0 natural .. 1 oily (Settings -> Skin shine, GDM's `skinOilyOf`). */
  skinOily?: number;
  /** Settings -> HEROINE, chosen as they are made (GDM's FastHeroine options; changing one reloads, main.ts): her face,
   *  bust and belly kept sharp (hers only: Mark keeps his own), hair as strands, skin depth, the braid's face locks. */
  sharpParts?: boolean;
  hairStrands?: boolean;
  skinTexture?: boolean;
  faceLocks?: boolean;
  /** Her live body (the builder's hidden body: baby, kicks, milk); off, she is her baked shape only. */
  liveBody?: boolean;
}

export interface Couple {
  /** Settles once all three loads are done (or failed: their errors show in status()). */
  readonly ready: Promise<void>;
  /** what each has loaded so far, or its error (for the readout) */
  status(): string;
  /** each frame */
  update(dt: number, elapsed: number): void;
  /** walk the circle, or stand */
  setWalking(on: boolean): void;
  /** Kimberly's belly, % (her milk follows it) */
  setBelly(percent: number): void;
  readonly belly: number;
  /**
   * PREGNANCY ON OR OFF (Joshua, 2026-11-28: off by default; the belly buttons go "not pregnant" -> + -> "0 %, pregnant"
   * -> + -> 1 % ...). On her body and live body (GDM's `setPregnant`: the baby, kicks); off, her belly is her shape only.
   */
  setPregnant(on: boolean): void;
  readonly pregnant: boolean;
  /** where they stand (the middle of their circle) */
  readonly spot: THREE.Vector3;
  /** Settings -> HEROINE (GDM's rows, at once): Kimberly's detail and target frame rate (Mark keeps his own light
   *  level, as GDM's John), and both their skin's shine. */
  setDetail(detail: DetailChoice): void;
  setTargetFps(fps: TargetFps): void;
  setSkinShine(oily: number): void;
  /** Their bodies (null until made), for the player controller (player/player.ts). */
  bodies(): { kimberly: FastHeroine | null; mark: FastHeroine | null };
  /** Where each one stands while standing still (x, z) and the way they face (yaw): where play starts. */
  standing(who: 'kimberly' | 'mark'): { x: number; z: number; yaw: number };
  /** While the player controller moves them, this file only updates their bodies (no placing, no test circle). */
  driven: boolean;
}

/** How fast they walk the test circle (m/s), and how wide it is (m). */
const WALK_SPEED = 1.3, CIRCLE = 3.2;
/** GDM's belt, holsters, pouches, clips and guns: hidden on the Smiths (their names in vendor/gdm beltGear.ts, guns.ts). */
const GEAR_NAMES = new Set(['belt-and-straps', 'holster-left', 'holster-right', 'clip-pouches', 'pouch-clips', 'clip', 'placeholder-gun']);
/** The builder's milk slider (sarahLabTool.ts SARAH_LAB_FIELD.body + the body value's name). */
const MILK_SLIDER = 'sarahlab-body-milk';

export function createCouple(renderer: THREE.WebGLRenderer, scene: THREE.Scene, spot: THREE.Vector3,
                             ground: (x: number, z: number) => number, options: CoupleOptions = {}): Couple {
  const gap = () => new Promise((r) => setTimeout(r, options.gapMs ?? 1000));
  const stage = (s: CoupleStage, done: boolean) => options.onStage?.(s, done);
  registerSmiths();
  let her: FastHeroine | null = null, him: FastHeroine | null = null;
  let live: (LiveBody & { builderRoom?: BuilderRoom }) | null = null;
  let herStage = 'waiting', himStage = 'waiting', liveStage = 'waiting';
  let walking = false, angle = 0, belly = KIMBERLY_START_BELLY, pregnant = false, skinOily = options.skinOily ?? 0;
  const gear: THREE.Object3D[] = [];
  const hideGear = (root: THREE.Object3D) => root.traverse((o) => { if (GEAR_NAMES.has(o.name)) gear.push(o); });

  // Where each stands while standing still: side by side, facing the sea (east-south-east).
  const face = Math.atan2(1, 0.35); // (yaw: 0 = facing +z, south)
  const place = (body: FastHeroine, side: number) => {
    const x = spot.x - Math.cos(face) * side * 0.7, z = spot.z + Math.sin(face) * side * 0.7;
    body.setPosition(x, z, ground(x, z));
    body.setYaw(face);
    body.setWalk(0);
  };
  // (the builder's body sliders: each label [data-field] sits in a line, and the slider is the line after it)
  const setMilk = () => {
    const ui = (live?.builderRoom as (BuilderRoom & { builderUi?: HTMLElement }) | undefined)?.builderUi;
    const input = ui?.querySelector(`[data-field="${MILK_SLIDER}"]`)?.parentElement?.nextElementSibling;
    if (!(input instanceof HTMLInputElement) || input.type !== 'range') return;
    input.value = String(milkForBelly(belly));
    input.dispatchEvent(new Event('input')); // (as a finger on the slider: the room listens for this)
  };

  const ready = (async () => {
    stage('kimberly', false);
    const { createFastHeroine } = await import('../../vendor/gdm/src/heroine/fast/fastHeroine');
    const { LOOKS } = await import('../../vendor/gdm/src/heroine/looks');
    // ---- Kimberly ----
    try {
      her = await createFastHeroine({ renderer, scene, look: KIMBERLY, detail: options.detail ?? 'auto', targetFps: options.targetFps ?? 30,
        sharpParts: options.sharpParts ?? true, hairStrands: options.hairStrands ?? true, skinTexture: options.skinTexture ?? true, faceLocks: options.faceLocks ?? false,
        onProgress: (s) => { herStage = s; } });
      her.setGround?.(ground);
      her.setSkinShine?.(skinOily);
      place(her, -1);
      hideGear(her.root);
      (options.holder ?? scene).add(her.root);
      herStage = 'ready';
    } catch (e) { herStage = `error: ${e}`; console.error(e); }
    stage('kimberly', true);
    await gap();
    // ---- her live body ----
    stage('live', false);
    if (her && options.liveBody !== false) {
      try {
        const { openLiveBody } = await import('../../vendor/gdm/src/heroine/fast/liveBody');
        live = await openLiveBody(renderer, LOOKS[KIMBERLY], (s) => { liveStage = s; });
        her.attachLive(live);
        her.setLiveAwake(true);
        setMilk();
        if (belly !== KIMBERLY_START_BELLY) her.setBelly(belly);
        her.setPregnant?.(pregnant);
        liveStage = 'running';
      } catch (e) { liveStage = `error: ${e}`; console.error(e); }
    }
    stage('live', true);
    await gap();
    // ---- Mark ----
    stage('mark', false);
    try {
      him = await createFastHeroine({ renderer, scene, look: MARK, detail: 1, targetFps: 30, sharpParts: false,
        hairStrands: options.hairStrands ?? true, skinTexture: options.skinTexture ?? true, faceLocks: options.faceLocks ?? false,
        headDetail: 100, handsDetail: 15, oneLevel: true, onProgress: (s) => { himStage = s; } });
      him.setGround?.(ground);
      him.setSkinShine?.(skinOily);
      place(him, 1);
      hideGear(him.root);
      (options.holder ?? scene).add(him.root);
      himStage = 'ready';
    } catch (e) { himStage = `error: ${e}`; console.error(e); }
    stage('mark', true);
  })();

  return {
    ready,
    spot,
    driven: false,
    bodies: () => ({ kimberly: her, mark: him }),
    standing(who) {
      const side = who === 'kimberly' ? -1 : 1;
      return { x: spot.x - Math.cos(face) * side * 0.7, z: spot.z + Math.sin(face) * side * 0.7, yaw: face };
    },
    get belly() { return belly; },
    get pregnant() { return pregnant; },
    setPregnant(on) { pregnant = on; her?.setPregnant?.(on); },
    setDetail(detail) { her?.setDetail?.(detail); },
    setTargetFps(fps) { her?.setTargetFps?.(fps); },
    setSkinShine(oily) { skinOily = oily; her?.setSkinShine?.(oily); him?.setSkinShine?.(oily); },
    status() {
      const l = her?.liveInfo();
      return `Kimberly: ${herStage} · ${pregnant ? 'pregnant' : 'not pregnant'} · belly ${belly}% · milk ${milkForBelly(belly)}%` +
        `${l ? ` · live body ${l.stepMs.toFixed(1)} ms, kicks ${l.kicks}` : ` · live: ${liveStage}`}\nMark: ${himStage}`;
    },
    setWalking(on) {
      walking = on;
      if (!on && !this.driven) { if (her) place(her, -1); if (him) place(him, 1); }
    },
    setBelly(percent) {
      belly = Math.max(0, Math.min(200, Math.round(percent)));
      setMilk();               // (set on the hidden body first: its next shape reading has both)
      her?.setBelly(belly);
    },
    update(dt, elapsed) {
      if (walking && !this.driven) {
        // round the circle, one behind the other (him a little way back)
        angle += (WALK_SPEED / CIRCLE) * dt;
        const walkAt = (body: FastHeroine | null, behind: number) => {
          if (!body) return;
          const a = angle - behind;
          const x = spot.x + Math.cos(a) * CIRCLE, z = spot.z + Math.sin(a) * CIRCLE;
          body.setPosition(x, z, ground(x, z));
          body.setYaw(Math.atan2(-Math.sin(a), Math.cos(a))); // (the way round: d/da of (cos a, sin a))
          body.setWalk(WALK_SPEED);
        };
        walkAt(her, 0);
        walkAt(him, 0.9);
      }
      her?.update({ dt, elapsed });
      him?.update({ dt, elapsed });
      for (const g of gear) g.visible = false; // (GDM shows a holstered gun again each frame: kept hidden)
    },
  };
}
