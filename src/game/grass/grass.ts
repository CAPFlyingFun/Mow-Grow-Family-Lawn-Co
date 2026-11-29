// ============================================================================
// grass.ts: EVERY LAWN'S GRASS, DRAWN CHEAPLY: tufts near the camera, a flat painted lawn everywhere.
//
// A street has 12-16 lawns. Drawn the old way (lawn.ts: one tuft of 16 blades in every half-metre cell, one draw a lawn)
// a whole street would be ~20,000 tufts, ~1 million triangles: far too many for Joshua's iPhone. So each lawn is drawn
// TWO WAYS AT ONCE, and the two blend where they meet:
//
//   FLAT     every lawn, always: its outline as a thin sheet lying on the ground (a few cm up), painted from a small
//            PICTURE with ONE PIXEL A CELL: long grass's green, or the stubble's stripe, light or dark. Cutting a cell
//            repaints its pixel, so mowing stripes show from across the street. All the lawns share one picture (a
//            "page", 256 x 256 pixels: about 16,000 square metres of lawn) and one sheet, so a whole street is ONE draw.
//            (The pixels just outside a lawn's edge copy their neighbour inside, "ghosts", so the edge never shows a
//            seam of the wrong green; and the picture's smaller copies for far away blur stripes into an even tone
//            instead of shimmering.)
//   TUFTS    only the cells nearest the camera (within NEAR_M, at most MAX_TUFTS of them, nearest first), from all the
//            lawns together, as one set of tufts: ONE draw. Each tuft is today's tuft (lawn.ts: liked as it is: long
//            grass 0.22 m, cut 0.05 m, swaying in the wind). Toward the edge of that circle the tufts sink smoothly into
//            the flat lawn under them (in the graphics chip, by distance), so there is no line where they stop.
//            The list of which cells get tufts is made again when the camera has moved REFILL_M (a fraction of a
//            millisecond: two quick passes over the cells, the first to find how far MAX_TUFTS reaches).
//
// So the whole street's grass is 2 draws (one more for each further 16,000 m² of lawn), at most MAX_TUFTS x 48 = 144k
// triangles of tufts and ~2 triangles a cell of flat lawn.
//
// WHERE THINGS ARE: the camera's `position` is read as island metres (main.ts puts it back after each frame's floating
// origin shift); the tufts are kept relative to a spot near the camera (`anchor`), the flat sheets relative to their first
// lawn, so the numbers the graphics chip works with stay small (sharp), as lawn.ts did.
//
// HOOKS FOR LATER "GROW" JOBS (the second half of Mow & Grow; notes only, nothing built yet):
//   EDGING      the cells along a lawn's edge are already known (lawnPatch.ts `edge`): an edging job could keep its own
//               "edge cut" flag a cell, drawn as a crisp dark line on the flat picture along the outline.
//   OVERGROWN   growth stops at 1 (a week); a lawn left longer could grow past 1 (taller tufts, a yellower flat green)
//               and be slower to mow (the mower reads growth under its blade).
//   LEAVES      fallen leaves could be a second, small instanced layer per lawn (a share of cells with a leaf, cleared by a
//               blower sweeping over them, as `cut` clears grass), drawn only near, like the tufts.
//   WEEDS       a cell's tint could carry a weed spot (a darker, yellower pixel and a different tuft colour).
//   HEDGES      belong to the flora (world/flora/flora.ts): a hedge's bushes could keep a "trimmed" share, scaled down.
// ============================================================================
import * as THREE from 'three';
import { detail, detailChanges } from '../../core/detail';
import type { Grass, LawnOutline, LawnPatch } from '../contracts';
import { CELL, fromGrid, inRing, nearestOnRing, toGrid } from './lawnShape';
import { Patch, type PatchView } from './lawnPatch';

