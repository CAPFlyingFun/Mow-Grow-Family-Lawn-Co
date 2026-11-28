// ============================================================================
// flora.ts: THE YARDS' PLANTS AND THE TOWN'S VERGES, planted and drawn cheaply.
//
//   createFlora({ ground, keepOff })   the flora; add `group` to the world, call `update` each frame
//   plantYard(lot)                     a lot's trees, beds, tree rings and hedges (floraPlan.ts says how)
//   scatter(area)                      a verge, a garden or wild ground filled at a density
//   obstacles                          the trunks it planted (walking and mowers keep off them; trees on a lot stand on
//                                      the lot's own trunk circles, so those are D's already)
//
// HOW IT IS DRAWN (GDM's 3D trees' way, treeObjects.ts, made smaller): every kind is one model (floraModels.ts) drawn
// for all its plants at once (THREE.InstancedMesh: one draw a kind), in two layers:
//   NEAR   the full models, out to the kind's SWAP distance
//   FAR    the light models from there to the kind's FAR distance (trees and hedges only; small plants simply end)
// The layers are filled again when the camera has moved REFILL_M, nearest first is not needed (all within reach go in).
// Where they meet, the near plant DISSOLVES out as the far one dissolves in, pixel for pixel the opposite (a fine 4 x 4
// dither: GDM's bayer4), so there is never a gap or a double; at the far end it dissolves away the same way.
// At most 7 near + 5 far = 12 draws for the whole town's plants, all of one material's program.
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
import type { Lot } from '../../game/contracts';
import { FLORA_KINDS, KIND_SPECS, planScatter, planYard, type FloraKind, type KeepOff, type Plant, type ScatterArea, type YardOptions } from './floraPlan';
import { leafPicture, makeFloraModels, type KindModel } from './floraModels';

export type { FloraKind, Plant, ScatterArea, YardOptions } from './floraPlan';

/** How far each kind is drawn in detail (SWAP, then its light model) and at all (FAR), metres. GAME TUNING. */
const RANGE: Readonly<Record<FloraKind, { swap: number; far: number; sway: number }>> = {
  coconut: { swap: 70, far: 900, sway: 1.2 },
  plumeria: { swap: 55, far: 450, sway: 0.6 },
  monkeypod: { swap: 80, far: 1200, sway: 0.5 },
  hibiscus: { swap: 45, far: 260, sway: 0.4 },
  ti: { swap: 60, far: 60, sway: 0.7 },
  shrub: { swap: 50, far: 50, sway: 0.4 },
  flowers: { swap: 40, far: 40, sway: 0.5 },
};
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
/** One kind's plants in one layer: an InstancedMesh that grows when it must. */
class Layer {
  mesh: THREE.InstancedMesh;
  private capacity = 0;
  count = 0;
  constructor(private readonly group: THREE.Group, private readonly geometry: THREE.BufferGeometry, private readonly material: THREE.Material, name: string) {
    this.mesh = this.make(16);
    this.mesh.name = name;
  }
  private make(capacity: number): THREE.InstancedMesh {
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
interface Placed { readonly plant: Plant; readonly y: number }

class FloraDraw implements Flora {
  readonly group = new THREE.Group();
  readonly obstacles: { x: number; z: number; r: number }[] = [];
  private readonly placed: Record<FloraKind, Placed[]> = { coconut: [], plumeria: [], monkeypod: [], hibiscus: [], ti: [], shrub: [], flowers: [] };
  private models: Record<FloraKind, KindModel> | null = null;
  private picture: THREE.Texture | null = null;
  private readonly materials: THREE.Material[] = [];
  private near: Partial<Record<FloraKind, Layer>> = {};
  private far: Partial<Record<FloraKind, Layer>> = {};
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
      this.placed[plant.kind].push({ plant, y: this.ground(plant.x, plant.z) - 0.05 });
      const r = KIND_SPECS[plant.kind].trunk * plant.height;
      if (r > 0) this.obstacles.push({ x: plant.x, z: plant.z, r });
    }
    this.total += plants.length;
    this.changed = true;
    return plants.length;
  }

