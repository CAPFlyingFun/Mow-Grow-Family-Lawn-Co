// ============================================================================
// game.ts: THE GAME ITSELF, JOINED UP (Phase 1: DEVELOPMENT_PLAN.md). Each part is a work stream's; this file only
// joins them (it is the integrator's, as `src/game/contracts.ts` says):
//
//   D  THE STREET (world/lots)        the couple's home and 14 neighbours on a real street near the Wailua River:
//                                      houses, driveways, fences, and each yard's lawns as real shapes
//   E  GRASS AND PLANTS (game/grass, world/flora)
//                                      every lawn's grass (cut stripes, regrowing over a game week) and the yards'
//                                      palms, plumeria, hedges and beds
//   A  THE BUSINESS (game/core, game/economy, game/ui)
//                                      the save, the game clock, money, customers (KNOCK at the door), jobs offered
//                                      to accept or decline, graded ⭐ 1-5 and paid; the couple's own lawn first, as the
//                                      tutorial (unpaid)
//   B  MOWERS, THE SHED AND THE VEHICLES (game/mowers, game/vehicles)
//                                      the island shed at home (SHED): buy, sell, trade in, upgrade (Hill Climb style) and
//                                      take a mower out FOR KIMBERLY OR MARK (each can have one out: Joshua 2026-11-28);
//                                      walk-behinds pushed with both hands, riding mowers sat on and driven (SIT / GET
//                                      OFF), the pickup (DRIVE) and its trailer (LOAD MOWER / UNLOAD, HITCH / UNHITCH),
//                                      auto-travel (the drive badge: ETA, SPEED UP, RECALL). All of it: mowers/crew.ts
//
// WHAT HAPPENS EACH FRAME (`update`, after the player has moved):
//   the mower follows whoever pushes it (its handle 1.1 m ahead of them, turned their way), their hands on its grips;
//   its blade cuts the lawn under it; the business's clock moves on (lawns grow by it; jobs are watched, graded, paid);
//   the prompt button says what can be done here: LET GO / PUSH MOWER / SHED / KNOCK; the yard banner says whose yard
//   this is and how it stands.
// ============================================================================
import * as THREE from 'three';
import type { Player } from '../player/player';
import { addControls } from '../../vendor/gdm/src/ui/layoutEditor';
import { createNeighbourhood, type Neighbourhood } from '../world/lots';
import { StreetWalls } from './streetWalls';
import { lotWalls } from '../mind';
import { wireHome, type HomeWiring } from '../world/home/wire';
import { createRoads, type Roads, type BakedRoads } from '../world/roads';
import { plantStreet, type Street } from './grass/demo';
import { createEconomy, type Economy } from './economy/economy';
import type { EconomyPrompt } from './economy/jobs';
import { ECONOMY_CONTROLS } from './ui/economyUi';
import { createMowerShop, IslandShed, MowerCrew, type MowerShop } from './mowers';
import { createVehicles, DriveBadge, DRIVE_CONTROLS, type Vehicles } from './vehicles';

/** The street's seed: the same street every time (world/lots). */
const STREET_SEED = 1;

/**
 * EDIT CONTROLS' TABS (GDM v0.2.186; Joshua, 2026-11-28: "it throws everything on at once… maybe sort under different
 * tab layers"): GDM's own controls on "Controls"; ours on tabs of their own: the top bar's chips, and each panel that
 * opens over the game on its own tab (all on one tab, they were drawn on top of each other).
 */
const TAB_TOP = 'Top bar', TAB_PHONE = 'Phone', TAB_SHED = 'Shed', TAB_CARDS = 'Cards';
/** A list of controls, each put on `group`. */
const onTab = <T extends object>(list: readonly T[], group: string) => list.map((c) => ({ ...c, group }));
/** Which tab each of the business's controls goes on (the phone and the job card each on their own). */
const ECONOMY_TABS: Record<string, string> = { mgJobsButton: TAB_TOP, mgClock: TAB_TOP, mgPhone: TAB_PHONE, mgJobCard: TAB_CARDS };

type Who = 'kimberly' | 'mark';

