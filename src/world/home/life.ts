// ============================================================================
// life.ts: USING THE THINGS IN THE HOME: eating and drinking at the fridge, the pantry and the sink, the toilet, the
// shower, sitting on the sofa or the rocking chair, lying down in bed (Joshua, 2026-11-28: "going in the house to eat
// and explore").
//
// WHAT HAPPENS (for whoever is played, at the prompt; the same `start` is there for their mind later: stream F):
//   FRIDGE / PANTRY  GDM's food panel opens (foodPanel.ts, copied): a tile picked is eaten right there, its food and
//                    water into their vitals over GDM's times (food 12 s, a drink 5 s: Joshua for GDM, 2026-11-22),
//                    through the player's `eatFor` (stream F's); the fridge's and pantry's stock goes down (saved).
//   DRINK WATER      at the kitchen sink: 250 mL of water over 5 s.
//   USE TOILET       GDM's toilet sit: they sit (the body's own `sitFor`, GDM's sitPose.ts) for their vitals' own
//                    visit (`bathroomVisit`: 12 s with the bowels to go, else 5 s), then are emptied (`relieve`).
//   SHOWER           they stand under it a few seconds and come out wet (GDM's wet skin, shiny for 2 minutes).
//   SIT DOWN         the sofa's seats, the rocking chair: seated (GDM's open sit, asked every frame as GDM's
//                    homeMindBody.ts does: `sitFor(SIT_AHEAD, true)`), their vitals recovering as seated ones do.
//   LIE DOWN         their side of the bed (any side): GDM's lie (they sit on its edge with their back to it, swing
//                    round and lie back: the body's own `lieOn`, homeMindBody.ts's bed plan), their vitals asleep.
//   GET UP           (or pushing the MOVE stick) stands them up again, where they were.
//   LOOK IN          the crib 👶: a word about it.
// Each starts with them put on the thing's spot (GDM's slot: where the body stands to use it, facing its way) and held
// there (the player's `hold`, as a riding mower holds its driver), and ends with them let go where they stand.
// ============================================================================
import type { SmartObject, ObjectSlot } from './types';
import type { HomeLayout } from './layout';
import type { HomeFrame } from './frame';
import { FOOD_ITEMS, foodItem, type FoodItem } from './food';
import { DUVET_FROM_HEAD, DUVET_TOP, MATTRESS_TOP } from './blocks';

/** Who lives here. */
export type Resident = 'kimberly' | 'mark';

/** What of a body the home uses (GDM's fast body: its sit and its lie). All optional: a test's body has none. */
export interface SeatBody {
  sitFor?(seconds: number, open?: boolean): void;
  lieOn?(spot: { x: number; y: number; z: number; yaw: number; side?: number; pillow?: boolean } | null): void;
  sitShare?(): number;
  lieInfo?(): number;
}

/** What of the player the home uses (player/player.ts has all of it: the integrator hands the player in). */
export interface HomeBodies {
  whereOf(who: Resident): { x: number; z: number; yaw: number } | null;
  hold(who: Resident, pose: { x: number; y: number; z: number; yaw: number } | null, effort?: number): void;
  bodyOf(who: Resident): SeatBody | null;
  eatFor(who: Resident, foodMl: number, waterMl: number, seconds: number): void;
  vitalsOf(who: Resident): { bathroomVisit(): { seconds: number; bowels: boolean }; relieve(bowels?: boolean): void } | null;
  setRest(who: Resident, rest: 'seated' | 'asleep' | null): void;
  /** the one played gets wet (GDM's soak: the shower) */
  soak?(): void;
}

/** GDM's numbers (homeMindBody.ts): the open sit is asked this far ahead each frame; a bed's edge and where the hips lie. */
const SIT_AHEAD = 2.9, BED_EDGE_OUT = 0.24, HIPS_FROM_PILLOW = 0.6;
/** How near a thing's spot the prompt shows (metres). */
export const USE_NEAR = 0.95;
/** Eating and drinking take this long (GDM, Joshua 2026-11-22: "food ... 12s, and the water 💧 quicker at 5s"). */
const FOOD_SECONDS = 12, DRINK_SECONDS = 5;
/** A shower: this long under it (seconds); sitting down and getting up take about this long each (GDM's SIT.seconds). */
const SHOWER_SECONDS = 6, SIT_SECONDS = 1.1;

