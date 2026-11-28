// ============================================================================
// travel.ts: AUTO-TRAVEL, LORDS MOBILE STYLE (Phase 2, 2026-11-28: DEVELOPMENT_PLAN.md B and GAME_DESIGN.md 8: "an ETA
// from the real drive, a 🛻 moving on the map, the new area loading meanwhile; speed-ups and recall").
//
// Given a ROUTE (contracts.ts `Route`: stream C's RoadNetwork finds it along Wailua's real roads; this file only uses
// the type), the pickup drives itself along it at TRAVEL_SPEED, the trailer following on its hitch:
//   etaSeconds     how long until it gets there: the route's metres still to go at TRAVEL_SPEED (real seconds)
//   progress       how far along, 0 (setting off) .. 1 (there): the map's 🛻 goes there (`position`)
//   speedUp(s)     skip ahead `s` seconds of the drive (speed-ups are EARNED in game, never bought: GAME_DESIGN.md 6;
//                  how many they have is stream A's, this only spends them)
//   recall()       turn round and drive back the way it came, from wherever it is (the ETA home is how far it got)
//   elapse(s)      the game was away (closed, in the background): the drive went on that long by itself, and stops
//                  at the end ("a 30-minute drive while away 6 hours simply waits at the destination", GAME_DESIGN.md 6)
//   save()/restore keep a drive in the saved game (the route is found again from its two ends: C's `route(from, to)`)
// `AutoDriver` moves the actual pickup (and its trailer) along with it each frame, steering it smoothly round the
// route's corners (it aims at a point LOOK_AHEAD metres on), so it looks driven.
// ============================================================================
import type { Route, XZ } from '../contracts';
import type { Pickup } from './pickup';
import type { Trailer } from './trailer';

// ---- TUNE HERE (guesses for Joshua to change) ----------------------------------------------------------------------
/** Auto-travel's speed (m/s): 13.4 is 30 mph, Kauaʻi's town roads (the highway is faster, the streets slower). */
export const TRAVEL_SPEED = 13.4;
/** The way it points on the map: from this far behind to this far ahead (metres). */
export const LOOK_AHEAD = 4;
/**
 * THE PICKUP STEERS ITSELF toward a point this far ahead of where the drive has got to (metres): "pure pursuit", the way
 * a driver looks down the road, not at the bumper. So it rounds a street corner on a curve a truck can drive (the route's
 * corners are sharp: the points turn 90 degrees in a few metres) and its trailer follows sanely, instead of being turned
 * on the spot.
 */
export const PURSUIT = 9;
// --------------------------------------------------------------------------------------------------------------------

export type TravelState = 'going' | 'arrived' | 'returning' | 'home';

/** A drive kept in the saved game. */
export interface TravelSave { from: XZ; to: XZ; metres: number; state: TravelState }

export class AutoTravel {
  /** Metres along the route from its start (going back, it counts down). */
  metres = 0;
  state: TravelState = 'going';
  /** Each point's distance from the start (metres), for finding a spot along it. */
  private readonly along: Float64Array;
  /** The route's length, as its own points add up (C's `metres` should agree: this one is what the points say). */
  readonly length: number;

  constructor(readonly route: Route, readonly speed = TRAVEL_SPEED) {
    const pts = route.points;
    this.along = new Float64Array(Math.max(1, pts.length));
    for (let i = 1; i < pts.length; i++) this.along[i] = this.along[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    this.length = pts.length > 1 ? this.along[pts.length - 1] : 0;
  }

  /** It is on its way (there or back). */
  get moving(): boolean { return this.state === 'going' || this.state === 'returning'; }

  /** How far along the way there it is, 0..1 (the map's 🛻). */
  get progress(): number { return this.length > 0 ? this.metres / this.length : 1; }

  /** Metres still to drive (to the end going, back to the start returning). */
  get metresLeft(): number {
    if (this.state === 'going') return this.length - this.metres;
    if (this.state === 'returning') return this.metres;
    return 0;
  }

  /** Real seconds until it arrives (there, or home after a recall). */
  get etaSeconds(): number { return this.metresLeft / this.speed; }

  /** "4:05" / "1 h 12 min": the ETA as the map shows it. */
  get etaText(): string {
    const s = Math.ceil(this.etaSeconds);
    if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /** Each frame (real seconds): it drives on. Answers true the frame it arrives (there or home). */
  tick(dt: number): boolean {
    if (!this.moving || dt <= 0) return false;
    const step = this.speed * dt;
    if (this.state === 'going') {
      this.metres = Math.min(this.length, this.metres + step);
      if (this.metres >= this.length) { this.state = 'arrived'; return true; }
    } else {
      this.metres = Math.max(0, this.metres - step);
      if (this.metres <= 0) { this.state = 'home'; return true; }
    }
    return false;
  }

  /** The game was away this long (real seconds): the drive went on, stopping at its end. */
  elapse(seconds: number): boolean { return this.tick(seconds); }

  /** A SPEED-UP: skip `seconds` of the drive at once (answers true if that got it there). */
  speedUp(seconds: number): boolean { return this.tick(seconds); }

  /** RECALL: turn round and drive back to the start from here (it can be recalled from there too: it then drives back). */
  recall(): void {
    if (this.state === 'going' || this.state === 'arrived') this.state = 'returning';
  }

  /** Where it is now along the route (world), and the way it points there (yaw, 0 = +z), going the way it goes. */
  position(out: { x: number; z: number; yaw: number }): { x: number; z: number; yaw: number } {
    this.at(this.metres, out);
    // (the way it points: from a little behind to a little ahead of it, the way it drives)
    const back = this.state === 'returning' || this.state === 'home';
    const a = this.at(Math.max(0, this.metres - LOOK_AHEAD / 2), tmpA), b = this.at(Math.min(this.length, this.metres + LOOK_AHEAD / 2), tmpB);
    let yaw = Math.atan2(b.x - a.x, b.z - a.z);
    if (back) yaw += Math.PI;
    out.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    return out;
  }

  /** The spot `m` metres along the route. */
  at(m: number, out: { x: number; z: number }): { x: number; z: number } {
    const pts = this.route.points;
    if (pts.length === 0) { out.x = 0; out.z = 0; return out; }
    if (pts.length === 1 || m <= 0) { out.x = pts[0].x; out.z = pts[0].z; return out; }
    if (m >= this.length) { const p = pts[pts.length - 1]; out.x = p.x; out.z = p.z; return out; }
    // (the segment it is on: a binary search of the distances along)
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.along[mid] <= m) lo = mid; else hi = mid; }
    const seg = this.along[hi] - this.along[lo], k = seg > 0 ? (m - this.along[lo]) / seg : 0;
    out.x = pts[lo].x + (pts[hi].x - pts[lo].x) * k;
    out.z = pts[lo].z + (pts[hi].z - pts[lo].z) * k;
    return out;
  }