export class Game {
  readonly hood: Neighbourhood;
  /** The couple's walk-in home, its door and key, and their 🎒 bags (v0.11; Joshua, 2026-11-28). */
  readonly homeWiring: HomeWiring;
  /** How far the MOVE stick is pushed (main.ts): pushed while seated or lying down, they get up. */
  homeStick = 0;
  /** The view was put in their eyes by stepping indoors (and goes back to third person outside). */
  private indoorView = false;
  private readonly streetWalls: StreetWalls;
  /** C: Wailua's roads (real ones once baked; a stand-in highway till then), D's street joined in. */
  readonly roads: Roads;
  readonly street: Street;
  readonly economy: Economy;
  readonly shop: MowerShop;
  /** Both of them's mowers, the pickup and the trailer, in the world (mowers/crew.ts). */
  readonly crew: MowerCrew;
  readonly vehicles: Vehicles;
  readonly shed: IslandShed;
  private readonly badge: DriveBadge;
  private readonly moneyEl: HTMLElement;
  private readonly yardEl: HTMLElement;
  /** What the prompt says now (null: hidden), and the knock it stands for. */
  private prompt: string | null = null;
  private knock: EconomyPrompt | null = null;
  /** Speed-ups to spend on auto-travel (earned in game: stream A's to give; GAME_DESIGN.md 6). */
  speedUps = 0;

