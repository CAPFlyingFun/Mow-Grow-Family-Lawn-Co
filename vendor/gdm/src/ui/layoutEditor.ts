// ============================================================================
// layoutEditor.ts -- move and resize the on-screen controls, and keep the
// arrangement on this device.
//
// Joshua, 2026-11-17: "a simple UI button editor where you can resize, drag,
// move, and save it locally".
//
// HOW TO USE IT
//   Settings (the gear)  ->  "Edit controls".
//   Drag a control to move it. Tap it to pick it, then use the SIZE slider.
//   "Switch view" shows the other view's controls (first / third person).
//   The TABS (v0.2.186) show one layer of controls at a time (GDM's own on
//   "Controls"; a game using this HUD may add its own tabs: `group`).
//   ⇅ moves the bar to the other edge (it moves by itself off a tab whose
//   controls are at the top).
//   "Reset" puts everything back where the game puts it, at once, without
//   starting the game again (v0.2.186). "Done" closes.
//   Every change is saved at once (in this browser, on this device).
//
// HOW IT WORKS
// Normally the controls are laid out by the styles in hud.css (a corner each,
// stacked or side by side). A control that has been moved in the editor is
// taken out of that arrangement and pinned to its own place on the STAGE (the
// box the whole game is drawn in: src/core/orientation.ts):
//
//     x, y   where its CENTRE is, as a fraction of the stage (0.5, 0.5 = the
//            middle), so it keeps its place on any size of screen
//     size   how big it is drawn, 1 = the game's own size
//
// Controls that were never moved are left exactly as the game lays them out.
//
// This file stands by itself, like versionTag.ts: it finds the controls on
// the page by their class names and adds its own button to Settings, so the
// heads-up display's own code (hud.ts) does not need to know about it.
// ============================================================================
import { isRotated, toGameX, toGameY } from '../core/orientation';

/**
 * Where the arrangement is kept on this device. Another game using this HUD keeps its own (Mow & Grow, 2026-11-28:
 * Joshua, "it's still separate and shouldn't touch each other"): both are on capflyingfun.github.io, where a phone
 * keeps one store for the whole site, so the page names its own with <meta name="gdm-layout-key" content="...">.
 * GDM's page names none: 'gdm.hudLayout', as always.
 */
const STORAGE_KEY = document.querySelector<HTMLMetaElement>('meta[name="gdm-layout-key"]')?.content || 'gdm.hudLayout';
/** The smallest and largest a control may be drawn (1 = the game's own size). */
const MIN_SIZE = 0.5;
const MAX_SIZE = 2;
/** A press that moves less than this many pixels is a tap (pick the control), not a drag. */
const TAP_SLOP = 6;

/** A control that can be moved: a name for the save, how to find it on the page, and what to call it. */
export interface MovableControl {
  readonly id: string;
  readonly selector: string;
  readonly label: string;
  /** Shown in play only when it has something to do (always shown while editing, so it can be placed). */
  readonly whenNeeded?: boolean;
  /**
   * Which tab of Edit controls it is placed on (v0.2.186, Mow & Grow, Joshua 2026-11-28: "when I got to edit, it throws
   * everything on at once… maybe sort under different tab layers"). GDM's own controls are on 'Controls'; a game adds
   * its own tabs by naming them here. Only one tab's controls are handled at a time, and the pieces that show only when
   * needed (a panel, a card) show only on their own tab.
   */
  readonly group?: string;
}

/** The tab GDM's own controls are on. */
const MAIN_GROUP = 'Controls';
const groupOf = (c: MovableControl): string => c.group ?? MAIN_GROUP;