/** What can be done at a thing: its prompt word, and what kind of use it is. */
const USES: Partial<Record<SmartObject['type'], { word: string; use: Use['kind'] | 'food' | 'drink' | 'look' }>> = {
  fridge: { word: 'FRIDGE', use: 'food' },
  cabinet: { word: 'PANTRY', use: 'food' },
  toilet: { word: 'USE TOILET', use: 'toilet' },
  shower: { word: 'SHOWER', use: 'shower' },
  sofa: { word: 'SIT DOWN', use: 'sit' },
  armchair: { word: 'SIT DOWN', use: 'sit' },
  bed: { word: 'LIE DOWN', use: 'lie' },
  crib: { word: 'LOOK IN', use: 'look' },
};

/** One of them using something now. */
interface Use {
  kind: 'sit' | 'toilet' | 'lie' | 'shower';
  object: SmartObject;
  slot: ObjectSlot;
  /** 'held' while in use; 'up' getting up */
  phase: 'held' | 'up';
  t: number;
  /** the toilet visit's seconds and bowels; relieved yet */
  seconds: number;
  bowels: boolean;
  done: boolean;
  /** the bed: where the hips lie (world) and the way the feet point */
  lie?: { x: number; z: number; y: number; yaw: number };
}

/** A choice the prompt offers (the nearest thing), or null. */
export interface HomeChoice {
  readonly word: string;
  readonly object: SmartObject;
  readonly slot: ObjectSlot;
}

export class HomeLife {
  private readonly uses: Partial<Record<Resident, Use>> = {};
  /** Each fridge's and pantry's stock, by thing id then item id (saved: home.ts). */
  readonly stock = new Map<string, Map<string, number>>();
  /** The food panel is open at this thing, for this one (home.ts shows it). */
  panelAt: { who: Resident; object: SmartObject; x: number; z: number } | null = null;
  private readonly local = { x: 0, z: 0 };
  private readonly world = { x: 0, z: 0 };

  constructor(private readonly layout: HomeLayout, private readonly frame: HomeFrame, private readonly bodies: HomeBodies, private readonly notice: (text: string) => void) {
    this.restock();
  }

  /** Fill each fridge and pantry back to what it starts with (GDM's START_STOCK). */
  restock(): void {
    for (const o of this.layout.objects) if (o.items) this.stock.set(o.id, new Map(Object.entries(o.items)));
  }

  /** What is in a fridge or the pantry now, for the panel (GDM's PanelItem). */
  items(objectId: string): Array<{ item: FoodItem; count: number }> {
    const s = this.stock.get(objectId);
    if (!s) return [];
    return FOOD_ITEMS.filter((i) => s.has(i.id)).map((item) => ({ item, count: s.get(item.id) ?? 0 }));
  }

  /** Is this one using something (sitting, lying, on the toilet, in the shower)? */
  busy(who: Resident): boolean { return !!this.uses[who]; }

  /** What they are using (for the mind and the readout), or null. */
  using(who: Resident): { kind: Use['kind']; objectId: string } | null {
    const u = this.uses[who];
    return u ? { kind: u.kind, objectId: u.object.id } : null;
  }

  /**
   * THE PROMPT for one of them at (x, z) world: GET UP while sitting or lying; nothing on the toilet or in the shower;
   * else the nearest thing's word within USE_NEAR of its spot (GDM's slot `use`, or where it is walked up to).
   */
  prompt(who: Resident, x: number, z: number): string | null {
    const u = this.uses[who];
    if (u) return u.phase === 'held' && (u.kind === 'sit' || u.kind === 'lie') ? 'GET UP' : null;
    if (this.panelAt?.who === who) return 'CLOSE';
    return this.choiceAt(who, x, z)?.word ?? null;
  }

  /** The nearest thing to use from (x, z) world (null: none near). */
  choiceAt(who: Resident, x: number, z: number): HomeChoice | null {
    const p = this.frame.toLocal(x, z, this.local);
    let best: HomeChoice | null = null, bestD = USE_NEAR;
    for (const o of this.layout.objects) {
      const what = USES[o.type];
      if (!what) continue;
      if (o.type === 'cabinet' && !o.items) continue;
      for (const slot of o.slots) {
        // (their own side of the bed first: the other side only a little nearer)
        const mine = !slot.owner || slot.owner === who ? 0 : 0.25;
        const d = Math.min(Math.hypot(p.x - slot.use.x, p.z - slot.use.z), Math.hypot(p.x - slot.approach.x, p.z - slot.approach.z) + 0.1) + mine;
        if (d < bestD) { bestD = d; best = { word: what.word, object: o, slot }; }
      }
    }
    // (the kitchen sink's water)
    for (const o of this.layout.objects) {
      if (o.type !== 'sink' || o.room !== 'kitchen') continue;
      const s = o.slots[0], d = Math.hypot(p.x - s.use.x, p.z - s.use.z);
      if (d < bestD) { bestD = d; best = { word: 'DRINK WATER', object: o, slot: s }; }
    }
    return best;
  }

