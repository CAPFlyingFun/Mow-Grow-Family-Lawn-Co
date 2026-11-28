// ============================================================================
// shed.ts: A STAND-IN TOOL SHED, so the shop's SHED prompt has something to stand by until stream D builds the
// couple's home (DEVELOPMENT_PLAN.md D: GDM's `world/home` for their house near the water). A small wooden garden shed
// (2 m wide, 1.6 m deep, 2.2 m to the ridge) with a door, from shapes, as one merged mesh (one draw: parts.ts).
// Its own frame: the door's middle at (0, 0, 0) on the ground, the door facing +z (turn it with the shed's yaw), the
// shed behind it (-z). Once D's home has a shed, this goes, and index.ts's `shed` option points at D's door instead.
// ============================================================================
import * as THREE from 'three';
import { MOWER_MATERIAL, Parts } from './parts';

export function shedStandIn(): THREE.Mesh {
  const WOOD = '#8a6a48', TRIM = '#e9e2d0', ROOF = '#4b5560', DOOR = '#6d5238';
  const W = 2, D = 1.6, H = 1.8;
  const p = new Parts();
  // the walls (a box), the floor's edge, the corner trim
  p.box(W, H, D, WOOD, 0, H / 2, -D / 2);
  p.box(W + 0.06, 0.1, D + 0.06, TRIM, 0, 0.05, -D / 2);
  for (const sx of [-1, 1]) for (const sz of [0, -D]) p.box(0.06, H, 0.06, TRIM, sx * W / 2, H / 2, sz);
  // the roof: two sloping boards meeting at a ridge along x
  const slope = Math.atan2(0.4, D / 2), len = Math.hypot(0.4, D / 2) + 0.12;
  for (const s of [-1, 1]) p.box(W + 0.2, 0.05, len, ROOF, 0, H + 0.2, -D / 2 + s * (D / 4 + 0.03), s * slope);
  // the gable ends, front and back: the triangle under the roof filled with three boards, each shorter than the one below
  for (const z of [0.001, -D - 0.001]) for (let k = 0; k < 3; k++) p.box(W * (0.8 - k * 0.27), 0.13, 0.04, WOOD, 0, H + 0.065 + k * 0.13, z);
  // the double door, its frame and handle
  p.box(1.1, 1.6, 0.04, DOOR, 0, 0.85, 0.02);
  p.box(0.03, 1.6, 0.05, TRIM, 0, 0.85, 0.03);
  p.box(1.2, 0.06, 0.05, TRIM, 0, 1.68, 0.03);
  for (const sx of [-1, 1]) p.box(0.06, 1.66, 0.05, TRIM, sx * 0.58, 0.85, 0.03);
  p.cyl(0.02, 0.06, '#c9ccd0', 0.08, 0.9, 0.06, 'z', 8);
  return new THREE.Mesh(p.build(), MOWER_MATERIAL);
}
