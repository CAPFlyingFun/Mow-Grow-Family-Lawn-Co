// Vite build config.
// `base` must match the GitHub repo name, so the game works at
// https://capflyingfun.github.io/Mow-Grow-Family-Lawn-Co/
//
// THE COUPLE'S BODIES (vendor/, see vendor/README.md and SOURCES.md):
//   vendor/gdm/src    a copy of the files of Galaxy Defenders: Motherlands that make its characters' bodies
//   vendor/charb/src  a copy of the files of GDM's Char_B (the Custom Character Builder System) that they use
// Neither is edited by hand. Two small changes are made AS THE FILES ARE BUNDLED (the files on disk stay as copied),
// each checked, so a re-copy that no longer fits stops the build with a message instead of quietly breaking:
//   1. the builder's code finds its models under charb/ (public/charb/, the same files as GDM's copy): the one
//      thing it reads to find them, `import.meta.env.BASE_URL`, gets "charb/" on the end (as GDM's own build does);
//   2. the live body (liveBody.ts) hands out its hidden builder room as `builderRoom`, and the room (builderRoom.ts)
//      its control panel as `builderUi`, so Kimberly's milk can be set as her belly changes (characters/couple.ts).
//      GDM's live body only ever sets her belly.
import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sep } from 'node:path';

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

export default defineConfig({
  base: '/Mow-Grow-Family-Lawn-Co/',
  resolve: { alias: { '@charb': CHARB_SRC } },
  plugins: [vendorFit()],
  define: {
    __MG_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    // (the builder's own build constants: vendor/charb/src/env.d.ts says what each is. No per-file revisions)
    __APP_VERSION__: JSON.stringify('in-mow-and-grow'),
    __BUILD_COMMIT__: JSON.stringify('in-mow-and-grow'),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    __RELAY_URL__: JSON.stringify(''),
    __PUBLIC_REV__: JSON.stringify({}),
    __PUBLIC_SIZE__: JSON.stringify({}),
  },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 4000 },
});
