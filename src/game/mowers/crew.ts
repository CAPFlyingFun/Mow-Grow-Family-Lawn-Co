// ============================================================================
// crew.ts: BOTH OF THEM AND THEIR MOWERS, THE PICKUP AND THE TRAILER, IN THE WORLD (Phase 2, 2026-11-28).
//
// Phase 1's game.ts had one mower, pushed by whoever was played. Joshua (2026-11-28): "You can either play him or her so
// she can do the larger mower and you can play him the smaller mower or the other way around": EACH OF THEM HAS THEIR
// OWN MOWER OUT (the shop's `outFor(who)`), parked side by side at the shed. This keeps them all, so game.ts only asks
// three things of it each frame (the wiring is in stream B's report):
//   crew.update(dt, played)     each one's mower: pushed (it rolls ahead of them, their hands on its grips: game.ts's
//                               own `grip()`, moved here as it was), ridden (rider.ts: sat on it, hands on its wheel or
//                               levers, the stick drives it: riding.ts) or parked; the pickup and the trailer
//                               (vehicles/); every blade's sweep handed to `cut` for the lawns
//   crew.prompt()               the word for the prompt button, for the one played, here and now (null: none of these):
//                               PUSH MOWER / LET GO · SIT (STEP ON for the stand-on) / GET OFF · DRIVE (the pickup) ·
//                               LOAD MOWER / UNLOAD (at the trailer's ramp) · HITCH / UNHITCH
//   crew.act()                  that prompt pressed (or E): done
// and `crew.driving` (the one played is driving something: main.ts sends the MOVE stick to `crew.setStick` instead of
// walking them). The one NOT played keeps their mower: a pushed one is let go (as Phase 1: their mind comes later), a
// ridden one they stay sat on (parked).
//
// Kimberly's weeks (Joshua, 2026-11-28; specs.ts `kimberlyCanUse`): any mower to 28 weeks; then powered push mowers when
// needed and the Cloud Nine to 36, riding preferred from 30 (she says so on a walk-behind); no field work from 36.
// ============================================================================
import { newRigState, rigStart, rigStep, type RigState, type WallQuery } from '../../mind/rig';
import * as THREE from 'three';
import type { GripShape } from '@charb/actor/handGrip';
import type { Hand, HeroineBody } from '../../../vendor/gdm/src/core/contracts';
import { PEOPLE, type Person } from './fleet';
import type { MowerModel } from './model';
import type { MowerShop } from './index';
import { RidingMower, type Blocked, type Sweep } from './riding';
import { Rider, type RidePose, type Rideable } from './rider';
import { isWalkBehind, kimberlyCanUse, PREFERS_RIDING_WEEK } from './specs';
import type { Vehicles } from '../vehicles/index';
import { mowerCargo, type Cargo } from '../vehicles/trailer';

/** You can take hold of a mower within this far of its handle, or get on within this far of its seat's side (metres). */
const REACH = 1.4;
/** The pickup's door, the trailer's coupler: within this far (metres). */
const DOOR_REACH = 1.6;
/** How far ahead of the one pushing it the mower rolls (model.ts HANDLE_REACH, as game.ts `reach`). */
const PUSH_REACH = 1.1;
/** Riding the pickup is this much work (as a mower's `effort`: sitting, steering). */
const DRIVING_EFFORT = 0.3;

/** What the crew needs of the player (player.ts: `hold` is the one addition, in the report's wiring). */
export interface CrewPlayer {
  spot(): { who: Person; x: number; z: number; yaw: number; speed: number } | null;
  bodyOf(who: Person): HeroineBody | null;
  setLoad(who: Person, load: { topPace: number; effort: number } | null): void;
  /** Hold one of them at a pose (their feet on what they ride, world; its yaw), or let them walk again (null). */
  hold(who: Person, pose: RidePose | null, effort?: number): void;
  readonly kimberlyWeek: number;
}

export interface CrewOptions {
  /** What the pushed mower's deck keeps clear of (stream F's walls, the same the mind mows by: v0.11.0). */
  readonly rigWalls?: WallQuery;
  readonly shop: MowerShop;
  readonly world: THREE.Object3D;
  readonly ground: (x: number, z: number) => number;
  readonly player: CrewPlayer;
  readonly notice: (text: string) => void;
  /** The blade swept this (world), as wide: cut the lawns under it (game.ts: each patch that contains it). */
  readonly cut: (x0: number, z0: number, x1: number, z1: number, width: number) => void;
  /** The corded mower's socket (by the house), world, y its height. */
  readonly socket?: { readonly x: number; readonly y: number; readonly z: number };
  /** The pickup and the trailer (vehicles/ `createVehicles`), once in. */
  readonly vehicles?: Vehicles;
  /** What can't be driven into (houses, trees: D's lots' obstacles). */
  readonly blocked?: Blocked;
}

