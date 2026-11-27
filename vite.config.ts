// Vite build config.
// `base` must match the GitHub repo name, so the game works at
// https://capflyingfun.github.io/Mow-Grow-Family-Lawn-Co/
//
// THE COUPLE'S BODIES (vendor/, see vendor/README.md and SOURCES.md):
//   vendor/gdm/src    a copy of the files of Galaxy Defenders: Motherlands that make its two characters
//   vendor/charb/src  a copy of the files of GDM's Char_B (the Custom Character Builder System) that they use
// Neither is edited by hand. Their code is bundled into this game, but their MODELS AND PICTURES are not copied: they
// are read from GDM's own live site (the same address as this one, capflyingfun.github.io, so the browser allows it),
// by changing the one thing both read to find their files, `import.meta.env.BASE_URL`, as each file goes by.
import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sep } from 'node:path';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const pkg = JSON.parse(readFileSync(here('./package.json'), 'utf8'));
// The build's id: the commit on GitHub Actions, the time on this machine (shown in the corner, so a
// phone shows whether it has the newest build)
const BUILD_ID = (process.env.GITHUB_SHA ?? '').slice(0, 7) || `local-${Date.now().toString(36)}`;

/** Where GDM's own files are served (its heroines/ folder and its copy of the builder's files, charb/). */
const GDM_SITE = 'https://capflyingfun.github.io/Galaxy-Defenders-Motherlands/';
const GDM_SRC = here('./vendor/gdm/src').split(sep).join('/');
const CHARB_SRC = here('./vendor/charb/src').split(sep).join('/');

/** The copied code finds its files on GDM's site: GDM's own under the site, the builder's under its charb/ folder. */
function gdmFiles(): Plugin {
  return {
    name: 'mow-grow-gdm-files',
    enforce: 'pre', // (before Vite fills in import.meta.env itself)
    transform(code, id) {
      const file = id.split('?')[0].split(sep).join('/');
      const base = file.startsWith(CHARB_SRC + '/') ? GDM_SITE + 'charb/' : file.startsWith(GDM_SRC + '/') ? GDM_SITE : null;
      if (!base || !code.includes('import.meta.env.BASE_URL')) return null;
      return { code: code.replaceAll('import.meta.env.BASE_URL', JSON.stringify(base)), map: null };
    },
  };
}

export default defineConfig({
  base: '/Mow-Grow-Family-Lawn-Co/',
  resolve: { alias: { '@charb': CHARB_SRC } },
  plugins: [gdmFiles()],
  define: {
    __MG_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    // (the builder's own build constants: vendor/charb/src/env.d.ts says what each is. No per-file revisions: the
    //  browser's own cache keeps GDM's files)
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
