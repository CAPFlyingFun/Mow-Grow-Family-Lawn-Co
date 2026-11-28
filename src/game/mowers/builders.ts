// ============================================================================
// builders.ts: THE MOWERS' LOOKS, made from shapes (no files to download), as mower.ts makes the reel mower.
//
// Phase 1's four walk-behinds (riding mowers get their models in Phase 2):
//   reel            today's old reel mower, unchanged in look: two big wheels, a spinning reel of five blades between
//                   them, a T handle with red grips
//   corded          a 14" plastic electric: lime-green shell over a black skirt, a domed motor hood, four small wheels,
//                   a rear grass bag, a loop handle with a switch box, and its orange cord (model.ts) to a socket
//   gasPush         a 21" steel-deck petrol mower: red deck, a black pull-start engine on top (shroud, recoil starter,
//                   air filter, muffler, fuel cap), the pull rope up to the handle, a fabric grass bag at the back
//   selfPropelled   the same 21" deck in charcoal with orange touches, but its BIG REAR WHEELS drive (a gearbox between
//                   them) and its handle has a second bar, the drive bail, that sets it rolling
//
// Every handle puts its grips on the same spots (model.ts BASE_GRIP: 1.05 m up, 0.78 m behind the mower's middle,
// 0.2 m either side), the spots GDM's arms were tuned to reach on 2026-11-28. The sizes are the real things': a 21" deck
// is 0.56 m across and long, 8" wheels are 0.1 m in radius, a mower's handle top is about a metre up.
//
// Each model's own frame: +z the way it is pushed, x across, y up, the middle of its deck (or the reel mower's axle) at
// (0, 0, 0) on the ground. Each part that moves on its own (a wheel, the reel, the blade, the engine) is its own mesh;
// everything else is one (parts.ts).
// ============================================================================
import * as THREE from 'three';
import { MOWER_MATERIAL, Parts, wheelGeometry } from './parts';
import { BASE_GRIP, type GripSpec, type ModelParts, type Roller } from './model';
import type { MowerKind } from './specs';

/** Each model's grips: all on the base spots for now (one row each, so any can be tuned on its own). */
export const GRIPS: Readonly<Record<string, GripSpec>> = {
  reel: BASE_GRIP,
  corded: { ...BASE_GRIP, radius: 0.019 },
  gasPush: { ...BASE_GRIP, radius: 0.019 },
  selfPropelled: { ...BASE_GRIP, radius: 0.019 },
};

const STEEL = '#b9c0c6';
const BLACK = '#1b1d20';

/** Build the model for this kind (a kind with no model of its own yet looks like the gas push mower). */
export function buildParts(kind: MowerKind): ModelParts {
  switch (kind.id) {
    case 'reel': return reel(kind);
    case 'corded': return corded();
    case 'selfPropelled': return selfPropelled();
    default: return gasPush();
  }
}

// ---------------------------------------------------------------------------------------------------- the reel mower

