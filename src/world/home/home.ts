// ============================================================================
// home.ts: THE COUPLE'S OWN HOME, PUT TOGETHER: `createHome(...)` (Joshua, 2026-11-28: "what about going in the house to
// eat and explore, I wasn't able to walk up or down the stairs and access the house… maybe can work on that with a
// personal inventory with a house key 🔑 that lets you go in and out"; and "just an interact button to open the door,
// will automatically lock behind you"; neighbours' houses stay shut: only the home, lot 'home', is gone into).
//
// THE PIECES (each its own file, most of them GDM's home system copied and adapted: SOURCES.md):
//   layout.ts   the rooms, walls, doorways and things, from a room list (GDM's homeLayout.ts): our bedroom, the
//               nursery 👶, the bathroom, the kitchen, the living room, the entry and the hall
//   frame.ts    where that stands on the street: in stream D's house body, turned with its lot, on D's floor height
//   shell.ts    it drawn (GDM's homeScene.ts): floors, ceilings, walls with windows and doorways, the things
//   blocks.ts   what stops you inside (GDM's homeBlocks.ts): the walls and the furniture, as boxes
//   nav.ts      the walk grid round them (GDM's homeNav.ts): for the self-test now (every spot reachable), the mind later
//   door.ts     the FRONT DOOR (GDM's door.ts), opened at a tap, LOCKED behind you once shut; the key is the 🎒's
//   life.ts     using the things: eat, drink, the toilet, the shower, sit, lie down
//   foodPanel   GDM's fridge panel, copied
//
// WHAT THE GAME DOES WITH IT (the integrator's wiring: the stream's report has the code):
//   - its `group` goes into main.ts's `world`;
//   - its `walls` go after the street's (game/streetWalls.ts `then`), and the street's floors (world/lots/floors.ts)
//     already give its floor inside (the home's lot is `hollow`);
//   - each frame `update(dt, camera)`: the door, the things in use, the roof faded away while the camera is inside;
//   - the prompt asks `prompt(who)` and the prompt's tap `act(who)`: OPEN DOOR, FRIDGE, USE TOILET, SIT DOWN...;
//   - the camera rig's `keepClear` is `home.keepClear` (the camera kept off the walls inside: GDM's).
// THE MIND (stream F, later): `spots()` lists every place to use something, in the world, with how it is used; and
// `life.start(who, objectId, slotId)` uses it as the prompt does.
// ============================================================================
import * as THREE from 'three';
import type { Walls } from '../../../vendor/gdm/src/input/playerMotion';
import type { GroundPoint } from '../../../vendor/gdm/src/world/collision';
import type { SaveStore } from '../../game/contracts';
import type { LotDetail } from '../lots/yards';
import type { HouseLevel } from '../lots/floors';
import { BODY_FOR, SMITH_HOME, generateHome, roomAt, type HomeLayout, type HomeSpec } from './layout';
import { BODY_RADIUS, HomeWalls, layoutBlocks, type Block } from './blocks';
import { HomeNav } from './nav';
import { HomeFrame } from './frame';
import { buildShell } from './shell';
import { Door, FrontDoor, type DoorPerson } from './door';
import { HomeLife, type HomeBodies, type Resident } from './life';
import type { Motion } from './types';

/** The camera keeps this far off a wall (GDM homeScene.ts CAMERA_OFF_WALL). */
const CAMERA_OFF_WALL = 0.15;
/** The roof fades in or out over this long (seconds). */
const ROOF_FADE = 0.35;
/** The home's walls are asked only this near the house (metres past its walls). */
const WALLS_NEAR = 1.5;

/** A place in the home to use something, in the world, for the mind (stream F). */
export interface HomeSpot {
  /** `${objectId}/${slotId}` */
  readonly id: string;
  readonly objectId: string;
  readonly slotId: string;
  /** what it is for */
  readonly kind: 'eat' | 'drink' | 'toilet' | 'shower' | 'sit' | 'sleep' | 'look';
  readonly name: string;
  readonly room: string;
  /** where the body stands to use it, and where it walks to first (world metres) */
  readonly use: { readonly x: number; readonly z: number };
  readonly approach: { readonly x: number; readonly z: number };
  /** the way the body faces using it (world yaw), and the floor's height there */
  readonly yaw: number;
  readonly y: number;
  readonly motion: Motion;
  /** whose it is (their side of the bed), if anyone's */
  readonly owner?: string;
}

