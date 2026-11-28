// ============================================================================
// lawn.ts: ONE LAWN, ITS GRASS, AND CUTTING IT.
//
// A lawn is a rectangle of ground split into small square CELLS (CELL metres a side). Each cell holds one tuft of grass
// blades (one shared tuft shape, drawn many times at once: THREE.InstancedMesh, so a whole lawn is a single draw).
//
//   long     a cell starts LONG (a full tuft, swaying in the wind)
//   cut      a mower's blade passing over its middle cuts it SHORT (the tuft squashed to stubble) and paints it a
//            STRIPE: lighter or darker by which way the mower was going, as real lawns show mowing stripes
//   regrow   cut cells grow back on their own, slowly (REGROW_SECONDS from stubble to long), so a lawn needs mowing again
//
// The lawn says how much of it is cut (`cutShare`): jobs.ts pays for it when nearly all of it is.
// Where it lies: `place(cx, cz, yaw)`, with the ground's height read per cell, so the grass follows the ground.
// ============================================================================
import * as THREE from 'three';

/** Each cell is this many metres a side (one tuft each). */
export const CELL = 0.5;
/** Blades in one tuft. */
const BLADES = 16;
/** How tall long grass stands (metres) and how tall the stubble is once cut. */
const LONG = 0.22;
const SHORT = 0.05;
/** Seconds for a cut cell to grow back to long (real seconds; the game clock will set this later). */
export const REGROW_SECONDS = 15 * 60;
/** A cell counts as cut while it is shorter than this share of the way from stubble back to long. */
const CUT_UNTIL = 0.5;

/** The colours: the blade's foot and tip, and the two mowing stripes (light going one way, dark the other). */
const FOOT = new THREE.Color('#2f6a22');
const TIP = new THREE.Color('#8cc94d');
const STRIPE_LIGHT = new THREE.Color('#c9f0a0');
const STRIPE_DARK = new THREE.Color('#9fd07a');
const WHITE = new THREE.Color('#ffffff');

