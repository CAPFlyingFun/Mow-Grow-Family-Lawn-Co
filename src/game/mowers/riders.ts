// ============================================================================
// riders.ts: THE MOWERS YOU RIDE (and the robot), made from shapes, as builders.ts makes the walk-behinds (Phase 2,
// 2026-11-28: DEVELOPMENT_PLAN.md B, "Riding mowers driven").
//
//   tractor      a 42" lawn tractor: the first one you sit on. A long hood over the engine at the front, a steering
//                wheel, footboards either side, a high-backed seat over the big back tyres, the deck slung underneath
//                between the axles. Steers like a car (its front wheels turn).
//   zeroTurn     a 52" zero-turn: two big drive tyres at the back, two swivel casters at the front, the deck out between
//                them, the seat over the drive tyres with the engine behind it, and two LAP LEVERS: push both forward to
//                go, one forward and one back to spin on the spot (riding.ts).
//   zeroTurn72   the same, bigger: a 72" deck, bigger tyres (late game: parks and fields)
//   cloudNine    Joshua's Cloud Nine: a 60" zero-turn under a glass cab with a roof air-conditioner, the cool quiet
//                one Kimberly can still ride to 36 weeks (GAME_DESIGN.md 3)
//   standOn      a 54" stand-on: the rider STANDS on a platform at the back, two levers at their waist in front
//                (counted as riding for her weeks: Joshua, 2026-11-28)
//   robot        a little robot mower: a shell on four small wheels, nobody rides it (riding.ts `RobotMower` follows a
//                path by itself)
//   batwing      a compact farm tractor towing a 15-foot, three-part deck: the middle one behind it, a folding wing
//                each side (fold them up to travel)
//
// HOW THEY ARE SAT ON: GDM's bodies sit down onto a seat that is SEAT_TOP over the floor they stand on, SEAT_BACK behind
// where they stood (GDM homeBlocks.ts SEAT_TOP 0.505 m, homeLayout.ts SEAT_BACK 0.37 m: their own `seatFor()`), with their
// feet staying where they stood. So each seat here is built with its FOOTREST exactly SEAT_TOP below and SEAT_BACK ahead
// of where the hips rest: then they sit on the cushion with their feet on the footboards, as on a real tractor.
//
// Sizes are the real machines' (a 42" tractor is about 1.75 m long, 20" back tyres; a 52" zero-turn about 2 m long,
// 22" drive tyres; a 15-foot batwing 4.6 m across). Each model's own frame: +z ahead, x across (+x the rider's left),
// y up, the machine's middle on the ground at (0, 0, 0). Draws: the body and the engine one mesh each, each wheel one,
// the steering wheel or each lever one (no blades drawn: under a riding deck they are never seen). 7-9 draws a mower.
// ============================================================================
import * as THREE from 'three';
import { GLASS_MATERIAL, MOWER_MATERIAL, Parts, wheelGeometry } from './parts';
import { BASE_GRIP, type ModelParts, type RideParts, type RideSpec, type Roller } from './model';
import type { MowerKind } from './specs';

/** GDM's seat: the hips rest this far over the floor the feet are on, and this far behind where they stood (metres). */
export const SEAT_TOP = 0.505;
export const SEAT_BACK = 0.37;

/** The kinds built here (builders.ts sends them on). */
export const RIDER_IDS: ReadonlySet<string> = new Set(['tractor', 'zeroTurn', 'zeroTurn72', 'cloudNine', 'standOn', 'robot', 'batwing']);

const STEEL = '#b9c0c6', BLACK = '#1b1d20', GREY = '#6b7078', DARK = '#2a2c30', SEAT = '#25272b';

export function buildRider(kind: MowerKind): ModelParts {
  switch (kind.id) {
    case 'tractor': return tractor();
    case 'zeroTurn': return zeroTurn({ deck: 1.32, rearR: 0.29, wx: 0.5, body: '#c9572a', deckColour: '#3a3d42', length: 2.0 });
    case 'zeroTurn72': return zeroTurn({ deck: 1.83, rearR: 0.33, wx: 0.62, body: '#2d6a3e', deckColour: '#34373c', length: 2.25 });
    case 'cloudNine': return zeroTurn({ deck: 1.52, rearR: 0.31, wx: 0.56, body: '#e9edf0', deckColour: '#5a6f86', length: 2.15, cab: true });
    case 'standOn': return standOn();
    case 'robot': return robot();
    case 'batwing': return batwing();
    default: return tractor();
  }
}