/** The controls that can be moved: GDM's own, then any a game using this HUD adds (`addControls`). */
const CONTROLS: MovableControl[] = [
  { id: 'move', selector: '.gd-walk-stick', label: 'MOVE stick' },
  // (The 'paceCap' control, "Top pace (WALK..SPRINT)", was listed here until v0.2.169: the top pace is now a curve that
  //  is part of the MOVE stick, hud.ts `makePaceArc`. A place saved for it is simply never read again.)
  { id: 'camera', selector: '.gd-look-stick', label: 'CAMERA stick' },
  { id: 'fire', selector: '.gd-fire', label: 'FIRE' },
  { id: 'view', selector: '.gd-view', label: 'View switch' },
  // (Joshua's layout, 2026-11-18: the rail's buttons, L / R and the prompt show in play only when needed; while
  //  editing they all show, so each can be placed)
  { id: 'railHolster', selector: '.gd-rail-holster', label: 'HOLSTER / DRAW' },
  { id: 'railReload', selector: '.gd-rail-reload', label: 'RELOAD' },
  { id: 'railCam', selector: '.gd-rail-cam', label: 'CAM (camera style)' },
  { id: 'railAim', selector: '.gd-rail-aim', label: 'AUTO / MANUAL' },
  { id: 'railLight', selector: '.gd-rail-light', label: 'LIGHT (🔦, the prologue)' },
  { id: 'hands', selector: '.gd-hands', label: 'L / R hand' },
  { id: 'crouch', selector: '.gd-crouch', label: 'CROUCH' },
  { id: 'prone', selector: '.gd-prone', label: 'PRONE / ALL 4s' },
  { id: 'bathroom', selector: '.gd-bathroom', label: 'Bathroom (🚽)' },
  { id: 'swap', selector: '.gd-swap', label: 'Swap character (🔄)' },
  { id: 'prompt', selector: '.gd-prompt', label: 'Prompt (grab, put down...)' },
  { id: 'ammo', selector: '.gd-ammo', label: 'Rounds' },
  { id: 'vitals', selector: '.gd-top-slot', label: 'Vitals card' },
  // (The table's, grab and holster buttons of before 2026-11-18 were listed here as 'use', 'grab', 'holster': they
  //  are gone. A place saved for them is simply never read again.)
  // (The "Run left / right" arrow buttons of the old ring track were listed here; they are gone from the game.
  //  A place saved for them on a device is simply never read again.)
];
type ControlId = string;
/** The controls that show in play only when they have something to do (always shown while editing). */
const WHEN_NEEDED = new Set<ControlId>(['railHolster', 'railReload', 'railCam', 'railAim', 'hands', 'prompt']);

/**
 * A GAME'S OWN CONTROLS, MOVABLE TOO (Mow & Grow, 2026-11-28: Joshua, "the let go button should be editable and
 * really all of the UI"): another game that uses this HUD adds its own pieces of screen here (its money, a job's
 * banner...), each found by its selector, and Edit controls moves, sizes and keeps them as it does GDM's. They must be
 * inside the HUD's root (the `.gd-hud` element), as GDM's are. An id already listed is ignored.
 */
export function addControls(extra: readonly MovableControl[]): void {
  for (const c of extra) {
    if (CONTROLS.some((k) => k.id === c.id)) continue;
    CONTROLS.push(c);
    if (c.whenNeeded) WHEN_NEEDED.add(c.id);
    // (its saved place, kept on this device from before, is read now: loadLayout keeps only the controls it knows)
    const saved = savedPlace(c.id);
    if (saved) layout[c.id] = saved;
  }
  refresh();
}

/** One control's saved place: its centre as a fraction of the stage, and its size. */
interface Placement { x: number; y: number; size: number }
type Layout = Partial<Record<ControlId, Placement>>;

// ---- Saving and loading -----------------------------------------------------------------------------------------------

function loadLayout(): Layout {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, Partial<Placement>>;
    const layout: Layout = {};
    for (const { id } of CONTROLS) {
      const p = raw[id];
      // Only keep an entry that is three sensible numbers: anything else is ignored, never trusted.
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.size)) {
        layout[id] = { x: clamp(p.x as number, 0, 1), y: clamp(p.y as number, 0, 1), size: clamp(p.size as number, MIN_SIZE, MAX_SIZE) };
      }
    }
    return layout;
  } catch {
    return {}; // nothing saved, or private browsing: the game's own arrangement
  }
}

/** One control's saved place on this device (for a control added after the page started: `addControls`). */
function savedPlace(id: string): Placement | null {
  try {
    const p = (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, Partial<Placement>>)[id];
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.size)
      ? { x: clamp(p.x as number, 0, 1), y: clamp(p.y as number, 0, 1), size: clamp(p.size as number, MIN_SIZE, MAX_SIZE) }
      : null;
  } catch {
    return null;
  }
}

function saveLayout(layout: Layout): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // The arrangement still holds until the page is closed; it just cannot be remembered.
  }
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