/** Today's reel mower (mower.ts), rebuilt from merged parts: same sizes, same colours, same handle. */
function reel(kind: MowerKind): ModelParts {
  const GREEN = '#2f8a3a', RED = '#d33a2c';
  const WHEEL_R = 0.13, REEL_R = 0.09;
  const half = kind.cutWidth / 2;
  const root = new THREE.Group();
  const rollers: Roller[] = [];
  // the two wheels (with green hubs), on one axle
  const wheelGeo = wheelGeometry(WHEEL_R, 0.05, BLACK, GREEN, STEEL);
  for (const side of [-1, 1]) rollers.push(roller(root, wheelGeo, side * (half + 0.05), WHEEL_R, 0, WHEEL_R, 1));
  // the reel: five curved blades round a shaft, low and just ahead of the axle; geared up 3.5 turns to the wheels' one
  const r = new Parts();
  r.cyl(0.012, kind.cutWidth, STEEL, 0, 0, 0, 'x', 8);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    // (a little twist: the blades sweep across, as a real reel's helix)
    r.box(kind.cutWidth, 0.008, 0.035, STEEL, 0, Math.sin(a) * REEL_R, Math.cos(a) * REEL_R, -a + 0.35);
  }
  const reelMesh = mesh(r.build());
  reelMesh.position.set(0, REEL_R + 0.02, 0.04);
  root.add(reelMesh);
  rollers.push({ obj: reelMesh, radius: WHEEL_R, gear: 3.5 });
  // the body: side plates, the bed knife the reel cuts against, and the handle
  const p = new Parts();
  for (const side of [-1, 1]) p.box(0.015, 0.16, 0.26, GREEN, side * (half + 0.01), 0.13, 0.02);
  p.box(kind.cutWidth, 0.01, 0.06, STEEL, 0, 0.03, -0.03);
  // (two bars from the axle back and up to a T with red grips, at a pushing height)
  const g = GRIPS.reel;
  for (const side of [-1, 1]) {
    p.bar([side * (half - 0.02), WHEEL_R + 0.02, 0], [side * 0.12, 0.68, -0.5], 0.014, STEEL);
    p.bar([side * 0.12, 0.68, -0.5], [0, 0.72, -0.52], 0.014, STEEL);
  }
  p.bar([0, 0.72, -0.52], [0, g.y, g.z], 0.014, STEEL);
  p.bar([-0.24, g.y, g.z], [0.24, g.y, g.z], 0.014, STEEL);
  for (const side of [-1, 1]) p.cyl(g.radius, 0.12, RED, side * g.x, g.y, g.z, 'x', 10);
  root.add(mesh(p.build()));
  return { root, rollers, grip: g };
}

// ------------------------------------------------------------------------------------------------- the loop handles

/**
 * A walk-behind's loop handle: two tubes from the back of the deck up to a top bar across the grips' spots, foam on
 * the bar, a clamp knob half way up each tube (where real handles fold), and the safety bail (the bar you hold against
 * the handle: let go and the blade stops) just in front of the top bar.
 */
function loopHandle(p: Parts, g: GripSpec, foot: { x: number; y: number; z: number }, tube: string, foam: string, knob: string): void {
  const TOP_X = g.x + g.half + 0.01; // (the corners just outside the grips)
  for (const side of [-1, 1]) {
    const a: [number, number, number] = [side * foot.x, foot.y, foot.z];
    const b: [number, number, number] = [side * TOP_X, g.y, g.z];
    p.bar(a, b, 0.012, tube);
    p.ball(0.014, tube, b[0], b[1], b[2], 1, 1, 1, 8); // (the bend at the corner)
    // the fold knob, half way up, sticking out sideways
    p.cyl(0.018, 0.03, knob, side * ((foot.x + TOP_X) / 2 + 0.02), (foot.y + g.y) / 2, (foot.z + g.z) / 2, 'x', 10);
    // a bracket where the tube meets the deck
    p.box(0.03, 0.07, 0.05, BLACK, side * foot.x, foot.y - 0.02, foot.z + 0.01);
  }
  p.bar([-TOP_X, g.y, g.z], [TOP_X, g.y, g.z], 0.012, tube);
  p.cyl(g.radius, (g.x + g.half) * 2, foam, 0, g.y, g.z, 'x', 12);
  // the safety bail: a bar across, just ahead of and below the top bar, on two arms pivoting on the tubes
  const bz = g.z + 0.035, by = g.y - 0.015;
  p.bar([-g.x - 0.03, by, bz], [g.x + 0.03, by, bz], 0.007, tube);
  for (const side of [-1, 1]) {
    const t = 0.9; // (the pivot: 90 % of the way up the tube)
    const px = side * (foot.x + (TOP_X - foot.x) * t), py = foot.y + (g.y - foot.y) * t, pz = foot.z + (g.z - foot.z) * t;
    p.bar([side * (g.x + 0.03), by, bz], [px, py, pz], 0.007, tube);
  }
}