// ------------------------------------------------------------------------------------------------------ the tractor

function tractor(): ModelParts {
  const RED = '#b02a24', CREAM = '#efe6cf';
  const root = new THREE.Group();
  const left: Roller[] = [], right: Roller[] = [];
  // the wheels: 20" turf tyres at the back, 15" at the front (each front one turns to steer: its mesh turns round y)
  const RR = 0.255, FR = 0.19, RZ = -0.45, FZ = 0.72;
  const rear = wheelGeometry(RR, 0.2, BLACK, CREAM, RED), front = wheelGeometry(FR, 0.15, BLACK, CREAM, RED);
  left.push(wheel(root, rear, 0.41, RR, RZ, RR)); right.push(wheel(root, rear, -0.41, RR, RZ, RR));
  const fl = wheel(root, front, 0.36, FR, FZ, FR), fr = wheel(root, front, -0.36, FR, FZ, FR);
  left.push(fl); right.push(fr);
  const p = new Parts();
  // the frame, the front axle, the rear transaxle
  for (const sx of [-1, 1]) p.box(0.06, 0.1, 1.45, DARK, sx * 0.2, 0.3, 0.12);
  p.box(0.66, 0.06, 0.08, DARK, 0, FR, FZ);
  p.box(0.42, 0.2, 0.25, BLACK, 0, RR + 0.02, RZ);
  // the deck under it, between the axles, its discharge chute out to the right (-x), the belt cover
  p.box(1.07, 0.12, 0.62, '#3a3d42', 0, 0.15, 0.12);
  p.cyl(0.06, 1.07, '#3a3d42', 0, 0.15, 0.43, 'x', 10);
  p.box(0.2, 0.07, 0.3, BLACK, -0.62, 0.14, 0.08, 0, 0, -0.25);
  p.box(0.5, 0.04, 0.3, '#3a3d42', 0, 0.24, 0.12);
  // the footboards, either side, their tops SEAT_TOP under the hips and reaching SEAT_BACK ahead of them (see the header)
  const hips: [number, number, number] = [0, 0.8, -0.32];
  const floorY = hips[1] - SEAT_TOP, floorZ = hips[2] + SEAT_BACK;
  for (const sx of [-1, 1]) {
    p.box(0.22, 0.03, 0.55, BLACK, sx * 0.3, floorY - 0.015, floorZ);
    p.box(0.22, 0.02, 0.52, GREY, sx * 0.3, floorY + 0.002, floorZ); // (the rubber mat's ribs, a shade lighter)
  }
  // the body: the pan under the seat, the rear fenders over the tyres, the hitch plate
  p.box(0.62, 0.08, 0.5, RED, 0, 0.62, RZ + 0.05);
  for (const sx of [-1, 1]) {
    p.box(0.22, 0.04, 0.6, RED, sx * 0.41, 0.6, RZ);
    p.box(0.04, 0.2, 0.55, RED, sx * 0.52, 0.5, RZ);
  }
  p.box(0.2, 0.12, 0.04, DARK, 0, 0.3, RZ - 0.28);
  // the seat: cushion, backrest, the lever by it (the deck's height)
  p.box(0.44, 0.08, 0.4, SEAT, 0, hips[1] - 0.04, hips[2] + 0.02);
  p.box(0.42, 0.36, 0.08, SEAT, 0, hips[1] + 0.16, hips[2] - 0.2, -0.15);
  p.box(0.03, 0.22, 0.03, GREY, 0.3, 0.72, -0.05, 0.3);
  p.ball(0.025, BLACK, 0.3, 0.83, -0.02);
  // the dash (the steering column comes out of it), the key, the throttle
  p.box(0.4, 0.3, 0.2, RED, 0, 0.62, 0.22);
  p.box(0.36, 0.04, 0.22, BLACK, 0, 0.78, 0.2, -0.4);
  p.cyl(0.03, 0.4, DARK, 0, 0.88, 0.17, 'z', 10);
  root.add(mesh(p.build()));
  // the hood over the engine (its own mesh: it shakes a little while it runs), the grille, the headlights
  const e = new Parts();
  e.box(0.5, 0.42, 0.72, RED, 0, 0.54, 0.62);
  e.cyl(0.25, 0.72, RED, 0, 0.75, 0.62, 'z', 14);
  e.box(0.44, 0.34, 0.03, BLACK, 0, 0.55, 0.99);
  for (const sx of [-1, 1]) e.box(0.08, 0.05, 0.02, '#fff6c8', sx * 0.15, 0.68, 1.0);
  e.box(0.02, 0.36, 0.7, BLACK, 0.255, 0.55, 0.62); // (the side vents)
  e.box(0.02, 0.36, 0.7, BLACK, -0.255, 0.55, 0.62);
  const engine = mesh(e.build());
  root.add(engine);
  // the steering wheel, on its column (riding.ts turns it with the front wheels)
  const spec: RideSpec = {
    steering: 'wheel', stance: 'sit', seat: hips,
    wheel: { centre: [0, 1.0, 0.16], radius: 0.18, rim: 0.016, tilt: 0.95, lock: 1.6 },
    door: [0.85, -0.2], wheelbase: FZ - RZ, track: 0.82, deckZ: 0.12, deckWidth: 1.07, length: 1.75, width: 1.2,
  };
  const steer = steeringWheel(root, spec, DARK, BLACK);
  // (the column, from the dash up to the wheel's hub)
  const c = new Parts();
  c.bar([0, 0.8, 0.24], [spec.wheel!.centre[0], spec.wheel!.centre[1], spec.wheel!.centre[2]], 0.02, DARK);
  root.add(mesh(c.build()));
  const ride: RideParts = { spec, steerPivots: [fl.obj, fr.obj], casters: [], wheel: steer, leftWheels: left, rightWheels: right };
  return { root, rollers: [...left, ...right], engine, grip: BASE_GRIP, ride };
}

