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
//   * Wailua's yard plants instead of the island's forest (Joshua, 2026-11-28: "Yeah, lot of tropical 🌴 plants 🪴"):
//       trees    COCONUT palm, PLUMERIA (forked grey limbs, leaf rosettes and white-and-yellow flowers at their tips),
//                MONKEYPOD (wide limbs under a broad umbrella crown), BREADFRUIT (big lobed leaves, a round crown),
//                PANDANUS (a leaning trunk on stilt roots, tufts of long strap leaves), FAN PALM (pleated half-round
//                leaves), ARECA palms (a clump of slim yellow-green stems with feathery fronds)
//       clumps   BANANA (soft stems, big torn paddle leaves), HELICONIA (paddles and hanging red-and-yellow "lobster
//                claws"), BIRD OF PARADISE (upright blue-green paddles, orange-and-blue flowers held level)
//       hedges   HIBISCUS (dotted with red flowers), BOUGAINVILLEA (magenta, or orange: two looks of one model)
//       beds     TI (a slim cane and strap leaves, tinted green or red per plant), CROTON (bright mixed leaves),
//                GINGER and ANTHURIUM (glossy heart leaves, red flowers), SHRUB (a low green bush), FLOWERS
//   * ONE PICTURE FOR EVERYTHING, bark included (GDM's bark was two photos and a code-drawn palm bark, each its own
//     material): leaves, flowers and both barks share one 1024 x 1024 picture, so every kind is ONE model with ONE
//     material, and kinds can share ONE draw for all their plants (flora.ts GROUPS). Trunks no longer repeat their bark round and up (a
//     picture shared this way cannot repeat), so the barks are drawn with many rings and streaks instead.
//   * Lit with MeshLambertMaterial (cheaper than GDM's MeshStandardMaterial on a phone; flora.ts).
//
// Every model is ONE UNIT TALL standing on its foot at the origin (as GDM's), so a planted one is the model scaled by
// its height and turned. Two levels of detail: NEAR (full) and FAR (fewer limbs, cards and sides) for the trees and
// hedges; the small plants have no far model (they are simply not drawn far off).
// ============================================================================
import * as THREE from 'three';
import { rng, type FloraKind, type Plant } from './floraPlan';

/**
 * Where each part is in the one picture (u0, v0, u1, v1; v up). Laid out in 256-pixel squares and 128-pixel bands;
 * the bottom band is the two barks, solid.
 */
export const ATLAS = {
  clump: [0, 0.75, 0.25, 1],          // a leafy clump (shrubs)
  croton: [0.25, 0.75, 0.5, 1],       // croton: broad leaves in yellow, orange, red and green
  bougainMagenta: [0, 0.5, 0.125, 0.75],   // bougainvillea, magenta (half a square each: drawn squeezed, shown square)
  bougainOrange: [0.125, 0.5, 0.25, 0.75], // bougainvillea, orange
  ginger: [0.25, 0.5, 0.5, 0.75],     // glossy heart leaves and red flowers: anthurium and red ginger, for shady beds
  hibiscus: [0.5, 0.75, 0.75, 1],     // glossy leaves dotted with red hibiscus flowers
  plumeria: [0.75, 0.75, 1, 1],       // a rosette of long plumeria leaves round a bunch of white-and-yellow flowers
  flowers: [0.5, 0.5, 0.75, 0.75],    // a bedding clump of mixed flowers
  monkey: [0.75, 0.5, 1, 0.75],       // fine monkeypod leaflets, dense and round
  frond: [0, 0.375, 1, 0.5],          // a coconut frond along the band (areca palms too, tinted)
  ti: [0, 0.25, 0.5, 0.375],          // one pale strap leaf (coloured by each plant's tint; pandanus too)
  fan: [0.5, 0.25, 0.75, 0.375],      // a fan palm's pleated half-round leaf
  breadfruit: [0.75, 0.25, 1, 0.375], // two big lobed breadfruit leaves and a green fruit
  banana: [0, 0.125, 0.5, 0.25],      // a banana leaf: a long paddle with a midrib and torn edges (heliconia, bird of paradise too)
  heliFlower: [0.5, 0.125, 0.75, 0.25], // heliconia's hanging red-and-yellow "lobster claws"
  bopFlower: [0.75, 0.125, 1, 0.25],  // a bird of paradise flower: orange crest, blue tongue, a grey-green beak
  // (the barks: used well inside their halves, so the far-away blurred copies never reach the leaves above them)
  barkPalm: [0.03, 0.015, 0.47, 0.1],
  barkGrey: [0.53, 0.015, 0.97, 0.1],
} as const;
type Region = readonly number[];

