// ============================================================================
// main.ts: MOW & GROW, the first playable: Kimberly and Mark on the island.
//
// Loads the ground (terrain/heights.ts), draws it (terrain/terrainView.ts), adds the sea and the sky, the couple
// (characters/couple.ts) and plays them GDM's way (player/player.ts) with GDM's own controls (vendor/gdm/src/ui/hud.ts:
// the MOVE stick, its pace rings and top pace, the view switch, the camera styles, 🔄 swap, the vitals card).
//
// Our tests (top right, under 🔄): 🎥 the free camera (camera/flyCamera.ts), her pregnancy and belly, places to jump
// to, speeds, 🧍 walk, 🔍 the 1 m lidar off and on.
//
// THE FLOATING ORIGIN (Joshua, 2026-11-28: up close, "that wave/heat effect", their bodies blurred and wobbling):
// the island's metres are big numbers here (the home lot is 21.9 km east of the middle), and a graphics chip works
// in 32-bit numbers, good to about 2 mm at 22 km: their skin, skeleton and the camera, worked out that far out, shook
// by millimetres every frame. GDM never had it: its island is drawn with the arrival spot at (0, 0). So here every
// thing in the world is in `world`, a group moved back by `origin` (a spot near the camera, kept on a 256 m grid) just
// while the frame is drawn: what the chip works with is always near (0, 0). The game itself keeps its true metres.
// ============================================================================
import * as THREE from 'three';
import './style.css';
import { loadIsland } from './terrain/heights';
import { TerrainView, DEEP } from './terrain/terrainView';
import { FlyCamera } from './camera/flyCamera';
import { Controls } from '../vendor/gdm/src/input/controls';
import { Hud } from '../vendor/gdm/src/ui/hud';
import { loadHeroineSettings } from '../vendor/gdm/src/heroine/heroineSettings';
import { CAMERA_STYLES, CAMERA_STYLE_NAMES, type CameraStyle } from '../vendor/gdm/src/camera/cameraRig';
import { Player } from './player/player';
import { VitalsPanel } from '../vendor/gdm/src/vitals/vitalsPanel';
import { Download } from './core/download';
import { createOcean } from './world/ocean';
import { createCouple, type CoupleStage } from './characters/couple';
import { gameIsUp, missingOffline, savedLine, startOffline } from './core/offline';

declare const __MG_VERSION__: string;
declare const __BUILD_ID__: string;
/** Bytes each of the couple's three loads fetches (vite.config.ts loadBytes()). */
declare const __LOAD_BYTES__: Record<CoupleStage, number>;

startOffline();
// the version on the loading screen too (so a phone shows at once whether it has the newest build)
document.getElementById('loadVersion')!.textContent = `v${__MG_VERSION__} · ${__BUILD_ID__}`;
const app = document.getElementById('app')!;

// ---- the renderer, the scene, the camera ----
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true }); // (from 0.3 m to 50 km away)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
app.appendChild(renderer.domElement);
const scene = new THREE.Scene();
/** Everything that has a place on the island (moved back by the floating origin while drawing: see the top). */
const world = new THREE.Group();
world.name = 'world';
scene.add(world);
/** The floating origin: the game spot drawn at the chip's (0, 0) this frame (on a 256 m grid, near the camera). */
const origin = new THREE.Vector2();
const ORIGIN_GRID = 256;
/** The camera stick pushed fully over turns the view like a drag of this many pixels a second (GDM main.ts). */
const LOOK_STICK_SPEED = 520;
const SKY = new THREE.Color('#9fd0f0');
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 4000, 48000); // (the far island fades into the sky's haze)
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 60000);
// THE SCREEN'S SIZE: a phone turning round says so late, or twice, or not at all (iPhone Safari), so the size the
// picture is drawn at is checked against the screen's real size every frame, and fixed the moment they differ
// (else the view comes out stretched after turning the phone).
let drawnW = 0, drawnH = 0;
const resize = () => {
  const w = app.clientWidth || innerWidth, h = app.clientHeight || innerHeight;
  if (w === drawnW && h === drawnH) return;
  drawnW = w; drawnH = h;
  renderer.setSize(w, h, false);
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 250));
resize();