// ---------------------------------------------------------------------------------------------- the zero-turns

interface ZeroTurnLook { deck: number; rearR: number; wx: number; body: string; deckColour: string; length: number; cab?: boolean }

function zeroTurn(look: ZeroTurnLook): ModelParts {
  const root = new THREE.Group();
  const left: Roller[] = [], right: Roller[] = [];
  const RR = look.rearR, RZ = -0.45, CR = 0.14, CZ = 0.62 + look.deck * 0.12, CX = look.wx - 0.08;
  const rear = wheelGeometry(RR, 0.26, BLACK, GREY, look.body);
  left.push(wheel(root, rear, look.wx, RR, RZ, RR)); right.push(wheel(root, rear, -look.wx, RR, RZ, RR));
  // the casters: each its wheel on a fork that swivels (the wheel mesh turns round y to swivel, round x to roll)
  const caster = wheelGeometry(CR, 0.1, BLACK, GREY, STEEL);
  const cl = wheel(root, caster, CX, CR, CZ, CR), cr = wheel(root, caster, -CX, CR, CZ, CR);
  left.push(cl); right.push(cr);
  const p = new Parts();
  // the frame rails, the front cross tube with the caster forks' heads
  for (const sx of [-1, 1]) p.box(0.08, 0.1, 1.5, DARK, sx * 0.3, 0.36, 0.0);
  p.bar([-CX, 0.44, CZ], [CX, 0.44, CZ], 0.035, DARK);
  for (const sx of [-1, 1]) {
    p.cyl(0.035, 0.12, DARK, sx * CX, 0.4, CZ, 'y', 10);
    p.box(0.02, 0.2, 0.05, DARK, sx * CX + 0.065, CR + 0.06, CZ); // (the fork's legs, either side of the caster)
    p.box(0.02, 0.2, 0.05, DARK, sx * CX - 0.065, CR + 0.06, CZ);
  }
  // the deck out in front, between the casters and the tyres, its chute out to the right (-x)
  const DZ = 0.3;
  p.box(look.deck, 0.13, 0.7, look.deckColour, 0, 0.17, DZ);
  p.cyl(0.065, look.deck, look.deckColour, 0, 0.17, DZ + 0.35, 'x', 10);
  p.box(0.24, 0.08, 0.34, BLACK, -look.deck / 2 - 0.1, 0.15, DZ - 0.05, 0, 0, -0.25);
  p.box(look.deck * 0.7, 0.04, 0.45, DARK, 0, 0.26, DZ);
  // the footplate, its top SEAT_TOP under the hips, reaching SEAT_BACK ahead of them
  const hips: [number, number, number] = [0, 0.82, -0.32];
  const floorY = hips[1] - SEAT_TOP, floorZ = hips[2] + SEAT_BACK;
  p.box(0.6, 0.03, 0.5, BLACK, 0, floorY - 0.015, floorZ + 0.05);
  // the seat over the drive tyres: its pan, the cushion, the high back, the fenders with the fuel tanks over each tyre
  p.box(0.6, 0.1, 0.5, look.body, 0, 0.6, -0.35);
  p.box(0.48, 0.09, 0.44, SEAT, 0, hips[1] - 0.045, hips[2] + 0.02);
  p.box(0.46, 0.45, 0.09, SEAT, 0, hips[1] + 0.2, hips[2] - 0.22, -0.12);
  for (const sx of [-1, 1]) {
    p.box(0.3, 0.04, 0.68, look.body, sx * look.wx, RR * 2 + 0.06, RZ);
    p.box(0.16, 0.14, 0.32, BLACK, sx * (look.wx - 0.06), RR * 2 + 0.15, RZ);           // the fuel tank
    p.cyl(0.03, 0.03, '#e0b000', sx * (look.wx - 0.06), RR * 2 + 0.235, RZ + 0.08, 'y', 10);
    p.box(0.22, 0.3, 0.3, look.body, sx * 0.35, 0.62, -0.32);                             // the lever towers by the seat
  }
  // the roll bar behind the seat (folded up), the hydro pumps under it
  for (const sx of [-1, 1]) p.bar([sx * 0.42, 0.62, -0.72], [sx * 0.42, 1.55, -0.78], 0.03, DARK);
  p.bar([-0.42, 1.55, -0.78], [0.42, 1.55, -0.78], 0.03, DARK);
  for (const sx of [-1, 1]) p.box(0.14, 0.16, 0.16, BLACK, sx * 0.17, 0.34, RZ);
  // THE CLOUD NINE'S CAB: four posts, a roof, the air conditioner on top, a door frame on the left (its glass: one mesh)
  if (look.cab) {
    const CY = 1.95, front = 0.35, back = -0.82, half = 0.55;
    for (const sx of [-1, 1]) for (const z of [front, back]) p.bar([sx * half, 0.6, z], [sx * half, CY, z], 0.025, '#3b4652');
    p.box(half * 2 + 0.12, 0.08, front - back + 0.14, '#f4f6f8', 0, CY + 0.04, (front + back) / 2);
    p.box(0.7, 0.18, 0.55, '#d9dee3', 0, CY + 0.17, (front + back) / 2 - 0.05);              // the AC unit
    for (let k = 0; k < 4; k++) p.box(0.6, 0.012, 0.02, GREY, 0, CY + 0.2, -0.45 + k * 0.08); // its vents
    p.box(0.04, 0.04, 0.5, '#3b4652', half, 1.15, (front + back) / 2 + 0.05);                 // the door's handle rail
    const g = new Parts();
    g.box(half * 2, CY - 0.62, 0.012, '#ffffff', 0, (CY + 0.62) / 2, front);                  // windscreen
    g.box(half * 2, CY - 0.62, 0.012, '#ffffff', 0, (CY + 0.62) / 2, back);
    for (const sx of [-1, 1]) g.box(0.012, CY - 0.62, front - back, '#ffffff', sx * half, (CY + 0.62) / 2, (front + back) / 2);
    const glass = new THREE.Mesh(g.build(), GLASS_MATERIAL);
    glass.renderOrder = 2; // (drawn after what is inside it)
    root.add(glass);
  }
  root.add(mesh(p.build()));
  // the engine behind the seat (its own mesh: it shakes), its air filter and muffler
  const e = new Parts();
  e.box(0.5, 0.32, 0.36, '#202225', 0, 0.66, -0.88);
  e.box(0.44, 0.1, 0.3, look.body, 0, 0.87, -0.88);
  e.cyl(0.08, 0.09, BLACK, 0.12, 0.96, -0.86, 'y', 12);
  e.cyl(0.05, 0.3, GREY, -0.2, 0.6, -1.08, 'x', 10);
  const engine = mesh(e.build());
  root.add(engine);
  // the two lap levers (riding.ts swings them forward and back)
  const spec: RideSpec = {
    steering: 'levers', stance: 'sit', seat: hips,
    levers: { grip: [0.19, 0.96, 0.03], half: 0.07, radius: 0.017, pivot: [0.62, -0.32] },
    door: [look.wx + 0.55, -0.2], wheelbase: CZ - RZ, track: look.wx * 2, deckZ: DZ, deckWidth: look.deck,
    length: look.length, width: look.deck + 0.3,
  };
  const levers = lapLevers(root, spec, DARK, BLACK);
  const ride: RideParts = { spec, steerPivots: [], casters: [cl.obj, cr.obj], levers, leftWheels: left, rightWheels: right };
  return { root, rollers: [...left, ...right], engine, grip: BASE_GRIP, ride };
}