  /** For the saved game: the route's two ends (to find it again), how far along, which way. */
  save(): TravelSave {
    const pts = this.route.points;
    const from = pts[0] ?? { x: 0, z: 0 }, to = pts[pts.length - 1] ?? from;
    return { from: { x: from.x, z: from.z }, to: { x: to.x, z: to.z }, metres: this.metres, state: this.state };
  }

  /** A saved drive, on the route found again from its ends (C's `route(save.from, save.to)`). */
  static restore(route: Route, save: TravelSave, speed = TRAVEL_SPEED): AutoTravel {
    const t = new AutoTravel(route, speed);
    t.metres = Math.max(0, Math.min(t.length, Number(save.metres) || 0));
    t.state = save.state === 'arrived' || save.state === 'returning' || save.state === 'home' ? save.state : 'going';
    return t;
  }
}

const tmpA = { x: 0, z: 0 }, tmpB = { x: 0, z: 0 };

/**
 * THE PICKUP, DRIVEN BY AUTO-TRAVEL: each frame the drive goes on and the pickup is put where it now is (pickup.ts
 * `autoPose`: its wheels roll and steer as if driven), the trailer following on its hitch. A long jump (a speed-up, the
 * game away) puts the trailer straight behind it at once.
 */
export class AutoDriver {
  private readonly pose = { x: 0, z: 0, yaw: 0 };
  private readonly aim = { x: 0, z: 0 };
  private lastState: TravelState;

  constructor(readonly travel: AutoTravel, readonly pickup: Pickup, readonly trailer: Trailer | null = null) {
    this.lastState = travel.state;
    this.place(0, true);
  }

  /** The drive is over (arrived, or home) and the pickup has pulled up at its end. */
  get done(): boolean {
    if (this.travel.moving) return false;
    this.travel.at(this.travel.state === 'home' ? 0 : this.travel.length, this.aim);
    return Math.hypot(this.aim.x - this.pickup.x, this.aim.z - this.pickup.z) < 0.6 || this.pickup.speed < 0.05;
  }

  /** Each frame (real seconds): answers true the frame the drive arrives (the pickup then pulls up at its end). */
  tick(dt: number): boolean {
    const before = this.travel.metres;
    const arrived = this.travel.tick(dt);
    // (a jump of more than 30 m, or a recall turning it round, puts it there at once, the trailer behind it)
    const turned = this.travel.state !== this.lastState && this.travel.state === 'returning';
    this.lastState = this.travel.state;
    this.place(dt, turned || Math.abs(this.travel.metres - before) > 30);
    return arrived;
  }

  /** A speed-up or the game away: the jump, then everything put where it now is. */
  skip(seconds: number): boolean {
    const arrived = this.travel.speedUp(seconds);
    this.place(0, true);
    return arrived;
  }

  private place(dt: number, jumped: boolean): void {
    const t = this.travel, pk = this.pickup;
    if (jumped) {
      const p = t.position(this.pose);
      pk.setPose(p.x, p.z, p.yaw);
      this.trailer?.snapBehind();
      return;
    }
    // the point it steers for: PURSUIT metres on from where the drive has got to (the way it goes), the end at the end
    const back = t.state === 'returning' || t.state === 'home';
    const ahead = back ? Math.max(0, t.metres - PURSUIT) : Math.min(t.length, t.metres + PURSUIT);
    t.at(ahead, this.aim);
    const dx = this.aim.x - pk.x, dz = this.aim.z - pk.z, d = Math.hypot(dx, dz);
    // its speed: the drive's, a little more if it has fallen behind the point, less as it closes on the end
    let v = t.speed * Math.max(0.3, Math.min(1.5, d / PURSUIT));
    if (!t.moving) v = d < 0.6 ? 0 : Math.min(v, d * 1.5);
    // pure pursuit: the steering that curves it through the point (a bicycle: radius = d / (2 sin of the angle to it))
    const L = pk.spec.wheelbase, angle = wrapAngle(Math.atan2(dx, dz) - pk.yaw);
    const steer = Math.max(-0.6, Math.min(0.6, Math.atan2(2 * L * Math.sin(angle), Math.max(d, 1))));
    const yaw = pk.yaw + (v * Math.tan(steer) / L) * dt;
    pk.autoPose(dt, pk.x + Math.sin(yaw) * v * dt, pk.z + Math.cos(yaw) * v * dt, yaw, v);
    if (this.trailer?.tow) this.trailer.follow();
  }
}

function wrapAngle(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
