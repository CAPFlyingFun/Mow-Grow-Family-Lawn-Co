// ============================================================================
// floraCheck.ts: A CHECK OF WHERE THE PLANTS GO, run on the computer (no browser): never part of the game.
//
// Run it:  npx esbuild src/world/flora/floraCheck.ts --bundle --platform=node --outfile=/tmp/floraCheck.cjs && node /tmp/floraCheck.cjs
//
// Plants the stand-in street (mockLots.ts) and checks: every trunk got a tree sized to it, nothing stands on a lawn or
// in a house, beds and hedges got plants, a path across a lawn stays bare, a lot is planted the same way every time,
// and a verge is filled.
// ============================================================================
import { mockLots } from './mockLots';
import { planScatter, planYard, type Plant } from './floraPlan';
import type { LawnOutline, Lot } from '../../game/contracts';
import { inOutline } from '../../game/grass/lawnShape';

let failed = 0;
function check(what: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

const lots = mockLots();
const all: Plant[] = [];
const onAnyLawn = (x: number, z: number) => lots.some((l) => l.lawns.some((o) => inOutline(o, x, z)));
for (const lot of lots) {
  const plants = planYard(lot, onAnyLawn);
  all.push(...plants);
  const trees = plants.filter((p) => p.kind === 'coconut' || p.kind === 'plumeria' || p.kind === 'monkeypod');
  const trunks = lot.obstacles.filter((o) => o.r < 1);
  check(`${lot.id}: a tree on every trunk`, trunks.every((t) => trees.some((p) => Math.hypot(p.x - t.x, p.z - t.z) < 0.01)), trees.map((t) => `${t.kind} ${t.height.toFixed(1)} m`).join(', '));
}
const count = (k: string) => all.filter((p) => p.kind === k).length;
console.log(`     ${all.length} plants: ${['coconut', 'plumeria', 'monkeypod', 'hibiscus', 'ti', 'shrub', 'flowers'].map((k) => `${k} ${count(k)}`).join(', ')}`);
const trees = new Set(['coconut', 'plumeria', 'monkeypod']);
check('nothing on a lawn (trees aside: they stand in their rings)', all.every((p) => trees.has(p.kind) || !onAnyLawn(p.x, p.z)));
check('nothing in a house', all.every((p) => !lots.some((l) => l.obstacles.some((o) => o.r >= 1 && Math.hypot(p.x - o.x, p.z - o.z) < o.r))));
check('beds got flowers, ti and shrubs', count('flowers') > 40 && count('ti') > 5 && count('shrub') > 5);
check('hedges got hibiscus', count('hibiscus') > 30);

// the same lot, the same plants
const again = planYard(lots[0], onAnyLawn);
const first = planYard(lots[0], onAnyLawn);
check('a lot is planted the same way every time', again.length === first.length && again.every((p, i) => p.x === first[i].x && p.kind === first[i].kind));

// a path across a lawn is left bare: a 1 m wide strip from one long edge to the other
{
  const outer: [number, number][] = [[0, 0], [20, 0], [20, 10], [0, 10]];
  const path: [number, number][] = [[9.5, 0], [10.5, 0], [10.5, 10], [9.5, 10]];
  const bed: [number, number][] = [[3, 3], [6, 3], [6, 6], [3, 6]];
  const lawn: LawnOutline = { outer, holes: [path, bed] };
  const lot: Lot = { id: 'path-test', kind: 'family', owner: 'Test', center: { x: 10, z: 5 }, frontYaw: 0, entry: { x: 30, z: 30 }, lawns: [lawn], lawnArea: 181, obstacles: [] };
  const plants = planYard(lot, undefined, { hedges: false });
  const inPath = plants.filter((p) => p.x > 9.5 && p.x < 10.5);
  const inBed = plants.filter((p) => p.x > 3 && p.x < 6 && p.z > 3 && p.z < 6);
  check('a path across the lawn stays bare', inPath.length === 0, `${inPath.length} in the path`);
  check('the bed beside it is planted', inBed.length > 10, `${inBed.length} in the bed`);
}

// a verge
{
  const ring: [number, number][] = [[0, 0], [30, 0], [30, 2], [0, 2]];
  const plants = planScatter({ ring, mix: 'verge', density: 4, seed: 5 });
  check('a verge is filled', plants.length > 10 && plants.every((p) => p.x >= 0 && p.x <= 30 && p.z >= 0 && p.z <= 2), `${plants.length} plants`);
}

if (failed) throw new Error(`${failed} FAILED`);
console.log('all good');