// ---------------------------------------------------------------------------------------------- the corded electric

function corded(): ModelParts {
  const LIME = '#7cc242', DARK = '#24262a', GREY = '#8a9099', BAG = '#3b3f45';
  const g = GRIPS.corded;
  const root = new THREE.Group();
  const rollers: Roller[] = [];
  // four small wheels (7": 0.085 m), black with grey hubs and lime spokes
  const R = 0.085;
  const wheelGeo = wheelGeometry(R, 0.04, BLACK, GREY, LIME);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rollers.push(roller(root, wheelGeo, sx * 0.235, R, sz * 0.17, R, 1));
  const p = new Parts();
  // the deck: a black skirt, the lime shell over it with a rounded nose, and the domed motor hood
  p.box(0.42, 0.07, 0.46, DARK, 0, 0.08, 0);
  p.box(0.4, 0.06, 0.42, LIME, 0, 0.14, 0);
  p.cyl(0.035, 0.4, LIME, 0, 0.12, 0.225, 'x', 12);
  p.ball(0.13, LIME, 0, 0.17, 0.03, 1, 0.55, 1.05, 16);
  p.cyl(0.06, 0.015, DARK, 0, 0.245, 0.03, 'y', 16);
  for (let k = -1; k <= 1; k++) p.box(0.1, 0.008, 0.012, DARK, 0, 0.2 + k * 0.016, 0.16 - Math.abs(k) * 0.01); // (vents)
  // the height lever by the back wheel, and the axles
  p.box(0.02, 0.1, 0.02, GREY, 0.215, 0.18, -0.15);
  for (const sz of [-1, 1]) p.cyl(0.007, 0.47, STEEL, 0, R, sz * 0.17, 'x', 6);
  // the grass bag at the back, with a lime lid
  p.box(0.3, 0.2, 0.26, BAG, 0, 0.26, -0.37);
  p.box(0.31, 0.02, 0.27, LIME, 0, 0.37, -0.37);
  p.bar([-0.06, 0.39, -0.3], [0.06, 0.39, -0.3], 0.008, DARK); // (the bag's carrying handle)
  // the loop handle, black plastic, and its switch box in the middle of the bar (the cord comes off its underside)
  loopHandle(p, g, { x: 0.19, y: 0.17, z: -0.22 }, DARK, BLACK, LIME);
  p.box(0.09, 0.06, 0.06, LIME, 0, g.y - 0.035, g.z + 0.01);
  p.box(0.05, 0.02, 0.03, DARK, 0, g.y - 0.07, g.z + 0.015);
  root.add(mesh(p.build()));
  // the blade, under the deck
  const blade = bladeMesh(0.34);
  blade.position.set(0, 0.05, 0);
  root.add(blade);
  return { root, rollers, blade, grip: g, cordPlug: [0, g.y - 0.08, g.z + 0.015] };
}

// ----------------------------------------------------------------------------------- the gas push and self-propelled

/** What the two 21" petrol mowers share: the deck, the engine, the bag, the pull rope, the handle. */
interface GasLook {
  deck: string; engine: string; accent: string; bag: string; tube: string;
  front: { r: number; z: number }; rear: { r: number; z: number };
  grip: GripSpec;
}