// ---- Putting a control in its saved place -----------------------------------------------------------------------------

const layout: Layout = loadLayout();

/** The heads-up display's root (everything in it is positioned against the stage). */
function hudRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.gd-hud');
}

/**
 * Pin `element` at its saved place. It is moved to sit directly inside the heads-up display's root, so that
 * "left 30%, top 80%" means 30% across and 80% down the STAGE, whatever corner box it used to live in.
 * (hud.ts keeps its own reference to the element, so its buttons and sticks go on working, and showing or
 * hiding it for the current view still works: that is done with the `hidden` attribute, which moves with it.)
 */
function pin(element: HTMLElement, place: Placement): void {
  const root = hudRoot();
  if (!root) return;
  // (where it lived before it was first pinned, so Reset can put it back without starting the game again)
  if (!homes.has(element)) homes.set(element, { parent: element.parentElement, next: element.nextSibling });
  if (element.parentElement !== root) root.appendChild(element);
  element.dataset.gdmPinned = '1';
  element.style.position = 'absolute';
  element.style.left = `${(place.x * 100).toFixed(3)}%`;
  element.style.top = `${(place.y * 100).toFixed(3)}%`;
  element.style.right = 'auto';
  element.style.bottom = 'auto';
  element.style.margin = '0';
  // "translate(-50%, -50%)" puts its CENTRE on the point; "scale" then sizes it about that centre.
  element.style.transform = `translate(-50%, -50%) scale(${place.size})`;
}

/** Where each pinned control lived before (its box and its place in it): Reset puts it back. */
const homes = new WeakMap<HTMLElement, { parent: HTMLElement | null; next: ChildNode | null }>();

/**
 * Put one control back where the game puts it (v0.2.186: Reset used to start the whole game again to do this, and on
 * Joshua's iPhone that reload crashed Mow & Grow, 2026-11-28: "it should just change the UI back to the default, not
 * the whole app"): back in its own box, with the places and size this editor gave it taken off.
 */
function unpin(element: HTMLElement): void {
  const home = homes.get(element);
  if (home?.parent && element.parentElement !== home.parent) {
    home.parent.insertBefore(element, home.next && home.next.parentNode === home.parent ? home.next : null);
  }
  homes.delete(element);
  delete element.dataset.gdmPinned;
  for (const k of ['position', 'left', 'top', 'right', 'bottom', 'margin', 'transform'] as const) element.style[k] = '';
}

/** Pin every control that has a saved place and is on the page. */
function applyLayout(): void {
  for (const control of CONTROLS) {
    const place = layout[control.id];
    const element = document.querySelector<HTMLElement>(control.selector);
    if (place && element) pin(element, place);
  }
}

// ---- Screen points and stage points -----------------------------------------------------------------------------------

/** The stage's own width and height in its own pixels (it may be drawn turned a quarter turn on the screen). */
function stageSize(): { width: number; height: number } {
  const stage = document.getElementById('stage');
  return { width: stage?.offsetWidth || window.innerWidth, height: stage?.offsetHeight || window.innerHeight };
}

/**
 * A point on the SCREEN as a fraction across and down the STAGE.
 * Not turned: the stage fills the screen, so it is simply x / width and y / height.
 * Turned (a phone held upright): the stage's "across" runs DOWN the screen and its "down" runs to the screen's
 * LEFT, starting from the screen's right edge (see keepLandscape in orientation.ts).
 */
function toStageFraction(screenX: number, screenY: number): { x: number; y: number } {
  const { width, height } = stageSize();
  if (isRotated()) return { x: screenY / width, y: (window.innerWidth - screenX) / height };
  return { x: screenX / width, y: screenY / height };
}

// ---- The editor -------------------------------------------------------------------------------------------------------

let editor: HTMLElement | null = null;

