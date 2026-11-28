// ============================================================================
// game.ts: THE FIRST GAMEPLAY: mowing the neighbours' lawns for money.
//
//   THE YARDS     a few neighbours' lawns near the home lot (YARDS), each laid down on the flattest ground found near
//                 its spot (`flattest`: Joshua, "automatically find locations with minimal elevation changes"), with a
//                 sign over it: whose it is and what they pay. They start overgrown.
//   THE MOWER     the old reel push mower, parked by the home lot. Walk up to its handle and tap PUSH (or press E): it
//                 rolls in front of you, cutting a stripe; tap LET GO to leave it.
//                 Pushing it: no faster than a jog, and harder work than walking (their stamina goes quicker).
//                 Kimberly stops using push mowers at 20 weeks (Joshua's plan): she'll say so.
//   PAY           a lawn mown to PAID_AT (95 %) pays its price at once: money (💵 top middle) and a notice.
//                 Then it grows back over REGROW_SECONDS (lawn.ts) and can be mown and paid for again.
//   SAVED         the money, and when each yard was last paid, are kept on this phone (SAVE_KEY): a lawn paid a while ago
//                 comes back as grown as it would be.
//
// Its own pieces of screen (in GDM's look): the 💵 money (top middle) and the yard you stand in and how much of it is
// mown (under it). PUSH MOWER / LET GO is GDM's own prompt button (movable in Settings -> Edit controls).
// ============================================================================
import * as THREE from 'three';
import { Lawn, blowWind, REGROW_SECONDS } from './lawn';
import { Mower, MOWERS, HANDLE_REACH, GRIP } from './mower';
import type { GripShape } from '@charb/actor/handGrip';
import type { Hand } from '../../vendor/gdm/src/core/contracts';
import type { Player } from '../player/player';
import { addControls } from '../../vendor/gdm/src/ui/layoutEditor';

/** A neighbour's yard: whose, how far from the home lot (metres east, south) to look for flat ground, its size. */
interface YardPlan { readonly id: string; readonly owner: string; readonly east: number; readonly south: number; readonly width: number; readonly depth: number }
const YARDS: readonly YardPlan[] = [
  { id: 'akana', owner: 'The Akanas', east: 30, south: -10, width: 12, depth: 9 },
  { id: 'lee', owner: 'Mrs. Lee', east: 10, south: 35, width: 14, depth: 10 },
  { id: 'silva', owner: 'The Silvas', east: -35, south: 20, width: 18, depth: 12 },
];
/** A lawn pays when this share of it is mown. */
const PAID_AT = 0.95;
/** Its price: this much a square metre, plus a call-out (rounded to whole dollars). */
const PER_SQUARE_METRE = 0.2, CALL_OUT = 5;
/** You can take hold of the mower within this far of its handle (metres). */
const REACH = 1.4;
const SAVE_KEY = 'mg.game.v1';

interface Save { money: number; paidAt: Record<string, number> }

interface Yard {
  readonly plan: YardPlan;
  readonly lawn: Lawn;
  readonly price: number;
  /** It has been mown and paid for, and has not grown back enough to need it again. */
  paid: boolean;
}

export class Game {
  private readonly yards: Yard[] = [];
  readonly mower: Mower;
  private money = 0;
  private save: Save = { money: 0, paidAt: {} };
  private readonly moneyEl: HTMLElement;
  private readonly yardEl: HTMLElement;
  private readonly hand = { x: 0, z: 0 };
  private elapsed = 0;
  /** How far ahead of the one pushing it the mower rolls (mower.ts HANDLE_REACH). */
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

