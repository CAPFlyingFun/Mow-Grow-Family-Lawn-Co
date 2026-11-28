// ============================================================================
// floraCheck.ts: A CHECK OF WHERE THE PLANTS GO, run on the computer (no browser): never part of the game.
//
// Run it:  npx esbuild src/world/flora/floraCheck.ts --bundle --platform=node --outfile=/tmp/floraCheck.cjs && node /tmp/floraCheck.cjs
//
// Plants a long stand-in street (mockLots.ts, 16 lots) and checks: every trunk got a tree sized to it, nothing stands
// on a lawn or in a house, beds got plants, only some yards have hedges (Joshua: "Random") and those not too thick, the
// tropical plants are all used and lean the right way by lot (beach: palms and pandanus; family: bananas), a path
// across a lawn stays bare, a lot is planted the same way every time, a verge is filled. Then it builds the models
// (no browser needed for them) and counts the draws and triangles for a camera in the street's middle.
// ============================================================================
import { mockLots } from './mockLots';
import { FLORA_KINDS, TREE_KINDS, planScatter, planYard, type FloraKind, type Plant } from './floraPlan';
import { makeFloraModels, modelOf } from './floraModels';
import { FLORA_GROUPS } from './flora';
import type { LawnOutline, Lot } from '../../game/contracts';
import { inOutline } from '../../game/grass/lawnShape';

let failed = 0;
function check(what: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

const lots = mockLots(undefined, 16);
const all: Plant[] = [];
const perLot = new Map<string, Plant[]>();
const onAnyLawn = (x: number, z: number) => lots.some((l) => l.lawns.some((o) => inOutline(o, x, z)));
for (const lot of lots) {
  const plants = planYard(lot, onAnyLawn);
  all.push(...plants);
  perLot.set(lot.id, plants);
  const trees = plants.filter((p) => TREE_KINDS.has(p.kind));
  const trunks = lot.obstacles.filter((o) => o.r < 1);
  check(`${lot.id}: a tree on every trunk`, trunks.every((t) => trees.some((p) => Math.hypot(p.x - t.x, p.z - t.z) < 0.01)), trees.map((t) => `${t.kind} ${t.height.toFixed(1)} m`).join(', '));
}
const count = (k: string, list: Plant[] = all) => list.filter((p) => p.kind === k).length;
console.log(`     ${all.length} plants: ${FLORA_KINDS.map((k) => `${k} ${count(k)}`).join(', ')}`);
check('nothing on a lawn (trees aside: they stand in their rings)', all.every((p) => TREE_KINDS.has(p.kind) || !onAnyLawn(p.x, p.z)));
check('nothing in a house', all.every((p) => !lots.some((l) => l.obstacles.some((o) => o.r >= 1 && Math.hypot(p.x - o.x, p.z - o.z) < o.r))));
check('beds got flowers, ti, croton and ginger', count('flowers') > 40 && count('ti') > 5 && count('croton') > 5 && count('ginger') > 3);
// hedges: only some lots, and thinner than before (~46 bushes a lot)
const hedgeOf = (l: Plant[]) => l.filter((p) => p.kind === 'hibiscus' || p.kind === 'bougainvillea').length;
const hedgedLots = lots.filter((l) => hedgeOf(perLot.get(l.id)!) >= 6);
check('only some yards have hedges', hedgedLots.length >= 3 && hedgedLots.length <= 12, `${hedgedLots.length} of ${lots.length} lots`);
const most = Math.max(...lots.map((l) => hedgeOf(perLot.get(l.id)!)));
check('hedges thinner than before', most <= 36, `at most ${most} bushes a lot`);
// the tropical plants: every kind used somewhere (lots, a garden and wild ground)
const garden = planScatter({ ring: [[0, 0], [20, 0], [20, 10], [0, 10]], mix: 'garden', seed: 11 });
const wild = planScatter({ ring: [[0, 0], [60, 0], [60, 40], [0, 40]], mix: 'wild', seed: 12 });
const everything = [...all, ...garden, ...wild];
const verge = planScatter({ ring: [[0, 0], [200, 0], [200, 2], [0, 2]], mix: 'verge', density: 4, seed: 13 });
everything.push(...verge);
check('both hedge kinds and both bougainvillea colours', everything.some((p) => p.kind === 'hibiscus') && everything.some((p) => p.kind === 'bougainvillea' && !p.variant) && everything.some((p) => p.kind === 'bougainvillea' && p.variant === 1));
const unused = FLORA_KINDS.filter((k) => !everything.some((p) => p.kind === k));
check('every kind is planted somewhere', unused.length === 0, unused.length ? `unused: ${unused.join(', ')}` : `${FLORA_KINDS.length} kinds`);
const of = (kind: string) => lots.filter((l) => l.kind === kind).flatMap((l) => perLot.get(l.id)!);
const beachL = of('beach'), familyL = of('family');
const palmy = (l: Plant[]) => (count('coconut', l) + count('pandanus', l) + count('areca', l) + count('fanPalm', l)) / Math.max(1, l.length);
check('beach lots lean to palms and pandanus', palmy(beachL) > palmy(familyL), `${(palmy(beachL) * 100).toFixed(1)} % vs ${(palmy(familyL) * 100).toFixed(1)} %`);
const bananas = (l: Plant[]) => (count('banana', l) + count('heliconia', l)) / Math.max(1, l.length);
check('family yards lean to bananas', bananas(familyL) > bananas(beachL), `${(bananas(familyL) * 100).toFixed(1)} % vs ${(bananas(beachL) * 100).toFixed(1)} %`);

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

// ---- the draws and triangles: a camera in the middle of the 16-lot street ----
{
  const models = makeFloraModels();
  const tris = (g: { getIndex(): { count: number } | null } | null) => (g ? g.getIndex()!.count / 3 : 0);
  const cx = lots.reduce((s, l) => s + l.center.x, 0) / lots.length, cz = lots.reduce((s, l) => s + l.center.z, 0) / lots.length;
  let nearTris = 0, farTris = 0, draws = 0, maxDraws = 0;
  for (const g of FLORA_GROUPS) {
    const hasFar = g.far > g.swap && g.models.some((m) => models[m].far);
    maxDraws += hasFar ? 2 : 1;
    let n = 0, f = 0;
    for (const p of all) {
      const id = modelOf(p);
      if (!g.models.includes(id)) continue;
      const d = Math.hypot(p.x - cx, p.z - cz);
      if (d <= (hasFar ? g.swap : g.far)) { nearTris += tris(models[id].near); n++; }
      else if (hasFar && models[id].far && d <= g.far) { farTris += tris(models[id].far); f++; }
    }
    draws += (n ? 1 : 0) + (f ? 1 : 0);
  }
  const perKind = (Object.keys(models) as (FloraKind | 'bougainvilleaOrange')[]).map((k) => `${k} ${tris(models[k].near)}/${tris(models[k].far)}`).join(', ');
  console.log(`     triangles a model (near/far): ${perKind}`);
  check('flora draws within budget (20 for the town)', maxDraws <= 20, `at most ${maxDraws}; ${draws} for this camera`);
  console.log(`     ${all.length} plants on 16 lots: ${nearTris} near triangles + ${farTris} far (instanced vertices include each group's other kinds, folded away)`);
}

if (failed) throw new Error(`${failed} FAILED`);
console.log('all good');
