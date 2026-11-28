// ============================================================================
// mapView.ts: THE 📱 PHONE'S MAP TAB: the street from above, drawn on a small canvas (Phase 2, stream A).
//
// GAME_DESIGN.md 5: "the 📱 business phone app (job board, accept/decline, map)". What it shows, north up (world -z up,
// +x to the right, as GDM's miniMap does it):
//
//   ROADS        from C's `RoadNetwork` when it is handed in (contracts.ts). The contract has no list of road lines to
//                draw, so: if the network also offers `lines` (asked for in the report: an optional addition), they are
//                drawn as lines; if not, the network's own `onRoad` is asked once over the map's ground, cell by cell, and
//                the answer kept as a small picture (a few tens of thousands of quick questions, once). With no network
//                yet, D's street is drawn from its centre line (`streets`, the Neighbourhood's `centreLine`), and with
//                none of those, a line is worked out through the lots' driveway ends (rougher, but there is a street).
//   LAWNS        each lot's lawns (Lot `lawns`: outline less holes) in green.
//   PINS         one per lot, coloured by its job's state (offer gold, booked teal, being mown green, done grey, a call
//                ringing coral, home blue, not a customer a faint ring, a flyer in the mailbox a small violet dot).
//                TAP A PIN for its card (the phone shows it under the map).
//   THE COUPLE   where Kimberly and Mark are (a `positions` callback), an arrow each, the one played bright.
//   A ROUTE      when one is handed in (`setRoute`, for auto-travel later, or the card's 🧭 WAY THERE): a gold line
//                along it, with its length and an ETA written under the map.
//
// TOUCH (phone first): one finger drags the map, two pinch to zoom, a tap picks a pin (within 22 px: a 44 px target);
// + and − buttons and ⌖ (fit the street / follow the one played) in a corner, 44 px each. The mouse wheel zooms.
// Drawn about 15 times a second while the Map tab is open, never when it is shut.
//
// The drawing ideas are GDM's `Game/src/ui/miniMap.ts` (94eec0d; itself after Beyond Extinction's Minimap): a canvas
// matched to the screen's pixels (twice, on a phone's sharp screen), lines and dots in code, arrow heads for people.
// Written again here for lots, pins and roads (SOURCES.md).
// ============================================================================

import type { Lot, RoadNetwork, Route, XZ } from '../contracts';

/** Someone on the map. */
export interface MapPerson { readonly who: 'kimberly' | 'mark'; readonly x: number; readonly z: number; readonly yaw: number; readonly playing: boolean }

/** What a pin says (its colour). */
export type PinState = 'home' | 'offer' | 'due' | 'inProgress' | 'done' | 'call' | 'prospect';
export interface MapPin { readonly lotId: string; readonly x: number; readonly z: number; readonly state: PinState; readonly flyer: boolean }

/**
 * A road as a line (what the map would like from C: see the top). Optional: `RoadNetwork` itself has no such list, so
 * the map reads it only if the network has it.
 */
export interface RoadLine { readonly name: string; readonly points: readonly XZ[]; readonly halfWidth?: number }
type MaybeLines = RoadNetwork & { readonly lines?: readonly RoadLine[] };

/** Colours: GDM's HUD set (navy, teal, gold) and its miniMap's blueprint ones. */
const COLOUR = {
  back: 'rgba(5, 13, 20, 0.92)', road: 'rgba(170, 186, 204, 0.55)', roadEdge: 'rgba(204, 224, 242, 0.25)',
  lawn: 'rgba(112, 196, 108, 0.42)', lawnEdge: 'rgba(150, 225, 140, 0.6)',
  route: 'rgba(255, 213, 107, 0.95)', north: 'rgba(255, 120, 110, 0.95)', me: 'rgba(77, 255, 115, 1)', other: 'rgba(94, 232, 200, 0.85)',
  label: 'rgba(234, 242, 255, 0.85)',
} as const;
export const PIN_COLOUR: Record<PinState, string> = {
  home: '#59bff2', offer: '#ffd56b', due: '#5ee8c8', inProgress: '#4dff73', done: '#8c9aab', call: '#ff8f6b', prospect: 'rgba(234,242,255,0.55)',
};
const FLYER_COLOUR = '#b48cff';

/** A tap this close to a pin (CSS pixels) picks it: a 44 px target, the phone rule. */
const TAP_RADIUS = 22;
/** A press moving more than this (CSS px) is a drag, not a tap. */
const TAP_SLOP = 8;
/** Zoom limits, CSS pixels per metre. */
const MIN_K = 0.05, MAX_K = 12;
/** Drawn this often while shown (seconds). */
const FRAME = 1 / 15;
/** The raster of `onRoad` (when the network has no lines): at most this many cells a side, at least 1 m each. */
const RASTER_CELLS = 220;

