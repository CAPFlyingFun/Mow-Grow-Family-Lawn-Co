// ============================================================================
// main.ts: MOW & GROW, the first playable: Kimberly and Mark on the island.
//
// Loads the ground (terrain/heights.ts), draws it (terrain/terrainView.ts), adds the sea and the sky, the couple
// (characters/couple.ts) and plays them GDM's way (player/player.ts) with GDM's own controls (vendor/gdm/src/ui/hud.ts:
// the MOVE stick, its pace rings and top pace, the view switch, the camera styles, 🔄 swap, the vitals card).
//
// ⚙ SETTINGS IS GDM'S OWN PANEL, fitted to this game (ui/settingsFit.ts; Joshua, 2026-11-28: "fix the new game's
// settings to match exactly as well as the UI and customization HUD"), every row it keeps wired up here as GDM's
// main.ts wires it (`onGraphicsChange`), with Settings -> Edit controls (GDM's layoutEditor.ts) to move and size every
// control. Our own rows are in it: WORLD (the 1 m ground, the game speed) and MOW & GROW TESTS (🎥 the free camera,
// places to jump to, its speeds, 🧍 walk). THE GAME IS PLAYED ON ITS SIDE, as GDM: held upright, GDM's rotate cover
// covers it and it PAUSES (GDM's pauseMenu.ts: Resume, Settings), the cover set out in index.html and style.css.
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
import { loadBakedRoads } from './world/roads';
import { detailLevel, setDetailLevel, type DetailLevel } from './core/detail';
import { TerrainView, DEEP } from './terrain/terrainView';
import { FlyCamera } from './camera/flyCamera';
import { Controls } from '../vendor/gdm/src/input/controls';
import { Hud } from '../vendor/gdm/src/ui/hud';
import { loadHeroineSettings, skinOilyOf, type HeroineSettings } from '../vendor/gdm/src/heroine/heroineSettings';
import { remakeAllTextures, setTextureCaps } from '../vendor/gdm/src/core/textureSizes';
import { keepLandscape, refitNow } from '../vendor/gdm/src/core/orientation';
import { checkScreen } from '../vendor/gdm/src/core/screenFit';
import { setRestart } from '../vendor/gdm/src/core/restart';
import { createPause, type Pause } from '../vendor/gdm/src/ui/pauseMenu';
// (GDM's Settings -> Edit controls: it finds the controls and the Settings panel on the page by themselves, and keeps
//  each control's place and size on this phone; nothing more to call)
import '../vendor/gdm/src/ui/layoutEditor';
import { fitSettings, RELOAD_KEYS } from './ui/settingsFit';
import { restartGame } from '../vendor/gdm/src/core/restart';
import { CAMERA_STYLES, CAMERA_STYLE_NAMES, type CameraStyle } from '../vendor/gdm/src/camera/cameraRig';
import { Player } from './player/player';
import { Game } from './game/game';
import { createCompanion, lotWalls, needsFromReading, type Companion, type CompanionLawn } from './mind';
import { VitalsPanel } from '../vendor/gdm/src/vitals/vitalsPanel';
import { Download } from './core/download';
import { createOcean } from './world/ocean';
import { createCouple, type CoupleStage } from './characters/couple';
import { clearSavedFiles, gameIsUp, missingOffline, savedLine, startOffline } from './core/offline';

declare const __MG_VERSION__: string;
declare const __BUILD_ID__: string;
/** Bytes each of the couple's three loads fetches (vite.config.ts loadBytes()). */
declare const __LOAD_BYTES__: Record<CoupleStage, number>;

startOffline();
// the version on the loading screen too (so a phone shows at once whether it has the newest build)
document.getElementById('loadVersion')!.textContent = `v${__MG_VERSION__} · ${__BUILD_ID__}`;
const app = document.getElementById('app')!;
// THE STAGE (index.html #stage): kept fitted to the screen, and told when a phone is held upright (GDM's orientation.ts:
// the rotate cover is the styles' own; the game pauses with it, below)
const stage = document.getElementById('stage')!;
keepLandscape(stage);

