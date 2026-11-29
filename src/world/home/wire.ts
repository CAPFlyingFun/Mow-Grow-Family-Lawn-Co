// ============================================================================
// wire.ts: THE HOME, THE BAGS AND THE STREET'S FLOORS JOINED TO THE GAME IN ONE CALL, for the integrator's game.ts (the
// home stream never edits game.ts or main.ts itself: DEVELOPMENT_PLAN.md 4). `wireHome(...)` does what game.ts needs:
//   - the street's FLOORS (porches, steps, lanais, carports, the home's floor: world/lots/floors.ts) handed to the
//     player (`player.floorAt`), so they stand on them;
//   - the home made (home.ts), put in the world, its walls and front door chained after the street's
//     (`streetWalls.then`), the camera kept off its walls inside (`player.rig.keepClear`);
//   - the BAGS 🎒 (game/inventory: each of them's own, a house key 🔑 in each), saved in the game's save;
//   - the 🎒 button and panel, and the fridge's panel, in GDM's HUD, each on its own Edit controls tab ('Bag', 'Home').
// It gives back the pieces, and three calls for game.ts: `prompt` (the home's word, asked after the shed's and before
// KNOCK), `act` (the prompt tapped) and `update` (each frame). The exact lines for game.ts and main.ts are in the home
// stream's report (and DEVELOPMENT_PLAN.md D's status).
// ============================================================================
import type * as THREE from 'three';
import { addControls } from '../../../vendor/gdm/src/ui/layoutEditor';
import type { Player } from '../../player/player';
import type { SaveStore } from '../../game/contracts';
import type { StreetWalls } from '../../game/streetWalls';
import { StreetFloors } from '../lots/floors';
import type { Neighbourhood } from '../lots/neighbourhood';
import { Inventory } from '../../game/inventory/inventory';
import { BagUi, BAG_CONTROLS } from '../../game/inventory/bagUi';
import { createHome, type Home } from './home';
import { HomeUi, HOME_CONTROLS } from './homeUi';
import type { Resident } from './life';

/** The Edit controls tabs (game.ts's TAB_ names: Joshua's "sort under different tab layers", 2026-11-28). */
export const TAB_BAG = 'Bag', TAB_HOME = 'Home';

export interface HomeWiring {
  readonly floors: StreetFloors;
  readonly inventory: Inventory;
  /** null if the street has no hollow home (it always has, lot 'home') */
  readonly home: Home | null;
  readonly bag: BagUi;
  /** The home's prompt word for the one played at (x, z), or null (asked after the crew's and the shed's, before KNOCK). */
  prompt(who: Resident, x: number, z: number): string | null;
  /** The prompt was tapped and says `word`: the home does it (true), or it is not the home's (false). */
  act(word: string | null, who: Resident, x: number, z: number): boolean;
  /** Each frame (after the player has moved): `stick` how far the MOVE stick is pushed, 0..1 (it stands them up). */
  update(dt: number, camera: THREE.Camera, played: Resident, stick: number): void;
}

export interface HomeWiringOptions {
  readonly hood: Neighbourhood;
  readonly ground: (x: number, z: number) => number;
  readonly world: THREE.Object3D;
  readonly player: Player;
  /** the street's walls game.ts handed the player (the home's are chained after them) */
  readonly streetWalls: StreetWalls;
  readonly save: SaveStore;
  readonly notice: (text: string) => void;
  /** GDM's HUD root (`.gd-hud`), where the 🎒 and the fridge's panel go; null: no screen (tests) */
  readonly layer: HTMLElement | null;
}

export function wireHome(o: HomeWiringOptions): HomeWiring {
  const floors = new StreetFloors(o.hood.lots, o.ground);
  o.player.floorAt = (x, z) => floors.floorAt(x, z);
  const inventory = new Inventory(o.save);
  const lot = o.hood.lots.find((l) => l.id === 'home' && l.hollow);
  const level = lot ? o.hood.levels.get(lot.id) : undefined;
  const home = lot && level ? createHome({
    lot, level, roof: o.hood.homeRoof, bodies: o.player, notice: o.notice, save: o.save,
    hasKey: (who) => inventory.has(who, 'houseKey'),
  }) : null;
  let homeUi: HomeUi | null = null;
  if (home) {
    o.world.add(home.group);
    o.streetWalls.then = home.walls;
    o.player.rig.keepClear = (from, to) => home.keepClear(from, to);
    if (o.layer) {
      homeUi = new HomeUi(o.layer, home, () => o.player.who);
      addControls(HOME_CONTROLS.map((c) => ({ ...c, group: TAB_HOME })));
    }
  }
  const bag = o.layer ? new BagUi(o.layer, inventory, () => o.player.who) : null;
  if (o.layer) addControls(BAG_CONTROLS.map((c) => ({ ...c, group: TAB_BAG })));
  return {
    floors, inventory, home, bag: bag!,
    prompt: (who, x, z) => home?.prompt(who, x, z) ?? null,
    act: (word, who, x, z) => !!home && word !== null && word === home.prompt(who, x, z) && home.act(who, x, z),
    update(dt, camera, played, stick) {
      home?.update(dt, camera, played, stick);
      homeUi?.update();
      bag?.update();
    },
  };
}