export class MapView {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private readonly lots: readonly Lot[];
  private roads: MaybeLines | null = null;
  private streets: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [];
  private pins: readonly MapPin[] = [];
  private people: () => readonly MapPerson[] = () => [];
  private route: Route | null = null;
  private picked: string | null = null;
  /** The view: the world point in the middle, and pixels a metre. */
  private cx = 0;
  private cz = 0;
  private k = 1;
  private follow = false;
  private fitted = false;
  private readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  private sinceDrawn = 1;
  private raster: HTMLCanvasElement | null = null;
  private rasterFor: RoadNetwork | null = null;
  private readonly pointers = new Map<number, { x: number; y: number; sx: number; sy: number }>();
  private dragged = false;
  private pinchFrom = 0;
  private pinchK = 1;
  private pinListener: (lotId: string | null) => void = () => {};

  constructor(host: HTMLElement, lots: readonly Lot[]) {
    this.lots = lots;
    this.root = el('div', 'mg-map', host);
    this.canvas = el('canvas', 'mg-map-canvas', this.root) as HTMLCanvasElement;
    this.g = this.canvas.getContext('2d');
    // the corner buttons: zoom in, out, and fit / follow
    const tools = el('div', 'mg-map-tools', this.root);
    const btn = (text: string, label: string, fn: () => void) => {
      const b = el('button', 'mg-btn mg-map-btn', tools) as HTMLButtonElement;
      b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', label);
      b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); fn(); this.sinceDrawn = 1; });
      return b;
    };
    btn('+', 'Zoom in', () => this.zoomBy(1.6));
    btn('−', 'Zoom out', () => this.zoomBy(1 / 1.6));
    const fol = btn('⌖', 'Fit the street, or follow the one you are playing', () => {
      this.follow = !this.follow;
      fol.classList.toggle('is-on', this.follow);
      if (!this.follow) this.fit();
    });
    // the street's bounds: every lot's lawns and middle, and a margin round them
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const take = (x: number, z: number) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); };
    for (const l of lots) {
      take(l.center.x, l.center.z); take(l.entry.x, l.entry.z);
      for (const lw of l.lawns) for (const [x, z] of lw.outer) take(x, z);
    }
    if (!Number.isFinite(minX)) { minX = -50; maxX = 50; minZ = -50; maxZ = 50; }
    const pad = 20;
    this.bounds = { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
    this.cx = (this.bounds.minX + this.bounds.maxX) / 2;
    this.cz = (this.bounds.minZ + this.bounds.maxZ) / 2;
    this.listenTouch();
  }

  // ---------------------------------------------------------------------------------------------- what to show

  /** C's roads (null: none yet; D's street is drawn instead). */
  setRoads(roads: RoadNetwork | null): void { this.roads = roads as MaybeLines | null; this.sinceDrawn = 1; }
  /** D's street centre line(s), world (x, z) points (Neighbourhood `centreLine`): drawn when there is no RoadNetwork. */
  setStreets(lines: ReadonlyArray<ReadonlyArray<readonly [number, number]>>): void { this.streets = lines; this.sinceDrawn = 1; }
  setPins(pins: readonly MapPin[]): void { this.pins = pins; }
  setPeople(fn: () => readonly MapPerson[]): void { this.people = fn; }
  /** A way to draw (null: none). */
  setRoute(route: Route | null): void { this.route = route; this.sinceDrawn = 1; }
  /** The pin picked (drawn larger, ringed). */
  setPicked(lotId: string | null): void { this.picked = lotId; this.sinceDrawn = 1; }
  /** Told when a pin is tapped (null: the map was tapped away from any pin). */
  onPin(fn: (lotId: string | null) => void): void { this.pinListener = fn; }

  // ---------------------------------------------------------------------------------------------- drawing

  /** Each frame while the Map tab is open (drawn every FRAME seconds). */
  render(dt: number): void {
    this.sinceDrawn += dt;
    if (this.sinceDrawn < FRAME) return;
    this.sinceDrawn = 0;
    const size = this.fitCanvas();
    if (!size || !this.g) return;
    if (!this.fitted) { this.fit(size); this.fitted = true; }
    const people = this.people();
    if (this.follow) { const me = people.find((p) => p.playing); if (me) { this.cx = me.x; this.cz = me.z; } }
    this.draw(this.g, size.w, size.h, people);
  }

  /** The canvas's own pixels matched to its size on screen (sharp on a phone: GDM miniMap's `fit`). */
  private fitCanvas(): { w: number; h: number } | null {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || !this.g) return null;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  /** The whole street in view. */
  private fit(size = { w: this.canvas.clientWidth || 300, h: this.canvas.clientHeight || 200 }): void {
    const b = this.bounds;
    this.cx = (b.minX + b.maxX) / 2;
    this.cz = (b.minZ + b.maxZ) / 2;
    this.k = clamp(Math.min(size.w / (b.maxX - b.minX || 1), size.h / (b.maxZ - b.minZ || 1)), MIN_K, MAX_K);
    this.sinceDrawn = 1;
  }

  private zoomBy(f: number): void { this.k = clamp(this.k * f, MIN_K, MAX_K); }

  private draw(g: CanvasRenderingContext2D, w: number, h: number, people: readonly MapPerson[]): void {
    const k = this.k, ox = w / 2 - this.cx * k, oz = h / 2 - this.cz * k;
    const X = (x: number) => ox + x * k, Y = (z: number) => oz + z * k;
    g.clearRect(0, 0, w, h);
    g.fillStyle = COLOUR.back;
    g.fillRect(0, 0, w, h);
    this.drawRoads(g, X, Y, k);
    // lawns: outline less holes (even-odd fill makes the holes)
    g.fillStyle = COLOUR.lawn;
    g.strokeStyle = COLOUR.lawnEdge;
    g.lineWidth = 1;
    for (const l of this.lots) for (const lw of l.lawns) {
      g.beginPath();
      ring(g, lw.outer, X, Y);
      for (const hole of lw.holes) ring(g, hole, X, Y);
      g.fill('evenodd');
      g.stroke();
    }
    // the route: a gold line, with its ends
    if (this.route && this.route.points.length > 1) {
      const p = this.route.points;
      g.beginPath();
      g.moveTo(X(p[0].x), Y(p[0].z));
      for (let i = 1; i < p.length; i++) g.lineTo(X(p[i].x), Y(p[i].z));
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 6; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke();
      g.strokeStyle = COLOUR.route; g.lineWidth = 3.5; g.stroke();
      dot(g, X(p[0].x), Y(p[0].z), 4, COLOUR.route);
      dot(g, X(p[p.length - 1].x), Y(p[p.length - 1].z), 5.5, COLOUR.route);
    }
    // pins: a round head on a short stalk, the picked one bigger and ringed
    for (const pin of this.pins) {
      const x = X(pin.x), y = Y(pin.z), big = pin.lotId === this.picked;
      const r = big ? 9 : 7;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - r * 0.55, y - r * 1.1);
      g.lineTo(x + r * 0.55, y - r * 1.1);
      g.closePath();
      g.fillStyle = PIN_COLOUR[pin.state];
      if (pin.state === 'prospect') {
        g.beginPath(); g.arc(x, y - r * 1.6, r * 0.8, 0, Math.PI * 2);
        g.strokeStyle = PIN_COLOUR.prospect; g.lineWidth = 1.5; g.stroke();
      } else {
        g.fill();
        dot(g, x, y - r * 1.6, r, PIN_COLOUR[pin.state]);
        dot(g, x, y - r * 1.6, r * 0.38, 'rgba(5,13,20,0.85)');
      }
      if (pin.flyer) dot(g, x + r * 0.9, y - r * 2.3, 3.2, FLYER_COLOUR);
      if (big) { g.beginPath(); g.arc(x, y - r * 1.6, r + 4, 0, Math.PI * 2); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
    }
    // the couple: an arrow each, the way they face (yaw 0 faces +z: down the map)
    for (const p of people) {
      const a = Math.atan2(Math.cos(p.yaw), Math.sin(p.yaw));
      arrow(g, X(p.x), Y(p.z), a, p.playing ? 8 : 6.5, p.playing ? COLOUR.me : COLOUR.other);
      g.font = '700 9px system-ui, -apple-system, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'top';
      g.fillStyle = COLOUR.label;
      g.fillText(p.who === 'kimberly' ? 'K' : 'M', X(p.x), Y(p.z) + 8);
    }
    // north, and the scale
    g.font = '700 11px system-ui, -apple-system, sans-serif';
    g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillStyle = COLOUR.north;
    g.fillText('N ↑', 8, 7);
    const metres = niceMetres(70 / k);
    g.fillStyle = COLOUR.label;
    g.fillRect(8, h - 12, metres * k, 2);
    g.textBaseline = 'bottom';
    g.fillText(metres >= 1000 ? `${metres / 1000} km` : `${metres} m`, 8, h - 14);
  }

  /** Roads: C's lines, or C's onRoad as a picture, or D's centre line, or a line through the driveway ends. */
  private drawRoads(g: CanvasRenderingContext2D, X: (x: number) => number, Y: (z: number) => number, k: number): void {
    const r = this.roads;
    const lineSet = (lines: ReadonlyArray<{ pts: ReadonlyArray<readonly [number, number]>; half: number }>) => {
      g.lineJoin = 'round'; g.lineCap = 'round';
      for (const pass of [0, 1]) for (const l of lines) {
        if (l.pts.length < 2) continue;
        g.beginPath();
        g.moveTo(X(l.pts[0][0]), Y(l.pts[0][1]));
        for (let i = 1; i < l.pts.length; i++) g.lineTo(X(l.pts[i][0]), Y(l.pts[i][1]));
        g.strokeStyle = pass === 0 ? COLOUR.roadEdge : COLOUR.road;
        g.lineWidth = Math.max(pass === 0 ? 4 : 2.5, l.half * 2 * k + (pass === 0 ? 2 : 0));
        g.stroke();
      }
    };
    if (r?.lines?.length) {
      lineSet(r.lines.map((l) => ({ pts: l.points.map((p) => [p.x, p.z] as const), half: l.halfWidth ?? 3 })));
      return;
    }
    if (r) {
      const pic = this.rasterOf(r);
      if (pic) {
        const b = this.bounds;
        g.imageSmoothingEnabled = true;
        g.drawImage(pic, X(b.minX), Y(b.minZ), (b.maxX - b.minX) * k, (b.maxZ - b.minZ) * k);
      }
      return;
    }
    const streets = this.streets.length ? this.streets : [this.streetFromLots()];
    lineSet(streets.map((pts) => ({ pts, half: 3 }))); // (D's street: 6 m of asphalt, street.ts ROAD_HALF)
  }

  /** The network's `onRoad`, asked once a cell over the map's ground, kept as a small picture (see the top). */
  private rasterOf(r: RoadNetwork): HTMLCanvasElement | null {
    if (this.rasterFor === r) return this.raster;
    this.rasterFor = r;
    const b = this.bounds;
    const cell = Math.max(1, Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / RASTER_CELLS);
    const nx = Math.max(1, Math.ceil((b.maxX - b.minX) / cell)), nz = Math.max(1, Math.ceil((b.maxZ - b.minZ) / cell));
    const c = document.createElement('canvas');
    c.width = nx; c.height = nz;
    const g = c.getContext('2d');
    if (!g) return (this.raster = null);
    const img = g.createImageData(nx, nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (!r.onRoad(b.minX + (i + 0.5) * cell, b.minZ + (j + 0.5) * cell, 0)) continue;
      const o = (j * nx + i) * 4;
      img.data[o] = 170; img.data[o + 1] = 186; img.data[o + 2] = 204; img.data[o + 3] = 150;
    }
    g.putImageData(img, 0, 0);
    return (this.raster = c);
  }

  /** No roads and no centre line: a line through the lots' driveway ends, in order along the street, smoothed. */
  private streetFromLots(): ReadonlyArray<readonly [number, number]> {
    return streetThrough(this.lots.map((l) => [l.entry.x, l.entry.z] as const));
  }

  // ---------------------------------------------------------------------------------------------- touch

  /** A finger's place on the canvas in its own CSS pixels (Edit controls may have scaled the phone: undo that). */
  private local(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const sx = this.canvas.clientWidth / (rect.width || 1), sy = this.canvas.clientHeight / (rect.height || 1);
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  }

  private listenTouch(): void {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault(); // (the map's own touch: the camera never turns under it)
      c.setPointerCapture?.(e.pointerId);
      const p = this.local(e);
      this.pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y });
      if (this.pointers.size === 1) this.dragged = false;
      if (this.pointers.size === 2) { this.pinchFrom = this.spread(); this.pinchK = this.k; this.dragged = true; }
    });
    c.addEventListener('pointermove', (e) => {
      const q = this.pointers.get(e.pointerId);
      if (!q) return;
      e.stopPropagation();
      const p = this.local(e);
      if (this.pointers.size >= 2) {
        q.x = p.x; q.y = p.y;
        if (this.pinchFrom > 0) this.k = clamp(this.pinchK * this.spread() / this.pinchFrom, MIN_K, MAX_K);
      } else {
        if (Math.hypot(p.x - q.sx, p.y - q.sy) > TAP_SLOP) this.dragged = true;
        if (this.dragged) {
          this.cx -= (p.x - q.x) / this.k; this.cz -= (p.y - q.y) / this.k;
          if (this.follow) { this.follow = false; this.root.querySelector('.mg-map-btn:last-child')?.classList.remove('is-on'); }
        }
        q.x = p.x; q.y = p.y;
      }
      this.sinceDrawn = 1;
    });
    const up = (e: PointerEvent) => {
      const q = this.pointers.get(e.pointerId);
      if (!q) return;
      e.stopPropagation();
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 0 && !this.dragged) this.tapAt(q.sx, q.sy);
      if (this.pointers.size < 2) this.pinchFrom = 0;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', (e) => { this.pointers.delete(e.pointerId); });
    c.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); this.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); this.sinceDrawn = 1; }, { passive: false });
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /** A tap: the nearest pin's head within TAP_RADIUS, or none. */
  private tapAt(x: number, y: number): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const ox = w / 2 - this.cx * this.k, oz = h / 2 - this.cz * this.k;
    let best: string | null = null, bestD = TAP_RADIUS;
    for (const p of this.pins) {
      // (the pin's head stands ~11 px above its spot: a tap on the head or the spot both count)
      const px = ox + p.x * this.k, py = oz + p.z * this.k;
      const d = Math.min(Math.hypot(px - x, py - 11 - y), Math.hypot(px - x, py - y));
      if (d < bestD) { bestD = d; best = p.lotId; }
    }
    this.pinListener(best);
  }
}

