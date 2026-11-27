// ============================================================================
// couple.ts: THE COUPLE, for now GDM's two characters as GDM makes them:
//   her: Blaze in her default look ('blazeSuit', GDM's first outfit choice), with her LIVE BODY
//        (the Character Builder's whole hidden body run every frame: baby, womb, organs, springs;
//        only her skin is drawn: vendor/gdm/src/heroine/fast/liveBody.ts)
//   him: John ('john'), as GDM makes him: one light detail level for his body, his face and hands sharper
//        (GDM main.ts JOHN_DETAIL 1 %, JOHN_HEAD_DETAIL 100 %, JOHN_HANDS_DETAIL 15 %)
// Their looks are GDM's defaults until Joshua shares the updated ones.
//
// Made by GDM's own code (vendor/gdm, vendor/charb: copied, never edited), their files read from GDM's live
// site (vite.config.ts). ONE HEAVY THING AT A TIME, as GDM learned on the iPhone (GDM v0.2.151): her body, then
// her live body, then him.
//
// THIS IS A PERFORMANCE TEST: they stand on the home lot, or (👫 Walk) walk a slow circle round it, so the cost
// of two bodies, one of them fully live, can be read off the screen on Joshua's phone.
// ============================================================================
import * as THREE from 'three';
import type { FastHeroine } from '../../vendor/gdm/src/heroine/fast/fastHeroine';

export interface Couple {
  /** what each has loaded so far, or its error (for the readout) */
  status(): string;
  /** each frame */
  update(dt: number, elapsed: number): void;
  /** walk the circle, or stand */
  setWalking(on: boolean): void;
  /** where they stand (the middle of their circle) */
  readonly spot: THREE.Vector3;
}

/** How fast they walk the test circle (m/s), and how wide it is (m). */
const WALK_SPEED = 1.3, CIRCLE = 3.2;

export function createCouple(renderer: THREE.WebGLRenderer, scene: THREE.Scene, spot: THREE.Vector3,
                             ground: (x: number, z: number) => number): Couple {
  let her: FastHeroine | null = null, him: FastHeroine | null = null;
  let herStage = 'waiting', himStage = 'waiting', liveStage = 'waiting';
  let walking = false, angle = 0;

  // Where each stands while standing still: side by side, facing the sea (east-south-east).
  const face = Math.atan2(1, 0.35); // (yaw: 0 = facing +z, south)
  const place = (body: FastHeroine, side: number) => {
    const x = spot.x - Math.cos(face) * side * 0.7, z = spot.z + Math.sin(face) * side * 0.7;
    body.setPosition(x, z, ground(x, z));
    body.setYaw(face);
    body.setWalk(0);
  };

  (async () => {
    const { createFastHeroine } = await import('../../vendor/gdm/src/heroine/fast/fastHeroine');
    const { LOOKS, lookKey } = await import('../../vendor/gdm/src/heroine/looks');
    // ---- her ----
    try {
      her = await createFastHeroine({ renderer, scene, look: 'blazeSuit', detail: 'auto', targetFps: 30,
        onProgress: (s) => { herStage = s; } });
      her.setGround?.(ground);
      place(her, -1);
      scene.add(her.root);
      herStage = 'ready';
    } catch (e) { herStage = `error: ${e}`; console.error(e); }
    // ---- her live body ----
    if (her) {
      try {
        const { openLiveBody } = await import('../../vendor/gdm/src/heroine/fast/liveBody');
        const live = await openLiveBody(renderer, LOOKS[lookKey('blazeSuit')], (s) => { liveStage = s; });
        her.attachLive(live);
        her.setLiveAwake(true);
        liveStage = 'running';
      } catch (e) { liveStage = `error: ${e}`; console.error(e); }
    }
    // ---- him ----
    try {
      him = await createFastHeroine({ renderer, scene, look: 'john', detail: 1, targetFps: 30, sharpParts: false,
        headDetail: 100, handsDetail: 15, oneLevel: true, onProgress: (s) => { himStage = s; } });
      him.setGround?.(ground);
      place(him, 1);
      scene.add(him.root);
      himStage = 'ready';
    } catch (e) { himStage = `error: ${e}`; console.error(e); }
  })();

  return {
    spot,
    status() {
      const live = her?.liveInfo();
      return `Blaze: ${herStage}${live ? ` · live body ${live.stepMs.toFixed(1)} ms, kicks ${live.kicks}` : ` · live: ${liveStage}`}\nJohn: ${himStage}`;
    },
    setWalking(on) {
      walking = on;
      if (!on) { if (her) place(her, -1); if (him) place(him, 1); }
    },
    update(dt, elapsed) {
      if (walking) {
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
    },
  };
}
