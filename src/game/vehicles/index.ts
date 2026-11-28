// ============================================================================
// index.ts: STREAM B's VEHICLES, ONE DOOR (Phase 2, 2026-11-28): `createVehicles(...)` gives the game the couple's pickup
// and trailer as they own them (garage.ts), in the world, parked where they were left, the trailer on the hitch or not,
// and auto-travel (travel.ts) with what the map needs.
//
//   v.pickup / v.trailer     the models in the world (null until bought); made, parked and taken away as the garage
//                            changes (bought, sold at the shed)
//   v.tick(dt)               once a frame, after the driver's stick (pickup.drive) if someone drives it: the pickup
//                            rolls and settles, the trailer follows its hitch and rolls its loads, an auto-travel drives on
//   v.hitchable()            the trailer's coupler is at the pickup's ball (HITCH prompt); v.hitch() / v.unhitch()
//   v.startTravel(route)     auto-travel along C's route; v.travel (ETA, progress, position for the map), v.recall(),
//                            v.speedUp(seconds); v.restoreTravel(findRoute) on loading a saved game (C's `route`)
// Riding it is rider.ts's (the pickup is a `Rideable`), as for a riding mower; loading is trailer.ts's.
// ============================================================================
import type * as THREE from 'three';
import type { Route, SaveStore, Wallet, XZ } from '../contracts';
import { Garage } from './garage';
import { Pickup } from './pickup';
import { Trailer } from './trailer';
import { AutoDriver, AutoTravel } from './travel';

export { Pickup, HITCH, TOP_SPEED, OFF_ROAD_TOP } from './pickup';
export { Trailer, mowerCargo, HITCH_LENGTH, MAX_HITCH, type Cargo, type LoadOutcome } from './trailer';
export { AutoTravel, AutoDriver, TRAVEL_SPEED, type TravelSave, type TravelState } from './travel';
export { Garage, VEHICLE_KINDS, VEHICLE_BY_ID, type VehicleKind, type VehicleKindId, type Parked } from './garage';

export interface VehiclesOptions {
  readonly wallet: Wallet;
  readonly save: SaveStore;
  /** The world group they are added to (the island's own metres). */
  readonly world: THREE.Object3D;
  readonly ground: (x: number, z: number) => number;
  /** Where the pickup is parked at home the first time (the couple's driveway: D's home lot), facing `yaw`. */
  readonly home: { readonly x: number; readonly z: number; readonly yaw: number };
  /** C's roads, when they are in: off them the pickup is slow (pickup.ts OFF_ROAD_TOP). */
  readonly onRoad?: (x: number, z: number) => boolean;
}

export interface Vehicles {
  readonly garage: Garage;
  readonly pickup: Pickup | null;
  readonly trailer: Trailer | null;
  /** The drive under way (null: none). */
  readonly travel: AutoTravel | null;
  tick(dt: number): void;
  hitchable(): boolean;
  hitch(): void;
  unhitch(): void;
  /** Auto-travel along this route (the pickup drives itself; the trailer follows if hitched). */
  startTravel(route: Route): void;
  recall(): void;
  speedUp(seconds: number): void;
  /** The game was away this long (real seconds): the drive went on (call once, on coming back). */
  elapse(seconds: number): void;
  /** On loading a saved game: the drive under way found again from its ends (C's `route(from, to)`). */
  restoreTravel(findRoute: (from: XZ, to: XZ) => Route | null): void;
  /** Told the frame a drive arrives (there, or home after a recall). */
  onArrive(listener: (t: AutoTravel) => void): void;
  /** Where to put the 🛻 on the map, and its ETA (null: no drive). */
  mapMarker(): { x: number; z: number; yaw: number; progress: number; etaSeconds: number; etaText: string } | null;
}