// ------------------------------------------------------------------------------------------------------ the stand-on

function standOn(): ModelParts {
  const BODY = '#e2b21a';
  const root = new THREE.Group();
  const left: Roller[] = [], right: Roller[] = [];
  const RR = 0.27, RZ = -0.3, CR = 0.13, CZ = 0.82, WX = 0.5;
  const rear = wheelGeometry(RR, 0.25, BLACK, GREY, BODY);
  left.push(wheel(root, rear, WX, RR, RZ, RR)); right.push(wheel(root, rear, -WX, RR, RZ, RR));
  const caster = wheelGeometry(CR, 0.1, BLACK, GREY, STEEL);
  const cl = wheel(root, caster, 0.5, CR, CZ, CR), cr = wheel(root, caster, -0.5, CR, CZ, CR);
  left.push(cl); right.push(cr);
  const p = new Parts();
  for (const sx of [-1, 1]) p.box(0.08, 0.1, 1.5, DARK, sx * 0.3, 0.35, 0.1);
  p.bar([-0.5, 0.42, CZ], [0.5, 0.42, CZ], 0.035, DARK);
  for (const sx of [-1, 1]) for (const ox of [-0.065, 0.065]) p.box(0.02, 0.2, 0.05, DARK, sx * 0.5 + ox, CR + 0.06, CZ);
  // the 54" deck, its chute
  const DZ = 0.4, DW = 1.37;
  p.box(DW, 0.13, 0.7, '#3a3d42', 0, 0.17, DZ);
  p.cyl(0.065, DW, '#3a3d42', 0, 0.17, DZ + 0.35, 'x', 10);
  p.box(0.24, 0.08, 0.34, BLACK, -DW / 2 - 0.1, 0.15, DZ - 0.05, 0, 0, -0.25);
  // THE PLATFORM at the back, between and behind the drive tyres: they stand on it (its top 0.28 m up), with a thigh pad
  // in front of them, the engine under the control tower before that
  const PY = 0.28, PZ = -0.66;
  p.box(0.62, 0.04, 0.42, BLACK, 0, PY - 0.02, PZ);
  p.box(0.6, 0.012, 0.4, GREY, 0, PY + 0.004, PZ);
  p.box(0.5, 0.18, 0.08, SEAT, 0, 0.92, -0.3);                                   // the thigh pad
  for (const sx of [-1, 1]) {
    p.box(0.28, 0.04, 0.62, BODY, sx * WX, RR * 2 + 0.06, RZ);                   // fenders
    p.box(0.15, 0.12, 0.3, BLACK, sx * (WX - 0.06), RR * 2 + 0.14, RZ + 0.05);   // fuel tanks
  }
  // the control tower: two posts up from the frame to the handle bar, the dash between them
  for (const sx of [-1, 1]) p.bar([sx * 0.26, 0.45, -0.05], [sx * 0.3, 1.36, -0.24], 0.022, DARK);
  p.bar([-0.32, 1.36, -0.24], [0.32, 1.36, -0.24], 0.022, DARK);
  p.box(0.4, 0.12, 0.18, BODY, 0, 1.2, -0.17, 0.5);
  root.add(mesh(p.build()));
  const e = new Parts();
  e.box(0.48, 0.3, 0.36, '#202225', 0, 0.62, -0.05);
  e.box(0.44, 0.08, 0.32, BODY, 0, 0.8, -0.05);
  e.cyl(0.07, 0.08, BLACK, -0.12, 0.88, -0.02, 'y', 12);
  const engine = mesh(e.build());
  root.add(engine);
  // its levers: their grips on the walk-behinds' grip spots for where the feet are (1.05 m up, 0.32 m ahead of the feet:
  // model.ts BASE_GRIP with HANDLE_REACH), so the arms reach them as they reach a push mower's handle
  const feet: [number, number, number] = [0, PY, PZ + 0.04];
  const spec: RideSpec = {
    steering: 'levers', stance: 'stand', seat: feet,
    levers: { grip: [0.2, PY + BASE_GRIP.y, feet[2] + (1.1 + BASE_GRIP.z)], half: 0.06, radius: 0.017, pivot: [1.05, -0.2] },
    door: [0, -1.25], wheelbase: CZ - RZ, track: WX * 2, deckZ: DZ, deckWidth: DW, length: 1.95, width: DW + 0.3,
  };
  const levers = lapLevers(root, spec, DARK, BLACK);
  const ride: RideParts = { spec, steerPivots: [], casters: [cl.obj, cr.obj], levers, leftWheels: left, rightWheels: right };
  return { root, rollers: [...left, ...right], engine, grip: BASE_GRIP, ride };
}

