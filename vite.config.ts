// Vite build config.
// `base` must match the GitHub repo name, so the game works at
// https://capflyingfun.github.io/Mow-Grow-Family-Lawn-Co/
//
// THE COUPLE'S BODIES (vendor/, see vendor/README.md and SOURCES.md):
//   vendor/gdm/src    a copy of the files of Galaxy Defenders: Motherlands that make its characters' bodies
//   vendor/charb/src  a copy of the files of the Custom Character Builder System (CCBS) that they use, straight from CCBS
// Neither is edited by hand. Two small changes are made AS THE FILES ARE BUNDLED (the files on disk stay as copied),
// each checked, so a re-copy that no longer fits stops the build with a message instead of quietly breaking:
//   1. the builder's code finds its models under charb/ (public/charb/, the same files as CCBS's public/): the one
//      thing it reads to find them, `import.meta.env.BASE_URL`, gets "charb/" on the end (as GDM's own build does);
//   2. the live body (liveBody.ts) hands out its hidden builder room as `builderRoom`, and the room (builderRoom.ts)
//      its control panel as `builderUi`, so Kimberly's milk can be set as her belly changes (characters/couple.ts).
//      GDM's live body only ever sets her belly.
import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, sep } from 'node:path';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const pkg = JSON.parse(readFileSync(here('./package.json'), 'utf8'));
// The build's id: the commit on GitHub Actions, the time on this machine (shown in the corner, so a
// phone shows whether it has the newest build)
const BUILD_ID = (process.env.GITHUB_SHA ?? '').slice(0, 7) || `local-${Date.now().toString(36)}`;

const CHARB_SRC = here('./vendor/charb/src').split(sep).join('/');
const LIVE_BODY = here('./vendor/gdm/src/heroine/fast/liveBody.ts').split(sep).join('/');
const BUILDER_ROOM = here('./vendor/gdm/src/heroine/builderRoom.ts').split(sep).join('/');