export function createVehicles(o: VehiclesOptions): Vehicles {
  const garage = new Garage(o.wallet, o.save);
  let pickup: Pickup | null = null, trailer: Trailer | null = null;
  let travel: AutoTravel | null = null, driver: AutoDriver | null = null;
  const arrive: Array<(t: AutoTravel) => void> = [];
  let saveIn = 0;
  const marker = { x: 0, z: 0, yaw: 0 };

  /** The pickup parked at home the first time; the trailer behind it. */
  const homeSpot = (id: 'pickup' | 'trailer') => {
    if (id === 'pickup') return { ...o.home };
    // (the trailer stands 6 m behind where the pickup is parked at home, in line with it)
    return { x: o.home.x - Math.sin(o.home.yaw) * 6.2, z: o.home.z - Math.cos(o.home.yaw) * 6.2, yaw: o.home.yaw };
  };

  /** Make, park or take away the models as the garage says. */
  const sync = () => {
    if (garage.has('pickup') && !pickup) {
      pickup = new Pickup(o.ground);
      pickup.onRoad = o.onRoad ?? null;
      const p = garage.parked('pickup') ?? homeSpot('pickup');
      pickup.setPose(p.x, p.z, p.yaw);
      o.world.add(pickup.root);
    } else if (!garage.has('pickup') && pickup) { pickup.root.removeFromParent(); pickup = null; }
    if (garage.has('trailer') && !trailer) {
      trailer = new Trailer(o.ground);
      const kept = garage.parked('trailer');
      const p = kept ?? homeSpot('trailer');
      trailer.setPose(p.x, p.z, p.yaw);
      o.world.add(trailer.root);
      // (a trailer just bought is delivered on the pickup's hitch, ready to go)
      if (!kept && pickup && !travel) { trailer.hitchTo(pickup); trailer.snapBehind(); garage.setHitched(true); }
    } else if (!garage.has('trailer') && trailer) { trailer.root.removeFromParent(); trailer = null; }
    if (pickup && trailer && garage.hitched && !trailer.tow) { trailer.hitchTo(pickup); trailer.snapBehind(); }
    if (trailer?.tow && (!pickup || !garage.hitched)) trailer.unhitch();
  };
  garage.onChange(sync);
  sync();

  const parkAll = () => {
    if (pickup) garage.park('pickup', { x: pickup.x, z: pickup.z, yaw: pickup.yaw });
    if (trailer) garage.park('trailer', { x: trailer.x, z: trailer.z, yaw: trailer.yaw });
    garage.setTravel(travel ? travel.save() : null);
  };

  const v: Vehicles = {
    garage,
    get pickup() { return pickup; },
    get trailer() { return trailer; },
    get travel() { return travel; },
    tick(dt) {
      if (driver && travel) {
        const t = travel;
        if (driver.tick(dt)) for (const l of arrive) l(t);
        // (arrived, or home after a recall, and pulled up at the end: the drive is over, parked there)
        if (driver.done) { driver = null; travel = null; parkAll(); }
      }
      pickup?.tick(dt);
      if (trailer) { trailer.follow(); trailer.tick(dt); }
      // (where they are, saved every few seconds while anything moves, not every frame)
      saveIn -= dt;
      if (saveIn <= 0 && (pickup?.speed || travel)) { saveIn = 5; parkAll(); }
    },
    hitchable: () => !!pickup && !!trailer && !trailer.tow && trailer.canHitch(pickup),
    hitch() { if (pickup && trailer && trailer.canHitch(pickup)) { trailer.hitchTo(pickup); garage.setHitched(true); } },
    unhitch() { if (trailer?.tow) { trailer.unhitch(); garage.setHitched(false); parkAll(); } },
    startTravel(route) {
      if (!pickup) return;
      travel = new AutoTravel(route);
      driver = new AutoDriver(travel, pickup, trailer?.tow ? trailer : null);
      parkAll();
    },
    recall() { travel?.recall(); if (travel && !driver && pickup) driver = new AutoDriver(travel, pickup, trailer?.tow ? trailer : null); },
    speedUp(seconds) {
      if (!driver || !travel) return;
      const t = travel;
      if (driver.skip(seconds)) { driver = null; travel = null; parkAll(); for (const l of arrive) l(t); }
    },
    elapse(seconds) { v.speedUp(seconds); },
    restoreTravel(findRoute) {
      const s = garage.travel;
      if (!s || !pickup) return;
      const route = findRoute(s.from, s.to);
      if (!route) { garage.setTravel(null); return; }
      travel = AutoTravel.restore(route, s);
      driver = travel.moving ? new AutoDriver(travel, pickup, trailer?.tow ? trailer : null) : null;
      if (!driver) travel = null;
    },
    onArrive(l) { arrive.push(l); },
    mapMarker() {
      if (!travel) return null;
      travel.position(marker);
      return { x: marker.x, z: marker.z, yaw: marker.yaw, progress: travel.progress, etaSeconds: travel.etaSeconds, etaText: travel.etaText };
    },
  };
  return v;
}

export { DriveBadge, DRIVE_CONTROLS, driveHtml, type DriveView } from './driveUi';