// ---------------------------------------------------------------------------------------------------------- the robot

function robot(): ModelParts {
  const SHELL = '#e9ecef', TRIM = '#2f8a3a';
  const root = new THREE.Group();
  const rollers: Roller[] = [];
  const R = 0.1;
  const geo = wheelGeometry(R, 0.06, BLACK, '#3a3d42', TRIM);
  for (const sx of [-1, 1]) {
    rollers.push(wheel(root, geo, sx * 0.24, R, -0.14, R));
    rollers.push(wheel(root, wheelGeometry(0.06, 0.04, BLACK, '#3a3d42', TRIM), sx * 0.2, 0.06, 0.2, 0.06));
  }
  const p = new Parts();
  p.box(0.46, 0.08, 0.62, '#3a3d42', 0, 0.1, 0.02);                    // the chassis
  p.ball(0.33, SHELL, 0, 0.13, 0.02, 0.78, 0.36, 1.0, 18);             // the domed shell
  p.box(0.5, 0.03, 0.66, TRIM, 0, 0.12, 0.02);                          // its green bumper strip
  p.cyl(0.07, 0.03, '#1b1d20', 0, 0.255, -0.05, 'y', 14);               // the stop button
  p.cyl(0.05, 0.012, '#d33a2c', 0, 0.275, -0.05, 'y', 14);
  p.box(0.12, 0.012, 0.05, '#1b1d20', 0, 0.245, 0.14);                  // the screen
  p.cyl(0.008, 0.08, '#1b1d20', -0.12, 0.29, -0.15, 'y', 6);            // the GPS antenna
  p.ball(0.015, '#7cff6a', -0.12, 0.34, -0.15);
  root.add(mesh(p.build()));
  return { root, rollers, grip: BASE_GRIP };
}

