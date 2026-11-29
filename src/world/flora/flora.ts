// ============================================================================
// flora.ts: THE YARDS' PLANTS AND THE TOWN'S VERGES, planted and drawn cheaply.
//
//   createFlora({ ground, keepOff })   the flora; add `group` to the world, call `update` each frame
//   plantYard(lot)                     a lot's trees, beds, tree rings and hedges (floraPlan.ts says how)
//   scatter(area)                      a verge, a garden or wild ground filled at a density
//   obstacles                          the trunks it planted (walking and mowers keep off them; trees on a lot stand on
//                                      the lot's own trunk circles, so those are D's already)
//
// HOW IT IS DRAWN (GDM's 3D trees' way, treeObjects.ts, made smaller): every kind is one model (floraModels.ts), and
// kinds that go together are drawn as ONE GROUP for all their plants at once (THREE.InstancedMesh: one draw a group).
// A group's model is its kinds' models laid one after another, each corner marked with its kind's number (`aKind`);
// each plant says which it is (`aPick`), and the graphics chip folds the corners of the other kinds into one point
// (nothing drawn). That keeps 17 kinds in 9 groups (GROUPS below), each drawn in two layers:
//   NEAR   the full models, out to the kind's SWAP distance
//   FAR    the light models from there to the kind's FAR distance (trees and hedges only; small plants simply end)
// The layers are filled again when the camera has moved REFILL_M, nearest first is not needed (all within reach go in).
// Where they meet, the near plant DISSOLVES out as the far one dissolves in, pixel for pixel the opposite (a fine 4 x 4
// dither: GDM's bayer4), so there is never a gap or a double; at the far end it dissolves away the same way.
// At most 9 near + 7 far = 16 draws for the whole town's plants (Joshua's budget for the town: 20), one program.
//
// Wind: the whole plant leans with the gusts, more the higher up (its foot stays put), as GDM's trees.
// Positions are the island's metres; the layers are kept relative to a spot near the camera (`anchor`), so the numbers
// the graphics chip works with stay small, and the wind's beat from the island's own metres, so it never jumps.
//
// HOOKS FOR LATER "GROW" JOBS (notes only): a HEDGE TRIMMING job could keep a "grown" share per hibiscus (scaled up
// over game weeks, trimmed back by the trimmer passing it); PLANTING could add plants with `scatter` to a customer's bed
// ring; LEAF BLOWING could drop leaf litter round the monkeypods and plumerias (grass.ts notes how it could be drawn).
// ============================================================================
import * as THREE from 'three';
import { detail, detailChanges } from '../../core/detail';
import type { Lot } from '../../game/contracts';
import { KIND_SPECS, planScatter, planYard, type KeepOff, type Plant, type ScatterArea, type YardOptions } from './floraPlan';
import { leafPicture, makeFloraModels, modelOf, type KindModel, type ModelId } from './floraModels';

export type { FloraKind, Plant, ScatterArea, YardOptions } from './floraPlan';
export { GROUPS as FLORA_GROUPS };

/**
 * THE GROUPS: which models share a draw, how far they are drawn in detail (SWAP, then their light models) and at all
 * (FAR), metres, and how much the wind moves them. GAME TUNING. (A group's far layer has only its models with a far one.)
 */
const GROUPS: ReadonlyArray<{ readonly id: string; readonly models: readonly ModelId[]; readonly swap: number; readonly far: number; readonly sway: number }> = [
  { id: 'coconut', models: ['coconut'], swap: 70, far: 900, sway: 1.2 },
  { id: 'palms', models: ['areca', 'fanPalm'], swap: 60, far: 500, sway: 0.9 },
  { id: 'pandanus', models: ['pandanus'], swap: 60, far: 600, sway: 0.5 },
  { id: 'trees', models: ['plumeria', 'breadfruit'], swap: 60, far: 700, sway: 0.6 },
  { id: 'monkeypod', models: ['monkeypod'], swap: 80, far: 1200, sway: 0.5 },
  { id: 'hedge', models: ['hibiscus', 'bougainvillea', 'bougainvilleaOrange'], swap: 45, far: 260, sway: 0.4 },
  { id: 'paddles', models: ['banana', 'heliconia'], swap: 50, far: 220, sway: 0.9 },
  { id: 'strappy', models: ['ti', 'birdOfParadise', 'ginger'], swap: 60, far: 60, sway: 0.6 },
  { id: 'low', models: ['flowers', 'shrub', 'croton'], swap: 50, far: 50, sway: 0.4 },
];
/** The dissolve between layers, and at the far end (metres). */
const SWAP_BAND = 8, FAR_BAND = 30;
/** The layers are filled again when the camera has moved this far (metres). */
const REFILL_M = 4;

