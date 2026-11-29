// ============================================================================
// demo.ts: STREAM E TRIED ON ITS OWN: the stand-in street (world/flora/mockLots.ts) with its lawns grown and its yards
// planted, before the lots stream's real street is in. For the integrator's preview only; once D's street is in, the
// same few calls are made with D's lots instead (see the report, or `plantStreet` below, which is what to keep).
//
//   const demo = demoStreet(ground);          // 8 lots 40 m east of the home lot, on the dry flat ground there
//   world.add(demo.group);
//   each frame: demo.update(dt, camera, gameHoursThisFrame);
//   console: mg.demo.patches[0].cut(...), mg.demo.grass.stats(), mg.demo.flora.stats()
//
// It also draws each stand-in house as a plain grey box (the lots stream draws the real ones), so the yards make sense.
// ============================================================================
import * as THREE from 'three';
import type { LawnPatch, Lot } from '../contracts';
import { createGrass, type GrassSystem } from './grass';
import { createFlora, type Flora } from '../../world/flora/flora';
import { mockLots } from '../../world/flora/mockLots';

export interface Street {
  readonly group: THREE.Group;
  readonly grass: GrassSystem;
  readonly flora: Flora;
  readonly lots: readonly Lot[];
  /** Each lot's lawns, by lot id. */
  readonly lawns: ReadonlyMap<string, LawnPatch[]>;
  readonly patches: readonly LawnPatch[];
  update(dtSeconds: number, camera: THREE.Camera, gameHours: number): void;
}

/**
 * PLANT A STREET: every lot's lawns made into grass, then its yard planted (plants kept off every lawn, and off the
 * houses), and a verge of shrubs and ti along each lot's street edge. This is the part to keep for D's real street.
 */
export function plantStreet(
  lots: readonly Lot[], ground: (x: number, z: number) => number,
  /** Anything else to keep bare (game.ts: the roads, v0.10.6: a bush grew on the road's edge). */
  alsoKeepOff: (x: number, z: number) => boolean = () => false,
): Street {
  const group = new THREE.Group();
  group.name = 'mg-street-greenery';
  const grass = createGrass();
  const lawns = new Map<string, LawnPatch[]>();
  const patches: LawnPatch[] = [];
  for (const lot of lots) {
    const mine = lot.lawns.map((outline) => grass.makeLawn(lot.id, outline, ground));
    lawns.set(lot.id, mine);
    patches.push(...mine);
  }
  // (plants never on a lawn, 0.3 m round it, nor in a house)
  const keepOff = (x: number, z: number) => {
    for (const p of patches) if (p.contains(x, z, 0.3)) return true;
    for (const lot of lots) for (const o of lot.obstacles) if (o.r >= 1 && (x - o.x) ** 2 + (z - o.z) ** 2 < o.r * o.r) return true;
    // (and nothing in a house, on its porch or its steps, or on the driveway: D's `keepClear`, v0.10.4, Joshua:
    //  "plants on the stairs?")
    for (const lot of lots) for (const ring of lot.keepClear ?? []) if (inRing(ring, x, z)) return true;
    return alsoKeepOff(x, z);
  };
  const flora = createFlora({ ground, keepOff });
  for (const lot of lots) {
    flora.plantYard(lot);
    // a narrow verge along the street edge of the lot, beside the driveway's end: a strip 1 m deep, 6 m long
    const f = { x: Math.sin(lot.frontYaw), z: Math.cos(lot.frontYaw) }, s = { x: f.z, z: -f.x };
    const at = (w: number, d: number): [number, number] => [lot.entry.x + s.x * w + f.x * d, lot.entry.z + s.z * w + f.z * d];
    flora.scatter({ ring: [at(-9, -0.2), at(-3, -0.2), at(-3, 0.8), at(-9, 0.8)], mix: 'verge', density: 6, seed: lot.id.length * 97 + lots.indexOf(lot) });
  }
  group.add(grass.group, flora.group);
  return {
    group, grass, flora, lots, lawns, patches,
    update(dt, camera, gameHours) {
      if (gameHours > 0) grass.growAll(gameHours);
      grass.update(dt, camera);
      flora.update(dt, camera);
    },
  };
}

/** THE STAND-IN STREET (mockLots), with grey boxes for its houses. */
export function demoStreet(ground: (x: number, z: number) => number, near?: { x: number; z: number }): Street {
  const lots = mockLots(near);
  const street = plantStreet(lots, ground);
  // the houses: one box each where the two house circles are, turned to the lot
  const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#c9c2b4' }), lots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  lots.forEach((lot, i) => {
    const a = lot.obstacles[0], b = lot.obstacles[1];
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    q.setFromAxisAngle(up, lot.frontYaw);
    m.compose(new THREE.Vector3(x, ground(x, z) + 1.6, z), q, new THREE.Vector3(13, 3.2, 8.5));
    boxes.setMatrixAt(i, m);
  });
  boxes.frustumCulled = false;
  street.group.add(boxes);
  return street;
}

/** Is (x, z) inside this closed ring (even-odd)? */
function inRing(r: ReadonlyArray<readonly [number, number]>, x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}