/** Tufts are drawn within this far of the camera (metres; GAME TUNING on Joshua's phone). */
const NEAR_M = 45;
/** At most this many tufts at once (each 48 triangles: 3,000 is 144k triangles). */
const MAX_TUFTS = 3000;
/** The tuft list is made again when the camera has moved this far (metres). */
const REFILL_M = 1.5;
/** The flat lawn and the tufts' feet sit this far above the ground (metres), so the ground never shows through. */
const LIFT = 0.03;
/** The flat lawn is lifted this much more a metre away from the camera (see `flatMaterial`). GAME TUNING. */
const FAR_LIFT = 0.002;
/** One picture's size (pixels a side: one pixel a cell). */
const PAGE = 256;
/** Cells redrawn a frame as lawns grow (growth is slow: a whole street is gone over every few dozen frames). */
const GROW_REDRAW_PER_FRAME = 1500;
/** A changed picture is sent to the graphics chip at most this often (seconds). */
const UPLOAD_EVERY = 0.2;

/** Blades in one tuft, and how tall long grass and stubble stand (metres): lawn.ts's numbers. */
const BLADES = 16;
const LONG = 0.22;
const SHORT = 0.05;

/** The colours (lawn.ts's): a blade's foot and tip, the two mowing stripes. */
const FOOT = new THREE.Color('#2f6a22');
const TIP = new THREE.Color('#8cc94d');
const STRIPE_LIGHT = new THREE.Color('#c9f0a0');
const STRIPE_DARK = new THREE.Color('#9fd07a');
/** The flat lawn's own greens, as the tufts look from a little way off: long grass shows its tips, stubble less so. */
const FLAT_LONG = FOOT.clone().lerp(TIP, 0.68);
const FLAT_SHORT = FOOT.clone().lerp(TIP, 0.5);

/** E's grass with the extras the integrator may want (all of it beyond `Grass` is optional to use). */
export interface GrassSystem extends Grass {
  readonly patches: readonly LawnPatch[];
  /** Grow every lawn by `hours` game hours (the game clock's step this frame). */
  growAll(hours: number): void;
  /** What it draws now (for the FPS line). */
  stats(): { lawns: number; tufts: number; tuftTriangles: number; flatTriangles: number; draws: number };
  dispose(): void;
}

export interface GrassOptions {
  /** Metres from the camera tufts are drawn to (NEAR_M). */
  nearM?: number;
  /** Most tufts at once (MAX_TUFTS). */
  maxTufts?: number;
}

/** THE GRASS: make lawns with `makeLawn`, add `group` to the world, call `update` each frame. */
export function createGrass(options: GrassOptions = {}): GrassSystem {
  return new GrassDraw(options.nearM ?? NEAR_M, options.maxTufts ?? MAX_TUFTS);
}

