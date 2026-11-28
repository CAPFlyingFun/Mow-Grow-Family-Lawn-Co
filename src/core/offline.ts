// ============================================================================
// offline.ts: THE GAME WITHOUT A SIGNAL (Joshua, 2026-11-27: the internet was down on and off for days, "SOS only",
// airplane mode; "would need a fallback to know, 'hey, it's offline'").
//
// 1. Starts the service worker (dist/sw.js, written by vite.config.ts pwa()), which keeps the game's files on the
//    phone: its code when it installs, and each big file (the island, the Smiths, the builder's files) the first
//    time it is used. Played through once with a signal, the game then starts and plays with none.
// 2. A small note at the bottom of the screen:
//      📴 "No signal: playing from the files saved on this phone"  (while offline)
//      📶 "Back online"                                             (for a few seconds when the signal returns)
//      a file that could not be fetched while offline says what is missing instead of failing quietly.
// 3. "Saved for offline: 38 of 38 files" in the readout, asked of the worker (savedLine()).
// ============================================================================

const note = () => document.getElementById('offlineNote');
let kept = { kept: 0, all: 0 };
let hideTimer = 0;

function show(text: string, ok = false, forMs = 0) {
  const el = note();
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('ok', ok);
  el.classList.remove('hidden');
  clearTimeout(hideTimer);
  if (forMs) hideTimer = window.setTimeout(() => el.classList.add('hidden'), forMs);
}

function showState() {
  if (!navigator.onLine) show('📴 No signal: playing from the files saved on this phone');
  else show('📶 Back online', true, 3000);
}

/** Start it all (once, at the start). */
export function startOffline(): void {
  addEventListener('offline', showState);
  addEventListener('online', showState);
  if (!navigator.onLine) showState();
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((e) => console.warn('[offline] no service worker:', e));
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'mg-kept') kept = { kept: e.data.kept, all: e.data.all };
  });
  // (how much is saved: asked now and then)
  setInterval(() => navigator.serviceWorker.controller?.postMessage('mg-kept'), 4000);
}

/** The game is up: a waiting new version may now install (it never competes with loading), and everything not yet
 *  saved on the phone is saved, quietly, one file at a time (again whenever a new worker takes over). */
export function gameIsUp(): void {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  sw.controller?.postMessage('mg-up');
  sw.ready.then((r) => { r.waiting?.postMessage('mg-up'); r.installing?.postMessage('mg-up'); r.active?.postMessage('mg-up'); }).catch(() => {});
  const saveAll = () => sw.controller?.postMessage('mg-save-all');
  saveAll();
  sw.addEventListener('controllerchange', saveAll);
}

/** A file could not be loaded: if there is no signal, say so plainly. */
export function missingOffline(what: string): void {
  if (!navigator.onLine) show(`📴 No signal, and ${what} isn't saved on this phone yet. Open the game once with a signal to save it.`);
}

/** For the readout: how much of the game is saved on the phone. */
export function savedLine(): string {
  if (!kept.all) return '';
  return kept.kept >= kept.all ? '💾 saved for offline: all' : `💾 saved for offline: ${kept.kept} of ${kept.all} files`;
}

/**
 * CLEAR SAVED FILES (Settings -> TEST TOOLS; GDM's own button, core/freshStart.ts, made for this game): everything Mow &
 * Grow keeps on this phone (its stores, 'mg-…', and its service worker) is let go, then the game starts again and
 * downloads it all. Its settings are kept. Only this game's: other games on the same site keep theirs.
 */
export async function clearSavedFiles(): Promise<void> {
  try {
    for (const name of await caches.keys()) if (name.startsWith('mg-')) await caches.delete(name);
  } catch { /* (no stores here) */ }
  try {
    const scope = new URL(import.meta.env.BASE_URL, location.href).href;
    for (const r of await navigator.serviceWorker.getRegistrations()) if (r.scope === scope) await r.unregister();
  } catch { /* (no service worker here) */ }
  const { restartGame } = await import('../../vendor/gdm/src/core/restart');
  restartGame();
}