// -------------------------------------------------------------------------------------------------------- the batwing

function batwing(): ModelParts {
  const GREEN = '#2f6f3a', ORANGE = '#e57a1e';
  const root = new THREE.Group();
  const left: Roller[] = [], right: Roller[] = [];
  // a compact tractor: big lugged back tyres, smaller front ones that steer
  const RR = 0.55, FR = 0.36, RZ = -0.55, FZ = 1.25;
  const rear = wheelGeometry(RR, 0.32, BLACK, ORANGE, BLACK), front = wheelGeometry(FR, 0.22, BLACK, ORANGE, BLACK);
  left.push(wheel(root, rear, 0.72, RR, RZ, RR)); right.push(wheel(root, rear, -0.72, RR, RZ, RR));
  const fl = wheel(root, front, 0.62, FR, FZ, FR), fr = wheel(root, front, -0.62, FR, FZ, FR);
  left.push(fl); right.push(fr);
  const p = new Parts();
  p.box(0.5, 0.4, 2.0, DARK, 0, 0.6, 0.35);                              // the frame and transmission
  p.box(1.3, 0.1, 0.12, DARK, 0, FR, FZ);                                // the front axle
  // the operator's platform (its top SEAT_TOP under the hips), the fenders, the seat, the roll bar
  const hips: [number, number, number] = [0, 1.36, -0.42];
  const floorY = hips[1] - SEAT_TOP, floorZ = hips[2] + SEAT_BACK;
  p.box(1.0, 0.04, 0.6, BLACK, 0, floorY - 0.02, floorZ);
  for (const sx of [-1, 1]) {
    p.box(0.4, 0.05, 1.0, ORANGE, sx * 0.72, RR * 2 + 0.06, RZ);
    p.box(0.05, 0.4, 0.9, ORANGE, sx * 0.52, RR * 2 - 0.12, RZ);
  }
  p.box(0.5, 0.1, 0.44, SEAT, 0, hips[1] - 0.05, hips[2] + 0.02);
  p.box(0.5, 0.45, 0.1, SEAT, 0, hips[1] + 0.2, hips[2] - 0.22, -0.12);
  for (const sx of [-1, 1]) p.bar([sx * 0.55, RR * 2 + 0.08, -0.9], [sx * 0.55, 2.35, -0.9], 0.04, DARK);
  p.bar([-0.55, 2.35, -0.9], [0.55, 2.35, -0.9], 0.04, DARK);
  // the dash and the steering column
  p.box(0.5, 0.5, 0.3, GREEN, 0, 1.15, 0.28);
  p.bar([0, 1.4, 0.24], [0, 1.6, 0.12], 0.03, DARK);
  // THE BATWING DECK behind: the hitch and tongue, the middle deck (1.7 m) on its own wheels, the gearbox
  const DZ = -2.45;
  p.box(0.12, 0.12, 1.6, DARK, 0, 0.55, -1.55);
  p.box(1.7, 0.2, 1.5, ORANGE, 0, 0.3, DZ);
  p.box(0.4, 0.3, 0.3, DARK, 0, 0.55, DZ + 0.3);
  for (const sx of [-1, 1]) p.cyl(0.18, 0.15, BLACK, sx * 0.6, 0.18, DZ - 0.85, 'x', 12);
  root.add(mesh(p.build()));
  // the hood over the engine (shakes), the grille, the exhaust stack
  const e = new Parts();
  e.box(0.62, 0.7, 1.15, GREEN, 0, 1.0, 1.05);
  e.box(0.56, 0.6, 0.03, BLACK, 0, 0.95, 1.63);
  e.cyl(0.04, 0.6, BLACK, 0.2, 1.6, 0.7, 'y', 8);
  for (const sx of [-1, 1]) e.box(0.1, 0.06, 0.02, '#fff6c8', sx * 0.2, 1.24, 1.64);
  const engine = mesh(e.build());
  root.add(engine);
  // the two wings, hinged at the middle deck's sides (riding.ts / the integrator folds them: `foldWings`)
  const wings: THREE.Object3D[] = [];
  for (const sx of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(sx * 0.85, 0.4, DZ);
    const w = new Parts();
    w.box(1.45, 0.18, 1.4, ORANGE, sx * 0.725, -0.1, 0);
    w.cyl(0.16, 0.14, BLACK, sx * 1.2, -0.24, -0.75, 'x', 12);
    w.box(1.2, 0.05, 0.1, DARK, sx * 0.65, 0.05, 0.55);
    hinge.add(mesh(w.build()));
    root.add(hinge);
    wings.push(hinge);
  }
  const spec: RideSpec = {
    steering: 'wheel', stance: 'sit', seat: hips,
    wheel: { centre: [0, 1.66, 0.08], radius: 0.2, rim: 0.018, tilt: 0.75, lock: 2.2 },
    door: [1.25, -0.2], wheelbase: FZ - RZ, track: 1.44, deckZ: DZ, deckWidth: 4.6, length: 5.0, width: 4.6,
  };
  const steer = steeringWheel(root, spec, DARK, BLACK);
  const ride: RideParts = { spec, steerPivots: [fl.obj, fr.obj], casters: [], wheel: steer, leftWheels: left, rightWheels: right, wings: [wings[0], wings[1]] };
  return { root, rollers: [...left, ...right], engine, grip: BASE_GRIP, ride };
}