/** One of them's mower out: its model, and its driven side if it is ridden. */
interface Out { model: MowerModel; riding: RidingMower | null }

type Act = 'PUSH MOWER' | 'LET GO' | 'SIT' | 'STEP ON' | 'GET OFF' | 'DRIVE' | 'LOAD MOWER' | 'UNLOAD' | 'HITCH' | 'UNHITCH';

export class MowerCrew {
  private readonly out: Record<Person, Out | null> = { kimberly: null, mark: null };
  private readonly riders: Partial<Record<Person, Rider>> = {};
  /** Who pushes which (each only their own). */
  private pushing: Person | '' = '';
  private readonly stick = { x: 0, y: 0 };
  private now: Act | null = null;
  /** A load waiting for its driver to get off first. */
  private loadAfter: { who: Person; cargo: Cargo } | null = null;
  // (the hands on a push mower's grips: game.ts grip(), moved here)
  // (per person: the one not played can keep hold too, their mind pushing on: stream F, v0.9.2)
  private readonly gripping: Record<Person, boolean> = { kimberly: false, mark: false };
  private readonly gripPose = { left: new THREE.Matrix4(), right: new THREE.Matrix4() };
  private readonly gAt = new THREE.Vector3();
  private readonly gAxis = new THREE.Vector3();
  private readonly gPalm = new THREE.Vector3();
  private readonly gWrap = new THREE.Vector3();
  private readonly gA = new THREE.Vector3();
  private readonly gB = new THREE.Vector3();
  private readonly at = { x: 0, z: 0 };
  private readonly pushAt = { x: 0, z: 0 };
  /** Each one's push mower and them as one rig (stream F, src/mind/rig.ts): the mower trails their turn. */
  private readonly rig: Record<Person, RigState> = { kimberly: newRigState(), mark: newRigState() };

  constructor(private readonly o: CrewOptions) {
    for (const who of PEOPLE) this.bringOut(who);
    o.shop.onTakeOut((who) => this.bringOut(who));
  }

  /** The mower this one has out (its model), or null. */
  mowerOf(who: Person): MowerModel | null { return this.out[who]?.model ?? null; }
  /** Its driven side, if it is a ridden one. */
  ridingOf(who: Person): RidingMower | null { return this.out[who]?.riding ?? null; }
  /** What this one is riding now (a mower or the pickup), or null. */
  ridingNow(who: Person): Rideable | null { return this.riders[who]?.ride ?? null; }

  /** The one played is driving something: the MOVE stick drives it (`setStick`), not their legs. */
  get driving(): boolean { const s = this.o.player.spot(); return !!s && !!this.riders[s.who]?.driving; }
  /** The MOVE stick this frame (main.ts: right and forward are +), for whatever the one played drives. */
  setStick(x: number, y: number): void { this.stick.x = x; this.stick.y = y; }

  /** The cut width of what the one played uses now (A's economy asks, for its time estimate). */
  cutWidth(who: Person): number { return this.out[who]?.model.kind.cutWidth ?? 0.45; }

  // ---------------------------------------------------------------------------------------------------- each frame