  constructor(
    private readonly world: THREE.Object3D,
    private readonly ground: (x: number, z: number) => number,
    home: { x: number; z: number },
    private readonly player: Player,
    private readonly notice: (text: string) => void,
    /** GDM's prompt button (its HUD `setPrompt`): shown with a word, or hidden (null). */
    private readonly setPrompt: (label: string | null) => void,
    uiHost: HTMLElement,
  ) {
    this.load();
    // ---- the yards ----
    for (const plan of YARDS) {
      const at = flattest(ground, home.x + plan.east, home.z + plan.south, plan.width, plan.depth);
      const lawn = new Lawn(plan.width, plan.depth);
      lawn.place(at.x, at.z, 0, ground);
      world.add(lawn.mesh);
      const price = Math.round(plan.width * plan.depth * PER_SQUARE_METRE + CALL_OUT);
      const yard: Yard = { plan, lawn, price, paid: false };
      // (paid a while ago: grown back as far as it would have; long enough ago, overgrown and due again)
      const since = (Date.now() - (this.save.paidAt[plan.id] ?? 0)) / 1000;
      if (since < REGROW_SECONDS) { lawn.mownLongAgo(since / REGROW_SECONDS); yard.paid = true; }
      this.yards.push(yard);
      // (its sign stands off the lawn's corner, high, so it is not in the way walking past it)
      const sx = at.x - plan.width / 2 - 1.5, sz = at.z - plan.depth / 2 - 1.5;
      world.add(sign(`🏡 ${plan.owner} · $${price}`, sx, ground(sx, sz) + 2.6, sz));
    }
    // ---- the mower, parked by the home lot ----
    this.mower = new Mower(MOWERS.reel);
    const mx = home.x + 4, mz = home.z + 2;
    this.mower.place(mx, mz, Math.PI / 2, ground(mx, mz));
    world.add(this.mower.root);
    // ---- its pieces of screen ----
    // (inside GDM's HUD, as its own controls are, so Settings -> Edit controls moves and sizes them too: Joshua,
    //  2026-11-28, "really all of the UI"; GDM v0.2.185 layoutEditor.ts `addControls`)
    const layer = uiHost.querySelector<HTMLElement>('.gd-hud') ?? uiHost;
    this.moneyEl = el('div', 'mg-money', layer);
    this.yardEl = el('div', 'mg-yard', layer);
    this.yardEl.textContent = '🏡 Yard · % mown'; // (what Edit controls shows before you stand in one)
    this.yardEl.hidden = true;
    addControls([
      { id: 'mgMoney', selector: '.mg-money', label: 'Money (💵)' },
      { id: 'mgYard', selector: '.mg-yard', label: 'Yard (how much is mown)', whenNeeded: true },
    ]);
    addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !e.repeat && this.prompt !== null) this.act(); });
    // (before the rest of the HUD, so its Settings panel opens over them)
    layer.insertBefore(this.yardEl, layer.firstChild);
    layer.insertBefore(this.moneyEl, layer.firstChild);
    this.showMoney();
  }

  /** What the prompt says now (null: hidden). */
  private prompt: string | null = null;

  /** PUSH or LET GO (GDM's prompt button, or E). */
  act(): void {
    const s = this.player.spot();
    if (!s) return;
    if (this.mower.pushedBy) { this.letGo(); return; }
    // Kimberly far enough along stops pushing mowers (Joshua: "push mowers off around 20 weeks")
    if (s.who === 'kimberly' && this.player.kimberlyWeek >= this.mower.kind.pregnantUntilWeek) {
      this.notice(`Kimberly: "Not at ${Math.floor(this.player.kimberlyWeek)} weeks! Mark, your turn 😅"`);
      return;
    }
    this.mower.pushedBy = s.who;
    this.player.setLoad(s.who, { topPace: this.mower.kind.topPace, effort: this.mower.kind.effort });
    this.mower.lastX = this.mower.x; this.mower.lastZ = this.mower.z;
  }

  private letGo(): void {
    if (this.mower.pushedBy) this.player.setLoad(this.mower.pushedBy as 'kimberly' | 'mark', null);
    this.mower.pushedBy = '';
    this.release();
  }

  /**
   * THEIR HANDS ON THE HANDLE (Joshua, 2026-11-28: "the hands should grip around the handle and the hands move the
   * mower", both of them): each hand reaches for its grip and closes round it, as GDM's hands hold a rail (GDM main.ts,
   * the chair's backrest: `gripPose`, `reach` the first time, then `moveReach` as it moves, `hold` the bar). Their palms
   * come down on the grips from behind and above, the fingers round over the top to the front.
   */
  private grip(who: 'kimberly' | 'mark'): void {
    const hands = this.player.bodyOf(who)?.hands;
    if (!hands) return;
    const root = this.mower.root;
    root.updateMatrixWorld(true);
    const first = this.gripping !== who;
    if (first && this.gripping) this.release();
    for (const hand of ['left', 'right'] as Hand[]) {
      if (hands.hasGun(hand)) continue;
      const x = hand === 'left' ? GRIP.x : -GRIP.x;
      this.gAt.set(x, GRIP.y, GRIP.z).applyMatrix4(root.matrixWorld);
      this.gAxis.set(1, 0, 0).transformDirection(root.matrixWorld);
      this.gPalm.set(GRIP.palm[0], GRIP.palm[1], GRIP.palm[2]).normalize().transformDirection(root.matrixWorld); // (palm onto it)
      this.gWrap.crossVectors(this.gPalm, this.gAxis).multiplyScalar(GRIP.wrap);                             // (fingers round)
      hands.gripPose(hand, this.gAt, this.gAxis, this.gPalm, this.gWrap, GRIP.radius, this.gripPose[hand]);
      this.gA.set(x - GRIP.half, GRIP.y, GRIP.z).applyMatrix4(root.matrixWorld);
      this.gB.set(x + GRIP.half, GRIP.y, GRIP.z).applyMatrix4(root.matrixWorld);
      const shape: GripShape = { kind: 'cylinder', a: [this.gA.x, this.gA.y, this.gA.z], b: [this.gB.x, this.gB.y, this.gB.z], radius: GRIP.radius };
      if (first) { hands.reach(hand, this.gripPose[hand], undefined, true); hands.hold(hand, shape); }
      else { hands.moveReach(hand, this.gripPose[hand]); hands.hold(hand, shape, true); }
    }
    this.gripping = who;
  }

  /** Their hands let go and come back to their own pose. */
  private release(): void {
    const hands = this.gripping ? this.player.bodyOf(this.gripping as 'kimberly' | 'mark')?.hands : null;
    if (hands) for (const hand of ['left', 'right'] as Hand[]) { hands.hold(hand, null); hands.reach(hand, null); }
    this.gripping = '';
  }

  /** Each frame (after the player has moved): the mower follows whoever pushes it and cuts; lawns grow; pay. */
  update(dt: number, swappedTo: string): void {
    this.elapsed += dt;
    blowWind(this.elapsed);
    const s = this.player.spot();
    // (swapped away from the one pushing: they let go, the mower stays)
    if (this.mower.pushedBy && this.mower.pushedBy !== swappedTo) this.letGo();
    const m = this.mower;
    if (s && m.pushedBy === s.who) {
      // it rolls HANDLE_REACH in front of them, turned their way
      const x = s.x + Math.sin(s.yaw) * this.reach, z = s.z + Math.cos(s.yaw) * this.reach;
      m.place(x, z, s.yaw, this.ground(x, z));
      this.grip(s.who);
      for (const y of this.yards) {
        if (!y.lawn.contains(x, z, 1)) continue;
        y.lawn.cut(m.lastX, m.lastZ, x, z, m.kind.cutWidth);
      }
      m.lastX = x; m.lastZ = z;
    }
    // lawns grow; one mown far enough pays
    let here: Yard | null = null;
    for (const y of this.yards) {
      y.lawn.grow(dt);
      y.lawn.flush();
      if (!y.paid && y.lawn.cutShare >= PAID_AT) {
        y.paid = true;
        this.money += y.price;
        this.save.paidAt[y.plan.id] = Date.now();
        this.store();
        this.showMoney();
        this.notice(`✅ ${possessive(y.plan.owner)} lawn is done! +$${y.price}`);
      }
      // (grown back: due again)
      if (y.paid && y.lawn.cutShare < 0.05) y.paid = false;
      if (s && y.lawn.contains(s.x, s.z, 2)) here = y;
    }
    // what the yard you stand in needs
    if (here) {
      const pct = Math.floor(here.lawn.cutShare * 100);
      this.yardEl.textContent = here.paid ? `🏡 ${here.plan.owner} · mown ✓ (growing back)` : `🏡 ${here.plan.owner} · ${pct}% mown · pays $${here.price}`;
      this.yardEl.hidden = false;
    } else this.yardEl.hidden = true;
    // PUSH when near the handle; LET GO while pushing
    let near = false;
    if (s && !m.pushedBy) {
      m.handleSpot(this.hand);
      near = Math.hypot(this.hand.x - s.x, this.hand.z - s.z) < REACH;
    }
    const label = s && m.pushedBy === s.who ? 'LET GO' : near ? 'PUSH MOWER' : null;
    if (label !== this.prompt) { this.prompt = label; this.setPrompt(label); }
  }

  private showMoney(): void { this.moneyEl.textContent = `💵 $${this.money.toLocaleString()}`; }

  private load(): void {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) { const s = JSON.parse(raw) as Save; this.save = { money: s.money ?? 0, paidAt: s.paidAt ?? {} }; }
    } catch { /* (no saved game, or private browsing) */ }
    this.money = this.save.money;
  }

  private store(): void {
    this.save.money = this.money;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch { /* (private browsing) */ }
  }
}