// ---- THE SETTINGS (GDM's own list and its defaults: vendor/gdm/src/heroine/heroineSettings.ts) ----
// Started as GDM starts them, then OUR choices on top: what was chosen in this game's Settings, kept on this phone
// under 'mg.settings' (never GDM's own 'gdm.*' keys: changing something here never changes GDM). Her belly and her
// pregnancy are the story's (not kept); Kimberly's detail starts at Auto (sharp up close, v0.6.0) until it is chosen.
const SETTINGS_KEY = 'mg.settings';
/** What is never kept from a session to the next: her belly and pregnancy (the story sets them). */
const NOT_KEPT = new Set<keyof HeroineSettings>(['belly', 'pregnant']);
const graphics = loadHeroineSettings(new URLSearchParams('heroine=fast'));
graphics.body = 'performance';   // (always GDM's fast body here: its Detail rows are the ones that apply)
graphics.detail = 'auto';
graphics.bellyUnlocked = true;   // (her belly runs 0 to 130%: the slider's whole 0-200% range, its lock still there)
let keptSettings: Record<string, unknown> = {};
try { keptSettings = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Record<string, unknown>; } catch { /* none kept */ }
for (const [key, value] of Object.entries(keptSettings)) {
  // (only a key GDM's list has, with a value of the same kind: anything else is ignored, never trusted)
  if (key in graphics && !NOT_KEPT.has(key as keyof HeroineSettings) && typeof value === typeof (graphics as unknown as Record<string, unknown>)[key])
    (graphics as unknown as Record<string, unknown>)[key] = value;
}
/** Keep one choice on this phone (in 'mg.settings'). */
const keepSetting = (key: keyof HeroineSettings, value: unknown): void => {
  if (NOT_KEPT.has(key)) return;
  keptSettings[key] = value;
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(keptSettings)); } catch { /* (private browsing: not kept) */ }
};
// (the TOP PACE over the MOVE stick: kept on its own, as it was before Settings)
const PACE_CAP_KEY = 'mg.paceCap';
try { const saved = Number(localStorage.getItem(PACE_CAP_KEY)); if (saved >= 1 && saved <= 4) graphics.paceCap = Math.round(saved); } catch { /* (private browsing) */ }
// (pictures sized as Settings says, before anything is loaded: GDM's textures ladder, core/textureSizes.ts)
void setTextureCaps({ character: graphics.characterTextures, world: graphics.worldTextures });

// ---- DETAIL (core/detail.ts): the pick kept on this phone (Mow & Grow's own key), and Auto ----
const DETAIL_KEY = 'mg.detail';
type DetailPick = DetailLevel | 'auto';
let detailPick: DetailPick = (() => {
  try { const v = localStorage.getItem(DETAIL_KEY); if (v === 'auto' || v === 'high' || v === 'medium' || v === 'low') return v; } catch { /* none */ }
  return 'high'; // (as the game always was: Joshua, 2026-11-28, "above 30… if it was below 25 I would be worried")
})();
if (detailPick !== 'auto') setDetailLevel(detailPick);
/** AUTO: under 30 FPS for AUTO_DOWN seconds, a level down; over 50 for AUTO_UP seconds, a level up (High at most). */
const AUTO_DOWN = 4, AUTO_UP = 15;
let slowFor = 0, quickFor = 0;
function autoDetail(dt: number, fps: number): void {
  if (detailPick !== 'auto') { slowFor = quickFor = 0; return; }
  slowFor = fps < 30 ? slowFor + dt : 0;
  quickFor = fps > 50 ? quickFor + dt : 0;
  const order: DetailLevel[] = ['low', 'medium', 'high'], i = order.indexOf(detailLevel());
  if (slowFor > AUTO_DOWN && i > 0) { setDetailLevel(order[i - 1]); slowFor = quickFor = 0; }
  else if (quickFor > AUTO_UP && i < 2) { setDetailLevel(order[i + 1]); slowFor = quickFor = 0; }
}

