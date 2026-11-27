// Vite build config.
// `base` must match the GitHub repo name, so the game works at
// https://capflyingfun.github.io/Mow-Grow-Family-Lawn-Co/
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
// The build's id: the commit on GitHub Actions, the time on this machine (shown in the corner, so a
// phone shows whether it has the newest build)
const BUILD_ID = (process.env.GITHUB_SHA ?? '').slice(0, 7) || `local-${Date.now().toString(36)}`;

export default defineConfig({
  base: '/Mow-Grow-Family-Lawn-Co/',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  build: { chunkSizeWarningLimit: 1500 },
});