// ---------------------------------------------------------------------------------------------------- the tuft shape
/** The tuft every cell draws (lawn.ts's, unchanged): BLADES thin blades, each a tapering triangle pair and a tip. */
function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < BLADES; i++) {
    const x = (rand() - 0.5) * CELL, z = (rand() - 0.5) * CELL;
    const turn = rand() * Math.PI, w = 0.012 + rand() * 0.01, h = 0.75 + rand() * 0.5;
    const lean = (rand() - 0.5) * 0.25;
    const dx = Math.cos(turn) * w, dz = Math.sin(turn) * w;
    const tx = x + Math.cos(turn + 1.57) * lean * 0.2, tz = z + Math.sin(turn + 1.57) * lean * 0.2;
    const a = [x - dx, 0, z - dz], b = [x + dx, 0, z + dz];
    const c = [x - dx * 0.6 + (tx - x) * 0.5, h * 0.55, z - dz * 0.6 + (tz - z) * 0.5];
    const d = [x + dx * 0.6 + (tx - x) * 0.5, h * 0.55, z + dz * 0.6 + (tz - z) * 0.5];
    const t = [tx, h, tz];
    for (const p of [a, b, d, a, d, c, c, d, t]) pos.push(p[0], p[1], p[2]);
    const shade = 0.85 + rand() * 0.3;
    for (const p of [a, b, d, a, d, c, c, d, t]) {
      const cc = FOOT.clone().lerp(TIP, Math.min(1, p[1] / h)).multiplyScalar(shade);
      col.push(cc.r, cc.g, cc.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // (grass lit from above, whichever way a blade faces: all normals up, as lawn.ts)
  const up = new Float32Array(pos.length);
  for (let i = 1; i < up.length; i += 3) up[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
  return g;
}

/**
 * THE TUFTS' MATERIAL: vertex colours times each tuft's own tint (its stripe), lit from above, both sides. In the
 * graphics chip each tuft is turned its own way, stretched to its height, swayed by the wind (the higher up a blade the
 * more; stubble hardly at all), and SUNK toward the edge of the near circle (its height eased to 0 between 72 % and all
 * of `uNear`), so the tufts melt into the flat lawn beneath them.
 *   aTuft  where its foot is (from the anchor) and its height (metres)
 *   aTint  its colour (times the blades' own) and its turn (radians)
 */
function tuftMaterial(u: { uWind: { value: number }; uNear: { value: number }; uAnchor: { value: THREE.Vector2 } }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
      attribute vec4 aTuft;
      attribute vec4 aTint;
      uniform float uWind, uNear;
      uniform vec2 uAnchor;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
      #ifdef USE_COLOR
        vColor.rgb *= aTint.rgb;
      #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float cs = cos(aTint.w), sn = sin(aTint.w);
        transformed.xz = vec2(transformed.x * cs + transformed.z * sn, -transformed.x * sn + transformed.z * cs);
        // (sunk by distance: the camera and the tuft's foot both where the chip draws them)
        vec3 foot = (modelMatrix * vec4(aTuft.xyz, 1.0)).xyz;
        float away = length(cameraPosition.xz - foot.xz);
        float keep = 1.0 - smoothstep(uNear * 0.72, uNear, away);
        float up = position.y;
        transformed.y *= aTuft.w * keep;
        // THE WIND (lawn.ts's gusts, crossing the lawn: neighbours sway a little apart). Its phase from the island's own
        // metres (the anchor plus the tuft's place), so it never jumps when the tufts are listed again.
        vec2 at = aTuft.xz + uAnchor;
        float gust = sin(uWind * 1.6 + at.x * 0.7 + at.y * 0.45) + 0.5 * sin(uWind * 2.9 + at.x * 1.9 - at.y * 1.3);
        float give = clamp(aTuft.w / ${LONG.toFixed(3)}, 0.25, 1.0) * keep;
        transformed.x += gust * 0.05 * up * up * give;
        transformed.z += gust * 0.03 * up * up * give;
        transformed += aTuft.xyz;
      }`);
  };
  m.customProgramCacheKey = () => 'mg-grass-tuft';
  return m;
}

// ------------------------------------------------------------------------------------------------------ colours
const _tint = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);
/** A cell's tint (times the tufts' own colours): its stripe, fading back to plain as it grows (lawn.ts's rule). */
function cellTint(patch: Patch, k: number, out: THREE.Color): THREE.Color {
  const st = patch.stripe[k], g = patch.growth[k];
  if (st === 0) return out.setRGB(1, 1, 1);
  return out.copy(st > 0 ? STRIPE_LIGHT : STRIPE_DARK).lerp(WHITE, Math.min(1, g * 1.4));
}

/** Linear colour (0..1) to a picture's byte (sRGB, as the picture is marked). */
function toByte(x: number): number {
  const s = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

/**
 * THE FLAT LAWNS' MATERIAL: the page's picture, lit. Past the tufts' circle (NEAR_M) it is lifted a little more the further
 * it is from the camera (FAR_LIFT a metre, at most 1 m; near, it stays under the tufts' feet): the ground far away is drawn coarser than `ground()` says (terrainView's far chunks), and could
 * otherwise cover a lawn lying just 3 cm above the true ground. (At 300 m, 0.6 m up is a hair's width on the screen.)
 */
function flatMaterial(map: THREE.Texture): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 here = (modelMatrix * vec4(position, 1.0)).xyz;
        transformed.y += min(1.0, max(0.0, length(cameraPosition - here) - ${NEAR_M.toFixed(1)}) * ${FAR_LIFT.toFixed(4)});
      }`);
  };
  m.customProgramCacheKey = () => 'mg-grass-flat';
  return m;
}

