// ============================================================================
// parts.ts: BUILDING A MOWER FROM SHAPES, CHEAPLY.
//
// A mower is made of dozens of little shapes (a deck, wheels, tubes, an engine, a bag...). Drawn one by one that would
// be dozens of draw calls per mower, and a phone's graphics chip pays for each call far more than for each triangle.
// So the shapes of each RIGID PART (everything that moves together: the body, one wheel, the engine, the blade) are
// MERGED into one geometry, their colours painted onto its corners (vertex colours), and every part of every mower
// shares ONE material (`MOWER_MATERIAL`). A whole mower is then about 7 draws, whatever it is made of.
//
//   const p = new Parts();
//   p.box(0.5, 0.1, 0.6, RED, 0, 0.1, 0);          // a box: its size, colour, and where its middle is
//   p.cyl(0.1, 0.05, BLACK, 0, 0.1, 0, 'x');        // a cylinder (radius, length) lying along x
//   p.bar([x, y, z], [x, y, z], 0.012, STEEL);       // a round tube from one point to another
//   const geometry = p.build();                      // all of them as one
//
// Sizes are metres in the mower's own frame (+z the way it is pushed, x across, y up), as mower.ts's reel mower.
// ============================================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** The one material every mower part shares: its colours come from the geometry (vertex colours). */
export const MOWER_MATERIAL = new THREE.MeshLambertMaterial({ vertexColors: true });

/**
 * The one see-through material (the Cloud Nine's cab, the pickup's windows): tinted glass, shared by every model that
 * has windows, so all the glass on screen is one kind of draw. (Never disposed with a model: it is shared.)
 */
export const GLASS_MATERIAL = new THREE.MeshLambertMaterial({ color: '#9fc4d6', transparent: true, opacity: 0.32, depthWrite: false });

/** Which way a cylinder lies. */
export type Axis = 'x' | 'y' | 'z';

// (scratch objects, reused: building happens once per mower, but there is no need to make garbage)
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const s = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const col = new THREE.Color();

export class Parts {
  private readonly pieces: THREE.BufferGeometry[] = [];

  /** Any geometry, painted one colour, turned by (rx, ry, rz) and moved so its middle is at (x, y, z). */
  add(g: THREE.BufferGeometry, color: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    q.setFromEuler(e.set(rx, ry, rz));
    return this.addWith(g, color, m4.compose(v.set(x, y, z), q, s));
  }

  /** A box w (across) x h (up) x d (along) metres. */
  box(w: number, h: number, d: number, color: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }

  /** A cylinder of radius r and length len lying along `axis` (rTop: a cone's other end; segments: how round). */
  cyl(r: number, len: number, color: string, x: number, y: number, z: number, axis: Axis = 'y', segments = 14, rTop = r): this {
    const g = new THREE.CylinderGeometry(rTop, r, len, segments);
    return this.add(g, color, x, y, z, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? -Math.PI / 2 : 0);
  }

  /** A round tube of radius r from a to b (handles, axles, the pull cord). */
  bar(a: readonly [number, number, number], b: readonly [number, number, number], r: number, color: string, segments = 8): this {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
    const len = from.distanceTo(to);
    q.setFromUnitVectors(UP, to.clone().sub(from).normalize());
    m4.compose(from.add(to).multiplyScalar(0.5), q, s);
    return this.addWith(new THREE.CylinderGeometry(r, r, len, segments), color, m4);
  }

  /** A squashed ball (an engine's dome, a knob): radius r, scaled by (sx, sy, sz). */
  ball(r: number, color: string, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, segments = 12): this {
    const g = new THREE.SphereGeometry(r, segments, Math.max(4, segments >> 1));
    g.scale(sx, sy, sz);
    return this.add(g, color, x, y, z);
  }

  /** Every shape so far as ONE geometry (the shapes' own geometries are let go). */
  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.pieces, false);
    for (const p of this.pieces) p.dispose();
    this.pieces.length = 0;
    if (!merged) throw new Error('parts.ts: shapes could not be merged');
    merged.computeBoundingSphere();
    return merged;
  }

  private addWith(g: THREE.BufferGeometry, color: string, matrix: THREE.Matrix4): this {
    // (only where, which way it faces and its colour: no texture coordinates, so every piece merges with every other)
    g.deleteAttribute('uv');
    if (!g.index) throw new Error('parts.ts: shapes must be indexed');
    g.applyMatrix4(matrix);
    col.set(color);
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.pieces.push(g);
    return this;
  }
}

/** A wheel (tyre, hub and two spokes, so it is seen to turn), centred on (0, 0, 0), its axle along x. */
export function wheelGeometry(r: number, width: number, tyre: string, hub: string, spoke: string): THREE.BufferGeometry {
  const p = new Parts();
  p.cyl(r, width, tyre, 0, 0, 0, 'x', 18);
  p.cyl(r * 0.62, width + 0.006, hub, 0, 0, 0, 'x', 12);
  // (the spokes stand a little proud of both faces of the hub: a cross that is seen to turn as it rolls)
  p.box(width + 0.012, r * 1.15, r * 0.16, spoke, 0, 0, 0);
  p.box(width + 0.012, r * 0.16, r * 1.15, spoke, 0, 0, 0);
  return p.build();
}