// --------------------------------------------------------------------------------------------------------- helpers

function mesh(geometry: THREE.BufferGeometry): THREE.Mesh {
  return new THREE.Mesh(geometry, MOWER_MATERIAL);
}

/**
 * A wheel at (x, y, z) that rolls round x and, if it steers or swivels, turns round y: one mesh, its turns in the order
 * Y then X (so it rolls about its own, turned axle).
 */
export function wheel(root: THREE.Object3D, geometry: THREE.BufferGeometry, x: number, y: number, z: number, radius: number): Roller {
  const m = mesh(geometry);
  m.position.set(x, y, z);
  m.rotation.order = 'YXZ';
  root.add(m);
  return { obj: m, radius, gear: 1 };
}

/**
 * A STEERING WHEEL (rim, three spokes, a hub) on a mount at the spec's wheel middle, tipped back by its tilt: the mount's
 * +z points along the column, up and back at the driver (rider.ts works out the hands from the returned spinning part).
 * The mount turns the wheel's flat (x, y) face to the driver: Rx(PI + tilt) takes its +z to (0, sin tilt, -cos tilt).
 */
export function steeringWheel(root: THREE.Object3D, spec: RideSpec, rimColour: string, hubColour: string): THREE.Object3D {
  const w = spec.wheel!;
  const mount = new THREE.Group();
  mount.position.set(w.centre[0], w.centre[1], w.centre[2]);
  mount.rotation.x = Math.PI + w.tilt;
  const p = new Parts();
  p.add(new THREE.TorusGeometry(w.radius, w.rim, 6, 22), rimColour, 0, 0, 0);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI; // (one spoke straight down to the driver's knees, two up the sides)
    p.bar([0, 0, 0], [Math.sin(a) * w.radius, -Math.cos(a) * w.radius, 0], 0.012, rimColour, 6);
  }
  p.cyl(0.04, 0.04, hubColour, 0, 0, 0.01, 'z', 12);
  const spin = mesh(p.build());
  mount.add(spin);
  root.add(mount);
  return spin;
}