// ------------------------------------------------------------------------------------------------------ pages
/** One picture and the flat sheet painted from it (the lawns packed onto it in rows: "shelves"). */
class Page {
  readonly data: Uint8Array;
  readonly texture: THREE.DataTexture;
  readonly material: THREE.MeshLambertMaterial;
  readonly mesh: THREE.Mesh;
  readonly recs: Rec[] = [];
  private shelfX = 0; private shelfY = 0; private shelfH = 0;
  /** The sheet's own (0, 0), in world metres (its first lawn's corner). */
  anchorX = NaN; anchorZ = NaN;
  geometryDirty = false;
  pictureDirty = false;
  sinceUpload = 0;
  triangles = 0;

  constructor(readonly size: number, parent: THREE.Object3D) {
    this.data = new Uint8Array(size * size * 4);
    // (before any lawn: long grass's green all over, so blurred far-away copies never pull in black)
    const r = toByte(FLAT_LONG.r), g = toByte(FLAT_LONG.g), b = toByte(FLAT_LONG.b);
    for (let i = 0; i < this.data.length; i += 4) { this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; this.data[i + 3] = 255; }
    const t = (this.texture = new THREE.DataTexture(this.data, size, size, THREE.RGBAFormat));
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4; // (a lawn seen low across the street stays sharp, not smeared)
    t.needsUpdate = true;
    this.material = flatMaterial(t);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.name = 'mg-lawns-flat';
    this.mesh.frustumCulled = false; // (the street's lawns together: nearly always some on screen)
    parent.add(this.mesh);
  }

  /** Room for a w x h block of pixels: its corner, or null when the picture is full. */
  alloc(w: number, h: number): { x: number; y: number } | null {
    if (w > this.size || h > this.size) return null;
    if (this.shelfX + w > this.size) { this.shelfY += this.shelfH; this.shelfX = 0; this.shelfH = 0; }
    if (this.shelfY + h > this.size) return null;
    const at = { x: this.shelfX, y: this.shelfY };
    this.shelfX += w;
    this.shelfH = Math.max(this.shelfH, h);
    return at;
  }

  /** Make the sheet again from its lawns' pieces (when a lawn is added). */
  rebuild(): void {
    let nv = 0, ni = 0;
    for (const r of this.recs) { nv += r.flatPos.length / 3; ni += r.flatIdx.length; }
    const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(ni);
    let v = 0, i = 0;
    for (const r of this.recs) {
      for (let j = 0; j < r.flatPos.length; j += 3) {
        pos[v * 3] = r.flatPos[j] - this.anchorX; pos[v * 3 + 1] = r.flatPos[j + 1]; pos[v * 3 + 2] = r.flatPos[j + 2] - this.anchorZ;
        uv[v * 2] = r.flatUv[(j / 3) * 2]; uv[v * 2 + 1] = r.flatUv[(j / 3) * 2 + 1];
        v++;
      }
      const base = v - r.flatPos.length / 3;
      for (let j = 0; j < r.flatIdx.length; j++) idx[i++] = base + r.flatIdx[j];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.mesh.position.set(this.anchorX, 0, this.anchorZ);
    this.triangles = ni / 3;
    this.geometryDirty = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    this.mesh.removeFromParent();
  }
}

/** A lawn as drawn: its patch, its page and place on it, its flat piece, its ghost pixels, how far its redraw has got. */
interface Rec {
  readonly patch: Patch;
  readonly page: Page;
  /** Its first pixel (the lawn's cell (0, 0); one pixel of border round it). */
  readonly px: number;
  readonly py: number;
  readonly flatPos: Float64Array;
  readonly flatUv: Float32Array;
  readonly flatIdx: Uint32Array;
  /** Pixels just outside the lawn and the lawn pixel each copies (both as byte offsets in the page). */
  readonly ghostTo: Int32Array;
  readonly ghostFrom: Int32Array;
  ghostsDirty: boolean;
  sweep: number;
}

// ------------------------------------------------------------------------------------------------------ the grass
class GrassDraw implements GrassSystem, PatchView {
  readonly group = new THREE.Group();
  private readonly recs: Rec[] = [];
  private readonly pages: Page[] = [];
  readonly patches: Patch[] = [];
  // ---- the tufts ----
  private readonly uniforms = { uWind: { value: 0 }, uNear: { value: 0 }, uAnchor: { value: new THREE.Vector2() } };
  private readonly tuftGeo: THREE.InstancedBufferGeometry;
  private readonly tuftMat: THREE.MeshLambertMaterial;
  private readonly tufts: THREE.Mesh;
  private readonly aTuft: THREE.InstancedBufferAttribute;
  private readonly aTint: THREE.InstancedBufferAttribute;
  private readonly instRec: Int32Array;
  private readonly instCell: Int32Array;
  private count = 0;
  private dirtyLo = Infinity; private dirtyHi = -1;
  private anchorX = 0; private anchorZ = 0;
  private lastX = Infinity; private lastZ = Infinity;
  private needRefill = true;
  private detailSeen = 0;
  private readonly buckets = new Int32Array(32);
  private readonly trisPerTuft = BLADES * 3;
  private time = 0;
  private growCursor = 0;