  update(dt: number, played: Person): void {
    const s = this.o.player.spot();
    // (swapped away from the one pushing: they KEEP HOLD now, and their mind pushes on (stream F, src/mind/companion.ts);
    //  swapped to someone still holding their mower: they push it on, as you play them)
    if (this.pushing && this.pushing !== played) this.pushing = '';
    if (!this.pushing && this.out[played]?.model.pushedBy === played && !this.riders[played]) {
      this.pushing = played;
      this.rig[played] = newRigState(); // (taken over from their mind: the rig starts again from where the mower is)
    }
    // ---- a pushed mower: it rolls ahead of them, their hands on its grips, it cuts ----
    const pushed = this.pushing ? this.out[this.pushing]?.model : null;
    if (s && pushed && this.pushing === s.who && !pushed.carried) {
      // THE MOWER TRAILS THEIR TURN, like a trailer (v0.11.0; Joshua, 2026-11-28: "think of it like a truck 🛻 and
      // trailer"): its handle in their hands, it swings round behind their turn within 50°, never snapping to their
      // body's way, and stops against a wall (stream F's rig.ts)
      const st = this.rig[s.who];
      if (!st.started) rigStart(st, s.x, s.z, s.yaw, pushed.yaw);
      const r = rigStep(st, s.x, s.z, s.yaw, dt, pushed.kind.style === 'selfPropelled' ? 1.5 : 1.2, this.o.rigWalls);
      this.pushAt.x = r.x; this.pushAt.z = r.z;
      pushed.clampToCord(this.pushAt);
      pushed.place(this.pushAt.x, this.pushAt.z, r.yaw, this.o.ground(this.pushAt.x, this.pushAt.z));
      this.grip(s.who, pushed);
      this.o.cut(pushed.lastX, pushed.lastZ, this.pushAt.x, this.pushAt.z, pushed.kind.cutWidth);
      pushed.lastX = this.pushAt.x; pushed.lastZ = this.pushAt.z;
    }
    // ---- what is ridden: the one played drives it with the stick; then everything rolls on ----
    const v = this.o.vehicles;
    for (const who of PEOPLE) {
      const r = this.riders[who];
      if (r?.driving && who === played) r.ride.drive(dt, this.stick.x, this.stick.y);
    }
    for (const who of PEOPLE) {
      const out = this.out[who];
      if (!out) continue;
      if (out.riding) {
        out.riding.tick(dt);
        // (its deck cuts as it rolls, ridden or coasting; nothing on a trailer)
        if (!out.riding.carried) { const w: Sweep = out.riding.sweep(); if (w.x0 !== w.x1 || w.z0 !== w.z1) this.o.cut(w.x0, w.z0, w.x1, w.z1, w.width); }
      } else out.model.tick(dt);
    }
    v?.tick(dt);
    // ---- the riders: held on what they ride (after it moved, before their bodies are drawn) ----
    for (const who of PEOPLE) {
      const r = this.riders[who];
      if (!r) continue;
      const phase = r.update(dt);
      const effort = r.ride instanceof RidingMower ? r.ride.model.kind.effort : DRIVING_EFFORT;
      if (phase === 'done') {
        this.o.player.hold(who, r.pose); // (one last frame where they stepped down, then walking again)
        this.o.player.hold(who, null);
        delete this.riders[who];
        if (this.loadAfter?.who === who) { const c = this.loadAfter.cargo; this.loadAfter = null; this.load(c); }
      } else this.o.player.hold(who, r.pose, effort);
      // (too steep: said once each time it happens, to the one driving)
      if (who === played && r.ride instanceof RidingMower) {
        if (r.ride.tooSteep && !this.steepSaid) { this.o.notice('⛰️ Too steep for this mower!'); this.steepSaid = true; }
        else if (!r.ride.tooSteep) this.steepSaid = false;
      }
    }
  }

  private steepSaid = false;

  // ------------------------------------------------------------------------------------------------------- prompt

  /** The prompt's word for the one played, here and now (null: nothing of these here). */
  prompt(): string | null {
    this.now = this.pick();
    return this.now;
  }

  private pick(): Act | null {
    const s = this.o.player.spot();
    if (!s) return null;
    const who = s.who, v = this.o.vehicles, trailer = v?.trailer ?? null;
    const r = this.riders[who];
    if (r) {
      if (!r.driving) return null;
      // riding a mower up to the trailer's ramp: LOAD MOWER (they get off, it rolls up)
      if (trailer && r.ride instanceof RidingMower && this.atRamp(r.ride) && trailer.roomFor(r.ride.length) && !trailer.busy) return 'LOAD MOWER';
      return 'GET OFF';
    }
    const mine = this.out[who];
    if (this.pushing === who && mine) {
      if (trailer && this.atRamp(mine.model) && !trailer.busy) return 'LOAD MOWER';
      return 'LET GO';
    }
    // on foot: their own mower (its handle, or its seat's side), the pickup's door, the trailer
    if (mine && !mine.model.carried) {
      if (mine.riding) {
        mine.riding.doorSpot(this.at);
        if (Math.hypot(this.at.x - s.x, this.at.z - s.z) < REACH) return mine.riding.spec.stance === 'stand' ? 'STEP ON' : 'SIT';
      } else if (mine.model.grip) {
        mine.model.handleSpot(this.at);
        if (Math.hypot(this.at.x - s.x, this.at.z - s.z) < REACH && isWalkBehind(mine.model.kind)) return 'PUSH MOWER';
      }
    }
    if (v?.pickup) {
      v.pickup.doorSpot(this.at);
      if (Math.hypot(this.at.x - s.x, this.at.z - s.z) < DOOR_REACH && !v.travel && !this.someoneIn(v.pickup)) return 'DRIVE';
    }
    if (trailer && !trailer.busy) {
      if (trailer.atRamp(s.x, s.z) && trailer.cargo.length) return 'UNLOAD';
      if (v?.pickup) {
        trailer.coupler(this.at);
        if (Math.hypot(this.at.x - s.x, this.at.z - s.z) < DOOR_REACH) {
          if (trailer.tow) return 'UNHITCH';
          if (v.hitchable()) return 'HITCH';
        }
      }
    }
    return null;
  }