function openEditor(): void {
  const root = hudRoot();
  if (!root || editor) return;
  const settings = document.querySelector<HTMLElement>('.gd-settings');
  if (settings) settings.hidden = true;

  // A sheet over the whole stage. It takes every touch, so nothing underneath (the game, the real buttons)
  // reacts while the controls are being arranged.
  const sheet = document.createElement('div');
  sheet.className = 'gd-layout-editor';
  sheet.style.cssText = 'position:absolute;inset:0;z-index:50;background:rgba(4,6,13,.45);touch-action:none;pointer-events:auto;';
  root.appendChild(sheet);
  editor = sheet;
  // (while editing, the controls that only show now and then, like the table's buttons, are shown to be placed)
  root.classList.add('is-editing');

  // ---- The bar along the top: which control is picked, its size, and the buttons --------------------------------
  const bar = document.createElement('div');
  bar.style.cssText = 'position:absolute;left:50%;top:calc(var(--safe-top) + 8px);transform:translateX(-50%);display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:calc(100% - 24px);padding:8px 10px;border:1px solid rgba(94,232,200,.55);border-radius:12px;background:rgba(4,6,13,.92);font-size:12px;color:#eaf2ff;';
  sheet.appendChild(bar);
  const picked = document.createElement('span');
  picked.style.cssText = 'min-width:118px;font-weight:700;color:#ffd56b;';
  bar.appendChild(picked);
  const sizeLabel = document.createElement('span');
  bar.appendChild(sizeLabel);
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = String(MIN_SIZE * 100);
  slider.max = String(MAX_SIZE * 100);
  slider.step = '5';
  slider.style.cssText = 'width:130px;touch-action:pan-x;';
  bar.appendChild(slider);
  // ---- THE TABS (v0.2.186): one layer of controls at a time ----
  const groups = [...new Set(CONTROLS.map(groupOf))];
  let tab = groups[0] ?? MAIN_GROUP;
  const tabRow = document.createElement('div');
  tabRow.style.cssText = 'flex-basis:100%;display:flex;gap:6px;justify-content:center;flex-wrap:wrap;';
  const tabButtons = new Map<string, HTMLButtonElement>();
  /** Show this tab: its controls' handles, and its pieces that show only when needed (the others' hidden). */
  const showTab = (name: string) => {
    tab = name;
    for (const [g, b] of tabButtons) {
      b.style.background = g === name ? 'rgba(94,232,200,.35)' : '#101a2e';
      b.style.borderColor = g === name ? '#5ee8c8' : 'rgba(94,232,200,.55)';
    }
    for (const control of CONTROLS) {
      const element = document.querySelector<HTMLElement>(control.selector);
      if (!element) continue;
      if (groupOf(control) !== name && WHEN_NEEDED.has(control.id)) element.setAttribute('data-gdm-edit-hide', '');
      else element.removeAttribute('data-gdm-edit-hide');
    }
    pick(null);
    requestAnimationFrame(() => { placeHandles(); barOutOfTheWay(); });
  };
  /**
   * The bar keeps out of the way (v0.2.186): at the top it covered Mow & Grow's top bar (its money, clock and phone),
   * the very controls its "Top bar" tab is for. So on a tab whose controls are mostly in the top part of the screen it
   * goes to the bottom, and ⇅ moves it to the other edge by hand.
   */
  let barAtBottom = false;
  const setBarEdge = (bottom: boolean) => {
    barAtBottom = bottom;
    bar.style.top = bottom ? 'auto' : 'calc(var(--safe-top) + 8px)';
    bar.style.bottom = bottom ? 'calc(var(--safe-bottom) + 8px)' : 'auto';
  };
  const barOutOfTheWay = () => {
    let sum = 0, n = 0;
    for (const control of CONTROLS) {
      if (groupOf(control) !== tab) continue;
      const element = document.querySelector<HTMLElement>(control.selector);
      if (!element || element.offsetWidth === 0) continue;
      const box = element.getBoundingClientRect();
      sum += toStageFraction(box.left + box.width / 2, box.top + box.height / 2).y;
      n++;
    }
    setBarEdge(n > 0 && sum / n < 0.4);
  };
  if (groups.length > 1) {
    for (const g of groups) {
      const b = document.createElement('button');
      b.textContent = g;
      b.style.cssText = 'padding:6px 10px;border:1px solid rgba(94,232,200,.55);border-radius:9px;background:#101a2e;color:#eaf2ff;font:inherit;font-weight:700;';
      b.addEventListener('click', () => showTab(g));
      tabRow.appendChild(b);
      tabButtons.set(g, b);
    }
    bar.appendChild(tabRow);
  }
  const barButton = (text: string, onTap: () => void): HTMLButtonElement => {
    const button = document.createElement('button');
    button.textContent = text;
    button.style.cssText = 'padding:7px 11px;border:1px solid rgba(94,232,200,.55);border-radius:9px;background:#101a2e;color:#eaf2ff;font:inherit;font-weight:700;';
    button.addEventListener('click', onTap);
    bar.appendChild(button);
    return button;
  };

  // ---- One handle for each control showing in this view -----------------------------------------------------------
  // A handle is a dashed outline drawn over the control, the same shape and size. Dragging the handle moves the
  // control; tapping it picks it for the size slider.
  const handles = new Map<ControlId, HTMLElement>();
  let pickedId: ControlId | null = null;

  /** The control's place right now, read off the page (used the first time a control is touched). */
  const placeNow = (element: HTMLElement): Placement => {
    const box = element.getBoundingClientRect();
    const centre = toStageFraction(box.left + box.width / 2, box.top + box.height / 2);
    return { x: clamp(centre.x, 0, 1), y: clamp(centre.y, 0, 1), size: 1 };
  };

  const pick = (id: ControlId | null) => {
    pickedId = id;
    const control = CONTROLS.find((c) => c.id === id);
    picked.textContent = control ? control.label : 'Tap or drag a control';
    const size = id ? layout[id]?.size ?? 1 : 1;
    slider.value = String(Math.round(size * 100));
    slider.disabled = !id;
    sizeLabel.textContent = id ? `Size ${Math.round(size * 100)}%` : 'Size';
    for (const [handleId, handle] of handles) handle.style.borderColor = handleId === id ? '#ffd56b' : 'rgba(234,242,255,.8)';
  };

  /** Lay every handle over its control (after anything moved, was resized, or the view changed). */
  const placeHandles = () => {
    for (const control of CONTROLS) {
      const element = document.querySelector<HTMLElement>(control.selector);
      let handle = handles.get(control.id);
      // (the controls that show only when needed are shown while editing: hud.css .is-editing)
      const showing = groupOf(control) === tab && !!element && (!element.hidden || WHEN_NEEDED.has(control.id)) && element.offsetWidth > 0;
      if (!showing) {
        if (handle) handle.style.display = 'none';
        continue;
      }
      if (!handle) {
        handle = document.createElement('div');
        handle.style.cssText = 'position:absolute;box-sizing:border-box;border:2px dashed rgba(234,242,255,.8);border-radius:18px;background:rgba(94,232,200,.12);touch-action:none;';
        const name = document.createElement('span');
        name.textContent = control.label;
        name.style.cssText = 'position:absolute;left:50%;top:-18px;transform:translateX(-50%);white-space:nowrap;font-size:10px;font-weight:700;letter-spacing:.08em;color:#eaf2ff;text-shadow:0 0 4px #04060d;pointer-events:none;';
        handle.appendChild(name);
        sheet.insertBefore(handle, bar);
        handles.set(control.id, handle);
        wireHandle(handle, control.id, element as HTMLElement);
      }
      // The handle is given the control's centre and drawn size, both in the stage's own measure.
      const place = layout[control.id] ?? placeNow(element as HTMLElement);
      const size = layout[control.id]?.size ?? 1;
      const { width, height } = stageSize();
      // (the HUD may be drawn scaled as a whole: Mow & Grow draws it at 80 %, v0.10.2. The handle is in the stage's
      //  own pixels, so the control's size is turned into those)
      const root = hudRoot(), hudScale = root && root.offsetWidth > 0 ? width / root.offsetWidth : 1;
      const w = (element as HTMLElement).offsetWidth * size * hudScale;
      const h = (element as HTMLElement).offsetHeight * size * hudScale;
      handle.style.display = '';
      handle.style.width = `${w}px`;
      handle.style.height = `${h}px`;
      handle.style.left = `${place.x * width - w / 2}px`;
      handle.style.top = `${place.y * height - h / 2}px`;
    }
  };

  /** Dragging a handle moves its control; a press that hardly moves picks it. */
  const wireHandle = (handle: HTMLElement, id: ControlId, element: HTMLElement) => {
    let lastX = 0, lastY = 0, travel = 0, dragging = false;
    handle.addEventListener('pointerdown', (event) => {
      handle.setPointerCapture(event.pointerId);
      lastX = event.clientX;
      lastY = event.clientY;
      travel = 0;
      dragging = true;
      pick(id);
    });
    handle.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      // How far the finger moved on the screen, turned into the stage's own right and down.
      const screenDx = event.clientX - lastX, screenDy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      travel += Math.abs(screenDx) + Math.abs(screenDy);
      if (travel < TAP_SLOP) return;
      const { width, height } = stageSize();
      const place = layout[id] ?? placeNow(element);
      place.x = clamp(place.x + toGameX(screenDx, screenDy) / width, 0.02, 0.98);
      place.y = clamp(place.y + toGameY(screenDx, screenDy) / height, 0.04, 0.96);
      layout[id] = place;
      pin(element, place);
      placeHandles();
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      if (travel >= TAP_SLOP) saveLayout(layout);
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  slider.addEventListener('input', () => {
    if (!pickedId) return;
    const element = document.querySelector<HTMLElement>(CONTROLS.find((c) => c.id === pickedId)!.selector);
    if (!element) return;
    const place = layout[pickedId] ?? placeNow(element);
    place.size = clamp(Number(slider.value) / 100, MIN_SIZE, MAX_SIZE);
    layout[pickedId] = place;
    pin(element, place);
    saveLayout(layout);
    sizeLabel.textContent = `Size ${Math.round(place.size * 100)}%`;
    placeHandles();
  });

  barButton('Switch view', () => {
    // The game's own view button does the switching; then show the handles of whatever is on screen now.
    document.querySelector<HTMLElement>('.gd-view')?.click();
    pick(null);
    requestAnimationFrame(placeHandles);
  });
  barButton('Reset', () => {
    // Back to the game's own arrangement, here and now: every control put back in its own box and its saved place
    // forgotten (v0.2.186; before, the whole game started again to do this, which crashed on Joshua's iPhone).
    for (const control of CONTROLS) {
      const element = document.querySelector<HTMLElement>(control.selector);
      if (element) unpin(element);
      delete layout[control.id];
    }
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* nothing was saved */ }
    pick(null);
    requestAnimationFrame(placeHandles);
  });
  barButton('⇅', () => setBarEdge(!barAtBottom));
  barButton('Done', closeEditor);

  const onResize = () => placeHandles();
  window.addEventListener('resize', onResize);
  sheet.addEventListener('gdm-close', () => window.removeEventListener('resize', onResize), { once: true });

  showTab(tab);
  placeHandles();
}