// NO ZOOMING THE PAGE: Safari zooms on a double tap or a pinch even when told not to; once zoomed it can't be undone
// from inside the game. (Look round by dragging; the speed buttons and the mouse wheel do the rest.)
for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick'])
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = performance.now();
  if (now - lastTouchEnd < 320 && !(e.target instanceof HTMLButtonElement)) e.preventDefault(); // (a quick second tap)
  lastTouchEnd = now;
}, { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

// ---- daylight: the sky's light all round, and a late-morning sun from the east ----
scene.add(new THREE.HemisphereLight('#dcefff', '#5d6b3c', 1.25));
const sun = new THREE.DirectionalLight('#fff1d8', 2.1);
sun.position.set(0.55, 0.75, 0.35).multiplyScalar(1000);
scene.add(sun);

// (the sea itself is world/ocean.ts, made once its pictures are in: see start())
// the deep sea bed: a dark floor 60 m down, so past the island's own square the water looks as deep as the sea round it
const seabed = new THREE.Mesh(new THREE.PlaneGeometry(400000, 400000), new THREE.MeshBasicMaterial({ color: DEEP, fog: true }));
seabed.rotation.x = -Math.PI / 2;
seabed.position.y = -60;
scene.add(seabed);

// GDM'S CONTROLS (vendor/gdm/src/input/controls.ts): drags and pinches on the 3D view, the mouse wheel, W A S D and
// the arrows; the MOVE stick and the camera stick are its HUD's (main.ts start(): `Hud`)
const controls = new Controls(renderer.domElement);
// (the free camera's own keys: Space / E up, C / Q down, Shift faster; GDM's Controls has no up or down)
const flyKeys = new Set<string>();
addEventListener('keydown', (e) => flyKeys.add(e.code));
addEventListener('keyup', (e) => flyKeys.delete(e.code));
addEventListener('blur', () => flyKeys.clear());
let flyVertical = 0;
for (const [id, v] of [['upBtn', 1], ['downBtn', -1]] as const) {
  const b = document.getElementById(id)!;
  b.addEventListener('pointerdown', (e) => { flyVertical = v; b.classList.add('held'); b.setPointerCapture(e.pointerId); });
  const up = () => { if (flyVertical === v) flyVertical = 0; b.classList.remove('held'); };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
}
const fly = new FlyCamera(camera);
// 🎥 THE FREE CAMERA or PLAYING (Kimberly or Mark, GDM's way: player/player.ts). Playing is the default.
let flying = false;
const flyBtn = document.getElementById('flyBtn')!;
const setFlying = (on: boolean) => {
  flying = on;
  document.body.classList.toggle('flying', on);
  flyBtn.classList.toggle('on', on);
};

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
  // ---- THE LOADING SCREEN: everything the game opens with, in one bar ----
  // the island (its bytes counted as they arrive: core/download.ts), then the couple's three big loads (her body, her
  // live body, him: their bytes counted from the browser's record of each file fetched, and each load counted whole as
  // it finishes, so the bar is right even when the files come from the phone's own store)
  const fill = document.getElementById('loadFill')!, sizeEl = document.getElementById('loadSize')!, etaEl = document.getElementById('loadEta')!;
  const whatEl = document.getElementById('loadWhat')!;
  const mb = (b: number) => (b / 1e6).toFixed(1);
  const STAGES: CoupleStage[] = ['kimberly', 'live', 'mark'];
  const charTotal = STAGES.reduce((n, k) => n + __LOAD_BYTES__[k], 0);
  let charSeen = 0, charDone = 0, current: CoupleStage | null = null;
  const t0 = performance.now();
  let dl: Download;
  const paint = () => {
    const charIn = Math.min(charDone + (current ? Math.min(charSeen, __LOAD_BYTES__[current]) : 0), charTotal);
    const total = dl.total + charTotal, got = dl.received + charIn;
    fill.style.width = `${total ? Math.min(100, (got / total) * 100) : 0}%`;
    sizeEl.textContent = `${mb(got)} / ${mb(total)} MB`;
    const rate = got / Math.max(0.5, (performance.now() - t0) / 1000);
    const left = (total - got) / Math.max(rate, 1);
    etaEl.textContent = got > 0 ? `${mb(rate)} MB/s · ${left < 1 ? 'almost done' : `about ${Math.ceil(left)} s left`}` : 'Connecting…';
  };
  dl = new Download(paint);
  // A TICKING CLOCK AND A STALL CHECK (Joshua, 2026-11-27: the card sat still at "Loading Kimberly… 11.5 / 77.4 MB"
  // on LTE, and there was no telling a weak signal from a stuck game). Twice a second while loading: the time so far
  // (if it stops counting, the game itself is stuck: tell Claude what it said), the card repainted (the speed and the
  // time left keep falling while nothing arrives), and after STALL_SECONDS with nothing new arriving, a note and a
  // 🔄 Try again button (reloads: what already arrived is kept on the phone and comes back at once).
  const STALL_SECONDS = 20;
  const clockEl = document.getElementById('loadClock')!, retryBtn = document.getElementById('loadRetry')!;
  retryBtn.addEventListener('click', () => location.reload());
  let lastGot = -1, lastNew = performance.now();
  const ticker = window.setInterval(() => {
    if (document.getElementById('loading')!.classList.contains('done')) { clearInterval(ticker); return; }
    paint();
    const charIn = Math.min(charDone + (current ? Math.min(charSeen, __LOAD_BYTES__[current]) : 0), charTotal);
    const got = dl.received + charIn, now = performance.now();
    if (got !== lastGot) { lastGot = got; lastNew = now; }
    const secs = Math.floor((now - t0) / 1000), quiet = (now - lastNew) / 1000;
    clockEl.textContent = `⏱️ ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` +
      (quiet >= STALL_SECONDS ? ` · nothing new for ${Math.floor(quiet)} s: weak signal?` : '');
    retryBtn.classList.toggle('hidden', quiet < STALL_SECONDS);
  }, 500);
  // (the browser's record of each file it fetched: the couple's files, as each one finishes)
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceResourceTiming[])
        if (/\/(heroines|charb)\//.test(e.name)) charSeen += e.encodedBodySize || e.transferSize || 0;
      if (current) paint();
    }).observe({ type: 'resource', buffered: false });
  } catch { /* (an old browser: the bar moves load by load) */ }
  const { heights, info, sea } = await loadIsland(base, dl);
  whatEl.textContent = 'Building the ground…';
  const terrain = new TerrainView(heights);
  (window as unknown as { mg: unknown }).mg = { terrain, fly, heights }; // (for testing in the browser's console)
  world.add(terrain.group);
  const ocean = createOcean(sea);
  world.add(ocean.mesh);

  // places to jump to: where to stand, what to look at
  const ground = (x: number, z: number) => Math.max(0, heights.heightAt(x, z));
  const [hx, hz] = info.places.home_lot, [ax, az] = info.places.gdm_arrival;
  const PLACES: Record<string, () => [THREE.Vector3, THREE.Vector3]> = {
    // (👫 the couple: set once they are made, below)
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
    setFlying(true); // (a place to look at is the free camera's)
    if (fly.walk) { fly.walk = false; walkBtn.classList.remove('on'); }
    fly.lookFrom(from, at);
  };
  chips<HTMLButtonElement>('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go!)));
  // ---- the couple (GDM's two characters, a performance test: characters/couple.ts) ----
  const [hx0, hz0] = info.places.home_lot;
  const STAGE_NAMES: Record<CoupleStage, string> = { kimberly: 'Kimberly', live: 'Kimberly\'s live body', mark: 'Mark' };
  const couple = createCouple(renderer, scene, new THREE.Vector3(hx0, ground(hx0, hz0), hz0), ground, {
    holder: world,
    gapMs: 1000, // (a second between big loads, as GDM: kinder to the phone's memory)
    onStage: (stage, done) => {
      if (done) { charDone += __LOAD_BYTES__[stage]; current = null; }
      else { current = stage; charSeen = 0; whatEl.textContent = `Loading ${STAGE_NAMES[stage]}… (${STAGES.indexOf(stage) + 1} of 3)`; }
      paint();
    },
  });
  let coupleIn = false;
  couple.ready.then(() => { coupleIn = true; whatEl.textContent = 'Building the ground…'; });
  PLACES.couple = () => {
    // a few metres in front of them (east-south-east, the way they face), at eye height, looking at them
    const s = couple.spot, fx = s.x + 6.5, fz = s.z + 2.3;
    return [new THREE.Vector3(fx, ground(fx, fz) + 1.7, fz), new THREE.Vector3(s.x, s.y + 1.1, s.z)];
  };
  // ---- PLAYING THEM (player/player.ts): each is handed over as their body is made ----
  const player = new Player(ground);
  couple.driven = true;
  const handOver = () => {
    const b = couple.bodies();
    for (const who of ['kimberly', 'mark'] as const) {
      const body = b[who];
      if (body && !player.has(who)) {
        const s = couple.standing(who);
        player.add(who, body, s.x, s.z, s.yaw);
        if (player.both) hud.setSwap(player.who === 'kimberly' ? 'Mark' : 'Kimberly'); // (🔄 shows once there is someone to swap to)
      }
    }
  };
  // ---- GDM'S CONTROLS ON SCREEN (vendor/gdm/src/ui/hud.ts, unchanged; what Mow & Grow has no use for yet is hidden in
  // style.css): the MOVE stick with its five rings and the TOP PACE curve over it (bottom left), the view switch and
  // the camera stick in first person (bottom right / left), CAM (the camera styles: follow, shoulder, orbit, top, drone,
  // cinematic, sides), 🔄 swap (top right), the vitals card and the readout (top left).
  // Its settings start as GDM's own start (GDM's Settings are not ours: none of its saved choices are read here); the
  // TOP PACE is ours, kept on this phone.
  const graphics = loadHeroineSettings(new URLSearchParams('heroine=fast'));
  const PACE_CAP_KEY = 'mg.paceCap';
  try { const saved = Number(localStorage.getItem(PACE_CAP_KEY)); if (saved >= 1 && saved <= 4) graphics.paceCap = Math.round(saved); } catch { /* (private browsing) */ }
  let cameraStyle: CameraStyle = 'follow';
  const hud = new Hud(document.getElementById('ui')!, controls, {
    debug: true,
    onDebugChange: () => {},
    graphics,
    onGraphicsChange: (key, value) => {
      (graphics as unknown as Record<string, unknown>)[key] = value;
      if (key === 'paceCap') { try { localStorage.setItem(PACE_CAP_KEY, String(value)); } catch { /* (private browsing) */ } }
    },
    onToggleView: () => { if (flying) setFlying(false); player.toggleView(); applyView(); },
    onCameraStyle: () => {
      cameraStyle = CAMERA_STYLES[(CAMERA_STYLES.indexOf(cameraStyle) + 1) % CAMERA_STYLES.length];
      applyView();
    },
    onSwap: () => {
      if (flying) { setFlying(false); return; }
      player.swap();
      applyView();
      hud.setSwap(player.who === 'kimberly' ? 'Mark' : 'Kimberly');
      hud.showNotice(`Now playing: ${player.who === 'kimberly' ? 'Kimberly' : 'Mark'}`);
    },
    onDomeDebug: () => {},
  });
  /** The view as GDM's `applyView`: the camera style (third person), their head hidden in first, the HUD told. */
  const applyView = (): void => {
    player.rig.setStyle(cameraStyle);
    hud.setView(player.rig.mode);
    hud.setCameraStyle(CAMERA_STYLE_NAMES[cameraStyle]);
  };
  applyView();
  // OUR ⚙ SETTINGS (index.html): opened and closed by the gear; "Show full readout" kept on this phone (off at first)
  const gearBtn = document.getElementById('mgGear')!, settingsPanel = document.getElementById('mgSettings')!;
  document.getElementById('ui')!.appendChild(gearBtn.parentElement!); // (over GDM's controls, which came in after it)
  gearBtn.addEventListener('click', () => {
    settingsPanel.hidden = !settingsPanel.hidden;
    gearBtn.classList.toggle('is-down', !settingsPanel.hidden);
  });
  const DEBUG_KEY = 'mg.debug', debugBox = document.getElementById('debugBox') as HTMLInputElement;
  try { debugBox.checked = localStorage.getItem(DEBUG_KEY) === '1'; } catch { /* (private browsing) */ }
  hud.setDebug(debugBox.checked);
  debugBox.addEventListener('change', () => {
    hud.setDebug(debugBox.checked);
    try { localStorage.setItem(DEBUG_KEY, debugBox.checked ? '1' : '0'); } catch { /* (private browsing) */ }
  });
  // GDM'S VITALS CARD (vitals/vitalsPanel.ts), top left where GDM has it (`topSlot`), for the one played
  const vitalsPanel = new VitalsPanel();
  hud.topSlot().appendChild(vitalsPanel.element);
  flyBtn.addEventListener('click', () => {
    if (!flying) {
      // the free camera starts where the player's camera is, looking the same way
      const c = player.rig.camera, d = new THREE.Vector3();
      c.getWorldDirection(d);
      fly.lookFrom(c.position.clone(), c.position.clone().add(d));
    }
    setFlying(!flying);
  });
  // (keys: V the view, as GDM; and ours: Tab or R swaps, F the free camera)
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyV') { if (flying) setFlying(false); player.toggleView(); applyView(); }
    else if (e.code === 'Tab' || e.code === 'KeyR') { e.preventDefault(); if (flying) setFlying(false); else { player.swap(); applyView(); } }
    else if (e.code === 'KeyF') flyBtn.click();
  });
  // 🤰 HER PREGNANCY AND BELLY, a test for now (quests and the story will set them): her milk follows her belly
  // (characters/smiths.ts). PREGNANCY IS OFF to begin with (Joshua, 2026-11-28); the buttons go one step at a time:
  //   Not pregnant  -> +  -> 0 %, pregnant  -> +  -> 1 %, pregnant  -> ...      and − the other way.
  // (1 % a tap, as GDM's; HELD, it keeps going: after half a second, 10 steps a second, then 25 after two seconds)
  const bellyText = document.getElementById('bellyText')!;
  const showBelly = () => { bellyText.textContent = `🤰 ${player.bellyText(couple.belly, couple.pregnant)}`; };
  const stepBelly = (by: number) => {
    if (by > 0 && !couple.pregnant) couple.setPregnant(true);             // (not pregnant -> pregnant, at the belly she has)
    else if (by < 0 && couple.pregnant && couple.belly <= 0) couple.setPregnant(false); // (0 %, pregnant -> not pregnant)
    else couple.setBelly(couple.belly + by);
    showBelly();
  };
  const holdStep = (id: string, step: number) => {
    const b = document.getElementById(id)!;
    let timer = 0, began = 0;
    const tick = () => {
      stepBelly(step);
      timer = window.setTimeout(tick, performance.now() - began > 2500 ? 40 : 100);
    };
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId);
      began = performance.now();
      stepBelly(step);
      timer = window.setTimeout(tick, 500);
    });
    const stop = () => { clearTimeout(timer); };
    b.addEventListener('pointerup', stop);
    b.addEventListener('pointercancel', stop);
  };
  holdStep('bellyDown', -1);
  holdStep('bellyUp', 1);
  showBelly();
  go('couple');
  setFlying(false); // (but the game starts playing her)

  const compareBtn = document.getElementById('compareBtn')!;
  compareBtn.classList.add('on');
  compareBtn.addEventListener('click', () => {
    terrain.setDetail(!heights.detailOn);
    compareBtn.textContent = heights.detailOn ? '🔍 1 m: on' : '🔍 1 m: off (old ground)';
    compareBtn.classList.toggle('on', heights.detailOn);
  });

  // ---- the frame loop ----
  let last = performance.now(), fps = 60, shown = 0, loaded = false, elapsed = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    elapsed += dt;
    resize(); // (cheap: does nothing unless the screen's size changed)
    // 1. WHAT THE PLAYER DID (GDM's Controls: the MOVE stick or keys, the drag, the pinch or wheel, the camera stick)
    controls.moveScale = graphics.moveSensitivity / 100;
    player.rig.lookScale = graphics.lookSensitivity / 100;
    controls.sample();
    if (controls.autoRun && (flying || player.winded)) { controls.autoRun = false; controls.sample(); } // (the lock lets go winded: GDM)
    const stickLookX = controls.lookStickX * Math.abs(controls.lookStickX) * LOOK_STICK_SPEED * dt;
    const stickLookY = controls.lookStickY * Math.abs(controls.lookStickY) * LOOK_STICK_SPEED * dt;
    const lookX = controls.takeLookX() + stickLookX, lookY = controls.takeLookY() - stickLookY, zoom = controls.takeZoom();
    handOver(); // (cheap: does nothing once both are handed over)
    // 2. THE FREE CAMERA has the stick while it is on; otherwise it only holds the view until she is in
    if (flying || !player.ready) {
      const shift = flyKeys.has('ShiftLeft') || flyKeys.has('ShiftRight');
      const vertical = flyVertical + (flyKeys.has('Space') || flyKeys.has('KeyE') ? 1 : 0) - (flyKeys.has('KeyC') || flyKeys.has('KeyQ') ? 1 : 0);
      fly.update(dt, flying ? { stickX: controls.moveX, stickY: controls.moveY, lookX, lookY, zoom, vertical, shift }
        : { stickX: 0, stickY: 0, lookX: 0, lookY: 0, zoom: 0, vertical: 0, shift: false }, ground);
    }
    // 3. THEM (they stand where they were left while the free camera has the stick)
    if (player.rig.camera.aspect !== camera.aspect) player.rig.resize(drawnW, drawnH); // (the follow camera's shape)
    player.update(dt, flying ? { moveX: 0, moveY: 0, lookX: 0, lookY: 0, zoom: 0, paceCap: graphics.paceCap }
      : { moveX: controls.moveX, moveY: controls.moveY, lookX, lookY, zoom, paceCap: graphics.paceCap }, couple.belly, couple.pregnant);
    hud.setPace(player.paceName, player.paceRing);
    couple.update(dt, elapsed);
    // 4. THE CAMERA, after their bodies have moved and posed this frame (GDM's order: `heroine.update`, then
    //    `rig.update`). First person is fixed to her head: placed before her head had turned, it showed last frame's
    //    head, and turning on the stick made the view flicker (Joshua, 2026-11-28).
    player.placeCamera(dt);
    if (!flying && player.ready) {
      // the follow camera's view, put on the one camera the game draws with
      const c = player.rig.camera;
      camera.position.copy(c.position);
      camera.quaternion.copy(c.quaternion);
      if (camera.fov !== c.fov || camera.near !== c.near) { camera.fov = c.fov; camera.near = c.near; camera.updateProjectionMatrix(); }
      fly.pos.copy(c.position); // (the haze, the ground's detail and the readout go by where the camera is)
    }
    ocean.update(dt, camera);
    const vit = player.panel();
    if (vit) vitalsPanel.show(vit.reading, { speed: vit.speed, week: vit.week, kick: false, winded: vit.winded });
    // the haze and how far the camera sees grow with height (low: a hazy horizon; high: the whole island)
    const fog = scene.fog as THREE.Fog, alt = Math.max(0, fly.pos.y);
    fog.near = 4000 + alt * 1.2;
    fog.far = Math.max(48000, alt * 3.2);
    if (Math.abs(camera.far - fog.far * 1.25) > 1000) { camera.far = fog.far * 1.25; camera.updateProjectionMatrix(); }
    terrain.update(fly.pos, 7); // (up to 7 ms a frame building ground: the rest is drawing)
    // 5. DRAWN NEAR (0, 0): the world and the camera moved back by the floating origin just for drawing (see the top)
    origin.set(Math.round(camera.position.x / ORIGIN_GRID) * ORIGIN_GRID, Math.round(camera.position.z / ORIGIN_GRID) * ORIGIN_GRID);
    world.position.set(-origin.x, 0, -origin.y);
    ocean.origin.copy(origin);
    camera.position.x -= origin.x; camera.position.z -= origin.y;
    renderer.render(scene, camera);
    camera.position.x += origin.x; camera.position.z += origin.y;
    // (and back to true metres at once: the game reads world spots from the drawn objects, such as their eyes for the
    //  first-person camera, so between frames nothing may stay moved)
    world.position.set(0, 0, 0);
    world.updateMatrixWorld(true);
    // the loading screen goes once the couple are in and the ground round the camera is built
    if (!loaded && coupleIn && terrain.waiting === 0) {
      loaded = true;
      document.getElementById('loading')!.classList.add('done');
      gameIsUp();
    }
    if (now - shown > 250) {
      shown = now;
      const g = heights.heightAt(fly.pos.x, fly.pos.z), r = renderer.info.render;
      hud.setFps(`${fps.toFixed(0)} FPS · v${__MG_VERSION__}`);
      hud.setReadout(
        `Mow & Grow v${__MG_VERSION__} · ${__BUILD_ID__}\n` +
        `x ${fly.pos.x.toFixed(0)}  z ${fly.pos.z.toFixed(0)}  · ` +
        (flying ? `🎥 ${fly.speed} m/s${fly.walk ? ' · walking' : ''}\n` : `playing ${player.who === 'kimberly' ? 'Kimberly' : 'Mark'}${player.paceName ? ` · ${player.paceName}` : ''}\n`) +
        `ground ${g.toFixed(1)} m · eyes ${(fly.pos.y - g).toFixed(1)} m up · ${heights.layerAt(fly.pos.x, fly.pos.z)}\n` +
        `${(r.triangles / 1e6).toFixed(2)}M triangles · ${r.calls} draws${terrain.waiting ? ` · building ${terrain.waiting}` : ''}\n` +
        couple.status() + (savedLine() ? `\n${savedLine()}` : ''));
    }
  });
}

start().catch((e) => {
  document.getElementById('loadWhat')!.textContent = navigator.onLine ? `Couldn't load the island: ${e}` : '📴 No signal, and the island isn\'t saved on this phone yet. Open the game once with a signal to save it.';
  missingOffline('the island');
  console.error(e);
});