  constructor(private readonly nearM: number, private readonly maxTufts: number) {
    this.group.name = 'mg-grass';
    const base = tuftGeometry();
    const g = (this.tuftGeo = new THREE.InstancedBufferGeometry());
    for (const name of ['position', 'color', 'normal']) g.setAttribute(name, base.getAttribute(name));
    this.aTuft = new THREE.InstancedBufferAttribute(new Float32Array(maxTufts * 4), 4);
    this.aTint = new THREE.InstancedBufferAttribute(new Float32Array(maxTufts * 4), 4);
    this.aTuft.setUsage(THREE.DynamicDrawUsage);
    this.aTint.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aTuft', this.aTuft);
    g.setAttribute('aTint', this.aTint);
    g.instanceCount = 0;
    this.tuftMat = tuftMaterial(this.uniforms);
    this.tufts = new THREE.Mesh(g, this.tuftMat);
    this.tufts.name = 'mg-grass-tufts';
    this.tufts.frustumCulled = false; // (its bounds would be one tuft's; it is one draw anyway)
    this.tufts.visible = false;
    this.group.add(this.tufts);
    this.instRec = new Int32Array(maxTufts);
    this.instCell = new Int32Array(maxTufts);
  }

  /** A NEW LAWN: its cells worked out, its flat piece made and packed onto a picture. Long all over to begin with. */
  makeLawn(lotId: string, outline: LawnOutline, ground: (x: number, z: number) => number): LawnPatch {
    const patch = new Patch(lotId, outline, ground);
    const f = patch.frame, w = f.cols + 2, h = f.rows + 2;
    // a place on a picture (a new one when they are full; a lawn too big for one gets a picture of its own size)
    let page: Page | null = null, at: { x: number; y: number } | null = null;
    for (const p of this.pages) { at = p.alloc(w, h); if (at) { page = p; break; } }
    if (!page || !at) {
      let size = PAGE;
      while (size < Math.max(w, h) && size < 4096) size *= 2;
      page = new Page(size, this.group);
      this.pages.push(page);
      at = page.alloc(w, h)!;
    }
    if (Number.isNaN(page.anchorX)) { page.anchorX = f.ox; page.anchorZ = f.oz; }
    const rec = this.flatPiece(patch, page, at.x + 1, at.y + 1, ground);
    patch.drawId = this.recs.length;
    patch.view = this;
    this.recs.push(rec);
    this.patches.push(patch);
    page.recs.push(rec);
    page.geometryDirty = true;
    for (let k = 0; k < patch.n; k++) this.paint(rec, k);
    rec.ghostsDirty = true;
    page.pictureDirty = true;
    this.needRefill = true;
    return patch;
  }