export interface FloraOptions {
  /** The ground's height at a spot (the integrator's `ground`). */
  ground: (x: number, z: number) => number;
  /** Spots to leave bare (every lawn, the roads, the houses): true keeps it bare. */
  keepOff?: KeepOff;
}

export interface Flora {
  readonly group: THREE.Object3D;
  /** Plant a lot's yard (its trees, beds, rings, hedges): how many plants. */
  plantYard(lot: Lot, options?: YardOptions): number;
  /** Fill an area (a verge, a garden, wild ground): how many plants. */
  scatter(area: ScatterArea): number;
  /** Trunks it planted (circles, world metres), to keep off. */
  readonly obstacles: ReadonlyArray<{ readonly x: number; readonly z: number; readonly r: number }>;
  update(dtSeconds: number, camera: THREE.Camera): void;
  stats(): { plants: number; drawn: number; draws: number };
  dispose(): void;
}

export function createFlora(options: FloraOptions): Flora {
  return new FloraDraw(options.ground, options.keepOff ?? (() => false));
}

// ---------------------------------------------------------------------------------------------------- the material
/** A fade's four numbers (shared uniforms): in over inStart..inEnd metres (none when inEnd is 0), out over outStart..outEnd. */
interface Fade { uIn0: { value: number }; uIn1: { value: number }; uOut0: { value: number }; uOut1: { value: number } }

/**
 * THE PLANTS' MATERIAL: the one picture, cut out where it is see-through, both sides, lit (Lambert), swayed and dissolved
 * by distance in the graphics chip. One per kind and layer (their uniforms differ), all sharing one compiled program.
 */
