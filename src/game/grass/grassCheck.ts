// ============================================================================
// grassCheck.ts: A CHECK OF THE GRASS'S NUMBERS, run on the computer (no browser): never part of the game.
//
// Run it:  npx esbuild src/game/grass/grassCheck.ts --bundle --platform=node --outfile=/tmp/grassCheck.cjs && node /tmp/grassCheck.cjs
//
// It makes the stand-in street's lawns (world/flora/mockLots.ts) on flat ground, then: mows one in neat stripes and
// one in a mess (the neat one must score far better), grows them by game hours, loads one "mown a day ago", and lists
// the tufts for a camera standing in a yard (within budget, timed).
// ============================================================================
import * as THREE from 'three';
import { createGrass } from './grass';
import { mockLots } from '../../world/flora/mockLots';
import { CELL, fromGrid } from './lawnShape';
import type { Patch } from './lawnPatch';

let failed = 0;
function check(what: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

const ground = () => 1;
const grass = createGrass();
const lots = mockLots();
const patches: Patch[] = [];
for (const lot of lots) for (const l of lot.lawns) patches.push(grass.makeLawn(lot.id, l, ground) as Patch);

// ---- shapes ----
const p0 = patches[0];
check('a lawn has cells', p0.n > 100, `${p0.n} cells, ${p0.area.toFixed(1)} m²`);
check('cells add up to about its area', Math.abs(p0.n * CELL * CELL - p0.area) / p0.area < 0.08, `${(p0.n * CELL * CELL).toFixed(1)} vs ${p0.area.toFixed(1)}`);
const bed = lots[0].lawns[0].holes[0];
const bx = bed.reduce((s, p) => s + p[0], 0) / bed.length, bz = bed.reduce((s, p) => s + p[1], 0) / bed.length;
check('a bed is not lawn', !p0.contains(bx, bz));
check('beside a bed is lawn', p0.contains(p0.wx[0], p0.wz[0]));

// ---- neat mowing: stripes along the grid's long way, 0.40 m apart (a 0.45 m blade overlapping a little) ----
function mowNeat(p: Patch, width = 0.45): void {
  const f = p.frame, at = { x: 0, z: 0 };
  let lastX = NaN, lastZ = NaN, row = 0;
  for (let gz = width / 2; gz < f.rows * CELL; gz += 0.4, row++) {
    const forward = row % 2 === 0;
    for (let s = 0; s <= f.cols * CELL; s += 0.12) {
      const gx = forward ? s : f.cols * CELL - s;
      fromGrid(f, gx / CELL, gz / CELL, at);
      if (!Number.isNaN(lastX)) p.cut(lastX, lastZ, at.x, at.z, width);
      lastX = at.x; lastZ = at.z;
    }
  }
}
mowNeat(p0);
check('neat stripes cut it all', p0.cutShare >= 0.95, `${(p0.cutShare * 100).toFixed(1)} %`);
check('neat stripes score well', p0.stripeScore > 0.85, `score ${p0.stripeScore.toFixed(3)}`);

// ---- messy mowing: wandering about until it is all cut ----
const p1 = patches[2];
{
  let seed = 3;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const f = p1.frame, at = { x: 0, z: 0 };
  let gx = 1, gz = 1, a = 0, lastX = NaN, lastZ = NaN;
  for (let step = 0; step < 200000 && p1.cutShare < 0.95; step++) {
    a += (rand() - 0.5) * 0.9;
    gx += Math.cos(a) * 0.12; gz += Math.sin(a) * 0.12;
    if (gx < 0 || gx > f.cols * CELL) { a = Math.PI - a; gx = Math.max(0, Math.min(f.cols * CELL, gx)); }
    if (gz < 0 || gz > f.rows * CELL) { a = -a; gz = Math.max(0, Math.min(f.rows * CELL, gz)); }
    fromGrid(f, gx / CELL, gz / CELL, at);
    if (!Number.isNaN(lastX)) p1.cut(lastX, lastZ, at.x, at.z, 0.45);
    lastX = at.x; lastZ = at.z;
  }
}
check('messy mowing scores worse', p1.stripeScore < p0.stripeScore - 0.3, `messy ${p1.stripeScore.toFixed(3)} vs neat ${p0.stripeScore.toFixed(3)}`);

// ---- a careful person: a little wobble, a lap round the edge first; and one piling passes on each other ----
function mowWith(p: Patch, spacing: number, wobble: number, lap: boolean): void {
  const f = p.frame, at = { x: 0, z: 0 }, W = f.cols * CELL, D = f.rows * CELL;
  let lastX = NaN, lastZ = NaN, t = 0;
  const go = (gx: number, gz: number) => {
    fromGrid(f, gx / CELL, gz / CELL, at);
    if (!Number.isNaN(lastX)) p.cut(lastX, lastZ, at.x, at.z, 0.45);
    lastX = at.x; lastZ = at.z;
  };
  if (lap) for (let s = 0; s < 2 * (W + D); s += 0.12) {
    const e = 0.25;
    if (s < W) go(s, e); else if (s < W + D) go(W - e, s - W); else if (s < 2 * W + D) go(W - (s - W - D), D - e); else go(e, D - (s - 2 * W - D));
  }
  for (let gz = 0.225, row = 0; gz < D; gz += spacing, row++) for (let s = 0; s <= W; s += 0.12) {
    t += 0.12;
    go(row % 2 === 0 ? s : W - s, gz + Math.sin(t * 1.3) * wobble);
  }
}
mowWith(patches[8], 0.4, 0.08, true);
check('careful (wobble, edge lap) scores well', patches[8].stripeScore > 0.8, `score ${patches[8].stripeScore.toFixed(3)}`);
mowWith(patches[10], 0.15, 0, false);
check('passes piled on each other score lower', patches[10].stripeScore < 0.85, `score ${patches[10].stripeScore.toFixed(3)}`);

// ---- square metres returned ----
{
  const p = patches[4];
  let m2 = 0;
  const f = p.frame, at = { x: 0, z: 0 };
  let lastX = NaN, lastZ = NaN, row = 0;
  for (let gz = 0.225; gz < f.rows * CELL; gz += 0.4, row++) for (let s = 0; s <= f.cols * CELL; s += 0.12) {
    const gx = row % 2 === 0 ? s : f.cols * CELL - s;
    fromGrid(f, gx / CELL, gz / CELL, at);
    if (!Number.isNaN(lastX)) m2 += p.cut(lastX, lastZ, at.x, at.z, 0.45);
    lastX = at.x; lastZ = at.z;
  }
  check('cut() adds up to the area cut', Math.abs(m2 - p.cutShare * p.area) < 0.5, `${m2.toFixed(1)} m² vs ${(p.cutShare * p.area).toFixed(1)}`);
}

// ---- growing by game hours ----
grass.growAll(48);
check('2 days on: still mown', p0.cutShare > 0.9, `${(p0.cutShare * 100).toFixed(1)} %`);
grass.growAll(40);
check('3.7 days on: counts as grown back', p0.cutShare < 0.05, `${(p0.cutShare * 100).toFixed(1)} %`);
grass.growAll(100);
check('a week on: long all over', p0.growth.every((g) => g >= 1));

// ---- a saved game ----
patches[6].mownAgo(24);
check('mown a day ago: counts as cut', patches[6].cutShare === 1);
check('mown a day ago: grown a seventh', Math.abs(patches[6].growth[0] - 24 / 168) < 1e-6);
check('mown a day ago: a neat score', patches[6].stripeScore > 0.9);

// ---- the tufts near a camera standing in the first lawn ----
const camera = new THREE.PerspectiveCamera();
camera.position.set(p0.wx[(p0.n / 2) | 0], 2.6, p0.wz[(p0.n / 2) | 0]);
let t0 = performance.now();
grass.update(1 / 60, camera);
const first = performance.now() - t0;
const st = grass.stats();
check('tufts within budget', st.tufts > 500 && st.tufts <= 3000, `${st.tufts} tufts, ${st.tuftTriangles} triangles`);
check('few draws', st.draws <= 3, `${st.draws} draws, ${st.flatTriangles} flat triangles, ${st.lawns} lawns`);
// walking: a refill every 1.5 m
t0 = performance.now();
for (let i = 0; i < 60; i++) { camera.position.x += 0.2; grass.update(1 / 60, camera); }
const walk = (performance.now() - t0) / 60;
console.log(`     first frame (sheets built) ${first.toFixed(1)} ms; walking ${walk.toFixed(3)} ms a frame`);
// far away: no tufts at all
camera.position.set(0, 10, 0);
grass.update(1 / 60, camera);
check('far away: no tufts', grass.stats().tufts === 0);

if (failed) throw new Error(`${failed} FAILED`);
console.log('all good');