  /**
   * THE FLAT PIECE of a lawn: a square of two triangles for each lawn cell, its corners shared, on the ground (LIFT up).
   * Corners that fall off the lawn (past its outline, or into a hole) are pulled back onto the outline's edge, so the
   * sheet's edge follows the real shape instead of a staircase of cells.
   */
  private flatPiece(patch: Patch, page: Page, px: number, py: number, ground: (x: number, z: number) => number): Rec {
    const f = patch.frame, vc = f.cols + 1, vIndex = new Int32Array(vc * (f.rows + 1)).fill(-1);
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const p = { x: 0, z: 0 }, q = { x: 0, z: 0 }, o = patch.outline;
    const vertex = (c: number, r: number): number => {
      const key = r * vc + c;
      if (vIndex[key] >= 0) return vIndex[key];
      fromGrid(f, c, r, p);
      if (!inRing(o.outer, p.x, p.z)) { nearestOnRing(o.outer, p.x, p.z, q); p.x = q.x; p.z = q.z; }
      else for (const hole of o.holes) if (inRing(hole, p.x, p.z)) { nearestOnRing(hole, p.x, p.z, q); p.x = q.x; p.z = q.z; break; }
      toGrid(f, p.x, p.z, q);
      pos.push(p.x, ground(p.x, p.z) + LIFT, p.z);
      // (the pixel for cell (c, r) spans c..c+1, so a spot's place on the grid is its place on the picture)
      uv.push((px + q.x) / page.size, (py + q.z) / page.size);
      return (vIndex[key] = pos.length / 3 - 1);
    };
    for (let k = 0; k < patch.n; k++) {
      const gi = patch.cellGrid[k], c = gi % f.cols, r = (gi / f.cols) | 0;
      const a = vertex(c, r), b = vertex(c + 1, r), d = vertex(c, r + 1), e = vertex(c + 1, r + 1);
      // (wound so the sheet faces up: the grid's x crossed with its z points down, so a, d, b)
      idx.push(a, d, b, b, d, e);
    }
    // the ghost pixels: every pixel round the lawn (its border and its holes) next to a lawn cell copies that cell
    const ghostTo: number[] = [], ghostFrom: number[] = [];
    for (let r = -1; r <= f.rows; r++) for (let c = -1; c <= f.cols; c++) {
      const inside = c >= 0 && r >= 0 && c < f.cols && r < f.rows;
      if (inside && patch.gridCell[r * f.cols + c] >= 0) continue;
      let from = -1;
      for (let dr = -1; dr <= 1 && from < 0; dr++) for (let dc = -1; dc <= 1; dc++) {
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= f.cols || rr >= f.rows) continue;
        if (patch.gridCell[rr * f.cols + cc] >= 0) { from = ((py + rr) * page.size + px + cc) * 4; break; }
      }
      if (from >= 0) { ghostTo.push(((py + r) * page.size + px + c) * 4); ghostFrom.push(from); }
    }
    return {
      patch, page, px, py,
      flatPos: Float64Array.from(pos), flatUv: Float32Array.from(uv), flatIdx: Uint32Array.from(idx),
      ghostTo: Int32Array.from(ghostTo), ghostFrom: Int32Array.from(ghostFrom), ghostsDirty: true, sweep: 0,
    };
  }

  /** A cell has changed (cut, grown, a saved game): its pixel, and its tuft if it has one. */
  cellChanged(patch: Patch, k: number): void {
    const rec = this.recs[patch.drawId];
    if (!rec) return;
    this.paint(rec, k);
    rec.ghostsDirty = true;
    rec.page.pictureDirty = true;
    const s = patch.slot[k];
    if (s >= 0) this.writeTuft(s, patch, k);
  }

