// ============================================================================
// terrainView.ts: DRAWS THE GROUND, sharp near the camera and simpler far away.
//
// Each of the three height grids (heights.ts) is cut into square CHUNKS. Every
// chunk is one mesh, rebuilt with more or fewer triangles as the camera comes
// and goes (LOD, "level of detail"):
//
//   detail  1 m lidar   218.75 m chunks (16 x 16)   up to ~1 m between points
//   region  13.7 m      1750 m chunks (8 x 8)       up to ~13.7 m
//   island  109 m       7000 m chunks (8 x 8)       up to ~109 m
//
// A chunk's points are spaced evenly and their heights read from the grid in
// between its pixels (bilinear), so any number of points works.
//
// THE FRAMES FIT INSIDE EACH OTHER: where a sharper layer is drawn, the layer
// under it is pushed down out of sight (a whole chunk under it isn't drawn at
// all), and every chunk hangs a SKIRT, a strip down from its edges, so the
// joins between chunks of different detail never show a crack of sky.
//
// THE COLOURS are painted on each point (no pictures yet): sand by the sea,
// grass mottled by a little noise, darker forest higher up, bare earth and
// rock on steep slopes. The sea floor shows through the water.
// ============================================================================
import * as THREE from 'three';
import type { IslandHeights, HeightGrid } from './heights';

/** How many points along a chunk's side, by how far away the camera is (metres). The last row has no limit. */
type LodTable = { within: number; segs: number }[];

interface Chunk {
  x0: number; z0: number; size: number;
  segs: number;        // the detail it is built at now (0: not built)
  mesh: THREE.Mesh | null;
  dirty: boolean;      // must be rebuilt even at the same detail (its hole changed)
}

const SAND = new THREE.Color('#d9c896'), WET_SAND = new THREE.Color('#b9a374');
const GRASS_A = new THREE.Color('#6aa443'), GRASS_B = new THREE.Color('#4f8a34');
export const DEEP = new THREE.Color('#123f63');
const FOREST = new THREE.Color('#3b6a2b'), EARTH = new THREE.Color('#7b6248'), ROCK = new THREE.Color('#6f6a63');
const tmp = new THREE.Color();

/** A cheap steady noise, 0..1, so the grass is mottled the same way every time. */
function noise(x: number, z: number) {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}
function smoothNoise(x: number, z: number) {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j;
  const a = noise(i, j), b = noise(i + 1, j), c = noise(i, j + 1), d = noise(i + 1, j + 1);
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  return (a * (1 - su) + b * su) * (1 - sv) + (c * (1 - su) + d * su) * sv;
}

/** The ground's colour at a spot: its height, how steep it is (1 = flat), and where it is (for the mottling). */
function groundColour(out: THREE.Color, h: number, flat: number, x: number, z: number) {
  const n = smoothNoise(x / 9, z / 9) * 0.6 + smoothNoise(x / 47, z / 47) * 0.4;
  // (the 1 m lidar showed Wailua's real lawns only 1-3 m above the sea: the beach is what's under ~1.2 m)
  if (h < 0.4) {
    out.copy(WET_SAND).lerp(SAND, THREE.MathUtils.clamp((h + 1.5) / 1.9, 0, 1));
    // deeper water: the sea floor fades to the deep-sea blue (the same as the sea bed past the island, main.ts)
    if (h < -2) out.lerp(DEEP, THREE.MathUtils.smoothstep(-h, 2, 45));
  }
  else if (h < 1.7) out.copy(SAND).lerp(GRASS_A, THREE.MathUtils.smoothstep(h, 0.9, 1.7));
  else {
    out.copy(GRASS_A).lerp(GRASS_B, n);
    out.lerp(FOREST, THREE.MathUtils.smoothstep(h, 40, 160) * 0.85);
  }
  // steep: bare earth, then rock
  if (flat < 0.93 && h > 0.6) out.lerp(EARTH, THREE.MathUtils.smoothstep(flat, 0.93, 0.8) * 0.8);
  if (flat < 0.72) out.lerp(ROCK, THREE.MathUtils.smoothstep(flat, 0.72, 0.5));
  return out;
}