  /** The prompt was tapped: do what it says for `who` at (x, z). True if something happened. */
  act(who: Resident, x: number, z: number): boolean {
    const u = this.uses[who];
    if (u) { if (u.phase === 'held' && (u.kind === 'sit' || u.kind === 'lie')) this.getUp(who); return true; }
    if (this.panelAt?.who === who) { this.panelAt = null; return true; }
    const c = this.choiceAt(who, x, z);
    if (!c) return false;
    return this.start(who, c.object.id, c.slot.id);
  }

  /**
   * USE A THING (the prompt's, or their mind's later): `objectId` and its slot `slotId` (types.ts). True if begun.
   */
  start(who: Resident, objectId: string, slotId: string): boolean {
    if (this.uses[who]) return false;
    const object = this.layout.objects.find((o) => o.id === objectId), slot = object?.slots.find((s) => s.id === slotId);
    if (!object || !slot) return false;
    if (object.type === 'sink') { this.bodies.eatFor(who, 0, 250, DRINK_SECONDS); this.notice('💧 A glass of water'); return true; }
    const what = USES[object.type];
    if (!what) return false;
    if (what.use === 'food') {
      const at = this.bodies.whereOf(who);
      this.panelAt = { who, object, x: at?.x ?? 0, z: at?.z ?? 0 };
      return true;
    }
    if (what.use === 'look') { this.notice('👶 The crib, all ready for baby Hope'); return true; }
    if (what.use === 'drink') return false;
    // (taken onto its spot and held there, facing its way: GDM's slot)
    // (someone else on that very spot: not now)
    for (const other of ['kimberly', 'mark'] as const) {
      const o = this.uses[other];
      if (other !== who && o && o.object.id === object.id && o.slot.id === slot.id) { this.notice(`${other === 'kimberly' ? 'Kimberly' : 'Mark'} is using that`); return false; }
    }
    const use: Use = { kind: what.use as Use['kind'], object, slot, phase: 'held', t: 0, seconds: 0, bowels: false, done: false };
    let spot = slot.use, yaw = slot.facing;
    if (use.kind === 'lie') {
      // GDM's BED PLAN (homeMindBody.ts `bedPlan`): she sits on its edge beside where her hips will lie, her back to it,
      // then swings round and lies back, her hips on the duvet (or the mattress), her feet to the bed's foot
      const c = Math.cos(object.facing), s = Math.sin(object.facing);
      const local = (q: { x: number; z: number }) => { const dx = q.x - object.at.x, dz = q.z - object.at.z; return { x: dx * c - dz * s, z: dx * s + dz * c }; };
      const toHouse = (lx: number, lz: number) => ({ x: object.at.x + lx * c + lz * s, z: object.at.z - lx * s + lz * c });
      const u = local(slot.use), way = local(slot.approach);
      const side = way.x >= 0 ? 1 : -1;
      const hipsZ = u.z + HIPS_FROM_PILLOW;
      spot = toHouse(side * (object.size.w / 2 + BED_EDGE_OUT), hipsZ);
      const hips = toHouse(u.x, hipsZ);
      yaw = Math.atan2(side * c, -side * s);
      const under = hipsZ >= -object.size.d / 2 + DUVET_FROM_HEAD ? DUVET_TOP : MATTRESS_TOP;
      const hw = this.frame.toWorld(hips.x, hips.z, { x: 0, z: 0 });
      use.lie = { x: hw.x, z: hw.z, y: this.frame.floorY + under, yaw: object.facing + this.frame.yaw };
    }
    const w = this.frame.toWorld(spot.x, spot.z, this.world);
    this.bodies.hold(who, { x: w.x, y: this.frame.floorY, z: w.z, yaw: yaw + this.frame.yaw }, 0);
    if (use.kind === 'toilet') {
      const v = this.bodies.vitalsOf(who)?.bathroomVisit() ?? { seconds: 5, bowels: false };
      use.seconds = v.seconds; use.bowels = v.bowels;
      this.bodies.bodyOf(who)?.sitFor?.(v.seconds);
    }
    this.bodies.setRest(who, use.kind === 'lie' ? 'asleep' : use.kind === 'shower' ? null : 'seated');
    this.uses[who] = use;
    return true;
  }