  /** A cell's pixel: the flat green for its growth, times its stripe. */
  private paint(rec: Rec, k: number): void {
    const p = rec.patch, gi = p.cellGrid[k], cols = p.frame.cols;
    const i = ((rec.py + ((gi / cols) | 0)) * rec.page.size + rec.px + (gi % cols)) * 4;
    const g = p.growth[k], t = cellTint(p, k, _tint), d = rec.page.data;
    d[i] = toByte((FLAT_SHORT.r + (FLAT_LONG.r - FLAT_SHORT.r) * g) * t.r);
    d[i + 1] = toByte((FLAT_SHORT.g + (FLAT_LONG.g - FLAT_SHORT.g) * g) * t.g);
    d[i + 2] = toByte((FLAT_SHORT.b + (FLAT_LONG.b - FLAT_SHORT.b) * g) * t.b);
  }

  /** Tuft number `s` drawn as cell k of `patch` (its foot, height, tint and turn). */
  private writeTuft(s: number, patch: Patch, k: number): void {
    const a = this.aTuft.array as Float32Array, t = this.aTint.array as Float32Array, j = s * 4;
    a[j] = patch.wx[k] - this.anchorX;
    a[j + 1] = patch.groundY[k] + LIFT - 0.005;
    a[j + 2] = patch.wz[k] - this.anchorZ;
    a[j + 3] = SHORT + (LONG - SHORT) * patch.growth[k];
    const c = cellTint(patch, k, _tint), gi = patch.cellGrid[k], col = gi % patch.frame.cols, row = (gi / patch.frame.cols) | 0;
    t[j] = c.r; t[j + 1] = c.g; t[j + 2] = c.b;
    t[j + 3] = ((col * 7 + row * 13) % 8) * 0.785; // (each tuft turned its own way, as lawn.ts)
    if (s < this.dirtyLo) this.dirtyLo = s;
    if (s > this.dirtyHi) this.dirtyHi = s;
  }

  /**
   * WHICH CELLS GET TUFTS: those within the near circle, nearest first, at most maxTufts. First pass: how many cells lie
   * in each ring of distance (32 rings), to find how far out maxTufts reaches; second pass: list those.
   */
  private refill(camX: number, camZ: number): void {
    // let go of the last list
    for (let i = 0; i < this.count; i++) this.recs[this.instRec[i]].patch.slot[this.instCell[i]] = -1;
    this.anchorX = Math.round(camX / 16) * 16; this.anchorZ = Math.round(camZ / 16) * 16;
    const reach = this.nearM * detail().grass + 2, B = this.buckets.length, width = reach / B, reach2 = reach * reach;
    this.buckets.fill(0);
    for (const rec of this.recs) {
      const p = rec.patch;
      if (camX < p.minX - reach || camX > p.maxX + reach || camZ < p.minZ - reach || camZ > p.maxZ + reach) continue;
      for (let k = 0; k < p.n; k++) {
        const dx = p.wx[k] - camX, dz = p.wz[k] - camZ, d2 = dx * dx + dz * dz;
        if (d2 < reach2) this.buckets[Math.min(B - 1, (Math.sqrt(d2) / width) | 0)]++;
      }
    }
    let rings = 0, total = 0;
    while (rings < B && total + this.buckets[rings] <= this.maxTufts) total += this.buckets[rings++];
    const listM = rings * width, list2 = listM * listM;
    let n = 0;
    if (rings > 0) for (let ri = 0; ri < this.recs.length; ri++) {
      const p = this.recs[ri].patch;
      if (camX < p.minX - listM || camX > p.maxX + listM || camZ < p.minZ - listM || camZ > p.maxZ + listM) continue;
      for (let k = 0; k < p.n && n < this.maxTufts; k++) {
        const dx = p.wx[k] - camX, dz = p.wz[k] - camZ;
        if (dx * dx + dz * dz >= list2) continue;
        // (the same ring sums as the first pass, so it fits; the n check only guards rounding)
        p.slot[k] = n; this.instRec[n] = ri; this.instCell[n] = k;
        this.writeTuft(n, p, k);
        n++;
      }
    }
    this.count = n;
    this.tuftGeo.instanceCount = n;
    this.tufts.visible = n > 0;
    this.tufts.position.set(this.anchorX, 0, this.anchorZ);
    this.uniforms.uAnchor.value.set(this.anchorX, this.anchorZ);
    // (the sinking ends 2 m inside the list's edge: the camera moves up to REFILL_M before the next list)
    this.uniforms.uNear.value = Math.max(1, listM - 2); // (never 0: the chip's smoothstep needs its two ends apart)
    this.dirtyLo = 0; this.dirtyHi = n - 1;
    this.lastX = camX; this.lastZ = camZ;
    this.needRefill = false;
  }

