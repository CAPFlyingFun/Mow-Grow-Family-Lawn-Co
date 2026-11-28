// ============================================================================
// floraModels.ts: THE YARD PLANTS AS 3D MODELS, made in code (nothing downloaded: 0 MB).
//
// ADAPTED FROM GDM (Galaxy Defenders: Motherlands, commit 94eec0d) `Game/src/world/island/treeModels.ts`, the island's
// 3D trees (Joshua, 2026-11-20: "real object trees... Real 3D trees close to her"), itself after Thronemound's tree
// maker. Kept from it: the steady random (`rng`), the growing model (`Mesher`), a TUBE along a bent line for trunks and
// boughs, leaf CARDS (flat squares of a leaf picture, crossed so a crown looks round), FRONDS (a drooping ribbon, for
// palm fronds and ti leaves), a trunk's line that leans, wanders and flares at its foot, its palm (as our coconut),
// its bush (as our hedge hibiscus and shrubs), its broadleaf (grown into plumeria and monkeypod), and its LEAF PICTURE
// drawn in code with the "no black edges" fix (see `leafPicture`).
// CHANGED FOR THIS GAME:
//   * Wailua's yard plants instead of the island's forest: COCONUT palm, PLUMERIA (forked grey limbs, leaf rosettes and
//     white-and-yellow flowers at their tips), MONKEYPOD (a short trunk and wide limbs under a broad umbrella crown),
//     HIBISCUS (a bush dotted with red flowers: hedges), TI (a slim cane and a tuft of strap leaves, tinted green or red
//     per plant), SHRUB (a low green bush), FLOWERS (a bedding clump of mixed colours).
//   * ONE PICTURE FOR EVERYTHING, bark included (GDM's bark was two photos and a code-drawn palm bark, each its own
//     material): leaves, flowers and both barks share one 1024 x 1024 picture, so every kind is ONE model with ONE
//     material, and each kind is ONE draw for all its plants. Trunks no longer repeat their bark round and up (a
//     picture shared this way cannot repeat), so the barks are drawn with many rings and streaks instead.
//   * Lit with MeshLambertMaterial (cheaper than GDM's MeshStandardMaterial on a phone; flora.ts).
//
// Every model is ONE UNIT TALL standing on its foot at the origin (as GDM's), so a planted one is the model scaled by
// its height and turned. Two levels of detail: NEAR (full) and FAR (fewer limbs, cards and sides) for the trees and
// hedges; the small plants have no far model (they are simply not drawn far off).
// ============================================================================
import * as THREE from 'three';
import { rng, type FloraKind } from './floraPlan';

/** Where each part is in the one picture (u0, v0, u1, v1; v up). The bottom quarter is the two barks, solid. */
export const ATLAS = {
  clump: [0, 0.5, 0.5, 1],         // a leafy clump (shrubs)
  hibiscus: [0.5, 0.75, 0.75, 1],  // glossy leaves dotted with red hibiscus flowers
  plumeria: [0.75, 0.75, 1, 1],    // a rosette of long plumeria leaves round a bunch of white-and-yellow flowers
  flowers: [0.5, 0.5, 0.75, 0.75], // a bedding clump of mixed flowers
  monkey: [0.75, 0.5, 1, 0.75],    // fine monkeypod leaflets, dense and round
  frond: [0, 0.375, 1, 0.5],       // a coconut frond along the band
  ti: [0, 0.25, 0.75, 0.375],      // one pale strap leaf (coloured by each plant's tint)
  // (the barks: used well inside their halves, so the far-away blurred copies never reach the leaves above them)
  barkPalm: [0.03, 0.02, 0.47, 0.2],
  barkGrey: [0.53, 0.02, 0.97, 0.2],
} as const;
type Region = readonly number[];

export interface KindModel {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry | null;
}

// ---- the picture ----------------------------------------------------------------------------------------------------
/**
 * DRAW THE ONE PICTURE (1024 x 1024, in code). Leaves are small pointed ovals with a lighter midrib (GDM's `leaf`);
 * flowers are five petals round a centre; barks are bands and streaks. Alpha outside the leaves.
 */
