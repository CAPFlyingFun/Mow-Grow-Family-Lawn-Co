// ============================================================================
// main.ts: MOW & GROW, step 1: the island viewer.
//
// Loads the ground (terrain/heights.ts), draws it (terrain/terrainView.ts),
// adds the sea and the sky, and lets you fly round with a free camera
// (camera/flyCamera.ts). It starts over the couple's home lot in Wailua.
//
// The buttons (top right): jump to a place, pick a speed, 🧍 walk on the
// ground, 🔍 switch the 1 m lidar off and on to compare with the old ground.
// ============================================================================
import * as THREE from 'three';
import './style.css';
import { loadIsland } from './terrain/heights';
import { TerrainView, DEEP } from './terrain/terrainView';
import { FlyCamera } from './camera/flyCamera';

declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;

const readout = document.getElementById('readout')!;
const app = document.getElementById('app')!;

// ---- the renderer, the scene, the camera ----
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true }); // (from 0.3 m to 50 km away)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
app.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const SKY = new THREE.Color('#9fd0f0');
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 4000, 48000); // (the far island fades into the sky's haze)
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 60000);
const resize = () => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / Math.max(1, innerHeight);
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

// ---- daylight: the sky's light all round, and a late-morning sun from the east ----
scene.add(new THREE.HemisphereLight('#dcefff', '#5d6b3c', 1.25));
const sun = new THREE.DirectionalLight('#fff1d8', 2.1);
sun.position.set(0.55, 0.75, 0.35).multiplyScalar(1000);
scene.add(sun);

// ---- the sea: one big flat sheet at sea level, a little see-through so the reef and sand show ----
const sea = new THREE.Mesh(
  new THREE.PlaneGeometry(400000, 400000),
  new THREE.MeshPhongMaterial({ color: '#2b7fb4', specular: '#bfe6ff', shininess: 90, transparent: true, opacity: 0.8 }),
);
sea.rotation.x = -Math.PI / 2;
scene.add(sea);
// the deep sea bed: a dark floor 60 m down, so past the island's own square the water looks as deep as the sea round it
const seabed = new THREE.Mesh(new THREE.PlaneGeometry(400000, 400000), new THREE.MeshBasicMaterial({ color: DEEP, fog: true }));
seabed.rotation.x = -Math.PI / 2;
seabed.position.y = -60;
scene.add(seabed);

const fly = new FlyCamera(camera, renderer.domElement);

// ---- buttons ----
const chips = <T extends HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)];
const speedBtns = chips<HTMLButtonElement>('[data-speed]');
const showSpeed = () => speedBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.speed) === fly.speed));
speedBtns.forEach((b) => b.addEventListener('click', () => { fly.speed = Number(b.dataset.speed); showSpeed(); }));
fly.speed = 15;
showSpeed();
const walkBtn = document.getElementById('walkBtn')!;
walkBtn.addEventListener('click', () => { fly.walk = !fly.walk; walkBtn.classList.toggle('on', fly.walk); });

async function start() {
  const base = import.meta.env.BASE_URL;
  const { heights, info } = await loadIsland(base, (done, all) => { readout.textContent = `Loading the island… ${done} of ${all}`; });
  const terrain = new TerrainView(heights);
  scene.add(terrain.group);

  // places to jump to: where to stand, what to look at
  const ground = (x: number, z: number) => Math.max(0, heights.heightAt(x, z));
  const [hx, hz] = info.places.home_lot, [ax, az] = info.places.gdm_arrival;
  const PLACES: Record<string, () => [THREE.Vector3, THREE.Vector3]> = {
    // the home lot, from just inland, looking out to sea (south-east)
    home: () => [new THREE.Vector3(hx - 70, ground(hx - 70, hz - 50) + 28, hz - 50), new THREE.Vector3(hx + 60, ground(hx, hz), hz + 40)],
    // GDM's arrival beach at the Wailua river mouth, from the water, looking inland
    arrival: () => [new THREE.Vector3(ax + 260, 35, az + 40), new THREE.Vector3(ax - 150, ground(ax, az), az)],
    // the islet off Wailua, from the shore
    islet: () => [new THREE.Vector3(22350, 90, -300), new THREE.Vector3(23800, 20, -270)],
    // the whole island, from high over the south-east
    overview: () => [new THREE.Vector3(9000, 26000, 40000), new THREE.Vector3(0, 0, -2000)],
  };
  const go = (name: string) => {
    const [from, at] = PLACES[name]();
    if (fly.walk) { fly.walk = false; walkBtn.classList.remove('on'); }
    fly.lookFrom(from, at);
  };
  chips<HTMLButtonElement>('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go!)));
  go('home');

  const compareBtn = document.getElementById('compareBtn')!;
  compareBtn.classList.add('on');
  compareBtn.addEventListener('click', () => {
    terrain.setDetail(!heights.detailOn);
    compareBtn.textContent = heights.detailOn ? '🔍 1 m: on' : '🔍 1 m: off (old ground)';
    compareBtn.classList.toggle('on', heights.detailOn);
  });

  // ---- the frame loop ----
  let last = performance.now(), fps = 60, shown = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    fly.update(dt, ground);
    // the haze and how far the camera sees grow with height (low: a hazy horizon; high: the whole island)
    const fog = scene.fog as THREE.Fog, alt = Math.max(0, fly.pos.y);
    fog.near = 4000 + alt * 1.2;
    fog.far = Math.max(48000, alt * 3.2);
    if (Math.abs(camera.far - fog.far * 1.25) > 1000) { camera.far = fog.far * 1.25; camera.updateProjectionMatrix(); }
    terrain.update(fly.pos, 7); // (up to 7 ms a frame building ground: the rest is drawing)
    renderer.render(scene, camera);
    if (now - shown > 250) {
      shown = now;
      const g = heights.heightAt(fly.pos.x, fly.pos.z), r = renderer.info.render;
      readout.innerHTML =
        `<b>${fps.toFixed(0)} FPS</b>  Mow & Grow v${__APP_VERSION__} · ${__BUILD_ID__}\n` +
        `x ${fly.pos.x.toFixed(0)}  z ${fly.pos.z.toFixed(0)}  · ${fly.speed} m/s${fly.walk ? ' · walking' : ''}\n` +
        `ground ${g.toFixed(1)} m · eyes ${(fly.pos.y - g).toFixed(1)} m up · ${heights.layerAt(fly.pos.x, fly.pos.z)}\n` +
        `${(r.triangles / 1e6).toFixed(2)}M triangles · ${r.calls} draws${terrain.waiting ? ` · building ${terrain.waiting}` : ''}`;
    }
  });
}

start().catch((e) => { readout.textContent = `Couldn't load the island: ${e}`; console.error(e); });