  /** The models, the picture and the layers, made the first time anything is drawn (they need the browser). */
  private build(): void {
    this.models = makeFloraModels();
    const picture = (this.picture = leafPicture());
    for (const kind of FLORA_KINDS) {
      const r = RANGE[kind], model = this.models[kind];
      const hasFar = !!model.far && r.far > r.swap;
      const nearFade: Fade = hasFar
        ? { uIn0: { value: 0 }, uIn1: { value: 0 }, uOut0: { value: r.swap - SWAP_BAND }, uOut1: { value: r.swap } }
        : { uIn0: { value: 0 }, uIn1: { value: 0 }, uOut0: { value: r.far - SWAP_BAND }, uOut1: { value: r.far } };
      const nm = plantMaterial(picture, nearFade, this.shared, r.sway);
      this.materials.push(nm);
      this.near[kind] = new Layer(this.group, model.near, nm, `mg-flora-${kind}-near`);
      if (hasFar && model.far) {
        const farFade: Fade = { uIn0: { value: r.swap - SWAP_BAND }, uIn1: { value: r.swap }, uOut0: { value: r.far - FAR_BAND }, uOut1: { value: r.far } };
        const fm = plantMaterial(picture, farFade, this.shared, r.sway);
        this.materials.push(fm);
        this.far[kind] = new Layer(this.group, model.far, fm, `mg-flora-${kind}-far`);
      }
    }
  }

  update(dtSeconds: number, camera: THREE.Camera): void {
    this.shared.uTime.value += dtSeconds;
    if (this.total === 0) return;
    if (!this.models) this.build();
    const cx = camera.position.x, cz = camera.position.z;
    if (!this.changed && (cx - this.lastX) ** 2 + (cz - this.lastZ) ** 2 < REFILL_M * REFILL_M) return;
    this.changed = false; this.lastX = cx; this.lastZ = cz;
    // (the anchor: a spot near the camera on a 64 m grid; the layers' plants are written from it)
    const ax = Math.round(cx / 64) * 64, az = Math.round(cz / 64) * 64;
    this.shared.uAnchor.value.set(ax, az);
    for (const kind of FLORA_KINDS) {
      const r = RANGE[kind], near = this.near[kind]!, far = this.far[kind];
      // (a little past each layer's dissolve, so a plant is listed before the camera reaches its band)
      const nearM = (far ? r.swap : r.far) + REFILL_M, farIn = r.swap - SWAP_BAND - REFILL_M, farM = r.far + REFILL_M;
      const list = this.placed[kind];
      near.reserve(list.length);
      far?.reserve(list.length);
      let n = 0, f = 0;
      for (const { plant, y } of list) {
        const dx = plant.x - cx, dz = plant.z - cz, d2 = dx * dx + dz * dz;
        const inNear = d2 <= nearM * nearM, inFar = !!far && d2 <= farM * farM && d2 >= Math.max(0, farIn) ** 2;
        if (!inNear && !inFar) continue;
        this.q.setFromAxisAngle(this.up, plant.turn);
        this.m.compose(this.p.set(plant.x - ax, y, plant.z - az), this.q, this.s.setScalar(plant.height));
        this.c.setRGB(plant.tint[0], plant.tint[1], plant.tint[2]);
        if (inNear) { near.mesh.setMatrixAt(n, this.m); near.mesh.setColorAt(n, this.c); n++; }
        if (inFar && far) { far.mesh.setMatrixAt(f, this.m); far.mesh.setColorAt(f, this.c); f++; }
      }
      for (const [layer, count] of [[near, n], [far, f]] as const) {
        if (!layer) continue;
        layer.count = count;
        layer.mesh.count = count;
        layer.mesh.visible = count > 0;
        layer.mesh.position.set(ax, 0, az);
        layer.mesh.instanceMatrix.clearUpdateRanges();
        layer.mesh.instanceMatrix.addUpdateRange(0, count * 16);
        layer.mesh.instanceMatrix.needsUpdate = true;
        layer.mesh.instanceColor!.clearUpdateRanges();
        layer.mesh.instanceColor!.addUpdateRange(0, count * 3);
        layer.mesh.instanceColor!.needsUpdate = true;
      }
    }
  }

  stats(): { plants: number; drawn: number; draws: number } {
    let drawn = 0, draws = 0;
    for (const kind of FLORA_KINDS) for (const layer of [this.near[kind], this.far[kind]]) {
      if (!layer || layer.count === 0) continue;
      drawn += layer.count; draws++;
    }
    return { plants: this.total, drawn, draws };
  }

  dispose(): void {
    for (const kind of FLORA_KINDS) for (const layer of [this.near[kind], this.far[kind]]) layer?.mesh.dispose();
    if (this.models) for (const kind of FLORA_KINDS) { this.models[kind].near.dispose(); this.models[kind].far?.dispose(); }
    for (const m of this.materials) m.dispose();
    this.picture?.dispose();
    this.group.removeFromParent();
  }
}