/**
 * THE FLATTEST GROUND near (x, z) for a w x d lawn: tries spots every 4 m up to 40 m round it, and keeps the one whose
 * corners, edges and middle differ least in height (and stand above the sea). Joshua: "automatically find locations
 * with minimal elevation changes".
 */
function flattest(ground: (x: number, z: number) => number, x: number, z: number, w: number, d: number): { x: number; z: number } {
  let best = { x, z }, bestScore = Infinity;
  for (let dz = -40; dz <= 40; dz += 4) for (let dx = -40; dx <= 40; dx += 4) {
    const cx = x + dx, cz = z + dz;
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) {
      const h = ground(cx + (i / 4 - 0.5) * w, cz + (j / 4 - 0.5) * d);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (lo < 1) continue; // (not on the beach or in the water)
    const score = hi - lo + Math.hypot(dx, dz) * 0.01; // (and, between equals, the nearest)
    if (score < bestScore) { bestScore = score; best = { x: cx, z: cz }; }
  }
  return best;
}

/** A sign over a yard: words on a card that always faces the camera. */
function sign(text: string, x: number, y: number, z: number): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(16, 26, 46, 0.82)';
  g.beginPath(); g.roundRect(4, 4, 504, 88, 24); g.fill();
  g.strokeStyle = 'rgba(94, 232, 200, 0.8)'; g.lineWidth = 4; g.stroke();
  g.fillStyle = '#eaf2ff';
  g.font = '600 40px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  s.scale.set(2.8, 0.525, 1);
  s.position.set(x, y, z);
  return s;
}

/** "The Akanas'", "Mrs. Lee's". */
function possessive(name: string): string { return name.endsWith('s') ? `${name}'` : `${name}'s`; }

function el(tag: string, cls: string, parent: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  parent.appendChild(e);
  return e;
}