export function leafPicture(): THREE.DataTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const rand = rng(7);
  const leaf = (x: number, y: number, len: number, wid: number, ang: number, colour: string, rib = 'rgba(190,220,140,0.35)'): void => {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = colour;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.5, -wid, len, 0); g.quadraticCurveTo(len * 0.5, wid, 0, 0); g.fill();
    g.strokeStyle = rib; g.lineWidth = Math.max(1, wid * 0.12);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.9, 0); g.stroke();
    g.restore();
  };
  const flower = (x: number, y: number, r: number, petal: string, centre: string, petals = 5): void => {
    const a0 = rand() * Math.PI * 2;
    g.fillStyle = petal;
    for (let i = 0; i < petals; i++) {
      const a = a0 + (i / petals) * Math.PI * 2;
      g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.6, r * 0.36, a, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = centre;
    g.beginPath(); g.arc(x, y, r * 0.28, 0, Math.PI * 2); g.fill();
  };
  // (canvas y runs down, the picture's v up: region [u0,v0,u1,v1] is x u0..u1, y (1-v1)..(1-v0))
  const box = (r: Region) => ({ x: r[0] * size, y: (1 - r[3]) * size, w: (r[2] - r[0]) * size, h: (r[3] - r[1]) * size });
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const round = (r: Region, n: number, len: [number, number], wid: [number, number], greens: string[], fill = 0.46) => {
    const b = box(r), cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = b.w * fill;
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * R, shade = d / R;
      leaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d, len[0] + rand() * (len[1] - len[0]), wid[0] + rand() * (wid[1] - wid[0]), rand() * Math.PI * 2,
        greens[Math.min(greens.length - 1, Math.floor((shade * 0.7 + rand() * 0.3) * greens.length))]);
    }
    return { cx, cy, R };
  };
  // A LEAFY CLUMP (GDM's): a few hundred leaves in a rough round, darker inside
  round(ATLAS.clump, 520, [26, 44], [7, 11], ['#2f5a1f', '#3b6b25', '#4a7a2c', '#2a4d1b', '#557f30', '#36632a']);
  // HIBISCUS: glossy dark leaves, then a dozen big red, coral and pink flowers with a yellow stamen
  {
    const c = round(ATLAS.hibiscus, 300, [16, 26], [6, 9], ['#1f4a1c', '#2a5a22', '#336b28', '#244f1e']);
    for (let i = 0; i < 13; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * c.R * 0.85;
      flower(c.cx + Math.cos(a) * d, c.cy + Math.sin(a) * d, 13 + rand() * 6, pick(['#d81e2a', '#e0313a', '#c8102e', '#f0564a', '#e8476e']), '#f6d04a');
    }
  }
  // PLUMERIA: long leaves fanning out from the middle, a bunch of white flowers with yellow hearts at the centre
  {
    const b = box(ATLAS.plumeria), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rand() * 0.3;
      leaf(cx, cy, b.w * (0.36 + rand() * 0.1), 15 + rand() * 5, a, pick(['#3f7a2a', '#4a8a30', '#356d26']), 'rgba(220,235,170,0.6)');
    }
    for (let i = 0; i < 9; i++) {
      const a = rand() * Math.PI * 2, d = rand() * b.w * 0.12;
      flower(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 11 + rand() * 4, rand() < 0.8 ? '#fbf8ee' : '#f7c6d4', '#f4c430');
    }
  }
  // BEDDING FLOWERS: short leaves, then small flowers in island garden colours
  {
    const c = round(ATLAS.flowers, 180, [14, 24], [5, 8], ['#2f6a24', '#3b7a2c', '#2a5a20']);
    for (let i = 0; i < 46; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * c.R * 0.9;
      flower(c.cx + Math.cos(a) * d, c.cy + Math.sin(a) * d, 6 + rand() * 5,
        pick(['#e8303a', '#f5c518', '#f07a1e', '#e85a9a', '#9a4ad0', '#fbf6ea', '#ff9ec0']), pick(['#f6d04a', '#7a4a1a']));
    }
  }
  // MONKEYPOD: many fine leaflets, a dense, slightly dark round
  round(ATLAS.monkey, 900, [9, 15], [3, 5], ['#2c5520', '#36632a', '#3f6f2d', '#2a4c1e', '#4a7a32'], 0.47);
  // A COCONUT FROND (GDM's): a stem along the band, long narrow leaflets angled forward, shortening at both ends
  {
    const b = box(ATLAS.frond), y0 = b.y + b.h / 2;
    g.strokeStyle = '#7a7a32'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(b.x + 4, y0); g.lineTo(b.x + b.w - 6, y0); g.stroke();
    for (let x = b.x + 30; x < b.x + b.w - 10; x += 9) {
      const t = (x - b.x) / b.w, len = 118 * Math.sin(Math.PI * Math.min(1, t * 1.1)) * (0.85 + rand() * 0.3);
      for (const side of [-1, 1]) leaf(x, y0, len, 5, side * (0.7 + rand() * 0.15), pick(['#4c7a28', '#5a8a2e', '#46732a', '#62923a']));
    }
  }
  // A TI LEAF: one long strap, widest a third of the way, pale (each plant's tint colours it), a lighter midrib
  {
    const b = box(ATLAS.ti), y0 = b.y + b.h / 2, x0 = b.x + 6, len = b.w - 14, wid = b.h * 0.42;
    const grad = g.createLinearGradient(0, y0 - wid, 0, y0 + wid);
    grad.addColorStop(0, '#c9c6bc'); grad.addColorStop(0.5, '#f4f2ea'); grad.addColorStop(1, '#bdb9ae');
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(x0, y0);
    g.bezierCurveTo(x0 + len * 0.2, y0 - wid, x0 + len * 0.6, y0 - wid * 0.9, x0 + len, y0);
    g.bezierCurveTo(x0 + len * 0.6, y0 + wid * 0.9, x0 + len * 0.2, y0 + wid, x0, y0);
    g.fill();
    g.strokeStyle = 'rgba(255,255,250,0.8)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + len * 0.95, y0); g.stroke();
    for (let i = 0; i < 60; i++) {
      const t = 0.1 + rand() * 0.8, s = rand() < 0.5 ? -1 : 1;
      g.strokeStyle = 'rgba(150,145,135,0.25)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x0 + len * t, y0); g.lineTo(x0 + len * (t + 0.05), y0 + s * wid * 0.7); g.stroke();
    }
  }
  // THE BARKS (solid, the whole bottom quarter): a coconut's grey-brown rings, and a smooth grey with streaks
  {
    const palm = box([0, 0, 0.5, 0.25]), rings = 28;
    g.fillStyle = '#6f6455'; g.fillRect(palm.x, palm.y, palm.w, palm.h);
    for (let i = 0; i < rings; i++) {
      const y = palm.y + (i / rings) * palm.h, h = palm.h / rings;
      const grad = g.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, '#4a4136'); grad.addColorStop(0.15, '#857867'); grad.addColorStop(0.7, '#766a59'); grad.addColorStop(1, '#3d352c');
      g.fillStyle = grad; g.fillRect(palm.x, y, palm.w, h);
    }
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${rand() < 0.5 ? '40,34,28' : '150,140,125'},${0.08 + rand() * 0.1})`; g.fillRect(palm.x + rand() * palm.w, palm.y + rand() * palm.h, 1 + rand() * 6, 1); }
    const grey = box([0.5, 0, 1, 0.25]);
    g.fillStyle = '#8a857a'; g.fillRect(grey.x, grey.y, grey.w, grey.h);
    for (let i = 0; i < 1800; i++) {
      g.fillStyle = `rgba(${rand() < 0.5 ? '70,66,58' : '170,165,152'},${0.1 + rand() * 0.15})`;
      g.fillRect(grey.x + rand() * grey.w, grey.y + rand() * grey.h, 1 + rand() * 2, 3 + rand() * 14);
    }
  }
  // NO BLACK EDGES (GDM's fix): a canvas keeps nothing under a see-through pixel, so its colour reads black, and the
  // smaller copies for distance blend that black into every leaf's edge. So every see-through pixel is given a leaf
  // green, and the picture handed over as raw pixels (flipped so its top is up, as a canvas picture would be).
  const data = g.getImageData(0, 0, size, size).data;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = ((size - 1 - y) * size + x) * 4, to = (y * size + x) * 4, seen = data[from + 3] > 0;
    pixels[to] = seen ? data[from] : 58;
    pixels[to + 1] = seen ? data[from + 1] : 96;
    pixels[to + 2] = seen ? data[from + 2] : 36;
    pixels[to + 3] = data[from + 3];
  }
  const picture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = 4;
  picture.generateMipmaps = true;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.magFilter = THREE.LinearFilter;
  picture.needsUpdate = true;
  return picture;
}

// ---- building blocks (GDM's) ----------------------------------------------------------------------------------------
/** A growing model: positions, normals, uvs, colours, indices. */
class Mesher {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  get count(): number { return this.pos.length / 3; }
  vertex(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, c: THREE.Color): number {
    this.pos.push(p.x, p.y, p.z); this.nrm.push(n.x, n.y, n.z); this.uv.push(u, v); this.col.push(c.r, c.g, c.b);
    return this.count - 1;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const WHITE = new THREE.Color(1, 1, 1);
const _a = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _t = new THREE.Vector3();

/**
 * A TUBE along a line of points with a radius at each (a trunk or a limb), `sides` round, its bark from region `r` once
 * round and once up (GDM tiled its bark; one shared picture cannot tile, so the bark is drawn with many rings instead).
 * Wound to face OUT (GDM, Joshua 2026-11-21: a palm's trunk had been drawn inside out).
 */
function tube(m: Mesher, pts: THREE.Vector3[], radii: number[], sides: number, r: Region, tint = WHITE): void {
  const first = m.count;
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += pts[i].distanceTo(pts[i - 1]);
  let run = 0;
  _u.set(1, 0, 0);
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) run += pts[i].distanceTo(pts[i - 1]);
    _t.copy(pts[Math.min(pts.length - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
    _u.addScaledVector(_t, -_u.dot(_t));
    if (_u.lengthSq() < 1e-8) _u.set(0, 0, 1).addScaledVector(_t, -_t.z);
    _u.normalize();
    _v.crossVectors(_t, _u);
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      _n.copy(_u).multiplyScalar(Math.cos(a)).addScaledVector(_v, Math.sin(a));
      _a.copy(pts[i]).addScaledVector(_n, radii[i]);
      m.vertex(_a, _n, r[0] + (r[2] - r[0]) * (s / sides), r[1] + (r[3] - r[1]) * (total > 0 ? run / total : 0), tint);
    }
  }
  for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < sides; s++) {
    const a0 = first + i * (sides + 1) + s, a1 = a0 + 1, b0 = a0 + sides + 1, b1 = b0 + 1;
    m.idx.push(a0, a1, b0, a1, b1, b0);
  }
}

/** A CARD (GDM's): a flat square of the picture at `centre`, facing `normal`, `w` by `h`, from region `r`. */
function card(m: Mesher, centre: THREE.Vector3, normal: THREE.Vector3, up: THREE.Vector3, w: number, h: number, r: Region, tint: THREE.Color): void {
  _u.crossVectors(up, normal).normalize();
  _v.crossVectors(normal, _u).normalize();
  const i0 = m.count;
  for (const [sx, sy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
    _a.copy(centre).addScaledVector(_u, sx * w).addScaledVector(_v, sy * h);
    // (its normal leans out from the plant's middle, so a crown is lit as a round, not as flat cards)
    _n.copy(_a).setY(_a.y * 0.3).normalize().add(normal).normalize();
    m.vertex(_a, _n, sx < 0 ? r[0] : r[2], sy < 0 ? r[1] : r[3], tint);
  }
  m.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
}

/** A FROND (GDM's): a ribbon from `base` out along `dir`, `len` long and `wid` wide, drooping by `droop` lengths. */
function frond(m: Mesher, base: THREE.Vector3, dir: THREE.Vector3, len: number, wid: number, droop: number, segs: number, r: Region, tint: THREE.Color): void {
  const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
  const i0 = m.count;
  const along = new THREE.Vector3(dir.x, 0, dir.z).normalize();
  const rise = dir.y, p = new THREE.Vector3(), lift = new THREE.Vector3();
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    p.copy(base).addScaledVector(along, t * len * Math.sqrt(1 - rise * rise)).add(lift.set(0, t * len * rise - droop * len * t * t, 0));
    const tip = _t.set(along.x, rise - 2 * droop * t, along.z).normalize();
    _n.crossVectors(side, tip).normalize();
    if (_n.y < 0) _n.negate();
    const half = wid * 0.5 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.95));
    for (const s of [-1, 1]) {
      _a.copy(p).addScaledVector(side, s * half).add(lift.set(0, half * 0.25, 0));
      m.vertex(_a, _n, r[0] + (r[2] - r[0]) * t, s < 0 ? r[1] : r[3], tint);
    }
  }
  for (let k = 0; k < segs; k++) { const a = i0 + k * 2; m.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
}

/** A trunk's line (GDM's): `rings` points up to `height`, leaning and gently wandering; radii tapering, flared at the foot. */
function trunkLine(rand: () => number, height: number, foot: number, tip: number, rings: number, lean: number, curve = 0): { pts: THREE.Vector3[]; radii: number[] } {
  const pts: THREE.Vector3[] = [], radii: number[] = [];
  const lx = (rand() - 0.5) * lean, lz = (rand() - 0.5) * lean, ph = rand() * 6.28;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, bend = t * t;
    pts.push(new THREE.Vector3(lx * bend + curve * t * t * Math.cos(ph) + Math.sin(t * 3.1 + ph) * foot * 0.3, t * height, lz * bend + curve * t * t * Math.sin(ph) + Math.cos(t * 2.6 + ph) * foot * 0.3));
    radii.push(tip + (foot * (1 + 0.28 * Math.exp(-t * 18)) - tip) * (1 - t) ** 1.35);
  }
  return { pts, radii };
}

/** A tint a little lighter or darker (GDM's). */
const tint = (hex: number, vary: number, rand: () => number): THREE.Color => new THREE.Color(hex).multiplyScalar(1 + (rand() - 0.5) * vary);

/** A small ball (a coconut): an eight-sided diamond, coloured by `tint` over the grey bark. */
function nut(m: Mesher, at: THREE.Vector3, r: number, c: THREE.Color): void {
  const i0 = m.count, u = (ATLAS.barkGrey[0] + ATLAS.barkGrey[2]) / 2, v = (ATLAS.barkGrey[1] + ATLAS.barkGrey[3]) / 2;
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (const d of dirs) m.vertex(_a.set(at.x + d[0] * r, at.y + d[1] * r, at.z + d[2] * r), _n.set(d[0], d[1], d[2]), u, v, c);
  for (const [a, b, cc] of [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]]) m.idx.push(i0 + a, i0 + b, i0 + cc);
}

// ---- the kinds ------------------------------------------------------------------------------------------------------
/** A COCONUT PALM (GDM's palm): a tall, curving, ringed trunk and a rosette of drooping fronds; a few nuts under them. */
function coconut(near: boolean): THREE.BufferGeometry {
  const rand = rng(41), m = new Mesher();
  const trunk = trunkLine(rand, 0.85, 0.017, 0.012, near ? 8 : 4, 0.03, 0.12);
  tube(m, trunk.pts, trunk.radii, near ? 7 : 5, ATLAS.barkPalm);
  const top = trunk.pts[trunk.pts.length - 1].clone();
  const n = near ? 14 : 8;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rand() * 0.3, layer = k % 3;
    const rise = 0.55 - layer * 0.18 + (rand() - 0.5) * 0.15;
    const dir = new THREE.Vector3(Math.cos(a), Math.max(-0.3, Math.min(0.95, rise)), Math.sin(a)).normalize();
    frond(m, top, dir, 0.36 * (0.85 + rand() * 0.3), 0.36 * 0.32, 0.75 * (0.8 + rand() * 0.4), near ? 8 : 4, ATLAS.frond, tint(0xdfeec8, 0.2, rand));
  }
  if (near) for (let k = 0; k < 4; k++) {
    const a = k * 1.7 + rand();
    nut(m, top.clone().add(new THREE.Vector3(Math.cos(a) * 0.022, -0.02 - rand() * 0.01, Math.sin(a) * 0.022)), 0.012, new THREE.Color(k % 2 ? 0x8a9a3a : 0x6a7a2c));
  }
  return m.build();
}

/**
 * A FORKING TREE (GDM's broadleaf, grown on): a trunk to `forkAt`, then limbs forking `levels` times as they climb and
 * spread (`spread`: how level they go out), a crown of cards from region `leaf` at each tip.
 *   plumeria   a low fork, limbs going up and out (a candelabra), a few big rosette cards at each tip
 *   monkeypod  a short thick trunk, limbs going out nearly level, a broad umbrella of many cards on top
 */
function forking(near: boolean, seed: number, o: {
  forkAt: number; foot: number; limbs: number; levels: number; reach: number; spread: number; rise: number;
  leaf: Region; cards: number; cardSize: number; cardUp: number; leafTint: number; flat: number;
}): THREE.BufferGeometry {
  const rand = rng(seed), m = new Mesher();
  const trunk = trunkLine(rand, o.forkAt, o.foot, o.foot * 0.75, near ? 6 : 3, 0.03);
  tube(m, trunk.pts, trunk.radii, near ? 8 : 5, ATLAS.barkGrey);
  const tips: THREE.Vector3[] = [];
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, radius: number, level: number): void => {
    const end = from.clone().addScaledVector(dir, len);
    const mid = from.clone().lerp(end, 0.5).add(new THREE.Vector3(0, len * 0.08, 0));
    if (near || level === 0) tube(m, [from.clone(), mid, end], [radius, radius * 0.85, radius * 0.7], near ? 5 : 4, ATLAS.barkGrey);
    if (level + 1 >= o.levels) { tips.push(end); return; }
    for (let k = 0; k < 2; k++) {
      const turn = (k === 0 ? 1 : -1) * (0.35 + rand() * 0.3);
      const d = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
      d.y += o.rise * 0.5; d.normalize();
      grow(end, d, len * 0.68, radius * 0.7, level + 1);
    }
  };
  const top = trunk.pts[trunk.pts.length - 1];
  for (let i = 0; i < o.limbs; i++) {
    const a = (i / o.limbs) * Math.PI * 2 + rand() * 0.5;
    const dir = new THREE.Vector3(Math.cos(a) * o.spread, o.rise + rand() * 0.2, Math.sin(a) * o.spread).normalize();
    grow(top.clone(), dir, o.reach * (0.85 + rand() * 0.3), o.foot * 0.6, 0);
  }
  // the crown: cards round each tip, facing up and out (an umbrella's more up), a few per tip
  const per = near ? o.cards : Math.max(2, Math.ceil(o.cards * 0.4));
  for (const tip of tips) for (let k = 0; k < per; k++) {
    const a = rand() * Math.PI * 2, e = o.cardUp + (rand() - 0.5) * 0.6;
    const nrm = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).normalize();
    const at = tip.clone().addScaledVector(nrm, o.cardSize * 0.2).add(new THREE.Vector3(0, o.cardSize * 0.15 * o.flat, 0));
    const up = new THREE.Vector3(rand() - 0.5, 1, rand() - 0.5).normalize();
    card(m, at, nrm, Math.abs(nrm.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up, o.cardSize * (0.85 + rand() * 0.3), o.cardSize * (0.85 + rand() * 0.3), o.leaf, tint(o.leafTint, 0.22, rand));
  }
  return m.build();
}

/** A BUSH (GDM's): a low ball of leafy cards from region `r`, `n` of them (no stem to speak of). */
function bush(near: boolean, seed: number, r: Region, leafTint: number, wide = 1.25): THREE.BufferGeometry {
  const rand = rng(seed), m = new Mesher();
  const n = near ? 16 : 7;
  for (let k = 0; k < n; k++) {
    const a = rand() * Math.PI * 2, e = rand() * 1.1;
    const nrm = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
    const at = new THREE.Vector3(0, 0.42, 0).addScaledVector(nrm, 0.22).multiply(new THREE.Vector3(wide, 1, wide));
    card(m, at, nrm, new THREE.Vector3(0, 1, 0), 0.6, 0.55, r, tint(leafTint, 0.3, rand));
  }
  return m.build();
}

/** A TI PLANT: a slim cane, and a tuft of strap leaves at its top (some up, some arching out). */
function ti(): THREE.BufferGeometry {
  const rand = rng(61), m = new Mesher();
  const cane = trunkLine(rand, 0.6, 0.016, 0.012, 4, 0.05);
  tube(m, cane.pts, cane.radii, 5, ATLAS.barkGrey, new THREE.Color(0x9a8a70));
  const top = cane.pts[cane.pts.length - 1];
  for (let k = 0; k < 13; k++) {
    const a = (k / 13) * Math.PI * 2 * 1.618 + rand() * 0.3, rise = 0.95 - (k % 4) * 0.22;
    const dir = new THREE.Vector3(Math.cos(a), Math.max(0.05, rise), Math.sin(a)).normalize();
    frond(m, top.clone().add(new THREE.Vector3(0, -0.02 * (k % 4), 0)), dir, 0.42 + rand() * 0.1, 0.11, 0.35 + rand() * 0.2, 5, ATLAS.ti, WHITE);
  }
  return m.build();
}

/** BEDDING FLOWERS: crossed upright cards of the flowers picture and one lying on top, half as tall as wide. */
function flowers(): THREE.BufferGeometry {
  const rand = rng(71), m = new Mesher();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + rand() * 0.3, nrm = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    card(m, new THREE.Vector3(0, 0.5, 0), nrm, new THREE.Vector3(0, 1, 0), 1.5, 1, ATLAS.flowers, tint(0xffffff, 0.15, rand));
  }
  card(m, new THREE.Vector3(0, 0.75, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), 1.4, 1.4, ATLAS.flowers, WHITE);
  return m.build();
}

/** Every kind's models (made once, when the flora is first drawn: they need the browser's canvas). */
export function makeFloraModels(): Record<FloraKind, KindModel> {
  const plumeria = (near: boolean) => forking(near, 13, {
    forkAt: 0.3, foot: 0.036, limbs: 3, levels: 3, reach: 0.3, spread: 0.6, rise: 0.75,
    leaf: ATLAS.plumeria, cards: 3, cardSize: 0.2, cardUp: 0.9, leafTint: 0xf2f6ea, flat: 1,
  });
  const monkeypod = (near: boolean) => forking(near, 17, {
    forkAt: 0.32, foot: 0.045, limbs: 6, levels: 3, reach: 0.55, spread: 1, rise: 0.38,
    leaf: ATLAS.monkey, cards: 6, cardSize: 0.36, cardUp: 1.0, leafTint: 0xe2eed6, flat: 1,
  });
  return {
    coconut: { near: coconut(true), far: coconut(false) },
    plumeria: { near: plumeria(true), far: plumeria(false) },
    monkeypod: { near: monkeypod(true), far: monkeypod(false) },
    hibiscus: { near: bush(true, 31, ATLAS.hibiscus, 0xf0f4ea, 1.1), far: bush(false, 31, ATLAS.hibiscus, 0xf0f4ea, 1.1) },
    shrub: { near: bush(true, 37, ATLAS.clump, 0xdbe8c8), far: null },
    ti: { near: ti(), far: null },
    flowers: { near: flowers(), far: null },
  };
}