  /** The prompt pressed (or E): answers whether it was one of these (game.ts then does nothing else). */
  act(): boolean {
    const s = this.o.player.spot();
    const what = this.now;
    if (!s || !what) return false;
    const who = s.who, v = this.o.vehicles, trailer = v?.trailer ?? null;
    const mine = this.out[who];
    switch (what) {
      case 'PUSH MOWER': {
        if (!mine || !this.mayUse(who, mine.model)) return true;
        this.pushing = who;
        this.rig[who] = newRigState();
        this.o.player.setLoad(who, { topPace: mine.model.kind.topPace, effort: mine.model.kind.effort });
        mine.model.pushedBy = who;
        mine.model.lastX = mine.model.x; mine.model.lastZ = mine.model.z;
        return true;
      }
      case 'LET GO': this.letGo(); return true;
      case 'SIT': case 'STEP ON': {
        if (!mine?.riding || !this.mayUse(who, mine.model)) return true;
        this.getOn(who, mine.riding);
        return true;
      }
      case 'DRIVE': if (v?.pickup) this.getOn(who, v.pickup); return true;
      case 'GET OFF': this.riders[who]?.getOff(); return true;
      case 'LOAD MOWER': {
        if (!mine) return true;
        const cargo = mowerCargo(mine.riding ?? mine.model, this.o.ground);
        if (this.riders[who]) { this.loadAfter = { who, cargo }; this.riders[who]!.getOff(); }
        else { this.letGo(); this.load(cargo); }
        return true;
      }
      case 'UNLOAD': trailer?.unload(() => this.o.notice('🛻 Off the trailer.')); return true;
      case 'HITCH': v?.hitch(); this.o.notice('🔗 Trailer hitched.'); return true;
      case 'UNHITCH': v?.unhitch(); this.o.notice('🔗 Trailer unhitched.'); return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------------------------------- inside

  /** Her weeks (specs.ts `kimberlyCanUse`): a no with her own words, or a yes (with a word from 30 weeks on foot). */
  private mayUse(who: Person, m: MowerModel): boolean {
    const week = this.o.player.kimberlyWeek;
    if (who !== 'kimberly' || week <= 0) return true;
    if (!kimberlyCanUse(m.kind, week)) {
      this.o.notice(`Kimberly: "Not at ${Math.floor(week)} weeks! Mark, your turn 😅"`);
      return false;
    }
    if (week >= PREFERS_RIDING_WEEK && isWalkBehind(m.kind)) {
      this.o.notice(`Kimberly: "${Math.floor(week)} weeks… I'd rather be riding, but this yard needs the small one 😅"`);
    }
    return true;
  }

  private getOn(who: Person, ride: Rideable): void {
    const body = this.o.player.bodyOf(who);
    if (!body || this.riders[who]) return;
    if (this.pushing === who) this.letGo();
    if (ride instanceof RidingMower) ride.blocked = this.o.blocked ?? null;
    else if ('blocked' in ride) (ride as { blocked: Blocked | null }).blocked = this.o.blocked ?? null;
    this.riders[who] = new Rider(who, body, ride, this.o.ground);
  }

  /** Is anyone in (or getting into) this? */
  private someoneIn(ride: Rideable): boolean { return PEOPLE.some((p) => this.riders[p]?.ride === ride); }

  /** A mower (its middle, or its front for a long one) at the trailer's ramp. */
  private atRamp(m: { x: number; z: number; yaw: number }): boolean {
    const t = this.o.vehicles?.trailer;
    return !!t && (t.atRamp(m.x, m.z) || t.atRamp(m.x + Math.sin(m.yaw) * 0.9, m.z + Math.cos(m.yaw) * 0.9));
  }

  private load(c: Cargo): void {
    const t = this.o.vehicles?.trailer;
    if (!t) return;
    const r = t.load(c, () => this.o.notice('🛻 On the trailer. Ready to go!'));
    this.o.notice(r.text);
  }

  private letGo(): void {
    const who = this.pushing;
    if (!who) return;
    this.o.player.setLoad(who, null);
    const m = this.out[who]?.model;
    if (m) m.pushedBy = '';
    this.release(who);
    this.rig[who] = newRigState();
    this.pushing = '';
  }

  /**
   * THEIR HANDS ON THE HANDLE: game.ts's `grip()` (Joshua, 2026-11-28: "the hands should grip around the handle and the
   * hands move the mower"), moved here unchanged but for whose mower it is: each hand reaches for its grip and closes
   * round it, as GDM's hands hold a rail (`gripPose`, `reach` the first time, then `moveReach`, `hold` the bar).
   */
  grip(who: Person, m: MowerModel): void {
    const hands = this.o.player.bodyOf(who)?.hands;
    if (!hands) return;
    const root = m.root, G = m.grip;
    root.updateMatrixWorld(true);
    const first = !this.gripping[who];
    for (const hand of ['left', 'right'] as Hand[]) {
      if (hands.hasGun(hand)) continue;
      const x = hand === 'left' ? G.x : -G.x;
      this.gAt.set(x, G.y, G.z).applyMatrix4(root.matrixWorld);
      this.gAxis.set(1, 0, 0).transformDirection(root.matrixWorld);
      this.gPalm.set(G.palm[0], G.palm[1], G.palm[2]).normalize().transformDirection(root.matrixWorld);
      this.gWrap.crossVectors(this.gPalm, this.gAxis).multiplyScalar(G.wrap);
      hands.gripPose(hand, this.gAt, this.gAxis, this.gPalm, this.gWrap, G.radius, this.gripPose[hand]);
      this.gA.set(x - G.half, G.y, G.z).applyMatrix4(root.matrixWorld);
      this.gB.set(x + G.half, G.y, G.z).applyMatrix4(root.matrixWorld);
      const shape: GripShape = { kind: 'cylinder', a: [this.gA.x, this.gA.y, this.gA.z], b: [this.gB.x, this.gB.y, this.gB.z], radius: G.radius };
      if (first) { hands.reach(hand, this.gripPose[hand], undefined, true); hands.hold(hand, shape); }
      else { hands.moveReach(hand, this.gripPose[hand]); hands.hold(hand, shape, true); }
    }
    this.gripping[who] = true;
  }

  /** This one's hands let go and come back to their own pose (public: the mind lets go for the one not played). */
  release(who: Person): void {
    if (!this.gripping[who]) return;
    const hands = this.o.player.bodyOf(who)?.hands;
    if (hands) for (const hand of ['left', 'right'] as Hand[]) { hands.hold(hand, null); hands.reach(hand, null); }
    this.gripping[who] = false;
  }

  /**
   * THIS ONE'S MOWER OUT, made and parked at their spot by the shed (a corded one plugged in at the house); the one they
   * had goes (let go of, or got off of, first). Told by the shop for each change.
   */
  private bringOut(who: Person): void {
    const old = this.out[who];
    if (old) {
      if (this.pushing === who) this.letGo();
      else if (old.model.pushedBy === who) { old.model.pushedBy = ''; this.o.player.setLoad(who, null); this.release(who); }
      const r = this.riders[who];
      if (r && r.ride === old.riding) { r.abandon(); this.o.player.hold(who, null); delete this.riders[who]; }
      // (one on the trailer comes off it with it)
      const t = this.o.vehicles?.trailer;
      if (t && old.model.carried) { const i = t.cargo.findIndex((c) => c.c.root === old.model.root); if (i >= 0) t.cargo.splice(i, 1); }
      old.model.dispose();
      this.out[who] = null;
    }
    const owned = this.o.shop.outFor(who);
    if (!owned) return;
    const model = this.o.shop.makeModel(owned);
    const p = this.o.shop.parkSpotFor(who);
    const riding = this.o.shop.makeRiding(model);
    if (riding) riding.setPose(p.x, p.z, p.yaw);
    else { model.place(p.x, p.z, p.yaw, this.o.ground(p.x, p.z)); model.lastX = p.x; model.lastZ = p.z; }
    if (this.o.socket) model.setSocket({ ...this.o.socket });
    this.o.world.add(model.root);
    this.out[who] = { model, riding };
  }
}