function closeEditor(): void {
  if (!editor) return;
  editor.dispatchEvent(new Event('gdm-close'));
  editor.remove();
  editor = null;
  hudRoot()?.classList.remove('is-editing');
  for (const e of document.querySelectorAll('[data-gdm-edit-hide]')) e.removeAttribute('data-gdm-edit-hide');
}

// ---- Starting up ------------------------------------------------------------------------------------------------------

/** Add the "Edit controls" button to the Settings panel, once. */
function addButton(panel: Element): void {
  if (panel.querySelector('.gd-edit-controls')) return;
  const button = document.createElement('button');
  button.className = 'gd-edit-controls';
  button.textContent = 'Edit controls';
  button.style.cssText = 'display:block;width:100%;margin-top:10px;padding:9px 10px;border:1px solid rgba(94,232,200,.55);border-radius:9px;background:#101a2e;color:#eaf2ff;font:inherit;font-weight:700;';
  button.addEventListener('click', openEditor);
  // Above the version line if it is there, so the version stays the last thing in the panel.
  panel.insertBefore(button, panel.querySelector('.gd-version'));
}

// The heads-up display appears a moment after the page starts (and is made again if it is ever rebuilt), so watch
// the page: whenever its controls are there, put the saved arrangement on them and add the button to Settings.
let scheduled = false;
const refresh = () => {
  scheduled = false;
  const panel = document.querySelector('.gd-settings');
  if (panel) addButton(panel);
  // Only controls not yet pinned need doing; pinning moves an element, which this watcher would see as a change.
  for (const control of CONTROLS) {
    const place = layout[control.id];
    const element = document.querySelector<HTMLElement>(control.selector);
    if (place && element && element.dataset.gdmPinned !== '1') pin(element, place);
  }
};
new MutationObserver(() => {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(refresh);
}).observe(document.documentElement, { childList: true, subtree: true });
applyLayout();
refresh();