  /** Stand up again (from sitting or lying): they are let go once their body is up. */
  getUp(who: Resident): void {
    const u = this.uses[who];
    if (!u || u.phase === 'up') return;
    u.phase = 'up';
    u.t = 0;
    this.bodies.setRest(who, null);
  }

  /** A food tile picked (the panel): eaten right there, over GDM's times; the stock goes down. */
  eat(who: Resident, item: FoodItem): void {
    const at = this.panelAt;
    this.panelAt = null;
    const s = at ? this.stock.get(at.object.id) : null;
    const left = s?.get(item.id) ?? 0;
    if (!s || left <= 0) return;
    s.set(item.id, left - 1);
    this.bodies.eatFor(who, item.foodMl, item.waterMl, item.kind === 'drink' ? DRINK_SECONDS : FOOD_SECONDS);
    this.notice(`${item.emoji} ${item.name}`);
  }

  /** A food item by its id (for the save). */
  static item(id: string): FoodItem | undefined { return foodItem(id); }

  /**
   * Each frame: whoever is using something kept at it (the open sit asked again, the lie kept), the toilet's visit
   * timed and emptied, the shower timed; getting up waited out; the stick pushed (`stick`, 0..1, for the one played)
   * stands them up. The food panel closes when they walk away from it.
   */
  update(dt: number, played: Resident, stick = 0): void {
    if (this.panelAt) {
      const at = this.bodies.whereOf(this.panelAt.who);
      if (!at || Math.hypot(at.x - this.panelAt.x, at.z - this.panelAt.z) > 1.2) this.panelAt = null;
    }
    for (const who of ['kimberly', 'mark'] as const) {
      const u = this.uses[who];
      if (!u) continue;
      u.t += dt;
      const body = this.bodies.bodyOf(who);
      if (who === played && stick > 0.5 && u.phase === 'held' && (u.kind === 'sit' || u.kind === 'lie') && u.t > 0.6) this.getUp(who);
      if (u.kind === 'sit') {
        if (u.phase === 'held') body?.sitFor?.(SIT_AHEAD, true);
        else if ((body?.sitShare?.() ?? 0) <= 0 || u.t > SIT_AHEAD + SIT_SECONDS * 2) this.end(who);
      } else if (u.kind === 'lie') {
        if (u.phase === 'held') body?.lieOn?.({ x: u.lie!.x, y: u.lie!.y, z: u.lie!.z, yaw: u.lie!.yaw, side: 0, pillow: false });
        else {
          body?.lieOn?.(null);
          if (((body?.lieInfo?.() ?? 0) <= 0 && (body?.sitShare?.() ?? 0) <= 0 && u.t > 0.3) || u.t > 8) this.end(who);
        }
      } else if (u.kind === 'toilet') {
        // (down, the visit, then emptied; let go once they are up again)
        if (!u.done && u.t >= SIT_SECONDS + u.seconds) { u.done = true; this.bodies.vitalsOf(who)?.relieve(u.bowels); this.bodies.setRest(who, null); }
        if (u.done && (((body?.sitShare?.() ?? 0) <= 0 && u.t > SIT_SECONDS * 2 + u.seconds) || u.t > SIT_SECONDS * 3 + u.seconds + 2)) this.end(who);
      } else if (u.kind === 'shower') {
        if (u.t >= SHOWER_SECONDS) { if (who === played) this.bodies.soak?.(); this.notice('🚿 Fresh and clean'); this.end(who); }
      }
    }
  }

  private end(who: Resident): void {
    delete this.uses[who];
    this.bodies.setRest(who, null);
    this.bodies.hold(who, null);
  }

  /** The stock, for the save: { objectId: { itemId: count } }. */
  stockSave(): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = {};
    for (const [id, s] of this.stock) out[id] = Object.fromEntries(s);
    return out;
  }

  /** From the save (anything odd: the start stock). */
  stockLoad(data: Record<string, Record<string, number>> | undefined): void {
    this.restock();
    if (!data || typeof data !== 'object') return;
    for (const [id, items] of Object.entries(data)) {
      const s = this.stock.get(id);
      if (!s || !items || typeof items !== 'object') continue;
      for (const [item, n] of Object.entries(items)) if (s.has(item) && Number.isFinite(Number(n))) s.set(item, Math.max(0, Math.floor(Number(n))));
    }
  }
}