function vendorFit(): Plugin {
  return {
    name: 'mow-grow-vendor-fit',
    enforce: 'pre', // (before Vite fills in import.meta.env itself)
    transform(code, id) {
      const file = id.split('?')[0].split(sep).join('/');
      if (file.startsWith(CHARB_SRC + '/') && code.includes('import.meta.env.BASE_URL'))
        return { code: code.replaceAll('import.meta.env.BASE_URL', '(import.meta.env.BASE_URL + "charb/")'), map: null };
      if (file === LIVE_BODY) {
        const at = '    setBelly(percent: number): void { const b';
        if (!code.includes(at)) this.error('vendor/gdm/src/heroine/fast/liveBody.ts changed: vite.config.ts vendorFit can no longer hand out its builder room (Kimberly\'s milk).');
        return { code: code.replace(at, '    builderRoom: room,\n' + at), map: null };
      }
      if (file === BUILDER_ROOM) {
        const at = '    scene: scene.three, model, clothTee, step, press,';
        if (!code.includes(at)) this.error('vendor/gdm/src/heroine/builderRoom.ts changed: vite.config.ts vendorFit can no longer hand out its control panel (Kimberly\'s milk).');
        return { code: code.replace(at, at + ' builderUi: ui,'), map: null };
      }
      return null;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// THE GAME AS AN APP, PLAYABLE OFFLINE (a PWA; Joshua, 2026-11-27: "save the app locally ... play the game offline or
// with no internet connection"). Adapted from GDM's vite.config.ts pwa() (2026-11-27), kept simpler.
//
// After the build this writes dist/sw.js: a "service worker", a small script the browser keeps beside the page, which
// answers the game's requests for files from a store ON THE PHONE when it has them. Two stores:
//   mg-app-<fingerprint>  the game's own page, code and small files: kept as a new version installs. The page itself is
//                         asked from the network first (so a new version arrives), and the kept one used with no signal.
//   mg-files              the BIG files: the island (terrain/), the Smiths (heroines/) and the builder's files
//                         (charb/). Each kept the first time it is used, under a fingerprint of its contents, so a push
//                         that changes one file re-downloads only that file. Once the game has been played through
//                         once with a signal, everything it needs is on the phone.
// A new version's install waits until the game says it is up ('mg-up', src/core/offline.ts), so it never competes with
// loading (what GDM learned on the iPhone, v0.2.137).
// ---------------------------------------------------------------------------------------------------------------------
function pwa(): Plugin {
  const walk = (dir: string, prefix = ''): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]));
  return {
    name: 'mow-grow-pwa',
    apply: 'build',
    enforce: 'post',
    closeBundle() {
      const dist = here('./dist');
      if (!existsSync(dist)) return;
      const files = walk(dist).filter((f) => f !== 'sw.js');
      const hashOf = (f: string) => createHash('sha256').update(readFileSync(join(dist, f))).digest('hex').slice(0, 16);
      const isBig = (f: string) => /^(terrain|heroines|charb)\//.test(f);
      const app = files.filter((f) => !isBig(f));
      const hashes: Record<string, string> = {};
      for (const f of files.filter(isBig)) hashes[f] = hashOf(f);
      const appPrint = createHash('sha256');
      for (const f of [...app].sort()) appPrint.update(f).update(readFileSync(join(dist, f)));
      const sw = `// Written by the build (vite.config.ts, pwa()). Do not edit: it is replaced on every build.
const APP = 'mg-app-${appPrint.digest('hex').slice(0, 12)}';
const FILES = 'mg-files';
const APP_FILES = ${JSON.stringify(['./', ...app.filter((f) => f !== 'index.html')])};
const HASHES = ${JSON.stringify(hashes)};
const SCOPE = new URL('./', self.location).pathname;
const keyOf = (path, hash) => SCOPE + path + '?h=' + hash;
// (a kept file is found by its address alone: ignoreVary, because a server's "Vary" header (Origin, Accept-Encoding)
//  would otherwise make the page's own requests, which carry those headers, miss a copy kept by the worker's fetch,
//  which did not: the page then failed to start with no signal. Found offline-testing, 2026-11-27.)
const ANY = { ignoreVary: true };
const ANY_QUERY = { ignoreVary: true, ignoreSearch: true };
const pathOf = (url) => (url.origin === self.location.origin && url.pathname.startsWith(SCOPE) ? decodeURIComponent(url.pathname.slice(SCOPE.length)) : null);

// (an install waits until the game is up, or 90 s at most)
let gameIsUp;
const gameUp = new Promise((up) => { gameIsUp = up; });
self.addEventListener('message', (event) => {
  if (event.data === 'mg-up') gameIsUp();
  // SAVE EVERYTHING FOR OFFLINE: every big file not kept yet, fetched and kept one at a time (the page asks once the
  // worker runs it: on the very first visit the game's files were loaded before the worker took over, so none were kept)
  else if (event.data === 'mg-save-all') event.waitUntil(saveAll());
  // how much of the game is kept on the phone (the page asks, for its "saved for offline" line)
  else if (event.data === 'mg-kept' && event.source) {
    event.waitUntil(caches.open(FILES).then((c) => c.keys()).then((keys) => {
      const kept = new Set(keys.map((r) => pathOf(new URL(r.url))));
      const all = Object.keys(HASHES);
      event.source.postMessage({ type: 'mg-kept', kept: all.filter((p) => kept.has(p)).length, all: all.length });
    }));
  }
});

let saving = null;
function saveAll() {
  if (saving) return saving;
  saving = (async () => {
    const files = await caches.open(FILES);
    for (const [path, hash] of Object.entries(HASHES)) {
      const key = keyOf(path, hash);
      if (await files.match(key, ANY)) continue;
      try {
        const response = await fetch(SCOPE + path);
        if (response.ok && response.status === 200) await files.put(key, response);
      } catch (e) { break; }   // (no signal: tried again next time)
    }
  })().finally(() => { saving = null; });
  return saving;
}

self.addEventListener('install', (event) => {
  event.waitUntil(Promise.race([gameUp, new Promise((later) => setTimeout(later, 90000))]).then(async () => {
    const cache = await caches.open(APP);
    const older = (await caches.keys()).filter((n) => n.startsWith('mg-app-') && n !== APP);
    for (const file of APP_FILES) {
      if (await cache.match(file, ANY)) continue;
      let kept = null;
      // (a code file with the same name is the same file: its name carries a fingerprint of its contents)
      if (file.startsWith('assets/')) for (const name of older) { kept = await (await caches.open(name)).match(file, ANY); if (kept) break; }
      if (kept) { await cache.put(file, kept); continue; }
      const response = await fetch(file, { cache: 'no-cache' });
      if (!response.ok) throw new Error('could not fetch ' + file);
      await cache.put(file, response);
    }
    await self.skipWaiting();
  }));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const n of await caches.keys()) if (n.startsWith('mg-app-') && n !== APP) await caches.delete(n);
    const files = await caches.open(FILES);
    for (const request of await files.keys()) {
      const url = new URL(request.url);
      if (HASHES[pathOf(url)] !== url.searchParams.get('h')) await files.delete(request); // (changed, or no longer used)
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const path = pathOf(url);
  if (path === null) return;
  // the page: the network first (a new version), the kept page with no signal
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request, { cache: 'no-store' }).then((response) => {
      const copy = response.clone();
      event.waitUntil(caches.open(APP).then((c) => c.put('./', copy)).catch(() => {}));
      return response;
    }).catch(() => caches.match('./', ANY_QUERY)));
    return;
  }
  // a big file: the kept copy of these contents, else the network (and keep it)
  const hash = HASHES[path];
  if (hash) {
    const key = keyOf(path, hash);
    event.respondWith(caches.open(FILES).then((files) => files.match(key, ANY).then((hit) => hit || fetch(request).then((response) => {
      if (response.ok && response.status === 200) event.waitUntil(files.put(key, response.clone()).catch(() => {}));
      return response;
    }))));
    return;
  }
  // anything else of the game's: the kept copy, else the network (and keep it)
  event.respondWith(caches.open(APP).then((c) => c.match(request, ANY_QUERY).then((hit) => hit || fetch(request).then((response) => {
    if (response.ok && response.status === 200) event.waitUntil(c.put(request, response.clone()).catch(() => {}));
    return response;
  }))));
});
`;
      writeFileSync(join(dist, 'sw.js'), sw);
      console.log(`[pwa] wrote dist/sw.js: ${app.length} app files kept at install, ${Object.keys(hashes).length} big files kept on first use`);
    },
  };
}