// ---------------------------------------------------------------------------------------------- helpers (pure)

/**
 * A street line through points beside it (the lots' driveway ends, on both sides of the road): sorted along the way
 * they spread most, then each one averaged with its neighbours, so the two sides' zigzag evens out into the middle.
 */
export function streetThrough(points: ReadonlyArray<readonly [number, number]>): Array<readonly [number, number]> {
  if (points.length < 2) return [...points];
  let mx = 0, mz = 0;
  for (const [x, z] of points) { mx += x; mz += z; }
  mx /= points.length; mz /= points.length;
  // the main direction: the long axis of the points (their 2 x 2 spread's biggest way)
  let sxx = 0, sxz = 0, szz = 0;
  for (const [x, z] of points) { const dx = x - mx, dz = z - mz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const ux = Math.cos(ang), uz = Math.sin(ang);
  const sorted = [...points].sort((a, b) => (a[0] * ux + a[1] * uz) - (b[0] * ux + b[1] * uz));
  const out: Array<readonly [number, number]> = [];
  for (let i = 0; i < sorted.length; i++) {
    let x = 0, z = 0, n = 0;
    for (let j = Math.max(0, i - 1); j <= Math.min(sorted.length - 1, i + 1); j++) { x += sorted[j][0]; z += sorted[j][1]; n++; }
    out.push([x / n, z / n]);
  }
  return out;
}

/** A round number of metres for the scale bar, near `m`. */
function niceMetres(m: number): number {
  const steps = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000];
  for (const s of steps) if (s >= m) return s;
  return 20000;
}

