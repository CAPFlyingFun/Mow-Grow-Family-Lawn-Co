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
//   B  MOWERS AND THE SHED (game/mowers)
//                                      the shed at home (SHED): buy, sell, trade in, upgrade (Hill Climb style) and take
//                                      a mower out; the one out is parked by the shed, pushed with both hands
//
// WHAT HAPPENS EACH FRAME (`update`, after the player has moved):
//   the mower follows whoever pushes it (its handle 1.1 m ahead of them, turned their way), their hands on its grips;
//   its blade cuts the lawn under it; the business's clock moves on (lawns grow by it; jobs are watched, graded, paid);
//   the prompt button says what can be done here: LET GO / PUSH MOWER / SHED / KNOCK; the yard banner says whose yard
//   this is and how it stands.
// ============================================================================
import * as THREE from 'three';
import type { GripShape } from '@charb/actor/handGrip';
import type { Hand } from '../../vendor/gdm/src/core/contracts';
import type { Player } from '../player/player';
import { addControls } from '../../vendor/gdm/src/ui/layoutEditor';
import { createNeighbourhood, type Neighbourhood } from '../world/lots';
import { StreetWalls } from './streetWalls';
import { createRoads, type Roads, type BakedRoads } from '../world/roads';
import { plantStreet, type Street } from './grass/demo';
import { createEconomy, type Economy } from './economy/economy';
import type { EconomyPrompt } from './economy/jobs';
import { ECONOMY_CONTROLS } from './ui/economyUi';
import { createMowerShop, kimberlyCanUse, isWalkBehind, PREFERS_RIDING_WEEK, shedStandIn, HANDLE_REACH, type MowerModel, type MowerShop } from './mowers';

/** You can take hold of the mower within this far of its handle (metres). */
const REACH = 1.4;
/** The street's seed: the same street every time (world/lots). */
const STREET_SEED = 1;

type Who = 'kimberly' | 'mark';