// ---- the renderer, the scene, the camera ----
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true }); // (from 0.3 m to 50 km away)
// (Settings -> HEROINE -> Sharpness: GDM's 2x or 1x, never more than the screen's own)
const pixelRatio = () => Math.min(devicePixelRatio, graphics.sharpness);
renderer.setPixelRatio(pixelRatio());
app.appendChild(renderer.domElement);
// WHEN THE PHONE GIVES THE GRAPHICS BACK (v0.11.2; Joshua's iPhone, 2026-11-29: after GET UP from the rocking chair
// "both characters went all black"): a phone short of graphics memory takes the page's graphics away and returns them,
// and the bodies' pictures (decoded once, as ImageBitmaps) can come back empty, drawn black. GDM v0.2.188 makes every
// such picture again from its file (the offline copy: nothing is downloaded); the game keeps running meanwhile.
renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); console.warn('[graphics] lost (the phone took them back)'); });
renderer.domElement.addEventListener('webglcontextrestored', () => { console.info('[graphics] given back: pictures made again'); void remakeAllTextures(); });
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
fly.speed = 15;
// 🎥 THE FREE CAMERA or PLAYING (Kimberly or Mark, GDM's way: player/player.ts). Playing is the default.
// (its buttons are in Settings -> MOW & GROW TESTS, made in start(): lit while on)
let flying = false;
let flyButton: HTMLButtonElement | null = null;
const setFlying = (on: boolean) => {
  flying = on;
  document.body.classList.toggle('flying', on);
  flyButton?.classList.toggle('is-on', on);
};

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
    // (the same numbers on the rotate cover, for a phone held upright while it loads: index.html #rotate-cover)
    const copy = (id: string, text: string) => { const el = document.getElementById(id); if (el && el.textContent !== text) el.textContent = text; };
    copy('rotateWhat', whatEl.textContent ?? '');
    copy('rotatePercent', `${Math.round(parseFloat(fill.style.width) || 0)}%`);
    document.getElementById('rotateFill')!.style.width = fill.style.width;
    copy('rotateSize', [sizeEl.textContent, etaEl.textContent].filter(Boolean).join(' · '));
    copy('rotateVersion', document.getElementById('loadVersion')!.textContent ?? '');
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
  // Wailua's real roads (stream C), baked from OpenStreetMap by the "Fetch roads" Action: null until it has run,
  // and then a stand-in highway is used
  const bakedRoads = await loadBakedRoads(base);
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
    if (fly.walk) { fly.walk = false; walkButton?.classList.remove('is-on'); }
    fly.lookFrom(from, at);
  };
  let walkButton: HTMLButtonElement | null = null;
  // ---- the couple (GDM's two characters, a performance test: characters/couple.ts) ----
  const [hx0, hz0] = info.places.home_lot;
  const STAGE_NAMES: Record<CoupleStage, string> = { kimberly: 'Kimberly', live: 'Kimberly\'s live body', mark: 'Mark' };
  const couple = createCouple(renderer, scene, new THREE.Vector3(hx0, ground(hx0, hz0), hz0), ground, {
    holder: world,
    gapMs: 1000, // (a second between big loads, as GDM: kinder to the phone's memory)
    // (Settings -> HEROINE: Kimberly's detail and its frame rate; Skin shine for both)
    detail: graphics.detail, targetFps: graphics.targetFps, skinOily: skinOilyOf(graphics.skinShine),
    // (the choices made as they are made: GDM's main.ts passes them the same way; changing one reloads, below)
    sharpParts: graphics.sharpParts !== 'off', hairStrands: graphics.hairStrands !== 'off',
    skinTexture: graphics.skinTexture !== 'off', faceLocks: graphics.faceLocks === 'on', liveBody: graphics.liveBody !== 'off',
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
  // (their settings as Settings has them, as GDM's main.ts sets them at the start)
  const training = () => ({ fitness: graphics.trainFitness / 100, endurance: graphics.trainEndurance / 100,
    recovery: graphics.trainRecovery / 100, strength: graphics.trainStrength / 100 });
  player.setVolume(graphics.soundVolume / 100);
  player.setTraining(training());
  player.rig.setFov(graphics.fovThird, graphics.fovFirst);
  player.rig.setZoom(graphics.zoomThird);
  player.gameHoursPerSecond = graphics.gameSpeed / 3600;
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
  // cinematic, sides), 🔄 swap and ⚙ Settings (top right), the vitals card and the readout (top left).
  let cameraStyle: CameraStyle = 'follow';
  const DEBUG_KEY = 'mg.debug';
  let debug = false;
  try { debug = localStorage.getItem(DEBUG_KEY) === '1'; } catch { /* (private browsing) */ }
  // 🤰 HER PREGNANCY AND BELLY, a test for now (quests and the story will set them): her milk follows her belly
  // (characters/smiths.ts). PREGNANCY IS OFF to begin with (Joshua, 2026-11-28). GDM's Settings -> PREGNANCY: on or
  // off, her belly on a slider (0-200%), and a story step either way (−1% / +1%), each a step at a time:
  //   Not pregnant  -> +  -> 0 %, pregnant  -> +  -> 1 %, pregnant  -> ...      and − the other way.
  graphics.belly = couple.belly;
  graphics.pregnant = couple.pregnant ? 'on' : 'off';
  const stepBelly = (by: number) => {
    if (by > 0 && !couple.pregnant) couple.setPregnant(true);             // (not pregnant -> pregnant, at the belly she has)
    else if (by < 0 && couple.pregnant && couple.belly <= 0) couple.setPregnant(false); // (0 %, pregnant -> not pregnant)
    else couple.setBelly(couple.belly + by);
    graphics.belly = couple.belly;
    graphics.pregnant = couple.pregnant ? 'on' : 'off';
    hud.showBelly(couple.belly, couple.pregnant);
  };
  /** FOOD & DRINK (GDM's test buttons, its portions: GDM main.ts INTAKE): millilitres, and the seconds it takes. */
  const INTAKE = {
    snack: [150, 0, 3], smallMeal: [400, 0, 6], fullMeal: [700, 0, 10],
    sip: [0, 100, 1.5], bottle: [0, 500, 5], canteen: [0, 1000, 8],
  } as const;
  // EVERY ROW KEPT IN SETTINGS, AT ONCE (as GDM's main.ts `onGraphicsChange`), and kept on this phone (keepSetting)
  const onGraphicsChange = <K extends keyof HeroineSettings>(key: K, value: HeroineSettings[K]): void => {
    graphics[key] = value;
    keepSetting(key, value);
    if (key === 'paceCap') { try { localStorage.setItem(PACE_CAP_KEY, String(value)); } catch { /* (private browsing) */ } }
    else if (key === 'pregnant') { couple.setPregnant(value === 'on'); hud.showBelly(couple.belly, couple.pregnant); }
    else if (key === 'belly') { couple.setBelly(value as number); hud.showBelly(couple.belly); }
    else if (key === 'detail') couple.setDetail(graphics.detail);
    else if (key === 'targetFps') couple.setTargetFps(graphics.targetFps);
    else if (key === 'sharpness') { renderer.setPixelRatio(pixelRatio()); drawnW = drawnH = 0; resize(); }
    else if (key === 'characterTextures') void setTextureCaps({ character: graphics.characterTextures, world: graphics.worldTextures });
    else if (key === 'skinShine') couple.setSkinShine(skinOilyOf(graphics.skinShine));
    else if (key === 'trainFitness' || key === 'trainEndurance' || key === 'trainRecovery' || key === 'trainStrength') player.setTraining(training());
    else if (key === 'soundVolume') player.setVolume(graphics.soundVolume / 100);
    else if (key === 'breathVolume') player.breathVolume = graphics.breathVolume / 100;
    else if (key === 'vitalsStyle') vitalsPanel.setStyle(graphics.vitalsStyle);
    else if (key === 'vitalsShown') vitalsPanel.setShown(graphics.vitalsShown);
    else if (key === 'units') vitalsPanel.setUnits(graphics.units);
    else if (key === 'fovThird' || key === 'fovFirst') player.rig.setFov(graphics.fovThird, graphics.fovFirst);
    else if (key === 'zoomThird') player.rig.setZoom(graphics.zoomThird);
    else if (key === 'gameSpeed') player.gameHoursPerSecond = graphics.gameSpeed / 3600;
    // (chosen as they are made: the game starts again with it, letting go of the graphics first: GDM's core/restart.ts)
    else if ((RELOAD_KEYS as readonly string[]).includes(key)) { hud.showNotice('Reloading…'); window.setTimeout(restartGame, 400); }
    // (bellyUnlocked: the slider's range, the panel's own; the eye and the sensitivities: read every frame, below)
  };
  let game: Game | null = null;
  /** THE ONE NOT PLAYED gets on with their day (src/mind/: DEVELOPMENT_PLAN.md F). */
  let companion: Companion | null = null;
  const hud = new Hud(document.getElementById('ui')!, controls, {
    debug,
    // ("Show full readout": shown or hidden at once, kept on this phone, as GDM)
    onDebugChange: (on) => {
      debug = on;
      hud.setDebug(on);
      try { localStorage.setItem(DEBUG_KEY, on ? '1' : '0'); } catch { /* (private browsing) */ }
    },
    graphics,
    bellyText: (percent) => player.bellyText(percent, couple.pregnant),
    onBellyStep: (by) => stepBelly(by),
    onGraphicsChange,
    onToggleView: () => { if (flying) setFlying(false); player.toggleView(); applyView(); },
    // GDM'S PROMPT (its context button: GRAB, LET GO...; movable in Edit controls): PUSH MOWER / LET GO (game/game.ts)
    onPrompt: () => game?.act(),
    // GDM'S AUTO / MANUAL rail button, used here in FIRST PERSON as the 🔒 CAMERA LOCK (Joshua, 2026-11-28): locked, the
    // stick turns their head, their body and the mower follow, and the view follows their head (player/player.ts)
    onAimMode: () => { player.cameraLock = !player.cameraLock; applyView(); },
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
    onIntake: (action) => {
      if (action === 'hungry' || action === 'thirsty' || action === 'tired' || action === 'needToGo' || action === 'needToGo2') player.setNeed(action);
      else if (action === 'bathroom') player.bathroom();
      else if (action === 'sleep8') player.sleep(8);
      else if (action in INTAKE) { const [food, water, seconds] = INTAKE[action as keyof typeof INTAKE]; player.eat(food, water, seconds); }
    },
    // (of GDM's test tools only Get wet is here: no dome)
    onDomeDebug: (action) => { if (action === 'wet') player.soak(); },
    // (TEST TOOLS -> Ground colours: made, so every row of GDM's is there, but greyed out here: settingsFit.ts)
    onGroundColour: () => {},
  });
  /** The view as GDM's `applyView`: the camera style (third person), their head hidden in first, the HUD told. */
  const lockButton = document.querySelector<HTMLElement>('#ui .gd-rail-aim');
  const applyView = (): void => {
    player.rig.setStyle(cameraStyle);
    hud.setView(player.rig.mode);
    hud.setCameraStyle(CAMERA_STYLE_NAMES[cameraStyle]);
    // (the 🔒 lock: shown in first person only, saying what it is now)
    if (lockButton) {
      lockButton.hidden = player.rig.mode !== 'first';
      (lockButton.firstChild as HTMLElement).textContent = player.cameraLock ? '🔒 LOCK' : '🔓 FREE';
      lockButton.classList.toggle('is-auto', player.cameraLock);
      lockButton.setAttribute('aria-label', 'Camera lock: the view follows their head');
    }
  };
  applyView();
  let shownMode = player.rig.mode;
  // GDM'S VITALS CARD (vitals/vitalsPanel.ts), top left where GDM has it (`topSlot`), for the one played, in the style,
  // stats and units Settings -> HUD says
  const vitalsPanel = new VitalsPanel();
  vitalsPanel.setStyle(graphics.vitalsStyle);
  vitalsPanel.setShown(graphics.vitalsShown);
  vitalsPanel.setUnits(graphics.units);
  hud.topSlot().appendChild(vitalsPanel.element);
  // THE GAME ITSELF (game/game.ts): the neighbours' lawns near the home lot, the reel mower, pay and money
  game = new Game(world, ground, { x: hx0, z: hz0 }, player, (text) => hud.showNotice(text), (label) => hud.setPrompt(label), document.getElementById('ui')!, bakedRoads);
  companion = makeCompanion(game, player, ground, (t) => hud.showNotice(t));
  Object.assign((window as unknown as { mg: object }).mg, { game, player, economy: game.economy, setDetailLevel }); // (for testing in the browser's console)

  // ---- ⚙ SETTINGS: GDM'S OWN PANEL, FITTED TO THIS GAME (ui/settingsFit.ts), with our own rows in it ----
  const panel = document.querySelector<HTMLElement>('#ui .gd-settings')!;
  const fitted = fitSettings(panel, {
    version: `Mow & Grow v${__MG_VERSION__} · ${__BUILD_ID__}`,
    clearSaved: () => void clearSavedFiles(),
  });
  // WORLD (after GDM's rows): the 1 m lidar ground round Wailua on or off (to compare with the island's old ~13.7 m)
  fitted.world.choice('Wailua ground', [['1 m lidar', true], ['Off (old ground)', false]] as const, heights.detailOn, (on) => { terrain.setDetail(on); game?.roads.refresh(); });
  fitted.world.note('The 1 m lidar ground round Wailua (a 3.5 km square: the home lot, the beach, the river mouth), or the island\'s old ground (about 14 m) there, to compare. Changes at once.');
  // (OpenStreetMap's licence, ODbL, asks for this credit wherever its roads are shown)
  fitted.world.note('Roads: © OpenStreetMap contributors (openstreetmap.org/copyright), once the roads are fetched; a stand-in highway until then.');
  // THE BUSINESS'S CLOCK (game/core/clock.ts; GAME_DESIGN.md 6): how fast the working day runs
  const g = game;
  // DETAIL (core/detail.ts; Joshua, 2026-11-28: a global LOD, "don't change screen sharpness, only everything else")
  fitted.world.choice('Detail', [['🤖 Auto', 'auto'], ['High', 'high'], ['Medium', 'medium'], ['Low', 'low']] as const, detailPick, (d) => {
    detailPick = d;
    try { localStorage.setItem(DETAIL_KEY, d); } catch { /* kept until the page closes */ }
    if (d !== 'auto') setDetailLevel(d);
  });
  fitted.world.note('How far out the world is drawn in full detail: grass tufts 45 / 30 / 20 m, plants 60 / 40 / 25 m, roads 450 / 300 / 200 m, houses 120 / 90 / 60 m (High / Medium / Low). Auto steps down when the frame rate stays under 30 and back up when there is room. The screen stays as sharp at every level.');
  fitted.world.choice('Game clock', [['⏩ Fast (24-min day)', 'fast'], ['☕ Relaxed (1-hour day)', 'relaxed'], ['🌺 Real Hawaiʻi time', 'real']] as const,
    g.economy.clock.mode, (m) => g.economy.setClockMode(m));
  fitted.world.note('How fast the business day runs: lawns grow and fall due by it, a week to need mowing again. Real follows the time in Hawaiʻi. Away from the game, time runs on (up to 8 hours of it). The body (hunger, sleep) keeps its own Game speed, below.');
  // MOW & GROW TESTS: the free camera, places to jump to, its speeds and walking
  fitted.tests.part('MOW & GROW TESTS');
  // (the one not played's mowing, forced for testing: the skill level, or a pattern)
  fitted.tests.choice('Mowing skill', [['Earned', 0], ['Level 1', 1], ['Level 4', 4], ['Level 7', 7], ['Level 10', 10]] as const, 0, (lv) => companion?.setSkillOverride('both', lv || null));
  fitted.tests.choice('Mowing pattern', [['By skill', ''], ['Neat', 'neat'], ['Nearest grass', 'nearest'], ['Messy', 'messy']] as const, '', (m) => companion?.setModeOverride(m || null));
  const toggleFly = () => {
    if (!flying) {
      // the free camera starts where the player's camera is, looking the same way
      const c = player.rig.camera, d = new THREE.Vector3();
      c.getWorldDirection(d);
      fly.lookFrom(c.position.clone(), c.position.clone().add(d));
    }
    setFlying(!flying);
  };
  [flyButton] = fitted.tests.buttons([['🎥 Free cam', toggleFly]]);
  fitted.tests.buttons([['🏠 Home lot', () => go('home')], ['🏖️ Arrival', () => go('arrival')], ['🏝️ Islet', () => go('islet')], ['🗺️ Island', () => go('overview')]]);
  const speeds = [4, 15, 80, 400];
  const speedButtons = fitted.tests.buttons(speeds.map((v, i) => [['🚶', '🚗', '🚁', '✈️'][i], () => { fly.speed = v; showSpeed(); }] as const), 'fly-only');
  const showSpeed = () => speedButtons.forEach((b, i) => b.classList.toggle('is-on', speeds[i] === fly.speed));
  showSpeed();
  [walkButton] = fitted.tests.buttons([['🧍 Walk', () => { fly.walk = !fly.walk; walkButton?.classList.toggle('is-on', fly.walk); }]], 'fly-only');
  fitted.tests.note('🎥 Free cam: fly round the island (the MOVE stick, drag to look, ▲ ▼ up and down; on a computer W A S D, Space / C, the wheel). The places jump the free camera there. While it flies: its speed, and 🧍 to walk on the ground. Tap 🎥 again, the view switch or 🔄 to play again.');
  // (the ±1% story steps keep going while held, as before: after half a second, 10 steps a second, then 25 after two
  //  seconds; the first step is GDM's own tap)
  for (const b of panel.querySelectorAll<HTMLButtonElement>('.gd-debug-row > button')) {
    const by = b.textContent?.includes('story event') ? 1 : b.textContent?.includes('after the birth') ? -1 : 0;
    if (!by) continue;
    let timer = 0, began = 0;
    const tick = () => { stepBelly(by); timer = window.setTimeout(tick, performance.now() - began > 2500 ? 40 : 100); };
    b.addEventListener('pointerdown', () => { began = performance.now(); clearTimeout(timer); timer = window.setTimeout(tick, 500); });
    for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) b.addEventListener(end, () => clearTimeout(timer));
  }

  // (keys: V the view, as GDM; and ours: Tab or R swaps, F the free camera; none while paused)
  addEventListener('keydown', (e) => {
    if (e.repeat || pause?.paused) return;
    if (e.code === 'KeyV') { if (flying) setFlying(false); player.toggleView(); applyView(); }
    else if (e.code === 'Tab' || e.code === 'KeyR') { e.preventDefault(); if (flying) setFlying(false); else { player.swap(); applyView(); } }
    else if (e.code === 'KeyF') toggleFly();
  });
  go('couple');
  setFlying(false); // (but the game starts playing her)

  // ---- PAUSING (GDM's pauseMenu.ts), made as play starts (below): held upright, the game pauses behind the rotate
  // cover; turned back, PAUSED waits with Resume and Settings. While paused nothing moves and no game time passes.
  let pause: Pause | null = null;
  const snapshotCanvas = document.createElement('canvas');
  /** The still picture for the upright cover's strip: drawn once more, copied down small (GDM: SNAPSHOT_WIDTH 480). */
  const snapshot = (): string | null => {
    drawFrame();
    const from = renderer.domElement, k = Math.min(1, 480 / from.width);
    snapshotCanvas.width = Math.max(1, Math.round(from.width * k));
    snapshotCanvas.height = Math.max(1, Math.round(from.height * k));
    snapshotCanvas.getContext('2d')?.drawImage(from, 0, 0, snapshotCanvas.width, snapshotCanvas.height);
    return snapshotCanvas.toDataURL('image/jpeg', 0.7);
  };
  // STARTING AGAIN (Settings -> Edit controls -> Reset, Clear saved files): the graphics let go first, then a reload
  // (GDM's core/restart.ts: a reload while the old game is still on the graphics chip has two at once)
  setRestart(() => {
    renderer.setAnimationLoop(null);
    // (v0.10.2, Joshua: a Reset "restarted twice and crashed": every mesh's shape and picture handed back to the
    //  graphics chip one by one first, not left for the page's end, so the new game never loads on top of the old)
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
    renderer.dispose();
    renderer.forceContextLoss();
    // (a little longer than GDM's 150 ms: the phone gets time to let go before the page starts again)
    window.setTimeout(() => location.reload(), 600);
  });

  // ---- the frame loop ----
  let last = performance.now(), fps = 60, shown = 0, loaded = false, elapsed = 0, wasPaused = false;
  /**
   * DRAWN NEAR (0, 0): the world and the camera moved back by the floating origin just for drawing (see the top), and
   * back to true metres at once: the game reads world spots from the drawn objects, such as their eyes for the
   * first-person camera, so between frames nothing may stay moved. (Also the paused game's still picture.)
   */
  function drawFrame(): void {
    origin.set(Math.round(camera.position.x / ORIGIN_GRID) * ORIGIN_GRID, Math.round(camera.position.z / ORIGIN_GRID) * ORIGIN_GRID);
    world.position.set(-origin.x, 0, -origin.y);
    ocean.origin.copy(origin);
    camera.position.x -= origin.x; camera.position.z -= origin.y;
    renderer.render(scene, camera);
    camera.position.x += origin.x; camera.position.z += origin.y;
    world.position.set(0, 0, 0);
    world.updateMatrixWorld(true);
  }
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    // PAUSED (the phone held upright, or PAUSED waiting for Resume: GDM's pauseMenu.ts): no time passes. `last` is kept
    // at "now", so the game carries on from this instant when it resumes (nothing jumps); anything dragged meanwhile is
    // thrown away; the still picture is drawn again only when it is wanted (after the screen changed size, now and then).
    if (pause?.paused) {
      last = now;
      wasPaused = true;
      player.setPaused(true);
      controls.takeLookX(); controls.takeLookY(); controls.takeZoom(); controls.takeClicks();
      resize();
      if (pause.wantsPicture(now)) drawFrame();
      return;
    }
    if (wasPaused) { wasPaused = false; player.setPaused(false); }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    autoDetail(dt, fps);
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
    // (driving a riding mower or the pickup, the MOVE stick is its steering and throttle, not their legs: Phase 2)
    const driving = !flying && !!game?.crew.driving;
    game?.crew.setStick(flying ? 0 : controls.moveX, flying ? 0 : controls.moveY);
    if (game) game.homeStick = flying ? 0 : Math.min(1, Math.hypot(controls.moveX, controls.moveY));
    // 🔒 FIRST PERSON, LOCKED: THE MOVE STICK DRIVES THEM LIKE A CAR (v0.10.4; Joshua, 2026-11-28: "Left and Right
    // moves the head left or right and the body follows so it feels like a car… forward and backwards also like Drive
    // and Reverse", and "Look at how GDM does it… different % per body locations that has a nice turn and feel"). The
    // stick's left and right is GDM's CAMERA stick, the same curve and speed: it turns their head, and GDM's body bands
    // follow it (shoulders 80 %, belly 60 %, upper legs 40 %, feet 20 %: bodyTurn.ts); its forward and back walks them
    // the way their head points NOW (Drive), or backs them up still facing it (Reverse, GDM's first person backing up).
    // (Before, v0.8-0.10.3: the stick's "ahead" was kept from when it was pushed, while their head turned to the way
    //  they went, so its left and right slid round: "doing weird stuff".)
    const carLike = !flying && !driving && player.cameraLock && player.rig.mode === 'first';
    const steer = carLike ? controls.moveX * Math.abs(controls.moveX) * LOOK_STICK_SPEED * dt : 0;
    player.update(dt, flying ? { moveX: 0, moveY: 0, lookX: 0, lookY: 0, zoom: 0, paceCap: graphics.paceCap }
      : {
        moveX: driving || carLike ? 0 : controls.moveX, moveY: driving ? 0 : controls.moveY,
        lookX: lookX + steer, lookY, zoom, paceCap: graphics.paceCap,
      }, couple.belly, couple.pregnant);
    hud.setPace(player.paceName, player.paceRing);
    if (player.ready && player.both) companion?.update(dt, player.who); // (their mind: before the game reads the mower)
    if (player.ready) game?.update(dt, player.who, camera); // (the mower follows whoever pushes it, and cuts; the business; the street)
    // (the game may change the view itself: first person stepping into the house; the HUD told, as a tap would)
    if (player.rig.mode !== shownMode) { shownMode = player.rig.mode; applyView(); }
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
    // 5. DRAWN NEAR (0, 0): drawFrame (above)
    drawFrame();
    // the loading screen goes once the couple are in and the ground round the camera is built; then the game is PLAYING:
    // the pause menu is made (a phone held upright at this moment starts paused), and the screen measured afresh (a
    // turn made while loading may have left the page at the old shape: GDM main.ts does the same)
    if (!loaded && coupleIn && terrain.waiting === 0) {
      loaded = true;
      document.getElementById('loading')!.classList.add('done');
      gameIsUp();
      checkScreen();
      refitNow();
      pause = createPause({
        stage, host: document.getElementById('ui')!,
        snapshot,
        // (whatever the player was holding is let go: the sticks back to their middles)
        onPause: () => { controls.stickX = controls.stickY = controls.lookStickX = controls.lookStickY = 0; },
      });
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
        `${(r.triangles / 1e6).toFixed(2)}M triangles · ${r.calls} draws · detail ${detailLevel()}${detailPick === 'auto' ? ' (auto)' : ''}${terrain.waiting ? ` · building ${terrain.waiting}` : ''}\n` +
        couple.status() + (savedLine() ? `\n${savedLine()}` : ''));
    }
  });
}