function clamp(v: number, a: number, b: number): number { return v < a ? a : v > b ? b : v; }

function ring(g: CanvasRenderingContext2D, pts: ReadonlyArray<readonly [number, number]>, X: (x: number) => number, Y: (z: number) => number): void {
  if (!pts.length) return;
  g.moveTo(X(pts[0][0]), Y(pts[0][1]));
  for (let i = 1; i < pts.length; i++) g.lineTo(X(pts[i][0]), Y(pts[i][1]));
  g.closePath();
}

function dot(g: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = colour;
  g.fill();
}

/** An arrow head at (x, y) pointing at canvas angle `a` (GDM miniMap's `arrowAt`). */
function arrow(g: CanvasRenderingContext2D, x: number, y: number, a: number, r: number, colour: string): void {
  const ca = Math.cos(a), sa = Math.sin(a);
  g.beginPath();
  g.moveTo(x + ca * r, y + sa * r);
  g.lineTo(x - ca * r * 0.7 - sa * r * 0.75, y - sa * r * 0.7 + ca * r * 0.75);
  g.lineTo(x - ca * r * 0.35, y - sa * r * 0.35);
  g.lineTo(x - ca * r * 0.7 + sa * r * 0.75, y - sa * r * 0.7 - ca * r * 0.75);
  g.closePath();
  g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 2; g.stroke();
  g.fillStyle = colour;
  g.fill();
}

function el(tag: string, cls: string, parent: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  parent.appendChild(e);
  return e;
}