  /** Grow every lawn (`hours` game hours). */
  growAll(hours: number): void { for (const p of this.patches) p.grow(hours); }

  /** EACH FRAME: the wind, the tuft list if the camera moved, growing lawns redrawn a slice at a time, pictures sent. */
  update(dtSeconds: number, camera: THREE.Camera): void {
    this.time += dtSeconds;
    this.uniforms.uWind.value = this.time;
    const cx = camera.position.x, cz = camera.position.z;
    // (the Detail setting changed: the tufts listed again, out to its distance: core/detail.ts)
    if (this.detailSeen !== detailChanges()) { this.detailSeen = detailChanges(); this.needRefill = true; }
    if (this.needRefill || (cx - this.lastX) ** 2 + (cz - this.lastZ) ** 2 > REFILL_M * REFILL_M) this.refill(cx, cz);
    // growing lawns: a slice of their cells redrawn a frame, round the lawns in turn
    let budget = GROW_REDRAW_PER_FRAME;
    for (let tries = 0; tries < this.recs.length && budget > 0; tries++) {
      const rec = this.recs[this.growCursor % this.recs.length];
      const p = rec.patch;
      if (!p.growing) { this.growCursor++; continue; }
      const end = Math.min(p.n, rec.sweep + budget);
      for (let k = rec.sweep; k < end; k++) this.cellChanged(p, k);
      budget -= end - rec.sweep;
      rec.sweep = end;
      if (rec.sweep >= p.n) { rec.sweep = 0; p.growing = false; this.growCursor++; }
    }
    // the pictures and the sheets
    for (const page of this.pages) {
      if (page.geometryDirty) page.rebuild();
      page.sinceUpload += dtSeconds;
      if (page.pictureDirty && page.sinceUpload >= UPLOAD_EVERY) {
        for (const rec of page.recs) if (rec.ghostsDirty) {
          const d = page.data;
          for (let i = 0; i < rec.ghostTo.length; i++) {
            const to = rec.ghostTo[i], from = rec.ghostFrom[i];
            d[to] = d[from]; d[to + 1] = d[from + 1]; d[to + 2] = d[from + 2];
          }
          rec.ghostsDirty = false;
        }
        page.texture.needsUpdate = true;
        page.pictureDirty = false;
        page.sinceUpload = 0;
      }
    }
    // the tufts changed this frame: just their part of the list sent
    if (this.dirtyHi >= this.dirtyLo) {
      for (const a of [this.aTuft, this.aTint]) {
        a.clearUpdateRanges();
        a.addUpdateRange(this.dirtyLo * 4, (this.dirtyHi - this.dirtyLo + 1) * 4);
        a.needsUpdate = true;
      }
      this.dirtyLo = Infinity; this.dirtyHi = -1;
    }
  }

  stats(): { lawns: number; tufts: number; tuftTriangles: number; flatTriangles: number; draws: number } {
    let flat = 0;
    for (const p of this.pages) flat += p.triangles;
    return {
      lawns: this.patches.length, tufts: this.count, tuftTriangles: this.count * this.trisPerTuft, flatTriangles: flat,
      draws: this.pages.length + (this.count > 0 ? 1 : 0),
    };
  }

  dispose(): void {
    for (const p of this.pages) p.dispose();
    this.tuftGeo.dispose();
    this.tuftMat.dispose();
    this.group.removeFromParent();
  }
}