/** The tuft every cell draws: BLADES thin blades, each a tapering triangle pair, foot at y 0, tip at y 1 (scaled to height). */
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
    // two triangles: the foot's two corners, a middle pair, the tip
    const a = [x - dx, 0, z - dz], b = [x + dx, 0, z + dz];
    const c = [x + tx * 0 - dx * 0.6 + (tx - x) * 0.5, h * 0.55, z - dz * 0.6 + (tz - z) * 0.5];
    const d = [x + dx * 0.6 + (tx - x) * 0.5, h * 0.55, z + dz * 0.6 + (tz - z) * 0.5];
    const t = [tx, h, tz];
    for (const p of [a, b, d, a, d, c, c, d, t]) pos.push(p[0], p[1], p[2]);
    const shade = 0.85 + rand() * 0.3;
    for (const p of [a, b, d, a, d, c, c, d, t]) {
      const k = Math.min(1, p[1] / h);
      const cc = FOOT.clone().lerp(TIP, k).multiplyScalar(shade);
      col.push(cc.r, cc.g, cc.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // (grass lit from above, whichever way the blade faces: all normals up)
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

/** One shared material: vertex colours, both sides, and a sway in the wind (the higher up a blade, the more it moves). */
const windTime = { value: 0 };
function grassMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = windTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        // (where this tuft stands, so neighbours sway a little apart, like gusts crossing the lawn)
        vec3 at = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        float up = position.y;
        float gust = sin(uWind * 1.6 + at.x * 0.7 + at.z * 0.45) + 0.5 * sin(uWind * 2.9 + at.x * 1.9 - at.z * 1.3);
        transformed.x += gust * 0.05 * up * up;
        transformed.z += gust * 0.03 * up * up;
      }`);
  };
  return m;
}

/** Move the wind on (once a frame, for every lawn). */
export function blowWind(seconds: number): void { windTime.value = seconds; }

export class Lawn {
  readonly mesh: THREE.InstancedMesh;
  readonly cols: number;
  readonly rows: number;
  /** Where the lawn's middle is, and which way its long side runs (radians, as a body's yaw). */
  cx = 0; cz = 0; yaw = 0;
  /** Each cell's growth: 0 just cut (stubble) .. 1 long. */
  private readonly growth: Float32Array;
  /** Each cell's stripe: +1 light, -1 dark, 0 never cut. */
  private readonly stripe: Int8Array;
  /** Each cell's ground height. */
  private readonly groundY: Float32Array;
  private cutCount = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private dirty = false;

  /** A lawn `width` x `depth` metres (rounded to whole cells). */
  constructor(readonly width: number, readonly depth: number) {
    this.cols = Math.max(1, Math.round(width / CELL));
    this.rows = Math.max(1, Math.round(depth / CELL));
    const n = this.cols * this.rows;
    this.growth = new Float32Array(n).fill(1);
    this.stripe = new Int8Array(n);
    this.groundY = new Float32Array(n);
    this.mesh = new THREE.InstancedMesh(tuftGeometry(), grassMaterial(), n);
    this.mesh.frustumCulled = false; // (its bounds would be its one tuft's: drawn always, it is one draw)
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
  }

  /** Lay the lawn down: its middle at (cx, cz), turned by `yaw`, each tuft on the ground (`ground` gives its height). */
  place(cx: number, cz: number, yaw: number, ground: (x: number, z: number) => number): void {
    this.cx = cx; this.cz = cz; this.yaw = yaw;
    // (the mesh sits at the lawn's middle, so its tufts' own numbers stay small: sharp on the graphics chip)
    this.mesh.position.set(cx, 0, cz);
    this.mesh.rotation.set(0, yaw, 0);
    this.mesh.updateMatrix();
    const out = { x: 0, z: 0 };
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      this.toWorld(c, r, out);
      this.groundY[r * this.cols + c] = ground(out.x, out.z);
    }
    for (let i = 0; i < this.growth.length; i++) this.setCell(i);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** A cell's middle, in world metres. */
  private toWorld(c: number, r: number, out: { x: number; z: number }): void {
    const lx = (c + 0.5) * CELL - this.cols * CELL / 2, lz = (r + 0.5) * CELL - this.rows * CELL / 2;
    const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    out.x = this.cx + lx * cs + lz * sn;
    out.z = this.cz - lx * sn + lz * cs;
  }

  /** A world spot in the lawn's own metres (x along its width, z along its depth, 0 at its middle). */
  toLocal(x: number, z: number, out: { x: number; z: number }): void {
    const dx = x - this.cx, dz = z - this.cz, cs = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    out.x = dx * cs - dz * sn;
    out.z = dx * sn + dz * cs;
  }

  /** Is this world spot on the lawn (with `margin` metres round it)? */
  contains(x: number, z: number, margin = 0): boolean {
    const l = { x: 0, z: 0 };
    this.toLocal(x, z, l);
    return Math.abs(l.x) <= this.cols * CELL / 2 + margin && Math.abs(l.z) <= this.rows * CELL / 2 + margin;
  }

  /** Put one cell's tuft where it belongs, as tall and as coloured as it is now. */
  private setCell(i: number): void {
    const c = i % this.cols, r = (i / this.cols) | 0;
    const lx = (c + 0.5) * CELL - this.cols * CELL / 2, lz = (r + 0.5) * CELL - this.rows * CELL / 2;
    const g = this.growth[i];
    const h = SHORT + (LONG - SHORT) * g;
    this.p.set(lx, this.groundY[i] - 0.01, lz);
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ((c * 7 + r * 13) % 8) * 0.785); // (each tuft turned its own way)
    this.s.set(1, h, 1);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(i, this.m);
    // its colour: the stripe it was cut in, fading back to plain grass as it grows
    const st = this.stripe[i];
    if (st === 0) this.c.copy(WHITE);
    else this.c.copy(st > 0 ? STRIPE_LIGHT : STRIPE_DARK).lerp(WHITE, Math.min(1, g * 1.4));
    this.mesh.setColorAt(i, this.c);
  }

  /**
   * CUT what a blade `width` metres wide passed over, going from (x0, z0) to (x1, z1) this frame.
   * Returns how many cells were newly cut.
   */
  cut(x0: number, z0: number, x1: number, z1: number, width: number): number {
    const a = { x: 0, z: 0 }, b = { x: 0, z: 0 };
    this.toLocal(x0, z0, a);
    this.toLocal(x1, z1, b);
    // (a cell is cut when the blade covers a good part of it: its middle within half the blade's width plus a quarter
    //  cell of the line it swept; else a blade narrower than a cell, running between two middles, would cut neither)
    const half = width / 2 + CELL / 4, ox = this.cols * CELL / 2, oz = this.rows * CELL / 2;
    const minC = Math.max(0, Math.floor((Math.min(a.x, b.x) - half + ox) / CELL));
    const maxC = Math.min(this.cols - 1, Math.floor((Math.max(a.x, b.x) + half + ox) / CELL));
    const minR = Math.max(0, Math.floor((Math.min(a.z, b.z) - half + oz) / CELL));
    const maxR = Math.min(this.rows - 1, Math.floor((Math.max(a.z, b.z) + half + oz) / CELL));
    if (minC > maxC || minR > maxR) return 0;
    const sx = b.x - a.x, sz = b.z - a.z, len2 = sx * sx + sz * sz;
    // the stripe: which way along the lawn's depth (or width, if going more across) the mower went
    const way = (Math.abs(sz) >= Math.abs(sx) ? sz : sx) >= 0 ? 1 : -1;
    let newly = 0;
    for (let r = minR; r <= maxR; r++) for (let c = minC; c <= maxC; c++) {
      const px = (c + 0.5) * CELL - ox, pz = (r + 0.5) * CELL - oz;
      // (the cell's middle against the blade's path: within half its width of the line it swept)
      let t = len2 > 1e-8 ? ((px - a.x) * sx + (pz - a.z) * sz) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const dx = px - (a.x + sx * t), dz = pz - (a.z + sz * t);
      if (dx * dx + dz * dz > half * half) continue;
      const i = r * this.cols + c;
      if (this.growth[i] >= CUT_UNTIL) newly++;
      if (this.growth[i] > 0.02 || this.stripe[i] !== way) {
        this.growth[i] = 0;
        this.stripe[i] = way;
        this.setCell(i);
        this.dirty = true;
      }
    }
    this.cutCount += newly;
    return newly;
  }

  /** How much of the lawn is cut now (0..1). */
  get cutShare(): number { return this.cutCount / this.growth.length; }

  /** Let it all grow back long at once (a lawn that has been left a while). */
  overgrow(): void {
    this.growth.fill(1);
    this.stripe.fill(0);
    this.cutCount = 0;
    for (let i = 0; i < this.growth.length; i++) this.setCell(i);
    this.dirty = true;
  }

  /** As if mown `share` of the regrowing time ago (a saved game): every cell grown that far, in straight stripes. */
  mownLongAgo(share: number): void {
    const g = Math.max(0, Math.min(1, share));
    this.cutCount = 0;
    for (let i = 0; i < this.growth.length; i++) {
      this.growth[i] = g;
      this.stripe[i] = Math.floor((i % this.cols) / 2) % 2 ? 1 : -1; // (stripes two cells wide, about a mower's width)
      if (g < CUT_UNTIL) this.cutCount++;
      this.setCell(i);
    }
    this.dirty = true;
  }

  /** Grow for `dt` seconds (cut cells creep back up; once past CUT_UNTIL they count as long again). */
  grow(dt: number): void {
    const by = dt / REGROW_SECONDS;
    // (a few hundred cells a frame at most: the rest catch up next frame, so a big lawn costs little)
    let changed = 0;
    for (let i = 0; i < this.growth.length; i++) {
      const g = this.growth[i];
      if (g >= 1) continue;
      const ng = Math.min(1, g + by);
      if (g < CUT_UNTIL && ng >= CUT_UNTIL) this.cutCount--;
      this.growth[i] = ng;
      if ((i + Math.floor(ng * 200)) % 30 === 0 || ng >= 1) { this.setCell(i); changed++; }
    }
    if (changed) this.dirty = true;
  }

  /** Send changed tufts to the graphics chip (once a frame). */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