export class Game {
  readonly hood: Neighbourhood;
  /** C: Wailua's roads (real ones once baked; a stand-in highway till then), D's street joined in. */
  readonly roads: Roads;
  readonly street: Street;
  readonly economy: Economy;
  readonly shop: MowerShop;
  /** The mower out of the shed now (parked, or pushed). */
  mower: MowerModel;
  private readonly moneyEl: HTMLElement;
  private readonly yardEl: HTMLElement;
  private readonly hand = { x: 0, z: 0 };
  /** What the prompt says now (null: hidden), and the knock it stands for. */
  private prompt: string | null = null;
  private knock: EconomyPrompt | null = null;
  /** How far ahead of the one pushing it the mower rolls (mowers HANDLE_REACH). */
  reach = HANDLE_REACH;
  // (their hands on the handle: whose, each hand's pose, and the bits worked out each frame)
  private gripping = '';
  private readonly gripPose = { left: new THREE.Matrix4(), right: new THREE.Matrix4() };
  private readonly gAt = new THREE.Vector3();
  private readonly gAxis = new THREE.Vector3();
  private readonly gPalm = new THREE.Vector3();
  private readonly gWrap = new THREE.Vector3();
  private readonly gA = new THREE.Vector3();
  private readonly gB = new THREE.Vector3();
  private readonly pushAt = { x: 0, z: 0 };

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
    player.walls = new StreetWalls(this.hood.lots);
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
    this.street = plantStreet(this.hood.lots, ground);
    world.add(this.street.group);
    // ---- A: the business (its save, clock, money, customers and jobs), with the lawns handed in ----
    this.economy = createEconomy({
      lots: this.hood.lots, notice, uiRoot: uiHost, cutWidth: () => this.mower?.kind.cutWidth ?? 0.45,
      // (the phone's map: D's street until stream C's roads are handed in, and where the two of them are)
      streets: [this.hood.centreLine],
      positions: () => (['kimberly', 'mark'] as const).flatMap((who) => {
        const p = player.spotOf(who);
        return p ? [{ ...p, playing: player.who === who }] : [];
      }),
    });
    this.economy.setRoads(this.roads);
    for (const lot of this.hood.lots) this.economy.attachLawns(lot.id, this.street.lawns.get(lot.id) ?? []);
    addControls([...ECONOMY_CONTROLS]);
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
    const shedMesh = shedStandIn();
    shedMesh.position.set(shed.x, ground(shed.x, shed.z), shed.z);
    shedMesh.rotation.y = shedYaw;
    world.add(shedMesh);
    this.shop = createMowerShop({
      wallet: this.economy.wallet, save: this.economy.save, uiRoot: uiHost, notice, ground, shed,
      kimberlyWeek: () => this.player.kimberlyWeek,
    });
    addControls([{ id: 'mgShop', selector: '.mg-shop', label: 'Mower shop (the shed)', whenNeeded: true }]);
    this.mower = this.bringOut();
    this.shop.onTakeOut(() => {
      this.letGo();
      this.mower.dispose();
      this.mower = this.bringOut();
    });
    // ---- the money and the yard banner (top middle) ----
    this.moneyEl = el('div', 'mg-money', layer);
    this.yardEl = el('div', 'mg-yard', layer);
    this.yardEl.textContent = '🏡 Yard · % mown'; // (what Edit controls shows before you stand in one)
    this.yardEl.hidden = true;
    addControls([
      { id: 'mgMoney', selector: '.mg-money', label: 'Money (💵)' },
      { id: 'mgYard', selector: '.mg-yard', label: 'Yard (how much is mown)', whenNeeded: true },
    ]);
    // (before the rest of the HUD, so its Settings panel opens over them)
    layer.insertBefore(this.yardEl, layer.firstChild);
    layer.insertBefore(this.moneyEl, layer.firstChild);
    this.economy.wallet.onChange(() => this.showMoney());
    this.showMoney();
    addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !e.repeat && this.prompt !== null) this.act(); });
  }

  /** The mower out of the shed, made and parked by the shed door (a corded one plugged in at the house). */
  private bringOut(): MowerModel {
    const m = this.shop.makeModel(this.shop.out());
    const p = this.shop.parkSpot();
    m.place(p.x, p.z, p.yaw, this.ground(p.x, p.z));
    m.lastX = p.x; m.lastZ = p.z;
    // (the corded mower's socket: by the house, where the couple start, 0.4 m up)
    const h = this.hood.home.spawn;
    m.setSocket({ x: h.x, y: this.ground(h.x, h.z) + 0.4, z: h.z });
    this.world.add(m.root);
    return m;
  }

  /** The prompt button, or E: LET GO, PUSH MOWER, SHED or KNOCK, whichever it says. */
  act(): void {
    const s = this.player.spot();
    if (!s) return;
    if (this.knock && this.prompt === this.knock.label) { this.economy.act(this.knock); return; } // (KNOCK or FLYER)
    if (this.prompt === this.shop.promptWord) { if (this.shop.isOpen) this.shop.close(); else this.shop.open(); return; }
    if (this.mower.pushedBy) { this.letGo(); return; }
    // Kimberly's weeks (Joshua, 2026-11-28: any mower until 28 weeks; then powered push mowers and the Cloud Nine to 36, riding preferred from 30)
    if (s.who === 'kimberly' && !kimberlyCanUse(this.mower.kind, this.player.kimberlyWeek)) {
      this.notice(`Kimberly: "Not at ${Math.floor(this.player.kimberlyWeek)} weeks! Mark, your turn 😅"`);
      return;
    }
    // (from 30 weeks she would rather ride: she still will push a powered one where it's needed, and says so)
    if (s.who === 'kimberly' && this.player.kimberlyWeek >= PREFERS_RIDING_WEEK && isWalkBehind(this.mower.kind)) {
      this.notice(`Kimberly: "${Math.floor(this.player.kimberlyWeek)} weeks… I'd rather be riding, but this yard needs the small one 😅"`);
    }
    this.mower.pushedBy = s.who;
    this.player.setLoad(s.who, { topPace: this.mower.kind.topPace, effort: this.mower.kind.effort });
    this.mower.lastX = this.mower.x; this.mower.lastZ = this.mower.z;
  }

  private letGo(): void {
    if (this.mower.pushedBy) this.player.setLoad(this.mower.pushedBy as Who, null);
    this.mower.pushedBy = '';
    this.release();
  }

  /**
   * THEIR HANDS ON THE HANDLE (Joshua, 2026-11-28: "the hands should grip around the handle and the hands move the
   * mower", both of them): each hand reaches for its grip and closes round it, as GDM's hands hold a rail (GDM main.ts,
   * the chair's backrest: `gripPose`, `reach` the first time, then `moveReach` as it moves, `hold` the bar). Each
   * mower's grips are its own (mowers `grip`); their palms come onto them from above and behind.
   */
  grip(who: Who): void {
    const hands = this.player.bodyOf(who)?.hands;
    if (!hands) return;
    const root = this.mower.root, G = this.mower.grip;
    root.updateMatrixWorld(true);
    const first = this.gripping !== who;
    if (first && this.gripping) this.release();
    for (const hand of ['left', 'right'] as Hand[]) {
      if (hands.hasGun(hand)) continue;
      const x = hand === 'left' ? G.x : -G.x;
      this.gAt.set(x, G.y, G.z).applyMatrix4(root.matrixWorld);
      this.gAxis.set(1, 0, 0).transformDirection(root.matrixWorld);
      this.gPalm.set(G.palm[0], G.palm[1], G.palm[2]).normalize().transformDirection(root.matrixWorld); // (palm onto it)
      this.gWrap.crossVectors(this.gPalm, this.gAxis).multiplyScalar(G.wrap);                         // (fingers round)
      hands.gripPose(hand, this.gAt, this.gAxis, this.gPalm, this.gWrap, G.radius, this.gripPose[hand]);
      this.gA.set(x - G.half, G.y, G.z).applyMatrix4(root.matrixWorld);
      this.gB.set(x + G.half, G.y, G.z).applyMatrix4(root.matrixWorld);
      const shape: GripShape = { kind: 'cylinder', a: [this.gA.x, this.gA.y, this.gA.z], b: [this.gB.x, this.gB.y, this.gB.z], radius: G.radius };
      if (first) { hands.reach(hand, this.gripPose[hand], undefined, true); hands.hold(hand, shape); }
      else { hands.moveReach(hand, this.gripPose[hand]); hands.hold(hand, shape, true); }
    }
    this.gripping = who;
  }

  /** Their hands let go and come back to their own pose. */
  release(): void {
    const hands = this.gripping ? this.player.bodyOf(this.gripping as Who)?.hands : null;
    if (hands) for (const hand of ['left', 'right'] as Hand[]) { hands.hold(hand, null); hands.reach(hand, null); }
    this.gripping = '';
  }

  /** Each frame (after the player has moved; `camera` in the island's own metres). */
  update(dt: number, swappedTo: string, camera: THREE.Camera): void {
    const s = this.player.spot();
    // (swapped away from the one pushing: they KEEP HOLD, and their mind pushes on: src/mind/companion.ts, which also
    //  moves the mower for them; switched back, the player pushes on from there)
    const m = this.mower;
    if (s && m.pushedBy === s.who) {
      // it rolls HANDLE_REACH in front of them, turned their way (a corded one no further than its cord reaches)
      this.pushAt.x = s.x + Math.sin(s.yaw) * this.reach;
      this.pushAt.z = s.z + Math.cos(s.yaw) * this.reach;
      m.clampToCord(this.pushAt);
      m.place(this.pushAt.x, this.pushAt.z, s.yaw, this.ground(this.pushAt.x, this.pushAt.z));
      this.grip(s.who);
      // its blade cuts what it swept since last frame, on any lawn under it
      for (const p of this.street.patches) if (p.contains(this.pushAt.x, this.pushAt.z, 1)) p.cut(m.lastX, m.lastZ, this.pushAt.x, this.pushAt.z, m.kind.cutWidth);
      m.lastX = this.pushAt.x; m.lastZ = this.pushAt.z;
    }
    m.tick(dt);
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
    // the prompt: LET GO while pushing; PUSH MOWER at its handle; SHED at the shed door; KNOCK at a neighbour's door
    let near = false;
    if (s && !m.pushedBy) {
      m.handleSpot(this.hand);
      near = Math.hypot(this.hand.x - s.x, this.hand.z - s.z) < REACH;
    }
    const atShed = !!s && !m.pushedBy && this.shop.atShed(s.x, s.z);
    if (!atShed && this.shop.isOpen) this.shop.close(); // (walking away from the shed closes it)
    this.knock = s && !m.pushedBy && !near && !atShed ? this.economy.promptAt(s.x, s.z) : null;
    const label = s && m.pushedBy === s.who ? 'LET GO' : near ? 'PUSH MOWER' : atShed ? this.shop.promptWord : this.knock?.label ?? null;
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