function gasMower(look: GasLook, extra?: (p: Parts) => void): ModelParts {
  const GREY = '#6b7078', ROPE = '#e8e2c8';
  const g = look.grip;
  const root = new THREE.Group();
  const rollers: Roller[] = [];
  // the wheels: outside the deck, front and back (the self-propelled one's back ones bigger)
  const WX = 0.305;
  const frontGeo = wheelGeometry(look.front.r, 0.045, BLACK, GREY, look.accent);
  const rearGeo = look.rear.r === look.front.r ? frontGeo : wheelGeometry(look.rear.r, 0.05, BLACK, GREY, look.accent);
  for (const sx of [-1, 1]) {
    rollers.push(roller(root, frontGeo, sx * WX, look.front.r, look.front.z, look.front.r, 1));
    rollers.push(roller(root, rearGeo, sx * (WX + 0.005), look.rear.r, look.rear.z, look.rear.r, 1));
  }
  const p = new Parts();
  // the deck: a steel skirt with a rounded front, the top plate, the dome the engine sits on
  p.box(0.56, 0.08, 0.56, look.deck, 0, 0.1, 0);
  p.cyl(0.04, 0.56, look.deck, 0, 0.1, 0.28, 'x', 12);
  p.box(0.52, 0.03, 0.5, look.deck, 0, 0.155, -0.01);
  p.cyl(0.22, 0.04, look.deck, 0, 0.18, 0.02, 'y', 22, 0.19);
  p.cyl(0.15, 0.015, BLACK, 0, 0.205, 0.02, 'y', 18);
  // the axles, and a height lever above each wheel
  p.cyl(0.008, 0.62, STEEL, 0, look.front.r, look.front.z, 'x', 6);
  p.cyl(0.008, 0.63, STEEL, 0, look.rear.r, look.rear.z, 'x', 6);
  for (const sx of [-1, 1]) for (const z of [look.front.z, look.rear.z]) p.box(0.012, 0.07, 0.02, GREY, sx * 0.285, 0.19, z);
  // the rear chute and the grass bag (fabric, sagging a little at the bottom) on its frame
  p.box(0.24, 0.1, 0.08, BLACK, 0, 0.17, -0.3);
  p.box(0.38, 0.24, 0.36, look.bag, 0, 0.33, -0.51);
  p.box(0.34, 0.04, 0.32, look.bag, 0, 0.2, -0.52);
  p.bar([-0.19, 0.455, -0.33], [0.19, 0.455, -0.33], 0.008, BLACK);
  p.bar([-0.19, 0.455, -0.69], [0.19, 0.455, -0.69], 0.008, BLACK);
  for (const sx of [-1, 1]) p.bar([sx * 0.19, 0.455, -0.33], [sx * 0.19, 0.455, -0.69], 0.008, BLACK);
  p.bar([-0.06, 0.49, -0.47], [0.06, 0.49, -0.47], 0.009, BLACK); // (its carrying handle)
  for (const sx of [-1, 1]) p.bar([sx * 0.06, 0.455, -0.47], [sx * 0.06, 0.49, -0.47], 0.008, BLACK);
  // the handle, and the pull rope: from the engine's starter up to its guide on the right-hand tube, its T grip there
  const foot = { x: 0.25, y: 0.2, z: -0.28 };
  loopHandle(p, g, foot, look.tube, BLACK, look.accent);
  const topX = g.x + g.half + 0.01;
  const t = 0.5, gx = -(foot.x + (topX - foot.x) * t) - 0.015, gy = foot.y + (g.y - foot.y) * t, gz = foot.z + (g.z - foot.z) * t;
  p.bar([-0.08, 0.33, -0.08], [gx, gy, gz], 0.004, ROPE, 5);
  p.box(0.02, 0.03, 0.03, BLACK, gx, gy, gz);
  p.cyl(0.012, 0.08, BLACK, gx - 0.02, gy - 0.02, gz, 'z', 8);
  extra?.(p);
  root.add(mesh(p.build()));
  // the engine: its own mesh, so it can shake while it runs
  const e = new Parts();
  e.cyl(0.12, 0.05, GREY, 0, 0.235, 0, 'y', 18);                 // crankcase
  e.cyl(0.13, 0.12, look.engine, 0, 0.32, 0, 'y', 20, 0.12);     // the shroud
  e.cyl(0.085, 0.02, look.accent, 0, 0.39, 0, 'y', 18);          // the recoil starter's cap
  e.cyl(0.03, 0.01, STEEL, 0, 0.405, 0, 'y', 10);
  e.cyl(0.024, 0.025, '#e0b000', 0.07, 0.39, -0.065, 'y', 10);   // the fuel cap
  e.box(0.14, 0.1, 0.07, BLACK, -0.02, 0.3, 0.15);               // the air filter
  e.box(0.12, 0.08, 0.01, GREY, -0.02, 0.3, 0.186);
  e.box(0.04, 0.07, 0.13, GREY, -0.16, 0.25, 0.05);              // the muffler's heat shield
  e.cyl(0.012, 0.04, BLACK, 0.125, 0.27, 0.06, 'x', 8);          // the spark plug's boot
  e.box(0.03, 0.03, 0.03, BLACK, -0.08, 0.33, -0.1);             // where the rope comes out
  const engine = mesh(e.build());
  engine.position.set(0, 0, 0.02);
  root.add(engine);
  // the blade, under the deck
  const blade = bladeMesh(0.5);
  blade.position.set(0, 0.05, 0);
  root.add(blade);
  return { root, rollers, blade, engine, grip: g };
}

