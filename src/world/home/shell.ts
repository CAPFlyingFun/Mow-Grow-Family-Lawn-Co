// ============================================================================
// shell.ts: THE SMITHS' HOME, DRAWN: its floors, ceilings, walls with their windows and doorways, the front door's frame,
// and every thing in it, from the layout (layout.ts) alone. In the HOUSE'S OWN METRES (x along the front wall, z from
// it to the back, y up from the floor): home.ts puts the group in the world.
//
// ADAPTED from GDM's `Game/src/world/home/homeScene.ts` (commit c34921a): the same steps (floors and ceilings a room
// each, ceilings seen only from below so a camera above the walls looks straight in, like a dollhouse; each wall piece
// cut round its windows: wall under the sill and over the head, glass between; a lintel over every doorway; each thing
// a simple model of its kind, in its own frame, +Z the way it faces) and GDM's models of a bed, a toilet (the pop-up
// toilet's own model, standing: toilet.ts), a shower, sinks, a fridge, a stove, cabinets, a sofa, armchairs, a screen
// and wardrobes. CHANGED for Mow & Grow (2026-11-28):
//   - THE LOOK: a plantation cottage's, not GDM's futuristic blockout: warm white walls, wood floors, tile in the
//     bathroom, the house's own trim round the windows outside, no glowing strips;
//   - THE PHONE'S BUDGET (Joshua's iPhone 15 Plus; 30+ FPS is fine, his words): everything solid is ONE mesh with
//     vertex colours (one draw: GDM's merged one mesh per material, about 25), the glass one more, the toilet's model
//     merged into the first. The roof is stream D's own (neighbourhood.ts `homeRoof`), so the house looks the same
//     from the street;
//   - new things: the nursery's crib and changing table, the key hook by the door.
// ============================================================================
import * as THREE from 'three';
import type { HomeLayout, RoomKind, WallPiece } from './layout';
import { INNER_THICK, MATTRESS_TOP, DUVET_FROM_HEAD, DUVET_TOP, PILLOW_TOP, OUTER_THICK, SEAT_TOP } from './blocks';
import { DOOR } from './door';
import { PopUpToilet } from './toilet';

/** A doorway's top, a window's sill and head, over the floor (metres; D's windows: sill 0.85, 1.35 tall). */
const DOOR_TOP = 2.15, SILL = 0.85, WINDOW_HEAD = 2.2;
/** The sofa's and armchairs' cushions' tops (GDM homeScene.ts CUSHION_TOP, measured on GDM's bodies). */
const CUSHION_TOP = 0.48;

/** THE PALETTE: a plantation cottage inside (sRGB hex), and the house's own paint (stream D's) outside. */
const P = {
  wall: '#f2ede2', ceiling: '#f7f4ec', skirting: '#dcd3c0',
  floorWood: '#a8784c', floorWarm: '#b48558', floorTile: '#dfe4e6', floorKitchen: '#c9bfae', floorPale: '#b98f63',
  bedFrame: '#7a5a3e', mattress: '#eef0f2', pillow: '#fbfbf8', duvetOurs: '#4f86a8', duvetBaby: '#f0d9a8',
  sofa: '#5d7a6b', cushion: '#6f8f7e', white: '#f4f5f3', steel: '#b9c0c6', blackGlass: '#1b1e22', burner: '#3a2a26',
  stone: '#d8d2c6', wood: '#8c6a48', screen: '#0c1118', mirror: '#c8d4de', glass: '#9fc8de', rocking: '#9b7650',
  crib: '#f1ece2', brass: '#c9b47a', rug: '#b4573e',
} as const;

const FLOOR_OF: Record<RoomKind, keyof typeof P> = {
  mainBedroom: 'floorWood', bedroom: 'floorWood', nursery: 'floorWood', living: 'floorWarm', ensuite: 'floorTile',
  bathroom: 'floorTile', kitchen: 'floorKitchen', hall: 'floorPale', entry: 'floorPale',
};