/**
 * TWO LAP LEVERS: each rises from its pivot beside the seat, bends in, and ends in a grip across in front of the lap
 * (the left one at +x). Each lever is one mesh turned round x at its pivot (riding.ts: forward to go forward).
 */
export function lapLevers(root: THREE.Object3D, spec: RideSpec, tube: string, grip: string): [THREE.Object3D, THREE.Object3D] {
  const L = spec.levers!;
  const [py, pz] = L.pivot;
  const gy = L.grip[1] - py, gz = L.grip[2] - pz, gx = L.grip[0];
  const out: THREE.Object3D[] = [];
  for (const sx of [1, -1]) {
    const p = new Parts();
    const side = sx * (gx + L.half + 0.12);   // (the upright, outside the grip)
    p.bar([side, -0.05, 0], [side, gy * 0.75, gz * 0.75], 0.016, tube);
    p.bar([side, gy * 0.75, gz * 0.75], [sx * (gx + L.half + 0.02), gy, gz], 0.016, tube);
    p.ball(0.018, tube, side, gy * 0.75, gz * 0.75, 1, 1, 1, 8);
    p.bar([sx * (gx + L.half + 0.02), gy, gz], [sx * (gx - L.half - 0.02), gy, gz], 0.014, tube);
    p.cyl(L.radius, L.half * 2, grip, sx * gx, gy, gz, 'x', 10);
    const m = mesh(p.build());
    m.position.set(0, py, pz);
    root.add(m);
    out.push(m);
  }
  return [out[0], out[1]];
}