/** The bytes each of the couple's three big loads fetches (for the loading screen's MB count and bar):
 *  her body (her baked look + her braid), her live body (the builder's files but his and her hair), him (his baked look,
 *  the man's body and his hair). Worked out from the files themselves at build time. */
function loadBytes() {
  const size = (rel: string): number => {
    const p = here(`./public/${rel}`);
    if (!existsSync(p)) return 0;
    const walk = (d: string): number => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? walk(join(d, e.name)) : readFileSync(join(d, e.name)).length), 0);
    try { return walk(p); } catch { return readFileSync(p).length; }
  };
  const herHair = size('charb/models/hair/braid.glb') + size('charb/models/hair/braid-light.glb');
  const him = size('heroines/mark') + size('charb/models/male-base.glb') + size('charb/models/hair/male/side-part.glb') + size('charb/models/hair/male/side-part-light.glb');
  const her = size('heroines/kimberly') + herHair;
  const live = size('charb') - herHair - (him - size('heroines/mark'));
  return { kimberly: her, live, mark: him };
}

export default defineConfig({
  base: '/Mow-Grow-Family-Lawn-Co/',
  resolve: { alias: { '@charb': CHARB_SRC } },
  plugins: [vendorFit(), pwa()],
  define: {
    __MG_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    __LOAD_BYTES__: JSON.stringify(loadBytes()),
    // (the builder's own build constants: vendor/charb/src/env.d.ts says what each is. No per-file revisions)
    __APP_VERSION__: JSON.stringify('in-mow-and-grow'),
    __BUILD_COMMIT__: JSON.stringify('in-mow-and-grow'),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    __RELAY_URL__: JSON.stringify(''),
    __PUBLIC_REV__: JSON.stringify({}),
    __PUBLIC_SIZE__: JSON.stringify({}),
    // (not CCBS's work preview: the room acts as on its real site. Its code checks for this one being set, so leaving it
    // out would work too; said here so nothing is left to a guess)
    __CCBS_PREVIEW__: JSON.stringify(false),
  },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 4000 },
});