/** Every box poured into one geometry, each its own colour (GDM's Batch, made one-mesh with vertex colours). */
class ColorBatch {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly turn = new THREE.Matrix4();
  triangles = 0;

  /** A box w x h x d, its middle at (x, y, z) in the frame `frame` (the house's if none). */
  box(color: string, w: number, h: number, d: number, x: number, y: number, z: number, frame?: THREE.Matrix4): void {
    if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    if (frame) g.applyMatrix4(frame);
    this.add(g, color);
  }

  /** A flat disc (a burner, a basin), radius r, h tall, its middle at (x, y, z) in `frame`, stretched `long` along z. */
  disc(color: string, r: number, h: number, x: number, y: number, z: number, frame?: THREE.Matrix4, long = 1): void {
    const g = new THREE.CylinderGeometry(r, r, h, 14);
    g.scale(1, 1, long);
    g.translate(x, y, z);
    if (frame) g.applyMatrix4(frame);
    this.add(g, color);
  }

  /** A flat rectangle at height y, w along x by d along z, its middle at (x, z), facing down (a ceiling) or up. */
  flat(color: string, w: number, d: number, x: number, y: number, z: number, down: boolean): void {
    const g = new THREE.PlaneGeometry(w, d);
    g.applyMatrix4(this.turn.makeRotationX(down ? Math.PI / 2 : -Math.PI / 2));
    g.translate(x, y, z);
    this.add(g, color);
  }

  /** Any geometry, in one colour (or keeping its own `color` attribute if it has one and `color` is null). */
  add(g: THREE.BufferGeometry, color: string | null): void {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'color') flat.deleteAttribute(name);
    if (color !== null || !flat.getAttribute('color')) {
      const c = new THREE.Color(color ?? '#ffffff'), n = flat.getAttribute('position').count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      flat.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    this.triangles += flat.getAttribute('position').count / 3;
    this.parts.push(flat);
  }