function plantMaterial(picture: THREE.Texture, fade: Fade, shared: { uTime: { value: number }; uAnchor: { value: THREE.Vector2 } }, sway: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: picture, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fade, shared, { uSway: { value: sway } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
      uniform float uTime, uSway, uIn0, uIn1, uOut0, uOut1;
      uniform vec2 uAnchor;
      attribute float aKind;
      attribute float aPick;
      varying float vKeepIn, vKeepOut;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        // THE WIND (GDM's trees): the plant leans to and fro, more the higher up; its beat from the island's own metres
        vec2 isle = instanceMatrix[3].xz + uAnchor;
        float ph = dot(isle, vec2(0.031, 0.017));
        float bend = position.y * position.y;
        float gust = sin(uTime * 1.1 + ph) + 0.5 * sin(uTime * 2.3 + ph * 1.7);
        transformed.x += gust * uSway * 0.02 * bend;
        transformed.z += gust * uSway * 0.012 * bend;
        // how far from the camera (level), for the dissolves
        vec3 foot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float d = length(cameraPosition.xz - foot.xz);
        vKeepIn = uIn1 <= 0.0 ? 1.0 : clamp((d - uIn0) / max(uIn1 - uIn0, 0.01), 0.0, 1.0);
        vKeepOut = clamp((uOut1 - d) / max(uOut1 - uOut0, 0.01), 0.0, 1.0);
        // (a corner of another kind in this group: folded into the plant's foot, so its triangles draw nothing)
        if (abs(aKind - aPick) > 0.5) transformed = vec3(0.0);
      }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
      varying float vKeepIn, vKeepOut;
      float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
      float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
      {
        // (kept below the fading-out share, and at or above the fading-in one taken from the other side: so where a
        //  near plant dissolves out, its far one dissolves in on exactly the other pixels: GDM's treeObjects.ts)
        float b = bayer4(gl_FragCoord.xy);
        if (b >= vKeepOut || b < 1.0 - vKeepIn) discard;
      }`);
  };
  m.customProgramCacheKey = () => 'mg-flora';
  return m;
}

// ---------------------------------------------------------------------------------------------------- one layer
/** A group's models laid one after another, each corner marked with its model's number in the group (`aKind`). */
function mergeGroup(parts: ReadonlyArray<THREE.BufferGeometry | null>): THREE.BufferGeometry | null {
  if (parts.every((p) => !p)) return null;
  const names = ['position', 'normal', 'uv', 'color'] as const, sizes = [3, 3, 2, 3];
  let nv = 0, ni = 0;
  for (const p of parts) if (p) { nv += p.getAttribute('position').count; ni += p.getIndex()!.count; }
  const arrays = sizes.map((k) => new Float32Array(nv * k)), kind = new Float32Array(nv), idx = new Uint32Array(ni);
  let v = 0, i = 0;
  parts.forEach((p, n) => {
    if (!p) return;
    const count = p.getAttribute('position').count;
    names.forEach((name, a) => arrays[a].set(p.getAttribute(name).array as Float32Array, v * sizes[a]));
    kind.fill(n, v, v + count);
    const src = p.getIndex()!.array;
    for (let j = 0; j < src.length; j++) idx[i++] = src[j] + v;
    v += count;
  });
  const g = new THREE.BufferGeometry();
  names.forEach((name, a) => g.setAttribute(name, new THREE.BufferAttribute(arrays[a], sizes[a])));
  g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/** One group's plants in one layer: an InstancedMesh (with each plant's `aPick`) that grows when it must. */
class Layer {
  mesh: THREE.InstancedMesh;
  pick: THREE.InstancedBufferAttribute;
  private capacity = 0;
  count = 0;
  constructor(private readonly group: THREE.Group, readonly geometry: THREE.BufferGeometry, private readonly material: THREE.Material, name: string) {
    this.pick = new THREE.InstancedBufferAttribute(new Float32Array(16), 1);
    this.mesh = this.make(16);
    this.mesh.name = name;
  }
  private make(capacity: number): THREE.InstancedMesh {
    if (this.pick.count < capacity) {
      this.pick = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
      this.pick.setUsage(THREE.DynamicDrawUsage);
    }
    this.geometry.setAttribute('aPick', this.pick);
    const m = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    m.frustumCulled = false; // (its bounds would be one plant's at the anchor)
    m.count = 0;
    this.capacity = capacity;
    this.group.add(m);
    return m;
  }
  /** Room for `n`: a bigger mesh if not (doubling, so it is rarely needed). */
  reserve(n: number): void {
    if (n <= this.capacity) return;
    let c = this.capacity;
    while (c < n) c *= 2;
    const name = this.mesh.name, at = this.mesh.position.clone();
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh = this.make(c);
    this.mesh.name = name;
    this.mesh.position.copy(at);
  }
}

// ---------------------------------------------------------------------------------------------------- the flora
interface Placed { readonly plant: Plant; readonly y: number; readonly pick: number; readonly hasFar: boolean }

/** Which group draws a model, and its number in it. */
const WHERE = new Map<ModelId, { group: number; pick: number }>();
GROUPS.forEach((g, group) => g.models.forEach((m, pick) => WHERE.set(m, { group, pick })));
/** The models with a far version (floraModels.ts: trees, hedges and the paddle clumps). */
const NO_FAR: ReadonlySet<ModelId> = new Set(['birdOfParadise', 'ti', 'croton', 'ginger', 'shrub', 'flowers']);

class FloraDraw implements Flora {
  readonly group = new THREE.Group();
  readonly obstacles: { x: number; z: number; r: number }[] = [];
  /** Each group's plants, and each plant's number within its group. */
  private readonly placed: Placed[][] = GROUPS.map(() => []);
  private models: Record<ModelId, KindModel> | null = null;
  private picture: THREE.Texture | null = null;
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private near: Layer[] = [];
  private far: (Layer | null)[] = [];
  private readonly shared = { uTime: { value: 0 }, uAnchor: { value: new THREE.Vector2() } };
  private lastX = Infinity; private lastZ = Infinity;
  private changed = true;
  private total = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly ground: (x: number, z: number) => number, private readonly keepOff: KeepOff) {
    this.group.name = 'mg-flora';
  }

  plantYard(lot: Lot, options?: YardOptions): number { return this.add(planYard(lot, this.keepOff, options)); }

  scatter(area: ScatterArea): number { return this.add(planScatter(area, this.keepOff)); }

  private add(plants: Plant[]): number {
    for (const plant of plants) {
      const id = modelOf(plant), at = WHERE.get(id)!;
      // (set down on the LOWEST ground under it, not the ground at its middle: on a slope, by a road's cut, a wide bush
      //  stood on its middle's height and its downhill side hung in the air, v0.10.7, Joshua: "a few floating bushes".
      //  Its foot is taken as a third of its height round, at most 1.2 m, every eighth of a turn)
      const foot = Math.min(1.2, plant.height / 3);
      let y = this.ground(plant.x, plant.z);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        y = Math.min(y, this.ground(plant.x + Math.cos(a) * foot, plant.z + Math.sin(a) * foot));
      }
      this.placed[at.group].push({ plant, y: y - 0.05, pick: at.pick, hasFar: !NO_FAR.has(id) });
      const r = KIND_SPECS[plant.kind].trunk * plant.height;
      if (r > 0) this.obstacles.push({ x: plant.x, z: plant.z, r });
    }
    this.total += plants.length;
    this.changed = true;
    return plants.length;
  }

  /** The models, the picture and the layers, made the first time anything is drawn (they need the browser). */
  private build(): void {
    const models = (this.models = makeFloraModels());
    const picture = (this.picture = leafPicture());
    GROUPS.forEach((group, gi) => {
      const nearGeo = mergeGroup(group.models.map((m) => models[m].near))!;
      const farGeo = group.far > group.swap ? mergeGroup(group.models.map((m) => models[m].far)) : null;
      const nearFade: Fade = farGeo
        ? { uIn0: { value: 0 }, uIn1: { value: 0 }, uOut0: { value: group.swap - SWAP_BAND }, uOut1: { value: group.swap } }
        : { uIn0: { value: 0 }, uIn1: { value: 0 }, uOut0: { value: group.far - SWAP_BAND }, uOut1: { value: group.far } };
      this.fades[gi] = { near: nearFade, far: null };
      const nm = plantMaterial(picture, nearFade, this.shared, group.sway);
      this.materials.push(nm);
      this.geometries.push(nearGeo);
      this.near[gi] = new Layer(this.group, nearGeo, nm, `mg-flora-${group.id}-near`);
      if (farGeo) {
        const farFade: Fade = { uIn0: { value: group.swap - SWAP_BAND }, uIn1: { value: group.swap }, uOut0: { value: group.far - FAR_BAND }, uOut1: { value: group.far } };
        this.fades[gi].far = farFade;
        const fm = plantMaterial(picture, farFade, this.shared, group.sway);
        this.materials.push(fm);
        this.geometries.push(farGeo);
        this.far[gi] = new Layer(this.group, farGeo, fm, `mg-flora-${group.id}-far`);
      } else this.far[gi] = null;
    });
  }

  /** Each kind's fades (near, far), so the Detail setting can move its swap. */
  private readonly fades: Array<{ near: Fade; far: Fade | null }> = [];
  private detailSeen = 0;

  update(dtSeconds: number, camera: THREE.Camera): void {
    this.shared.uTime.value += dtSeconds;
    if (this.total === 0) return;
    if (!this.models) this.build();
    const cx = camera.position.x, cz = camera.position.z;
    // (the Detail setting changed: each kind's swap from its near model to its far one comes in, core/detail.ts)
    if (this.detailSeen !== detailChanges()) { this.detailSeen = detailChanges(); this.applyDetail(); this.changed = true; }
    if (!this.changed && (cx - this.lastX) ** 2 + (cz - this.lastZ) ** 2 < REFILL_M * REFILL_M) return;
    this.changed = false; this.lastX = cx; this.lastZ = cz;
    // (the anchor: a spot near the camera on a 64 m grid; the layers' plants are written from it)
    const ax = Math.round(cx / 64) * 64, az = Math.round(cz / 64) * 64;
    this.shared.uAnchor.value.set(ax, az);
    GROUPS.forEach((group, gi) => {
      const near = this.near[gi], far = this.far[gi];
      // (a little past each layer's dissolve, so a plant is listed before the camera reaches its band)
      const sh = detail().plants, swap = group.swap * sh, end = far ? group.far : group.far * sh;
      const nearM = (far ? swap : end) + REFILL_M, farIn = Math.max(0, swap - SWAP_BAND - REFILL_M), farM = end + REFILL_M;
      const list = this.placed[gi];
      near.reserve(list.length);
      far?.reserve(list.length);
      let n = 0, f = 0;
      const np = near.pick.array as Float32Array, fp = far ? (far.pick.array as Float32Array) : null;
      for (const { plant, y, pick, hasFar } of list) {
        const dx = plant.x - cx, dz = plant.z - cz, d2 = dx * dx + dz * dz;
        // (a model with no far version simply ends at the swap, dissolving as a near one does)
        const inNear = d2 <= nearM * nearM, inFar = !!far && hasFar && d2 <= farM * farM && d2 >= farIn * farIn;
        if (!inNear && !inFar) continue;
        this.q.setFromAxisAngle(this.up, plant.turn);
        this.m.compose(this.p.set(plant.x - ax, y, plant.z - az), this.q, this.s.setScalar(plant.height));
        this.c.setRGB(plant.tint[0], plant.tint[1], plant.tint[2]);
        if (inNear) { near.mesh.setMatrixAt(n, this.m); near.mesh.setColorAt(n, this.c); np[n] = pick; n++; }
        if (inFar && far && fp) { far.mesh.setMatrixAt(f, this.m); far.mesh.setColorAt(f, this.c); fp[f] = pick; f++; }
      }
      for (const [layer, count] of [[near, n], [far, f]] as const) {
        if (!layer) continue;
        layer.count = count;
        layer.mesh.count = count;
        layer.mesh.visible = count > 0;
        layer.mesh.position.set(ax, 0, az);
        for (const [attr, k] of [[layer.mesh.instanceMatrix, 16], [layer.mesh.instanceColor!, 3], [layer.pick, 1]] as const) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, count * k);
          attr.needsUpdate = true;
        }
      }
    });
  }

  /** Each kind's near-to-far swap at the Detail setting's share (core/detail.ts): its fades' uniforms moved in. */
  private applyDetail(): void {
    const sh = detail().plants;
    GROUPS.forEach((group, gi) => {
      const f = this.fades[gi];
      if (!f) return;
      const swap = group.swap * sh;
      if (f.far) {
        f.near.uOut0.value = swap - SWAP_BAND; f.near.uOut1.value = swap;
        f.far.uIn0.value = swap - SWAP_BAND; f.far.uIn1.value = swap;
      } else {
        // (a kind with no far model ends where its near one does: that comes in too)
        const end = group.far * sh;
        f.near.uOut0.value = end - SWAP_BAND; f.near.uOut1.value = end;
      }
    });
  }

  stats(): { plants: number; drawn: number; draws: number } {
    let drawn = 0, draws = 0;
    for (const layer of [...this.near, ...this.far]) {
      if (!layer || layer.count === 0) continue;
      drawn += layer.count; draws++;
    }
    return { plants: this.total, drawn, draws };
  }

  dispose(): void {
    for (const layer of [...this.near, ...this.far]) layer?.mesh.dispose();
    if (this.models) for (const m of Object.values(this.models)) { m.near.dispose(); m.far?.dispose(); }
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.picture?.dispose();
    this.group.removeFromParent();
  }
}