  constructor(
    private readonly world: THREE.Object3D,
    private readonly ground: (x: number, z: number) => number,
    home: { x: number; z: number },
    private readonly player: Player,
    private readonly notice: (text: string) => void,
    /** GDM's prompt button (its HUD `setPrompt`): shown with a word, or hidden (null). */
    private readonly setPrompt: (label: string | null) => void,
    uiHost: HTMLElement,
    bakedRoads: BakedRoads | null = null,
  ) {
    const layer = uiHost.querySelector<HTMLElement>('.gd-hud') ?? uiHost;
    // ---- D: the street ----
    this.hood = createNeighbourhood(ground, STREET_SEED, home);
    world.add(this.hood.group);
    if (this.hood.problems.length) console.warn('[lots]', this.hood.problems);
    // (its houses, fences, hedges, trunks and mailboxes stop the couple: v0.9.2, they walked through walls before)
    this.streetWalls = new StreetWalls(this.hood.lots);
    player.walls = this.streetWalls;
    // ---- C: the roads, D's street joined onto them ----
    this.roads = createRoads(ground, {
      baked: bakedRoads,
      streets: [{ name: 'Pua Lane', centre: this.hood.centreLine }], // (a placeholder name: Joshua may pick another)
      lots: this.hood.lots,
      start: this.hood.home.spawn,
    });
    world.add(this.roads.group);
    if (this.roads.problems.length) console.warn('[roads]', this.roads.problems);
    if (this.roads.notes.length) console.info('[roads]', this.roads.notes);
    // ---- E: every lawn's grass, and the yards planted ----
    // (nothing grows on a road or its edge: 1.5 m round it)
    this.street = plantStreet(this.hood.lots, ground, (x, z) => this.roads.onRoad(x, z, 1.5));
    world.add(this.street.group);
    // ---- A: the business (its save, clock, money, customers and jobs), with the lawns handed in ----
    this.economy = createEconomy({
      lots: this.hood.lots, notice, uiRoot: uiHost, cutWidth: () => this.crew?.cutWidth(this.player.who) ?? 0.45,
      // (the phone's map: D's street until stream C's roads are handed in, and where the two of them are)
      streets: [this.hood.centreLine],
      positions: () => (['kimberly', 'mark'] as const).flatMap((who) => {
        const p = player.spotOf(who);
        return p ? [{ ...p, playing: player.who === who }] : [];
      }),
    });
    this.economy.setRoads(this.roads);
    for (const lot of this.hood.lots) this.economy.attachLawns(lot.id, this.street.lawns.get(lot.id) ?? []);
    addControls(ECONOMY_CONTROLS.map((c) => ({ ...c, group: ECONOMY_TABS[c.id] ?? TAB_CARDS })));
    // ---- the home: porch, steps and floors to walk on, the front door (the key opens it; it locks behind you),
    //      the rooms inside, and the 🎒 bags (it needs the business's save) ----
    this.homeWiring = wireHome({ hood: this.hood, ground, world, player, streetWalls: this.streetWalls, save: this.economy.save, notice, layer });
    // ---- B: the shed at home, its shop, and the mower out ----
    // (the shed stands beside the couple's driveway end, its door facing the way their mower is parked, so the mower
    //  taken out is set down just where D left room for it: the shop parks it 1.5 m out from the door and 2.2 m aside)
    const park = this.hood.home.mower;
    const shedYaw = park.yaw;
    const shed = {
      x: park.x - Math.sin(shedYaw) * 1.5 - Math.cos(shedYaw) * 2.2,
      z: park.z - Math.cos(shedYaw) * 1.5 + Math.sin(shedYaw) * 2.2,
      yaw: shedYaw,
    };
    this.shed = new IslandShed();
    this.shed.root.position.set(shed.x, ground(shed.x, shed.z), shed.z);
    this.shed.root.rotation.y = shedYaw;
    world.add(this.shed.root);
    // (the pickup is parked at home on the driveway, 4 m on from the mowers' spot toward the street, facing it)
    this.vehicles = createVehicles({
      wallet: this.economy.wallet, save: this.economy.save, world, ground,
      home: { x: park.x + Math.sin(shedYaw) * 4, z: park.z + Math.cos(shedYaw) * 4, yaw: shedYaw },
    });
    this.shop = createMowerShop({
      wallet: this.economy.wallet, save: this.economy.save, uiRoot: uiHost, notice, ground, shed,
      kimberlyWeek: () => this.player.kimberlyWeek, played: () => this.player.who, garage: this.vehicles.garage,
    });
    addControls([{ id: 'mgShop', selector: '.mg-shop', label: 'Mower shop (the shed)', whenNeeded: true, group: TAB_SHED }]);
    // (the corded mower's socket: by the house, where the couple start, 0.4 m up)
    const h = this.hood.home.spawn;
    this.crew = new MowerCrew({
      shop: this.shop, world, ground, player, notice, vehicles: this.vehicles,
      rigWalls: lotWalls(this.hood.lots),
      socket: { x: h.x, y: ground(h.x, h.z) + 0.4, z: h.z },
      // its blade cuts what it swept, on any lawn under it
      cut: (x0, z0, x1, z1, width) => { for (const p of this.street.patches) if (p.contains(x1, z1, 1)) p.cut(x0, z0, x1, z1, width); },
      // (what can't be driven into: each lot's obstacles, the house, fences, trunks)
      blocked: (x, z) => this.hood.lots.some((l) => l.obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 0.4)),
    });
    this.badge = new DriveBadge(layer, () => { if (this.speedUps > 0) { this.speedUps--; this.vehicles.speedUp(60); } }, () => this.vehicles.recall());
    addControls(onTab(DRIVE_CONTROLS, TAB_TOP));
    // ---- the money and the yard banner (top middle) ----
    this.moneyEl = el('div', 'mg-money', layer);
    this.yardEl = el('div', 'mg-yard', layer);
    this.yardEl.textContent = '🏡 Yard · % mown'; // (what Edit controls shows before you stand in one)
    this.yardEl.hidden = true;
    addControls([
      { id: 'mgMoney', selector: '.mg-money', label: 'Money (💵)', group: TAB_TOP },
      { id: 'mgYard', selector: '.mg-yard', label: 'Yard (how much is mown)', whenNeeded: true, group: TAB_TOP },
    ]);
    // (before the rest of the HUD, so its Settings panel opens over them)
    layer.insertBefore(this.yardEl, layer.firstChild);
    layer.insertBefore(this.moneyEl, layer.firstChild);
    this.economy.wallet.onChange(() => this.showMoney());
    this.showMoney();
    addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !e.repeat && this.prompt !== null) this.act(); });
  }

  /** The prompt button, or E: whatever it says (the crew's words first: mowers, the pickup, the trailer). */
  act(): void {
    const s = this.player.spot();
    if (!s) return;
    if (this.crew.act()) return;
    if (this.homeWiring.act(this.prompt, s.who, s.x, s.z)) return;
    if (this.knock && this.prompt === this.knock.label) { this.economy.act(this.knock); return; } // (KNOCK or FLYER)
    if (this.prompt === this.shop.promptWord) { if (this.shop.isOpen) this.shop.close(); else this.shop.open(); }
  }

  /** Each frame (after the player has moved; `camera` in the island's own metres). */
  update(dt: number, swappedTo: string, camera: THREE.Camera): void {
    const s = this.player.spot();
    // both of them's mowers (pushed, ridden, parked), the pickup and the trailer, auto-travel; every blade cuts. (The
    // one not played keeps hold of theirs on a swap: their mind pushes it on, src/mind/companion.ts)
    this.crew.update(dt, swappedTo as 'kimberly' | 'mark');
    this.shed.tick(dt);
    // the drive badge: the speed while driving, the ETA while the pickup drives itself
    const riding = s ? this.crew.ridingNow(s.who) : null;
    const mark = this.vehicles.mapMarker(), travel = this.vehicles.travel;
    this.badge.update(dt, mark && travel
      ? { kind: 'travel', to: 'the job', etaText: mark.etaText, speedUps: this.speedUps, returning: travel.state === 'returning' }
      : riding && this.crew.driving ? { kind: 'driving', speed: riding.speed } : null);
    // the business: its clock moves on, the lawns grow by it (A grows them), jobs are watched, graded and paid
    this.economy.update(dt);
    // the street and its greenery drawn for where the camera is (near in detail, far simple; A grows the grass, so 0)
    this.hood.update(camera);
    this.roads.update(camera);
    this.street.update(dt, camera, 0);
    // the yard banner: whose yard this is, how far it is mown, and whether it is booked
    const lotId = s ? this.lotAt(s.x, s.z) : null;
    const v = lotId ? this.economy.jobs.view(lotId) : null;
    if (lotId && v) {
      const pct = Math.floor(this.mownShare(lotId) * 100);
      this.yardEl.textContent = v.isHome
        ? `🏡 Home · ${pct}% mown`
        : v.state === 'done' ? `🏡 ${v.owner} · mown ✓`
          : !v.booked ? `🏡 ${v.owner} · ${pct}% mown · not booked`
            : `🏡 ${v.owner} · ${pct}% mown · pays $${v.price}`;
      this.yardEl.hidden = false;
    } else this.yardEl.hidden = true;
    // the prompt: the crew's (LET GO / PUSH MOWER, SIT / GET OFF, DRIVE, LOAD MOWER / UNLOAD, HITCH / UNHITCH) first;
    // then SHED at the shed door (its doors swing open while you stand there); KNOCK at a neighbour's door
    const crewSays = this.crew.prompt();
    const busy = !!s && (!!this.crew.ridingNow(s.who) || this.crew.mowerOf(s.who)?.pushedBy === s.who);
    const atShed = !!s && !busy && this.shop.atShed(s.x, s.z);
    this.shed.setOpen(atShed || this.shop.isOpen);
    if (!atShed && this.shop.isOpen) this.shop.close(); // (walking away from the shed closes it)
    // (the home: its door, the fridge, the toilet, the bed... after the mowers and the shed, before KNOCK and FLYER)
    if (s) this.homeWiring.update(dt, camera, s.who, this.homeStick);
    // INSIDE THE HOUSE, FIRST PERSON (v0.11.0): the third-person camera sits high behind them and, kept inside the
    // walls, ended up above the rooms looking over their head (the preview). So stepping in the front door puts the
    // view in their eyes, and stepping out again gives back the view they had.
    const inside = !!s && !!this.homeWiring.home?.inside(s.x, s.z);
    const rig = this.player.rig;
    if (inside && !this.indoorView && rig.mode === 'third') { this.indoorView = true; this.player.toggleView(); }
    else if (!inside && this.indoorView) { this.indoorView = false; if (rig.mode === 'first') this.player.toggleView(); }
    const homeSays = s && !busy && !crewSays && !atShed ? this.homeWiring.prompt(s.who, s.x, s.z) : null;
    this.knock = s && !busy && !crewSays && !atShed && !homeSays ? this.economy.promptAt(s.x, s.z) : null;
    const label = crewSays ?? (atShed ? this.shop.promptWord : homeSays ?? this.knock?.label ?? null);
    if (label !== this.prompt) { this.prompt = label; this.setPrompt(label); }
  }

  /** The lot whose lawn this spot is on (2 m round it), or null. */
  private lotAt(x: number, z: number): string | null {
    for (const [id, patches] of this.street.lawns) for (const p of patches) if (p.contains(x, z, 2)) return id;
    return null;
  }

  /** A lot's lawns: how much of them is mown (by area). */
  private mownShare(lotId: string): number {
    const ps = this.street.lawns.get(lotId) ?? [];
    let a = 0, cut = 0;
    for (const p of ps) { a += p.area; cut += p.area * p.cutShare; }
    return a > 0 ? cut / a : 0;
  }

  private showMoney(): void { this.moneyEl.textContent = `💵 $${this.economy.wallet.money.toLocaleString()}`; }
}

function el(tag: string, cls: string, parent: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  parent.appendChild(e);
  return e;
}
