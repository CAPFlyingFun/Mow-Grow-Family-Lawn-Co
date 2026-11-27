# 🌱 Mow & Grow: Family Lawn Co.

A stylized-realistic 3D family lawn-care business sim for desktop and mobile, set on a true-scale Kaua'i
(the same real island as Galaxy Defenders: Motherlands and Beyond Extinction). The couple's story starts in Wailua.

**Status:** early build. Step 1 is sharper ground: 1 m lidar for the play areas.

## Terrain
- `tools/lidar/`: fetches NOAA's 1 m lidar of Kaua'i and makes heightmap tiles from it
  (run by `.github/workflows/fetch-lidar.yml` on GitHub's servers).
- `public/terrain/lidar-<area>/`: the tiles it makes (see that folder's `manifest.json`).

## Sources
Systems and files reused from other projects are listed in `SOURCES.md` with where they came from.