/** What createHome is handed. */
export interface HomeOptions {
  /** stream D's home lot (its `house`, `frame`, `ds`; `hollow` true) and the ground under it (neighbourhood.ts `levels`) */
  readonly lot: LotDetail;
  readonly level: HouseLevel;
  /** D's home roof (neighbourhood.ts `homeRoof`): faded while the camera is inside */
  readonly roof: THREE.Mesh | null;
  /** the couple (player/player.ts: hand in the Player itself) */
  readonly bodies: HomeBodies;
  /** does this one hold the house key? (game/inventory: `(who) => inventory.has(who, 'houseKey')`) */
  readonly hasKey: (who: Resident) => boolean;
  readonly notice: (text: string) => void;
  /** the game's save (the fridge's and pantry's stock): none, nothing kept */
  readonly save?: SaveStore | null;
  readonly spec?: HomeSpec;
}

export interface Home {
  /** add to main.ts's `world` (it is in island metres, as everything there) */
  readonly group: THREE.Group;
  readonly layout: HomeLayout;
  readonly frame: HomeFrame;
  /** the home's walls, the furniture and the front door, in the world: chain after the street's (`streetWalls.then`) */
  readonly walls: Walls;
  readonly door: FrontDoor;
  readonly life: HomeLife;
  /** the walk grid (house metres) */
  readonly nav: HomeNav;
  /** Is (x, z) world inside the house (between its outer walls)? */
  inside(x: number, z: number): boolean;
  /** The prompt's word for `who` at (x, z) world (OPEN DOOR, FRIDGE, SIT DOWN, GET UP, CLOSE...), or null. */
  prompt(who: Resident, x: number, z: number): string | null;
  /** The prompt was tapped (or E): do it. True if the home took it. */
  act(who: Resident, x: number, z: number): boolean;
  /** Each frame: `camera` in island metres; `played` who is played; `stick` how far the MOVE stick is pushed (0..1). */
  update(dt: number, camera: THREE.Camera, played: Resident, stick?: number): void;
  /** The camera kept off the walls while it looks from inside (CameraRig `keepClear`). */
  keepClear(from: THREE.Vector3, to: THREE.Vector3): void;
  /** Every place to use something, for the mind (world metres). */
  spots(): HomeSpot[];
  /** How much it draws: draw calls (the inside, its glass, the door's three) and triangles. */
  readonly stats: { readonly drawCalls: number; readonly triangles: number };
}