/** One grid's chunks. */
class ChunkLayer {
  readonly chunks: Chunk[] = [];
  visible = true;
  constructor(
    readonly name: string,
    private readonly group: THREE.Group,
    private readonly material: THREE.Material,
    /** the height to draw at a spot (with this layer's hole already pushed down) */
    private readonly sample: (x: number, z: number) => number,
    /** is this whole square under a sharper layer (so not drawn at all)? */
    private readonly hidden: (x0: number, z0: number, x1: number, z1: number) => boolean,
    x0: number, z0: number, size: number, chunk: number,
    private readonly lods: LodTable,
    private readonly skirt: number,
  ) {
    const n = Math.round(size / chunk);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++)
      this.chunks.push({ x0: x0 + i * chunk, z0: z0 + j * chunk, size: chunk, segs: 0, mesh: null, dirty: false });
  }

  /** The detail a chunk should have, seen from the camera. */
  private want(c: Chunk, cam: THREE.Vector3): number {
    if (!this.visible || this.hidden(c.x0, c.z0, c.x0 + c.size, c.z0 + c.size)) return 0;
    const dx = Math.max(c.x0 - cam.x, 0, cam.x - (c.x0 + c.size));
    const dz = Math.max(c.z0 - cam.z, 0, cam.z - (c.z0 + c.size));
    const d = Math.hypot(dx, dz, Math.max(0, cam.y));
    for (const l of this.lods) if (d < l.within) return l.segs;
    return this.lods[this.lods.length - 1].segs;
  }

  /** The chunks that need building, nearest first, with how far each is. */
  jobs(cam: THREE.Vector3) {
    const out: { c: Chunk; segs: number; d: number; layer: ChunkLayer }[] = [];
    for (const c of this.chunks) {
      const segs = this.want(c, cam);
      if (segs === 0) {
        if (c.mesh) { c.mesh.visible = false; }
        continue;
      }
      if (c.mesh && c.segs === segs && !c.dirty) { c.mesh.visible = true; continue; }
      const cx = c.x0 + c.size / 2 - cam.x, cz = c.z0 + c.size / 2 - cam.z;
      out.push({ c, segs, d: Math.hypot(cx, cz), layer: this });
    }
    return out;
  }

  /** Make a chunk's mesh at a detail: its points, colours, the slope at each point, and its skirt. */
  build(c: Chunk, segs: number) {
    const n = segs + 1, step = c.size / segs, e = Math.max(step, 1);
    const edge = 4 * segs;                     // skirt points
    const count = n * n + edge;
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
    const put = (k: number, lx: number, h: number, lz: number, wx: number, wz: number) => {
      pos[k * 3] = lx; pos[k * 3 + 1] = h; pos[k * 3 + 2] = lz;
      // the slope, from the heights a little to each side
      const gx = (this.sample(wx + e, wz) - this.sample(wx - e, wz)) / (2 * e);
      const gz = (this.sample(wx, wz + e) - this.sample(wx, wz - e)) / (2 * e);
      const len = Math.hypot(gx, 1, gz);
      nor[k * 3] = -gx / len; nor[k * 3 + 1] = 1 / len; nor[k * 3 + 2] = -gz / len;
      groundColour(tmp, h, 1 / len, wx, wz);
      col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const lx = i * step, lz = j * step, wx = c.x0 + lx, wz = c.z0 + lz;
      put(j * n + i, lx, this.sample(wx, wz), lz, wx, wz);
    }
    // the skirt: a copy of each edge point, lower down, in order round the edge
    const ring: number[] = [];
    for (let i = 0; i < segs; i++) ring.push(i);                       // north edge, west to east
    for (let j = 0; j < segs; j++) ring.push(j * n + segs);            // east edge, north to south
    for (let i = segs; i > 0; i--) ring.push(segs * n + i);            // south edge, east to west
    for (let j = segs; j > 0; j--) ring.push(j * n);                   // west edge, south to north
    ring.forEach((top, r) => {
      const k = n * n + r;
      pos[k * 3] = pos[top * 3]; pos[k * 3 + 1] = pos[top * 3 + 1] - this.skirt; pos[k * 3 + 2] = pos[top * 3 + 2];
      // (the same colour as the edge above it: where a skirt peeps through a join it then matches the ground)
      for (let a = 0; a < 3; a++) { nor[k * 3 + a] = nor[top * 3 + a]; col[k * 3 + a] = col[top * 3 + a]; }
    });
    const idx: number[] = [];
    for (let j = 0; j < segs; j++) for (let i = 0; i < segs; i++) {
      const a = j * n + i, b = a + 1, c2 = a + n, d = c2 + 1;
      idx.push(a, c2, b, b, c2, d);
    }
    for (let r = 0; r < edge; r++) {
      const t0 = ring[r], t1 = ring[(r + 1) % edge], s0 = n * n + r, s1 = n * n + (r + 1) % edge;
      idx.push(t0, t1, s0, t1, s1, s0); // (facing OUT of the chunk: its back is never drawn, so it can't show dark)
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(count > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    if (c.mesh) { c.mesh.geometry.dispose(); c.mesh.geometry = g; }
    else {
      c.mesh = new THREE.Mesh(g, this.material);
      c.mesh.position.set(c.x0, 0, c.z0);
      c.mesh.matrixAutoUpdate = false;
      c.mesh.updateMatrix();
      this.group.add(c.mesh);
    }
    c.mesh.visible = true;
    c.segs = segs; c.dirty = false;
  }

  /** Every chunk is to be built again (the hole under it changed). */
  markDirty() { for (const c of this.chunks) c.dirty = true; }
}

/** The whole ground: three layers, built a little at a time so the frames keep coming. */
export class TerrainView {
  readonly group = new THREE.Group();
  readonly layers: ChunkLayer[];
  private readonly detailLayer: ChunkLayer;
  private readonly regionLayer: ChunkLayer;
  /** how many chunks were built last frame, and how many are still waiting (for the readout) */
  built = 0; waiting = 0;

  constructor(private readonly heights: IslandHeights) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const H = heights, box = H.detailBox, reg = H.region, isl = H.island;
    const inside = (b: { x0: number; z0: number; x1: number; z1: number }, x: number, z: number) =>
      x > b.x0 + 0.5 && x < b.x1 - 0.5 && z > b.z0 + 0.5 && z < b.z1 - 0.5;
    const regBox = { x0: reg.x0, z0: reg.z0, x1: reg.x1, z1: reg.z1 };
    const within = (b: typeof regBox, x0: number, z0: number, x1: number, z1: number) =>
      x0 >= b.x0 && x1 <= b.x1 && z0 >= b.z0 && z1 <= b.z1;
    // the 1 m tiles: find the one a spot is on
    const tileM = H.detail[0] ? (H.detail[0].pixels - 1) : 875;
    const detailAt = (x: number, z: number) => {
      const i = Math.min(Math.max(Math.floor((x - box.x0) / tileM), 0), 3), j = Math.min(Math.max(Math.floor((z - box.z0) / tileM), 0), 3);
      const g: HeightGrid | undefined = H.detail.find((t) => t.x0 === box.x0 + i * tileM && t.z0 === box.z0 + j * tileM);
      return g ? g.at(x, z) : reg.at(x, z);
    };
    this.detailLayer = new ChunkLayer('detail', this.group, mat, detailAt, () => !H.detailOn,
      box.x0, box.z0, box.x1 - box.x0, (box.x1 - box.x0) / 16,
      [{ within: 170, segs: 220 }, { within: 420, segs: 110 }, { within: 950, segs: 55 }, { within: 2100, segs: 28 }, { within: Infinity, segs: 14 }], 3);
    this.regionLayer = new ChunkLayer('region', this.group, mat,
      (x, z) => reg.at(x, z) - (H.detailOn && inside(box, x, z) ? 6 : 0),
      (x0, z0, x1, z1) => H.detailOn && within(box, x0, z0, x1, z1),
      reg.x0, reg.z0, reg.x1 - reg.x0, (reg.x1 - reg.x0) / 8,
      [{ within: 2500, segs: 128 }, { within: 6000, segs: 64 }, { within: 12000, segs: 32 }, { within: Infinity, segs: 16 }], 12);
    const islandLayer = new ChunkLayer('island', this.group, mat,
      (x, z) => isl.at(x, z) - (inside(regBox, x, z) ? 60 : 0),
      (x0, z0, x1, z1) => within(regBox, x0, z0, x1, z1),
      isl.x0, isl.z0, isl.x1 - isl.x0, (isl.x1 - isl.x0) / 8,
      [{ within: 15000, segs: 64 }, { within: Infinity, segs: 32 }], 60);
    this.layers = [this.detailLayer, this.regionLayer, islandLayer];
  }

  /** 🔍 Show the 1 m lidar, or the old ~13.7 m ground in its place (to compare). */
  setDetail(on: boolean) {
    this.heights.detailOn = on;
    this.regionLayer.markDirty();
  }

  /** Each frame: build the chunks whose detail should change, nearest first, for up to `ms` milliseconds. */
  update(cam: THREE.Vector3, ms: number) {
    const jobs = this.layers.flatMap((l) => l.jobs(cam)).sort((a, b) => a.d - b.d);
    const t0 = performance.now();
    this.built = 0;
    for (const j of jobs) {
      if (this.built > 0 && performance.now() - t0 > ms) break;
      j.layer.build(j.c, j.segs);
      this.built++;
    }
    this.waiting = jobs.length - this.built;
  }
}