  /** One mesh of everything (null if empty). */
  build(material: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const out = new THREE.BufferGeometry();
    for (const attr of ['position', 'normal', 'color'] as const) {
      const total = this.parts.reduce((s, g) => s + g.getAttribute(attr).count, 0);
      const arr = new Float32Array(total * 3);
      let off = 0;
      for (const g of this.parts) { const a = g.getAttribute(attr).array as Float32Array; arr.set(a, off); off += a.length; }
      out.setAttribute(attr, new THREE.BufferAttribute(arr, 3));
    }
    for (const g of this.parts) g.dispose();
    this.parts.length = 0;
    out.computeBoundingSphere();
    const mesh = new THREE.Mesh(out, material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

/** The house's own outside paint (stream D's HouseSpec). */
export interface HousePaint {
  readonly wall: string;
  readonly trim: string;
  readonly door: string;
}

/** What the shell gives: its group (house frame), and how much it draws. */
export interface HomeShell {
  readonly group: THREE.Group;
  readonly stats: { readonly drawCalls: number; readonly triangles: number };
}

/**
 * DRAW THE HOME (see the top): `wallH` is D's wall height (the ceilings there, the roof on top), `paint` D's outside
 * colours. The front door's panel is not drawn here (door.ts: it moves); its frame is.
 */
export function buildShell(layout: HomeLayout, wallH: number, paint: HousePaint): HomeShell {
  const solid = new ColorBatch(), glass = new ColorBatch();
  const group = new THREE.Group();
  group.name = 'home inside';

  // ---- 1. FLOORS AND CEILINGS, one each a room (GDM's) ----------------------------------------------------------------
  for (const room of layout.rooms) {
    const r = room.rect, w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    // (each floor reaches under the walls round it, so no gap shows at a wall's foot)
    solid.flat(P[FLOOR_OF[room.kind]], w + INNER_THICK, d + INNER_THICK, cx, 0.002, cz, false);
    solid.flat(P.ceiling, w + INNER_THICK, d + INNER_THICK, cx, wallH, cz, true);
  }
  // (a rug in the living room, a mat inside the front door)
  const living = layout.rooms.find((r) => r.kind === 'living');
  if (living) { const r = living.rect; solid.box(P.rug, 1.7, 0.01, 2.2, r.x0 + 1.25, 0.008, (r.z0 + r.z1) / 2 + 0.1); }
  const front = layout.doors.find((d) => d.id === 'front-door');
  if (front) solid.box(P.wood, 0.9, 0.012, 0.55, front.at.x, 0.008, front.at.z + 0.45);

  // ---- 2. THE WALLS: each piece cut round its windows (GDM's), the house's paint and trim outside ------------------------
  const windows = layout.objects.filter((o) => o.type === 'window');
  const W = layout.size.w, D = layout.size.d;
  const wallPiece = (p: WallPiece): void => {
    const thick = p.outer ? OUTER_THICK : INNER_THICK;
    const alongX = Math.abs(p.a.z - p.b.z) < 1e-6;
    const lo = alongX ? Math.min(p.a.x, p.b.x) : Math.min(p.a.z, p.b.z), hi = alongX ? Math.max(p.a.x, p.b.x) : Math.max(p.a.z, p.b.z);
    const line = alongX ? p.a.z : p.a.x;
    // (which way is OUT of the house from this outer wall: its outside face gets the house's own paint)
    const outSign = alongX ? (line < D / 2 ? -1 : 1) : (line < W / 2 ? -1 : 1);
    const piece = (color: string, s0: number, s1: number, y0: number, y1: number, t: number, off = 0): void => {
      const len = s1 - s0, mid = (s0 + s1) / 2;
      if (len <= 1e-4) return;
      if (alongX) solid.box(color, len, y1 - y0, t, mid, (y0 + y1) / 2, line + off);
      else solid.box(color, t, y1 - y0, len, line + off, (y0 + y1) / 2, mid);
    };
    // (an outer wall: the inside two thirds the room's paint, its outer skin the house's)
    const wallPart = (s0: number, s1: number, y0: number, y1: number): void => {
      if (!p.outer) { piece(P.wall, s0, s1, y0, y1, thick); return; }
      piece(P.wall, s0, s1, y0, y1, thick * 0.7, -outSign * thick * 0.15);
      piece(paint.wall, s0, s1, y0, y1, thick * 0.3, outSign * thick * 0.35);
    };
    const spans = windows
      .filter((o) => (alongX ? Math.abs(o.at.z - line) < 0.2 && o.at.x > lo && o.at.x < hi : Math.abs(o.at.x - line) < 0.2 && o.at.z > lo && o.at.z < hi))
      .map((o) => { const c = alongX ? o.at.x : o.at.z; return [Math.max(lo, c - o.size.w / 2), Math.min(hi, c + o.size.w / 2)] as const; })
      .sort((a, b) => a[0] - b[0]);
    let from = lo;
    for (const [a, b] of spans) {
      wallPart(from, a, 0, wallH);
      wallPart(a, b, 0, SILL);
      wallPart(a, b, WINDOW_HEAD, wallH);
      piece(P.glass, a, b, SILL, WINDOW_HEAD, 0.02);
      if (p.outer) {
        // (the house's trim round it outside, as D's windows have, and a sash bar across the middle: double-hung)
        const o = outSign * (thick / 2 + 0.015);
        piece(paint.trim, a - 0.09, a, SILL - 0.09, WINDOW_HEAD + 0.09, 0.03, o);
        piece(paint.trim, b, b + 0.09, SILL - 0.09, WINDOW_HEAD + 0.09, 0.03, o);
        piece(paint.trim, a, b, SILL - 0.09, SILL, 0.03, o);
        piece(paint.trim, a, b, WINDOW_HEAD, WINDOW_HEAD + 0.09, 0.03, o);
        piece(paint.trim, a, b, (SILL + WINDOW_HEAD) / 2 - 0.03, (SILL + WINDOW_HEAD) / 2 + 0.03, 0.04, 0);
      }
      piece(P.skirting, a, b, 0, 0.09, thick + 0.012);
      from = b;
    }
    wallPart(from, hi, 0, wallH);
    // (the skirting board at the floor, inside: both sides of an inner wall, the inner side of an outer one)
    piece(P.skirting, lo, hi, 0, 0.09, p.outer ? thick * 0.7 + 0.012 : thick + 0.012, p.outer ? -outSign * thick * 0.15 : 0);
  };
  for (const p of layout.walls) wallPiece(p);
  // (the corners of the outer box: D's corner boards stand outside them; filled so no gap shows where two walls meet)
  for (const [x, z] of [[0, 0], [W, 0], [0, D], [W, D]] as const) solid.box(paint.wall, OUTER_THICK, wallH, OUTER_THICK, x, wallH / 2, z);

  // ---- 3. THE DOORWAYS: a lintel over each with a wall round it; the front door's frame (GDM door.ts's posts) ------------
  for (const dw of layout.doors) {
    if (dw.kind === 'open') continue;
    const alongX = dw.along === 'x', outer = dw.rooms.includes('outside');
    const thick = outer ? OUTER_THICK : INNER_THICK, line = alongX ? dw.at.z : dw.at.x, c = alongX ? dw.at.x : dw.at.z;
    const top = dw.kind === 'hinged' ? DOOR.tall + DOOR.post : DOOR_TOP;
    if (alongX) solid.box(outer ? paint.wall : P.wall, dw.width, wallH - top, thick, c, (top + wallH) / 2, line);
    else solid.box(outer ? paint.wall : P.wall, thick, wallH - top, dw.width, line, (top + wallH) / 2, c);
    // (a doorway's casing: thin trim round it, both sides)
    const casing = dw.kind === 'hinged' ? paint.trim : P.skirting;
    const half = dw.width / 2, post = dw.kind === 'hinged' ? DOOR.post : 0.05, deep = thick + 0.03;
    for (const s of [-1, 1]) {
      const at = c + s * (half - post / 2);
      if (alongX) solid.box(casing, post, top, deep, at, top / 2, line); else solid.box(casing, deep, top, post, line, top / 2, at);
    }
    if (alongX) solid.box(casing, dw.width, post, deep, c, top - post / 2, line); else solid.box(casing, deep, post, dw.width, line, top - post / 2, c);
  }

  // ---- 4. THE THINGS, each in its own frame: +Z the way it faces, x across it, its middle on the floor (GDM's) -----------
  const toiletParts: THREE.Mesh[] = [];
  for (const o of layout.objects) {
    const frame = new THREE.Matrix4().makeRotationY(o.facing).setPosition(o.at.x, 0, o.at.z);
    const w = o.size.w, d = o.size.d;
    switch (o.type) {
      case 'bed': {
        const double = o.tags?.includes('double') ?? false;
        solid.box(P.bedFrame, w, MATTRESS_TOP - 0.2, d, 0, (MATTRESS_TOP - 0.2) / 2, 0, frame);
        solid.box(P.mattress, w - 0.08, 0.2, d - 0.12, 0, MATTRESS_TOP - 0.1, 0.02, frame);
        solid.box(P.duvetOurs, w - 0.02, 0.07, d - DUVET_FROM_HEAD - 0.04, 0, DUVET_TOP - 0.035, (DUVET_FROM_HEAD - 0.04) / 2, frame);
        for (const x of double ? [-w / 4, w / 4] : [0]) solid.box(P.pillow, double ? w / 2 - 0.16 : w - 0.25, 0.12, 0.36, x, PILLOW_TOP - 0.06, -d / 2 + 0.3, frame);
        // (a wooden headboard, as island bedrooms have)
        solid.box(P.bedFrame, w + 0.04, 1.05, 0.08, 0, 0.525, -d / 2 - 0.02, frame);
        break;
      }
      case 'toilet': {
        // (GDM's pop-up toilet's own model, standing, as homeScene.ts places it: its frame's middle is the floor under the
        //  sitter's hips, 6 cm in front of the toilet's middle; its meshes poured into the one mesh)
        const t = new PopUpToilet();
        t.show(o.at.x + Math.sin(o.facing) * 0.06, 0, o.at.z + Math.cos(o.facing) * 0.06, o.facing, SEAT_TOP);
        for (let k = 0; k < 4; k++) t.update(0.2);
        t.root.updateMatrixWorld(true);
        t.root.traverse((m) => { if ((m as THREE.Mesh).isMesh) toiletParts.push(m as THREE.Mesh); });
        for (const m of toiletParts.splice(0)) {
          const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
          const mat = m.material as THREE.MeshStandardMaterial;
          solid.add(g, `#${mat.color.getHexString()}`);
        }
        t.dispose();
        break;
      }
      case 'shower':
        solid.box(P.white, w, 0.06, d, 0, 0.03, 0, frame);
        glass.box(P.glass, w, 2.0, 0.02, 0, 1.06, d / 2 - 0.01, frame);
        glass.box(P.glass, 0.02, 2.0, d, w / 2 - 0.01, 1.06, 0, frame);
        solid.disc(P.steel, 0.1, 0.03, 0, 2.05, -d / 2 + 0.25, frame);
        break;
      case 'sink': {
        const kitchen = o.room === 'kitchen';
        solid.box(kitchen ? P.wood : P.white, w, 0.82, d, 0, 0.41, 0, frame);
        solid.box(P.stone, w + 0.02, 0.04, d + 0.02, 0, 0.84, 0, frame);
        solid.disc(kitchen ? P.steel : P.white, Math.min(w, d) * 0.32, 0.06, 0, 0.865, 0.02, frame, kitchen ? 1 : 1.25);
        solid.box(P.steel, 0.03, 0.2, 0.03, 0, 0.96, -d / 2 + 0.08, frame);
        if (!kitchen) solid.box(P.mirror, w * 0.95, 0.75, 0.02, 0, 1.55, -d / 2 + 0.05, frame);
        break;
      }
      case 'fridge':
        solid.box(P.white, w, 1.85, d, 0, 0.925, 0, frame);
        solid.box(P.steel, 0.03, 0.9, 0.04, w / 2 - 0.08, 1.15, d / 2 + 0.02, frame);
        solid.box(P.skirting, w, 0.01, 0.005, 0, 1.25, d / 2 + 0.003, frame);
        break;
      case 'stove':
        solid.box(P.white, w, 0.88, d, 0, 0.44, 0, frame);
        solid.box(P.blackGlass, w, 0.03, d, 0, 0.895, 0, frame);
        for (const [x, z] of [[-w / 4, -d / 4], [w / 4, -d / 4], [-w / 4, d / 4], [w / 4, d / 4]] as const) solid.disc(P.burner, 0.08, 0.006, x, 0.913, z, frame);
        break;
      case 'cabinet':
      case 'counter':
        solid.box(P.wood, w, 0.86, d, 0, 0.43, 0, frame);
        solid.box(P.stone, w + 0.02, 0.04, d + 0.02, 0, 0.88, 0, frame);
        if (o.type === 'cabinet') solid.box(P.wood, w, 0.9, d * 0.6, 0, 1.75, -d * 0.2, frame); // (shelves above: the pantry)
        break;
      case 'wardrobe':
        solid.box(P.wood, w, 2.1, d, 0, 1.05, 0, frame);
        solid.box(P.bedFrame, 0.015, 1.95, 0.01, 0, 1.05, d / 2 + 0.005, frame);
        for (const x of [-0.06, 0.06]) solid.box(P.brass, 0.02, 0.3, 0.03, x, 1.1, d / 2 + 0.015, frame);
        break;
      case 'screen':
        solid.box(P.wood, w + 0.3, 0.5, 0.4, 0, 0.25, -d / 2 + 0.2, frame); // (the cabinet it stands on)
        solid.box(P.blackGlass, w + 0.06, 0.95, 0.05, 0, 1.05, -d / 2 + 0.06, frame);
        solid.box(P.screen, w, 0.87, 0.012, 0, 1.05, -d / 2 + 0.09, frame);
        break;
      case 'sofa':
      case 'armchair': {
        const rocking = o.tags?.includes('rocking') ?? false;
        const seats = o.type === 'sofa' ? 3 : 1, arm = rocking ? 0.06 : 0.18, body = rocking ? P.rocking : P.sofa;
        solid.box(body, w, 0.42, d, 0, 0.21, 0, frame);
        const sw = (w - 2 * arm) / seats;
        for (let k = 0; k < seats; k++) solid.box(P.cushion, sw - 0.04, 0.12, d - 0.26, -w / 2 + arm + sw * (k + 0.5), CUSHION_TOP - 0.06, 0.1, frame);
        solid.box(body, w, rocking ? 0.6 : 0.5, rocking ? 0.08 : 0.22, 0, rocking ? 0.72 : 0.67, -d / 2 + 0.11, frame);
        for (const x of [-w / 2 + arm / 2, w / 2 - arm / 2]) solid.box(body, arm, 0.62, d, x, 0.31, 0, frame);
        if (rocking) for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) solid.box(P.bedFrame, 0.05, 0.05, d + 0.2, x, 0.02, 0, frame); // (its rockers)
        break;
      }
      case 'crib': {
        // THE CRIB 👶: a white wooden cot, its slats, a little mattress; baby Hope's (GAME_DESIGN.md 10)
        solid.box(P.crib, w, 0.05, d, 0, 0.35, 0, frame);
        solid.box(P.mattress, w - 0.08, 0.1, d - 0.08, 0, 0.42, 0, frame);
        for (const [x, z] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]] as const) solid.box(P.crib, 0.05, 1.0, 0.05, x, 0.5, z, frame);
        for (const z of [-d / 2, d / 2]) solid.box(P.crib, w, 0.05, 0.04, 0, 0.98, z, frame);
        for (const x of [-w / 2, w / 2]) solid.box(P.crib, 0.04, 0.05, d, x, 0.98, 0, frame);
        for (let k = 1; k < 12; k++) for (const z of [-d / 2, d / 2]) solid.box(P.crib, 0.025, 0.6, 0.025, -w / 2 + (w * k) / 12, 0.66, z, frame);
        solid.box(P.duvetBaby, w - 0.2, 0.03, d * 0.5, 0, 0.485, d * 0.15, frame);
        break;
      }
      case 'changingTable':
        solid.box(P.crib, w, 0.9, d, 0, 0.45, 0, frame);
        solid.box(P.duvetBaby, w - 0.2, 0.06, d - 0.1, 0, 0.93, 0, frame);
        for (const y of [0.2, 0.5]) solid.box(P.skirting, w - 0.1, 0.01, 0.005, 0, y, d / 2 + 0.003, frame);
        break;
      case 'keyHook':
        solid.box(P.wood, w, 0.08, d, 0, 1.45, 0, frame);
        for (const x of [-0.08, 0, 0.08]) solid.box(P.brass, 0.012, 0.012, 0.05, x, 1.42, d / 2 + 0.02, frame);
        break;
      case 'window':
      case 'floorSpot':
        // (a window is drawn in its wall; open floor is nothing)
        break;
      default:
        // (GDM's other kinds: a plain box of their size, for another room list)
        solid.box(P.wood, w, 0.75, d, 0, 0.375, 0, frame);
    }
  }

  const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const glassMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.28, depthWrite: false });
  const tris = solid.triangles + glass.triangles;
  const s = solid.build(solidMat, 'home inside (walls, floors, things)');
  const g = glass.build(glassMat, 'home glass');
  if (s) { s.receiveShadow = true; s.castShadow = true; group.add(s); }
  // (the glass after everything solid, so what is behind it is drawn first: GDM's)
  if (g) { g.renderOrder = 10; group.add(g); }
  return { group, stats: { drawCalls: (s ? 1 : 0) + (g ? 1 : 0), triangles: Math.round(tris) } };
}