/** Which model a plant is drawn with: its kind, or the orange bougainvillea. */
export type ModelId = FloraKind | 'bougainvilleaOrange';
export function modelOf(p: Plant): ModelId { return p.kind === 'bougainvillea' && p.variant === 1 ? 'bougainvilleaOrange' : p.kind; }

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
  round(ATLAS.clump, 300, [14, 24], [4, 6], ['#2f5a1f', '#3b6b25', '#4a7a2c', '#2a4d1b', '#557f30', '#36632a']);
  // CROTON: broad pointed leaves, each its own bright mix, veined yellow
  {
    const b = box(ATLAS.croton), cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = b.w * 0.44;
    for (let i = 0; i < 110; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * R;
      leaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 26 + rand() * 18, 8 + rand() * 4, rand() * Math.PI * 2,
        pick(['#e8b21a', '#d8501e', '#b8202a', '#3a6a24', '#c87a1a', '#7a2a3a', '#5a8a2a']), 'rgba(255,220,80,0.8)');
    }
  }
  // BOUGAINVILLEA: small leaves under masses of papery bracts, magenta in one half, orange in the other (each half is
  // drawn squeezed sideways, as it is shown stretched back to a square on its card)
  for (const [r, colours] of [[ATLAS.bougainMagenta, ['#d0157a', '#e0288e', '#b80f6a', '#f04aa0']], [ATLAS.bougainOrange, ['#f07a1e', '#f59a2a', '#e0601a', '#f6b04a']]] as const) {
    const b = box(r);
    g.save(); g.translate(b.x, b.y); g.scale(0.5, 1);
    const cx = b.h / 2, cy = b.h / 2, R = b.h * 0.45;
    for (let i = 0; i < 220; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * R;
      leaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 12 + rand() * 8, 4 + rand() * 2, rand() * Math.PI * 2, pick(['#2f5a1f', '#3b6b25', '#2a4d1b']));
    }
    for (let i = 0; i < 160; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * R * 0.95;
      g.fillStyle = pick(colours);
      g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 4 + rand() * 4, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  // GINGER AND ANTHURIUM: glossy heart-shaped dark leaves, red waxy spathes with a yellow spike, red ginger cones
  {
    const b = box(ATLAS.ginger), cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = b.w * 0.44;
    const heart = (x: number, y: number, r: number, colour: string, ang: number) => {
      g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = colour;
      g.beginPath(); g.moveTo(0, r);
      g.bezierCurveTo(-r * 1.2, r * 0.2, -r * 0.8, -r * 0.9, 0, -r * 0.4);
      g.bezierCurveTo(r * 0.8, -r * 0.9, r * 1.2, r * 0.2, 0, r); g.fill();
      g.restore();
    };
    for (let i = 0; i < 40; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * R;
      heart(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 18 + rand() * 10, pick(['#1f4a1c', '#245522', '#2c5e26']), rand() * 6.28);
    }
    for (let i = 0; i < 9; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * R * 0.8, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
      if (i % 3 === 2) { g.fillStyle = '#c81e2e'; g.beginPath(); g.ellipse(x, y, 6, 15, rand(), 0, Math.PI * 2); g.fill(); continue; }
      heart(x, y, 12 + rand() * 4, pick(['#e0182a', '#d8102a', '#f0405a']), rand() * 6.28);
      g.fillStyle = '#f2d24a'; g.fillRect(x - 1.5, y - 8, 3, 12);
    }
  }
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
  // A FAN PALM LEAF: a half round of narrow pleats from one point, split at the tips
  {
    const b = box(ATLAS.fan), cx = b.x + b.w / 2, cy = b.y + b.h - 2, R = b.h - 6;
    for (let i = 0; i <= 36; i++) {
      const a = Math.PI + (i / 36) * Math.PI;
      g.strokeStyle = i % 2 ? '#3f7a2a' : '#4f8a34'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R * (0.92 + rand() * 0.08), cy + Math.sin(a) * R * (0.92 + rand() * 0.08)); g.stroke();
    }
    g.fillStyle = '#3a7026';
    g.beginPath(); g.arc(cx, cy, R * 0.72, Math.PI, 2 * Math.PI); g.fill();
  }
  // BREADFRUIT: two big deeply lobed leaves side by side, a round green fruit between them
  {
    const b = box(ATLAS.breadfruit);
    const lobed = (x: number, y: number, len: number, colour: string) => {
      g.fillStyle = colour;
      g.beginPath(); g.ellipse(x, y, len * 0.18, len * 0.5, 0, 0, Math.PI * 2); g.fill();
      for (let k = 0; k < 3; k++) for (const sd of [-1, 1]) {
        const yy = y - len * 0.3 + k * len * 0.25;
        g.beginPath(); g.ellipse(x + sd * len * 0.22, yy, len * 0.17, len * 0.08, sd * 0.5, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = 'rgba(210,230,150,0.6)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y + len * 0.5); g.lineTo(x, y - len * 0.45); g.stroke();
    };
    lobed(b.x + b.w * 0.27, b.y + b.h / 2, b.h * 0.95, '#2f6424');
    lobed(b.x + b.w * 0.73, b.y + b.h / 2, b.h * 0.95, '#3a7028');
    g.fillStyle = '#8ab040'; g.beginPath(); g.arc(b.x + b.w / 2, b.y + b.h * 0.6, 14, 0, Math.PI * 2); g.fill();
  }
  // A BANANA LEAF: a long paddle along the band, a pale midrib, a few tears from the edge toward it
  {
    const b = box(ATLAS.banana), y0 = b.y + b.h / 2, x0 = b.x + 4, len = b.w - 10, wid = b.h * 0.44;
    g.fillStyle = '#4f8f2e';
    g.beginPath(); g.moveTo(x0, y0);
    g.bezierCurveTo(x0 + len * 0.1, y0 - wid, x0 + len * 0.85, y0 - wid, x0 + len, y0);
    g.bezierCurveTo(x0 + len * 0.85, y0 + wid, x0 + len * 0.1, y0 + wid, x0, y0);
    g.fill();
    g.strokeStyle = 'rgba(40,80,20,0.35)'; g.lineWidth = 1;
    for (let x = x0 + 12; x < x0 + len - 10; x += 6) { g.beginPath(); g.moveTo(x, y0); g.lineTo(x + 10, y0 - wid); g.moveTo(x, y0); g.lineTo(x + 10, y0 + wid); g.stroke(); }
    // (the tears: thin see-through cuts from the edge in)
    g.save(); g.globalCompositeOperation = 'destination-out'; g.lineWidth = 2.5;
    for (let i = 0; i < 9; i++) {
      const x = x0 + len * (0.2 + rand() * 0.7), sd = rand() < 0.5 ? -1 : 1;
      g.beginPath(); g.moveTo(x, y0 + sd * wid); g.lineTo(x - 6, y0 + sd * wid * 0.2); g.stroke();
    }
    g.restore();
    g.strokeStyle = '#d8e8a0'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + len * 0.97, y0); g.stroke();
  }
  // HELICONIA: a zigzag of red bracts tipped yellow and green, hanging down a stem (the card hangs from its top)
  {
    const b = box(ATLAS.heliFlower);
    for (const cx of [b.x + b.w * 0.3, b.x + b.w * 0.7]) {
      g.strokeStyle = '#4a7a2a'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(cx, b.y + 4); g.lineTo(cx, b.y + b.h - 6); g.stroke();
      for (let k = 0; k < 6; k++) {
        const y = b.y + 12 + k * (b.h - 24) / 6, sd = k % 2 ? 1 : -1;
        g.fillStyle = '#d8202a';
        g.beginPath(); g.moveTo(cx, y); g.lineTo(cx + sd * 26, y + 6); g.lineTo(cx, y + 16); g.fill();
        g.fillStyle = '#f2d02a'; g.beginPath(); g.moveTo(cx + sd * 26, y + 6); g.lineTo(cx + sd * 18, y + 4); g.lineTo(cx + sd * 18, y + 9); g.fill();
      }
    }
  }
  // A BIRD OF PARADISE FLOWER: a grey-green beak along the band, an orange crest and a blue tongue rising from it
  {
    const b = box(ATLAS.bopFlower), y0 = b.y + b.h * 0.7, x0 = b.x + 20;
    g.fillStyle = '#5a7a4a';
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + b.w * 0.75, y0 - 8); g.lineTo(x0 + b.w * 0.75, y0 + 4); g.closePath(); g.fill();
    for (let k = 0; k < 4; k++) {
      g.fillStyle = k === 2 ? '#2a4ad0' : '#f08a1a';
      g.beginPath(); g.moveTo(x0 + b.w * 0.3 + k * 8, y0 - 6);
      g.lineTo(x0 + b.w * 0.15 + k * 18, b.y + 10 + k * 4); g.lineTo(x0 + b.w * 0.36 + k * 8, y0 - 6); g.fill();
    }
  }
  // THE BARKS (solid, the whole bottom band): a coconut's grey-brown rings, and a smooth grey with streaks
  {
    const palm = box([0, 0, 0.5, 0.125]), rings = 28;
    g.fillStyle = '#6f6455'; g.fillRect(palm.x, palm.y, palm.w, palm.h);
    for (let i = 0; i < rings; i++) {
      const y = palm.y + (i / rings) * palm.h, h = palm.h / rings;
      const grad = g.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, '#4a4136'); grad.addColorStop(0.15, '#857867'); grad.addColorStop(0.7, '#766a59'); grad.addColorStop(1, '#3d352c');
      g.fillStyle = grad; g.fillRect(palm.x, y, palm.w, h);
    }
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${rand() < 0.5 ? '40,34,28' : '150,140,125'},${0.08 + rand() * 0.1})`; g.fillRect(palm.x + rand() * palm.w, palm.y + rand() * palm.h, 1 + rand() * 6, 1); }
    const grey = box([0.5, 0, 1, 0.125]);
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
  leaf: Region; cards: number; cardSize: number; cardUp: number; leafTint: number; flat: number; aspect?: number;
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
    card(m, at, nrm, Math.abs(nrm.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up, o.cardSize * (0.85 + rand() * 0.3), o.cardSize * (o.aspect ?? 1) * (0.85 + rand() * 0.3), o.leaf, tint(o.leafTint, 0.22, rand));
  }
  return m.build();
}

/** A BUSH (GDM's): a low ball of leafy cards from region `r`, `n` of them (no stem to speak of). */
function bush(near: boolean, seed: number, r: Region, leafTint: number, wide = 1.25): THREE.BufferGeometry {
  const rand = rng(seed), m = new Mesher();
  const n = near ? 16 : 7;
  for (let k = 0; k < n; k++) {
    // (v0.10.8: the leaves reach down to the ground. Before, they all faced level or up round a middle 0.42 of the
    //  bush's height up, so its underside hung about a sixth of its height in the air: a 2.6 m bougainvillea at the
    //  couple's fence floated 40 cm up, Joshua's iPhone, 2026-11-28)
    const a = rand() * Math.PI * 2, e = rand() * 1.35 - 0.25;
    const nrm = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
    const at = new THREE.Vector3(0, 0.36, 0).addScaledVector(nrm, 0.22).multiply(new THREE.Vector3(wide, 1, wide));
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

/**
 * A CLUMP OF PADDLE LEAVES: `stems` soft stems (green, from the grey bark tinted) up to `stemH`, each with `leaves`
 * paddles from region `r` arching out of its top (banana, heliconia); `cards` hanging flower cards (region `flower`).
 */
function paddles(near: boolean, seed: number, o: { stems: number; stemH: number; leaves: number; len: number; wid: number; rise: number; droop: number; tint: number; flower?: Region; flowers?: number; flowerSize?: number }): THREE.BufferGeometry {
  const rand = rng(seed), m = new Mesher(), stemTint = new THREE.Color(0x9ab070);
  const stems = near ? o.stems : Math.max(1, Math.ceil(o.stems / 2));
  const tops: THREE.Vector3[] = [];
  for (let i = 0; i < stems; i++) {
    const a = rand() * Math.PI * 2, d = i === 0 ? 0 : 0.06 + rand() * 0.08, h = o.stemH * (i === 0 ? 1 : 0.6 + rand() * 0.35);
    const foot = new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d), top = foot.clone().add(new THREE.Vector3((rand() - 0.5) * 0.04, h, (rand() - 0.5) * 0.04));
    tube(m, [foot, foot.clone().lerp(top, 0.5), top], [0.035, 0.03, 0.022], near ? 6 : 4, ATLAS.barkGrey, stemTint);
    tops.push(top);
    const n = near ? o.leaves : Math.ceil(o.leaves * 0.6);
    for (let k = 0; k < n; k++) {
      const la = (k / n) * Math.PI * 2 + rand() * 0.5, rise = o.rise - (k % 3) * 0.15 + (rand() - 0.5) * 0.1;
      const dir = new THREE.Vector3(Math.cos(la), Math.max(-0.2, Math.min(0.97, rise)), Math.sin(la)).normalize();
      frond(m, top, dir, o.len * (0.8 + rand() * 0.4), o.wid, o.droop * (0.8 + rand() * 0.4), near ? 6 : 3, ATLAS.banana, tint(o.tint, 0.2, rand));
    }
  }
  if (o.flower && near) for (let k = 0; k < (o.flowers ?? 0); k++) {
    const top = tops[k % tops.length], a = rand() * Math.PI * 2, fs = o.flowerSize ?? 0.15;
    const nrm = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    card(m, top.clone().add(new THREE.Vector3(Math.cos(a) * 0.05, -fs * 0.3, Math.sin(a) * 0.05)), nrm, new THREE.Vector3(0, 1, 0), fs, fs * 0.5, o.flower, WHITE);
  }
  return m.build();
}

/** A BIRD OF PARADISE: a fan of upright paddle leaves on long stalks, two or three flowers held level above them. */
function birdOfParadise(): THREE.BufferGeometry {
  const rand = rng(83), m = new Mesher(), base = new THREE.Vector3(0, 0.02, 0);
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2 + rand() * 0.4;
    const dir = new THREE.Vector3(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35).normalize();
    frond(m, base, dir, 0.85 + rand() * 0.15, 0.16, 0.12, 5, ATLAS.banana, tint(0xb0c8b8, 0.15, rand));
  }
  for (let k = 0; k < 3; k++) {
    const a = rand() * Math.PI * 2, nrm = new THREE.Vector3(Math.cos(a + Math.PI / 2), 0, Math.sin(a + Math.PI / 2));
    card(m, new THREE.Vector3(Math.cos(a) * 0.08, 0.92 + rand() * 0.08, Math.sin(a) * 0.08), nrm, new THREE.Vector3(0, 1, 0), 0.32, 0.16, ATLAS.bopFlower, WHITE);
  }
  return m.build();
}

/** CROSSED UPRIGHT CARDS of region `r` (bedding flowers, ginger and anthurium), `n` of them, `w` wide, and one on top. */
function crossed(seed: number, r: Region, n: number, w: number, top: number): THREE.BufferGeometry {
  const rand = rng(seed), m = new Mesher();
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI + rand() * 0.3, nrm = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    card(m, new THREE.Vector3(0, 0.5, 0), nrm, new THREE.Vector3(0, 1, 0), w, 1, r, tint(0xffffff, 0.15, rand));
  }
  if (top > 0) card(m, new THREE.Vector3(0, 0.75, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), top, top, r, WHITE);
  return m.build();
}

/**
 * A PANDANUS (hala): a leaning trunk on stilt roots, forking near the top into a few short limbs, each ending in a
 * spiral tuft of long, stiff, drooping strap leaves (the pale ti leaf tinted a dull green).
 */
function pandanus(near: boolean): THREE.BufferGeometry {
  const rand = rng(89), m = new Mesher(), leafTint = new THREE.Color(0x7a9a58);
  const trunk = trunkLine(rand, 0.6, 0.03, 0.022, near ? 6 : 3, 0.18);
  tube(m, trunk.pts, trunk.radii, near ? 6 : 4, ATLAS.barkGrey);
  // the stilt roots: from a little up the trunk down and out to the ground
  if (near) for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + rand() * 0.4, from = trunk.pts[1].clone().lerp(trunk.pts[0], 0.3);
    const to = new THREE.Vector3(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1);
    tube(m, [from, from.clone().lerp(to, 0.5).add(new THREE.Vector3(Math.cos(a) * 0.02, 0, Math.sin(a) * 0.02)), to], [0.008, 0.007, 0.006], 4, ATLAS.barkGrey);
  }
  const top = trunk.pts[trunk.pts.length - 1];
  const limbs = near ? 3 : 2;
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * Math.PI * 2 + rand(), dir = new THREE.Vector3(Math.cos(a), 0.8, Math.sin(a)).normalize();
    const end = top.clone().addScaledVector(dir, 0.18 + rand() * 0.06);
    tube(m, [top.clone(), end], [0.018, 0.013], near ? 5 : 4, ATLAS.barkGrey);
    const n = near ? 16 : 8;
    for (let k = 0; k < n; k++) {
      const la = k * 2.4 + rand() * 0.3, rise = 0.6 - (k % 3) * 0.25;
      const d = new THREE.Vector3(Math.cos(la), Math.max(-0.3, rise), Math.sin(la)).normalize();
      frond(m, end, d, 0.32 + rand() * 0.08, 0.05, 0.55, near ? 4 : 2, ATLAS.ti, leafTint);
    }
  }
  return m.build();
}

/** A FAN PALM: a straight ringed trunk and a round crown of pleated fan leaves on stalks. */
function fanPalm(near: boolean): THREE.BufferGeometry {
  const rand = rng(97), m = new Mesher();
  const trunk = trunkLine(rand, 0.72, 0.03, 0.026, near ? 6 : 3, 0.02);
  tube(m, trunk.pts, trunk.radii, near ? 7 : 5, ATLAS.barkPalm);
  const top = trunk.pts[trunk.pts.length - 1];
  const n = near ? 16 : 9;
  for (let k = 0; k < n; k++) {
    const a = k * 2.4 + rand() * 0.3, rise = 0.75 - (k % 3) * 0.4 + (rand() - 0.5) * 0.2;
    const dir = new THREE.Vector3(Math.cos(a), rise, Math.sin(a)).normalize();
    const w = 0.34 + rand() * 0.08, h = w * 0.5;
    // (its flat edge toward the trunk: the card's "up" is the way the leaf points out)
    const nrm = new THREE.Vector3(-dir.x * dir.y, 1 - dir.y * dir.y, -dir.z * dir.y).normalize();
    card(m, top.clone().addScaledVector(dir, 0.08 + h / 2), nrm.lengthSq() > 0.01 ? nrm : new THREE.Vector3(1, 0, 0), dir, w, h, ATLAS.fan, tint(0xe4f0d4, 0.2, rand));
  }
  return m.build();
}

/** ARECA PALMS: a clump of slim ringed yellow-green stems, each with a few arching feathery fronds. */
function areca(near: boolean): THREE.BufferGeometry {
  const rand = rng(101), m = new Mesher(), stem = new THREE.Color(0xc8d890), leaf = 0xe8f0a8;
  const stems = near ? 6 : 3;
  for (let i = 0; i < stems; i++) {
    const a = rand() * Math.PI * 2, d = i === 0 ? 0 : 0.04 + rand() * 0.06;
    const h = i === 0 ? 0.62 : 0.3 + rand() * 0.3, lean = 0.08 + rand() * 0.08;
    const foot = new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d);
    const top = foot.clone().add(new THREE.Vector3(Math.cos(a) * lean, h, Math.sin(a) * lean));
    tube(m, [foot, foot.clone().lerp(top, 0.5), top], [0.012, 0.01, 0.008], near ? 5 : 4, ATLAS.barkPalm, stem);
    const n = near ? 7 : 4;
    for (let k = 0; k < n; k++) {
      const fa = (k / n) * Math.PI * 2 + rand() * 0.4, dir = new THREE.Vector3(Math.cos(fa), 0.75 - (k % 2) * 0.3, Math.sin(fa)).normalize();
      frond(m, top, dir, 0.3 + rand() * 0.08, 0.1, 0.55, near ? 6 : 3, ATLAS.frond, tint(leaf, 0.15, rand));
    }
  }
  return m.build();
}

/** Every kind's models (made once, when the flora is first drawn; only the picture needs the browser). */
export function makeFloraModels(): Record<ModelId, KindModel> {
  const plumeria = (near: boolean) => forking(near, 13, {
    forkAt: 0.3, foot: 0.036, limbs: 3, levels: 3, reach: 0.3, spread: 0.6, rise: 0.75,
    leaf: ATLAS.plumeria, cards: 3, cardSize: 0.2, cardUp: 0.9, leafTint: 0xf2f6ea, flat: 1,
  });
  const monkeypod = (near: boolean) => forking(near, 17, {
    forkAt: 0.32, foot: 0.045, limbs: 6, levels: 3, reach: 0.55, spread: 1, rise: 0.38,
    leaf: ATLAS.monkey, cards: 6, cardSize: 0.36, cardUp: 1.0, leafTint: 0xe2eed6, flat: 1,
  });
  const breadfruit = (near: boolean) => forking(near, 19, {
    forkAt: 0.35, foot: 0.035, limbs: 5, levels: 3, reach: 0.3, spread: 0.75, rise: 0.65,
    leaf: ATLAS.breadfruit, cards: 5, cardSize: 0.3, cardUp: 0.5, leafTint: 0xeef4e2, flat: 0.6, aspect: 0.5,
  });
  const banana = (near: boolean) => paddles(near, 103, { stems: 3, stemH: 0.5, leaves: 7, len: 0.5, wid: 0.17, rise: 0.65, droop: 0.45, tint: 0xf0f6e4 });
  const heliconia = (near: boolean) => paddles(near, 107, {
    stems: 5, stemH: 0.45, leaves: 3, len: 0.45, wid: 0.12, rise: 0.85, droop: 0.3, tint: 0xd8e8c4,
    flower: ATLAS.heliFlower, flowers: 4, flowerSize: 0.3,
  });
  const both = (make: (near: boolean) => THREE.BufferGeometry): KindModel => ({ near: make(true), far: make(false) });
  return {
    coconut: both(coconut),
    plumeria: both(plumeria),
    monkeypod: both(monkeypod),
    breadfruit: both(breadfruit),
    pandanus: both(pandanus),
    fanPalm: both(fanPalm),
    areca: both(areca),
    banana: both(banana),
    heliconia: both(heliconia),
    birdOfParadise: { near: birdOfParadise(), far: null },
    hibiscus: both((near) => bush(near, 31, ATLAS.hibiscus, 0xf0f4ea, 1.1)),
    bougainvillea: both((near) => bush(near, 33, ATLAS.bougainMagenta, 0xf4f4ee, 1.2)),
    bougainvilleaOrange: both((near) => bush(near, 33, ATLAS.bougainOrange, 0xf4f4ee, 1.2)),
    ti: { near: ti(), far: null },
    croton: { near: bush(true, 39, ATLAS.croton, 0xffffff, 1.0), far: null },
    ginger: { near: crossed(79, ATLAS.ginger, 3, 1.1, 0), far: null },
    shrub: { near: bush(true, 37, ATLAS.clump, 0xdbe8c8), far: null },
    flowers: { near: crossed(71, ATLAS.flowers, 3, 1.5, 1.4), far: null },
  };
}