/** BUILD THE HOME in D's home house (see the top). */
export function createHome(o: HomeOptions): Home {
  const spec = o.spec ?? SMITH_HOME;
  const house = o.lot.house!;
  const frame = new HomeFrame(o.lot, o.level.floorY);
  const layout = generateHome(spec);
  // (D's body is the size the room list was made for, give or take: if D changes it, the self-test says so)
  if (Math.abs(frame.bodyW - BODY_FOR.w) > 0.05 || Math.abs(frame.bodyD - BODY_FOR.d) > 0.05) {
    console.warn(`[home] the house body is ${frame.bodyW.toFixed(2)} x ${frame.bodyD.toFixed(2)} m, the rooms were laid out for ${BODY_FOR.w} x ${BODY_FOR.d}`);
  }
  const W = layout.size.w, D = layout.size.d;

  // ---- the drawing: the inside (one mesh and its glass), the front door ----
  const group = new THREE.Group();
  group.name = 'home';
  group.position.set(frame.ox, frame.floorY, frame.oz);
  group.rotation.y = frame.yaw;
  const shell = buildShell(layout, house.wallH, { wall: house.wall, trim: house.trim, door: house.door });
  group.add(shell.group);
  const doorway = layout.doors.find((d) => d.id === 'front-door')!;
  const doorMesh = new Door({ door: house.door, trim: house.trim, glass: '#2c3a44', metal: '#c9b47a' });
  // (its pull side, +z, into the house: it opens inward, as a front door does; its push side is the porch)
  doorMesh.place(doorway.at.x, doorway.at.z, 0);
  group.add(doorMesh.root);
  let doorTriangles = 0;
  doorMesh.root.traverse((m) => { const g = (m as THREE.Mesh).geometry; if (g) doorTriangles += g.getAttribute('position').count / 3; });
  const door = new FrontDoor(doorMesh, -1);
  door.onLocked = () => o.notice('Locked behind you 🔒');

  // ---- what stops you: the walls and furniture (GDM's), the door (its own keepOut) ----
  const blocks: Block[] = layoutBlocks(layout);
  const middle = { x: W / 2, z: D / 2 };
  const homeWalls = new HomeWalls(blocks, middle, layout.objects);
  const nav = new HomeNav(blocks, { x0: -0.5, z0: -0.5, x1: W + 0.5, z1: D + 0.5 }, BODY_RADIUS, layout.objects);
  const viewBlocks = blocks.filter((b) => b.view);
  const ls = { x: 0, z: 0 }, le = { x: 0, z: 0 }, lo: GroundPoint = { x: 0, z: 0 }, kept = { x: 0, z: 0 }, wo = { x: 0, z: 0 };
  const near = (p: { x: number; z: number }) => p.x > -WALLS_NEAR && p.x < W + WALLS_NEAR && p.z > -WALLS_NEAR && p.z < D + WALLS_NEAR;
  const walls: Walls = {
    move(x: number, z: number, stepX: number, stepZ: number, out: GroundPoint): GroundPoint {
      frame.toLocal(x, z, ls);
      frame.toLocal(x + stepX, z + stepZ, le);
      if (!near(ls) && !near(le)) { out.x = x + stepX; out.z = z + stepZ; return out; }
      homeWalls.move(ls.x, ls.z, le.x - ls.x, le.z - ls.z, lo);
      // (the door, where it has swung to: out of its panel and posts, then the walls have the last word again)
      if (door.keepOut(lo.x, lo.z, BODY_RADIUS, kept)) homeWalls.move(kept.x, kept.z, 0, 0, lo);
      frame.toWorld(lo.x, lo.z, wo);
      out.x = wo.x; out.z = wo.z;
      return out;
    },
  };

  // ---- living in it ----
  const life = new HomeLife(layout, frame, o.bodies, o.notice);
  o.save?.register<{ v: 1; stock: Record<string, Record<string, number>> }>('home', () => ({ v: 1, stock: life.stockSave() }), (d) => life.stockLoad(d?.stock));

  // ---- the roof: faded away while the camera is inside, or the one played is (so you can see them) ----
  const roofMat = o.roof ? (o.roof.material as THREE.MeshLambertMaterial) : null;
  let roofShown = 1;

  const insideLocal = (p: { x: number; z: number }, slack = 0) => p.x > -slack && p.x < W + slack && p.z > -slack && p.z < D + slack;
  const people: DoorPerson[] = [];
  const cam = { x: 0, z: 0 }, pl = { x: 0, z: 0 };

  return {
    group, layout, frame, walls, door, life, nav,
    stats: { drawCalls: shell.stats.drawCalls + 3, triangles: shell.stats.triangles + doorTriangles },
    inside(x, z) { return insideLocal(frame.toLocal(x, z, pl)); },
    prompt(who, x, z) {
      const p = frame.toLocal(x, z, pl);
      if (!near(p)) return null;
      const said = life.prompt(who, x, z);
      if (said === 'GET UP' || said === 'CLOSE' || life.busy(who)) return said;
      if (door.near(p.x, p.z)) return 'OPEN DOOR';
      return insideLocal(p) ? said : null;
    },
    act(who, x, z) {
      const p = frame.toLocal(x, z, pl);
      if (!near(p)) return false;
      if (!life.busy(who) && life.panelAt?.who !== who && door.near(p.x, p.z)) {
        const a = door.open(who, p.x, p.z, o.hasKey(who));
        if (a.notice) o.notice(a.notice);
        return true;
      }
      return insideLocal(p) || life.busy(who) ? life.act(who, x, z) : false;
    },
    update(dt, camera, played, stick = 0) {
      // (everyone's place, in the house's metres, for the door: it stops against them and waits for them)
      people.length = 0;
      for (const who of ['kimberly', 'mark'] as const) {
        const at = o.bodies.whereOf(who);
        if (at) { const p = frame.toLocal(at.x, at.z); people.push({ id: who, x: p.x, z: p.z }); }
      }
      door.update(dt, people);
      life.update(dt, played, stick);
      // (drawn only while D's house is drawn near: neighbourhood.ts shows its far box past ~140 m, and the inside
      //  would only be hidden in it, costing its draws for nothing)
      const nearHouse = o.roof?.parent;
      group.visible = nearHouse ? nearHouse.visible : Math.hypot(camera.position.x - frame.ox, camera.position.z - frame.oz) < 140;
      if (roofMat && o.roof) {
        frame.toLocal(camera.position.x, camera.position.z, cam);
        const camIn = insideLocal(cam, 0.3) && camera.position.y < frame.floorY + house.wallH + 4;
        const me = people.find((p) => p.id === played);
        const want = camIn || (!!me && insideLocal(me)) ? 0 : 1;
        if (want !== roofShown) {
          roofShown = want > roofShown ? Math.min(1, roofShown + dt / ROOF_FADE) : Math.max(0, roofShown - dt / ROOF_FADE);
          roofMat.transparent = roofShown < 1;
          roofMat.opacity = roofShown;
          roofMat.depthWrite = roofShown >= 1;
          roofMat.needsUpdate = true;
          o.roof.visible = roofShown > 0.01;
        }
      }
    },
    keepClear(from, to) {
      // GDM's (homeScene.ts): a ray from where the camera looks from to the camera, against each wall's box grown by
      // CAMERA_OFF_WALL and tall without end; the nearest hit brings the camera in to it. Only from inside the house.
      const f = frame.toLocal(from.x, from.z), t = frame.toLocal(to.x, to.z);
      if (!insideLocal(f)) return;
      const dx = t.x - f.x, dy = to.y - from.y, dz = t.z - f.z;
      let nearT = 1;
      for (const b of viewBlocks) {
        if (b.solid && !b.solid()) continue;
        const hx = (b.cos > 0.5 ? b.hx : b.hz) + CAMERA_OFF_WALL, hz = (b.cos > 0.5 ? b.hz : b.hx) + CAMERA_OFF_WALL;
        if (Math.abs(f.x - b.cx) < hx && Math.abs(f.z - b.cz) < hz) continue;
        let t0 = 0, t1 = nearT;
        const slab = (q: number, dd: number, lo2: number, hi: number): boolean => {
          if (Math.abs(dd) < 1e-9) return q >= lo2 && q <= hi;
          let a = (lo2 - q) / dd, c = (hi - q) / dd;
          if (a > c) { const s = a; a = c; c = s; }
          t0 = Math.max(t0, a); t1 = Math.min(t1, c);
          return t0 <= t1;
        };
        if (slab(f.x, dx, b.cx - hx, b.cx + hx) && slab(f.z, dz, b.cz - hz, b.cz + hz) && t0 < nearT) nearT = t0;
      }
      // (and never out of the house altogether: through the open front door the line met no wall, and the camera
      //  stayed out on the porch behind the porch roof, v0.11.0 preview. So it is also stopped CAMERA_OFF_WALL inside
      //  the house's own outline, wherever the line would leave it)
      const m = CAMERA_OFF_WALL + 0.12;
      const exit = (q: number, dd: number, lo: number, hi: number): number =>
        dd > 1e-9 ? (hi - q) / dd : dd < -1e-9 ? (lo - q) / dd : Infinity;
      nearT = Math.max(0, Math.min(nearT, exit(f.x, dx, m, W - m), exit(f.z, dz, m, D - m)));
      if (nearT < 1) {
        const w = frame.toWorld(f.x + dx * nearT, f.z + dz * nearT);
        to.set(w.x, from.y + dy * nearT, w.z);
      }
    },
    spots() {
      const out: HomeSpot[] = [];
      const kindOf: Record<string, HomeSpot['kind']> = { fridge: 'eat', cabinet: 'eat', toilet: 'toilet', shower: 'shower', sofa: 'sit', armchair: 'sit', bed: 'sleep', crib: 'look' };
      for (const obj of layout.objects) {
        const kind = obj.type === 'sink' && obj.room === 'kitchen' ? 'drink' : kindOf[obj.type];
        if (!kind) continue;
        for (const s of obj.slots) {
          const use = frame.toWorld(s.use.x, s.use.z), approach = frame.toWorld(s.approach.x, s.approach.z);
          out.push({
            id: `${obj.id}/${s.id}`, objectId: obj.id, slotId: s.id, kind, name: obj.name, room: roomAt(layout, obj.at)?.name ?? obj.room,
            use, approach, yaw: s.facing + frame.yaw, y: frame.floorY, motion: s.motion, ...(s.owner ? { owner: s.owner } : {}),
          });
        }
      }
      return out;
    },
  };
}
