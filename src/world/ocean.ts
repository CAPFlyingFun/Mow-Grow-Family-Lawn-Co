// ============================================================================
// ocean.ts: THE SEA round the island: a gentle rolling swell, ripples, sky
// glints, turquoise over the reef deepening to blue offshore, and surf at the
// beach.
//
// COPIED FROM Galaxy Defenders: Motherlands (Game/src/world/island/ocean.ts,
// 2026-11-27), which brought it over from Beyond Extinction (KauaiStreamScene.ts,
// tuned there in playtests on phones). What changed here (see SOURCES.md):
//   - our world's (0, 0) is the island grid's centre (GDM's is its arrival point),
//     so there is no origin to add;
//   - TWO shoreline pictures: the whole island (27 m a pixel) and Wailua alone at
//     2 m a pixel, from the 1 m lidar, so the sea meets the lidar's own beaches
//     exactly (both made by tools/terrain/bake_layers.py);
//   - the round grid reaches 90 km, so the sea goes to the horizon even from high up;
//   - its pictures are handed in already fetched (the loading screen counts them).
//
// THE MESH is a round grid centred on the camera (moved with it every frame):
// rings close together near the viewer, where the waves show, growing further
// apart far out, where the sea is just a flat sheet. Cheap on a phone.
//
// THE SHORELINE: each shoreline picture holds the ground's height near sea level
// (-8..+2 m); where the ground is above the water the sea is left out, and its
// depth colours it.
// ============================================================================
import * as THREE from 'three';

/** The sea's surface, metres (just under the 0 m line, which keeps the shoreline soft). */
export const WATER_Y = -0.4;

/** The swell: [direction x, direction z (one unit long), wavelength m, height m, speed rad/s]. Calm coast. */
const WAVES: readonly [number, number, number, number, number][] = [
  [1.0, 0.0, 118, 0.12, 0.82],
  [0.6, 0.8, 67, 0.07, 0.98],
  [-0.7593, 0.6508, 39, 0.04, 1.2],
];

/** The swell's height at a place and time, in the shader (written out from WAVES, so both always agree). */
function wavesGlsl(): string {
  let height = '', slope = '';
  for (const [dx, dz, length, amp, w] of WAVES) {
    const k = (2 * Math.PI) / length;
    const phase = `${k.toFixed(8)}*(${dx.toFixed(4)}*p.x+${dz.toFixed(4)}*p.y)-${w.toFixed(4)}*t`;
    height += `h+=${amp.toFixed(4)}*sin(${phase});`;
    slope += `g+=${(amp * k).toFixed(8)}*cos(${phase})*vec2(${dx.toFixed(4)},${dz.toFixed(4)});`;
  }
  return `float oceanH(vec2 p, float t){ float h=0.0; ${height} return h; }\nvec2 oceanGrad(vec2 p, float t){ vec2 g=vec2(0.0); ${slope} return g; }`;
}