function gasPush(): ModelParts {
  return gasMower({
    deck: '#c4302b', engine: '#202225', accent: '#d9dde2', bag: '#4b5057', tube: '#2a2c30',
    front: { r: 0.1, z: 0.22 }, rear: { r: 0.1, z: -0.22 }, grip: GRIPS.gasPush,
  });
}

function selfPropelled(): ModelParts {
  const ORANGE = '#f08a24';
  const g = GRIPS.selfPropelled;
  return gasMower({
    deck: '#4a4f57', engine: '#202225', accent: ORANGE, bag: '#2a2d31', tube: '#202225',
    front: { r: 0.09, z: 0.23 }, rear: { r: 0.13, z: -0.24 }, grip: g,
  }, (p) => {
    // the gearbox between the back wheels that drives them, and its belt cover
    p.box(0.16, 0.07, 0.09, BLACK, 0, 0.15, -0.24);
    p.box(0.05, 0.05, 0.22, BLACK, 0.06, 0.2, -0.13);
    // fenders over the big back wheels
    for (const sx of [-1, 1]) p.box(0.065, 0.015, 0.24, '#4a4f57', sx * 0.31, 0.275, -0.24);
    // the side-discharge door on the right
    p.box(0.02, 0.07, 0.16, BLACK, -0.285, 0.13, 0.02);
    // the DRIVE BAIL: a second, orange bar just under the top bar (squeeze it and the back wheels drive)
    const bz = g.z + 0.03, by = g.y - 0.045;
    p.bar([-g.x, by, bz], [g.x, by, bz], 0.008, ORANGE);
    for (const sx of [-1, 1]) p.bar([sx * g.x, by, bz], [sx * (g.x + 0.07), g.y - 0.1, g.z + 0.06], 0.007, ORANGE);
  });
}

// --------------------------------------------------------------------------------------------------------- helpers

function mesh(geometry: THREE.BufferGeometry): THREE.Mesh {
  return new THREE.Mesh(geometry, MOWER_MATERIAL);
}

/** A rotary blade (a flat steel bar with its tips bent up a little), its middle on the spindle. */
function bladeMesh(length: number): THREE.Mesh {
  const p = new Parts();
  p.box(length * 0.8, 0.005, 0.045, STEEL, 0, 0, 0);
  for (const s of [-1, 1]) p.box(length * 0.1, 0.005, 0.045, STEEL, s * length * 0.45, 0.008, 0, 0, 0, s * 0.35);
  p.cyl(0.03, 0.02, BLACK, 0, 0.01, 0, 'y', 10);
  return mesh(p.build());
}

/** A wheel on the model at (x, y, z), turning as it rolls. */
function roller(root: THREE.Group, geometry: THREE.BufferGeometry, x: number, y: number, z: number, radius: number, gear: number): Roller {
  const m = mesh(geometry);
  m.position.set(x, y, z);
  root.add(m);
  return { obj: m, radius, gear };
}
