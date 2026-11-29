// ============================================================================
// groundLift.ts: THINGS LAID ON THE GROUND (roads, driveways, beds) LIFTED A LITTLE MORE THE FURTHER THEY ARE FROM
// THE CAMERA (v0.10.6).
//
// Joshua's iPhone, 2026-11-28: green ground poking up through the street a little way down it. The ground is drawn
// with fewer points further from the camera (terrain/terrainView.ts: every metre near by, every 2 then 4 metres
// further out), so out there it bulges a few centimetres above the true 1 m ground; a road laid on the true ground,
// 7 cm up, lost to it in patches. Now each point of the road is raised by how far it is from the camera, on the
// graphics chip every frame: nothing under your feet, up to LIFT_MAX metres from LIFT_FROM on to LIFT_FULL (too
// little to see from where you stand, enough to stay above the simpler ground).
// ============================================================================
import type * as THREE from 'three';

/** No extra lift this close (metres), the most at this far and on, and how much that is (metres). */
const LIFT_FROM = 20, LIFT_FULL = 320, LIFT_MAX = 0.55;

/** Make `mat` lift its points with their distance from the camera (`key` names its compiled program). */
export function liftWithDistance(mat: THREE.Material, key: string): void {
  const before = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    // (how far this point is from the camera, across the ground; both in the drawn world's own metres)
    vec4 liftAt = modelMatrix * vec4(transformed, 1.0);
    float liftD = distance(liftAt.xz, cameraPosition.xz);
    transformed.y += clamp((liftD - ${LIFT_FROM.toFixed(1)}) / ${(LIFT_FULL - LIFT_FROM).toFixed(1)}, 0.0, 1.0) * ${LIFT_MAX.toFixed(2)};
  }`);
  };
  const keyBefore = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${keyBefore ? keyBefore() : ''}|lift:${key}`;
}