start().catch((e) => {
  document.getElementById('loadWhat')!.textContent = navigator.onLine ? `Couldn't load the island: ${e}` : '📴 No signal, and the island isn\'t saved on this phone yet. Open the game once with a signal to save it.';
  missingOffline('the island');
  console.error(e);
});

/**
 * THE COMPANION, wired to the game's parts (src/mind/companion.ts): the couple through Player, every lot's lawns (D's
 * outlines with E's grass, A's jobs saying which want mowing), the mower out (Phase 1: one, shared), the game clock.
 */
function makeCompanion(game: Game, player: Player, ground: (x: number, z: number) => number, notice: (t: string) => void): Companion {
  // (each lot's lawns: E made one patch per D outline, in the same order: grass/demo.ts `plantStreet`)
  const lawns: CompanionLawn[] = [];
  for (const lot of game.hood.lots) {
    const patches = game.street.lawns.get(lot.id) ?? [];
    lot.lawns.forEach((outline, i) => {
      const patch = patches[i];
      if (!patch) return;
      lawns.push({
        id: `${lot.id}#${i}`, lotId: lot.id, outline,
        get cutShare() { return patch.cutShare; },
        get wanted() { const v = game.economy.jobs.view(lot.id); return !!v && (v.isHome || v.booked) && v.state !== 'done'; },
        contains: (x, z, m) => patch.contains(x, z, m),
        cut: (x0, z0, x1, z1, w) => patch.cut(x0, z0, x1, z1, w),
      });
    });
  }
  const home = game.hood.home.spawn;
  // (the shade: beside each yard tree's mulch ring; and the porch, home)
  const shade = game.hood.lots.flatMap((l) => (l.trees ?? []).map((t) => ({ x: t.x + t.ring + 0.8, z: t.z })));
  // (what the rig of person + mower must keep clear of: D's lots, the walls the mowing planner was tested on)
  const walls = lotWalls(game.hood.lots);
  const c = createCompanion({
    person: {
      where: (w) => player.whereOf(w),
      // (facing the mower while pulling it back: `face`)
      steer: (w, heading, pace, face) => player.steer(w, heading, pace, face),
      put: (w, x, z, yaw) => player.put(w, x, z, yaw),
      setLoad: (w, load) => player.setLoad(w, load),
      needs: (w) => { const r = player.readingOf(w); return r ? needsFromReading(r) : null; },
      eat: (w, food, water, seconds) => player.eatFor(w, food, water, seconds),
      get kimberlyWeek() { return player.kimberlyWeek; },
    },
    lawns: () => lawns,
    // (each has their own mower out: Joshua 2026-11-28. Their mind pushes walk-behinds for now; a riding one, or one on
    //  the trailer, waits for them: driving them by mind comes later)
    mowerFor: (w) => { const m = game.crew.mowerOf(w); return m && !game.crew.ridingOf(w) && !m.carried ? m : null; },
    ground,
    clock: () => game.economy.clock,
    home, restSpots: [home, ...shade],
    hands: { hold: (w) => { const m = game.crew.mowerOf(w); if (m) game.crew.grip(w, m); }, release: (w) => game.crew.release(w) },
    say: (w, text) => console.info(`[mind] ${w}: ${text}`),
    walls,
    // (their mowing gets neater with every square metre: Joshua, 2026-11-28, "messy at first and it automatically gets
    //  better the more you do it and level up")
    levelUp: (_w, _lv, text) => notice(text),
    dirty: () => game.economy.save.dirty(),
  });
  game.economy.save.register('mind', () => c.save(), (d) => c.load(d));
  return c;
}