/** The round grid: `rings` rings of `sectors` points, from r0 to rMax metres, each ring further out by the same ratio. */
function oceanGrid(rings: number, sectors: number, r0: number, rMax: number): THREE.BufferGeometry {
  const positions: number[] = [0, 0, 0];
  const ratio = Math.pow(rMax / r0, 1 / (rings - 1));
  for (let i = 0; i < rings; i++) {
    const r = r0 * Math.pow(ratio, i);
    for (let j = 0; j < sectors; j++) {
      const a = (j / sectors) * Math.PI * 2;
      positions.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < sectors; j++) index.push(0, 1 + ((j + 1) % sectors), 1 + j);
  for (let i = 0; i < rings - 1; i++) {
    const here = 1 + i * sectors, next = 1 + (i + 1) * sectors;
    for (let j = 0; j < sectors; j++) {
      const a = here + j, b = here + ((j + 1) % sectors), c = next + j, d = next + ((j + 1) % sectors);
      index.push(a, d, c, a, b, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** The pictures the sea needs, already fetched (main.ts loads them with the ground). */
export interface OceanPictures {
  /** the whole island's shoreline, and how wide the island square is (metres, centred on (0, 0)) */
  coast: ImageBitmap; islandSize: number;
  /** Wailua's sharp shoreline and its square: [west x, north z, size] */
  coastDetail: ImageBitmap; detailBox: [number, number, number];
  /** the ripples (a normal map) */
  ripples: ImageBitmap;
}

export interface Ocean {
  readonly mesh: THREE.Mesh;
  /** Every frame: the sea follows the camera, and its waves move on. */
  update(seconds: number, camera: THREE.Camera): void;
  /**
   * THE FLOATING ORIGIN (main.ts): the game spot drawn at the GPU's (0, 0) this frame. The sea is drawn shifted with
   * everything else; its waves, shores and ripples are worked out in game metres all the same (this added back).
   */
  readonly origin: THREE.Vector2;
}

export function createOcean(pics: OceanPictures): Ocean {
  const material = new THREE.MeshStandardMaterial({
    color: 0x1a6389,
    roughness: 0.18,
    metalness: 0.1,      // (low: a mirror would show the dark water under it, looking down into the deep)
    transparent: true,
    opacity: 0.58,       // clear in the shallows; made deeper with depth below
    side: THREE.DoubleSide,
    // the sea is pushed back a little in the depth test, so the flat wet sand at the waterline always wins over it
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 12,
  });
  const sky = new THREE.Color(0x9fc6df).convertSRGBToLinear();
  const heightPicture = (bmp: ImageBitmap) => {
    const t = new THREE.Texture(bmp);
    t.colorSpace = THREE.NoColorSpace; // (heights, not colours)
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.flipY = false; // (its first row is the north edge, as the shader reads it)
    t.needsUpdate = true;
    return t;
  };
  const uCoast = { value: heightPicture(pics.coast) };
  const uCoastD = { value: heightPicture(pics.coastDetail) };
  const ripples = new THREE.Texture(pics.ripples);
  ripples.colorSpace = THREE.NoColorSpace;
  ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
  ripples.needsUpdate = true;
  const uRipple = { value: ripples };
  const uTime = { value: 0 };
  const uOrigin = { value: new THREE.Vector2() };
  const [dx0, dz0, dSize] = pics.detailBox;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSky = { value: sky };
    shader.uniforms.uCoast = uCoast;
    shader.uniforms.uCoastD = uCoastD;
    shader.uniforms.uTime = uTime;
    shader.uniforms.uRipple = uRipple;
    shader.uniforms.uOrigin = uOrigin;
    // THE SWELL: each point raised by the sum of the waves, with its true slope for the light; faded out far away
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vOceanWpos;\nuniform float uTime;\nuniform vec2 uOrigin;\n${wavesGlsl()}\nfloat wH;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 wWp = (modelMatrix * vec4(position, 1.0)).xyz + vec3(uOrigin.x, 0.0, uOrigin.y);
        float wFade = 1.0 - smoothstep(180.0, 1400.0, length(wWp.xz - (cameraPosition.xz + uOrigin)));
        wH = oceanH(wWp.xz, uTime) * wFade;
        vec2 wG = oceanGrad(wWp.xz, uTime) * wFade;
        objectNormal = normalize(vec3(-wG.x, 1.0, -wG.y));`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n        transformed.y += wH;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n        vOceanWpos = (modelMatrix * vec4(transformed, 1.0)).xyz + vec3(uOrigin.x, 0.0, uOrigin.y);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uSky;
uniform sampler2D uCoast;
uniform sampler2D uCoastD;
uniform sampler2D uRipple;
uniform float uTime;
uniform vec2 uOrigin;
varying vec3 vOceanWpos;
mat2 rrot(float a){ float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }`)
      // RIPPLES: the ripple picture at four sizes, each turned a different odd angle so they never line up in a grid;
      // the fine ones fade out far away (no sparkle noise) and the finest only shows close up
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 wp = vOceanWpos.xz;
          float camD = distance(vOceanWpos, cameraPosition + vec3(uOrigin.x, 0.0, uOrigin.y));
          float farFade = 1.0 - smoothstep(300.0, 2600.0, camD);
          float nearAmp = 1.0 - smoothstep(3.0, 55.0, camD);
          vec3 rn = vec3(0.0);
          rn += (texture2D(uRipple, rrot(0.0) * wp / 17.3 + uTime * vec2(0.021, 0.013)).xyz - 0.5);
          rn += (texture2D(uRipple, rrot(2.1) * wp / 8.7 - uTime * vec2(0.017, 0.024)).xyz - 0.5) * (0.8 * farFade);
          rn += (texture2D(uRipple, rrot(4.3) * wp / 3.9 + uTime * vec2(0.032, -0.019)).xyz - 0.5) * (0.65 * farFade);
          rn += (texture2D(uRipple, rrot(1.2) * wp / 1.5 + uTime * vec2(-0.045, 0.05)).xyz - 0.5) * (0.7 * nearAmp);
          normal = normalize(normal + vec3(rn.x, 0.0, rn.y) * 0.55);
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          // THE SHORE: the ground's height near the sea (-8..+2 m), from Wailua's sharp picture where it has one,
          // else the whole island's. Close by the line is tight; far away it opens out over the shallow shelf.
          vec2 dUv = (vOceanWpos.xz - vec2(${dx0.toFixed(1)}, ${dz0.toFixed(1)})) / ${dSize.toFixed(1)};
          bool inDetail = dUv.x > 0.0 && dUv.x < 1.0 && dUv.y > 0.0 && dUv.y < 1.0;
          float enc = inDetail ? texture2D(uCoastD, dUv).r : texture2D(uCoast, vOceanWpos.xz / ${pics.islandSize.toFixed(1)} + 0.5).r;
          float ground = -8.0 + enc * 10.0;
          float camDist = distance(vOceanWpos, cameraPosition + vec3(uOrigin.x, 0.0, uOrigin.y));
          float f = clamp((camDist - 350.0) / 2650.0, 0.0, 1.0);
          float hiddenG = mix(-0.45, -2.8, f);
          float visibleG = mix(-0.9, -5.5, f);
          float t = clamp((ground - hiddenG) / (visibleG - hiddenG), 0.0, 1.0);
          diffuseColor.a *= t * t * (3.0 - 2.0 * t);
          if (diffuseColor.a < 0.01) discard;
          // DEPTH: teal over the reef, deep blue offshore
          float depth = clamp(-0.4 - ground, 0.0, 8.0);
          float shallow = 1.0 - smoothstep(0.3, 4.5, depth);
          diffuseColor.rgb = mix(vec3(0.008, 0.10, 0.26), vec3(0.020, 0.34, 0.42), shallow * shallow);
          // SURF at the beach, and the odd whitecap out at sea
          float surf = smoothstep(1.6, 0.15, depth);
          float surfN = texture2D(uRipple, vOceanWpos.xz / 6.0 + uTime * vec2(0.05, 0.03)).r;
          float foam = surf * smoothstep(0.60, 0.86, surfN);
          vec3 cn = texture2D(uRipple, vOceanWpos.xz / 14.0 - uTime * vec2(0.02, 0.028)).xyz * 2.0 - 1.0;
          foam = clamp(foam + smoothstep(0.55, 0.95, length(cn.xy)) * 0.45, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.95, 0.97), foam);
          // clear in the shallows, more solid with depth (never quite hiding the bottom), foam almost solid
          diffuseColor.a *= mix(1.0, 1.55, smoothstep(0.4, 5.5, depth));
          diffuseColor.a = min(diffuseColor.a, 0.82);
          diffuseColor.a = mix(diffuseColor.a, 0.95, foam);
        }`)
      // the sky's sheen on the water, strongest looking across it
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          float fres = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += uSky * min(fres, 0.85) * 0.5;
        }`);
  };
  material.customProgramCacheKey = () => 'mg-ocean';

  const mesh = new THREE.Mesh(oceanGrid(64, 96, 3, 90000), material);
  mesh.name = 'ocean';
  mesh.frustumCulled = false; // (it is always round the camera)
  mesh.renderOrder = -1;
  return {
    mesh,
    origin: uOrigin.value,
    update(seconds, camera) {
      uTime.value += seconds;
      mesh.position.set(camera.position.x, WATER_Y, camera.position.z);
    },
  };
}
