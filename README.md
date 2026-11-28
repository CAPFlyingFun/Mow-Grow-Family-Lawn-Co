# 🌱 Mow & Grow: Family Lawn Co.

A stylized-realistic 3D family lawn-care business sim for desktop and mobile, set on a true-scale Kaua'i
(the same real island as Galaxy Defenders: Motherlands and Beyond Extinction). The couple's story starts in Wailua.

**Play / test:** https://capflyingfun.github.io/Mow-Grow-Family-Lawn-Co/ (Safari: Share -> Add to Home Screen. Open it once
with a signal and let "💾 saved for offline: all" show in the corner: from then on it plays with no signal at all.)

**Status:** step 1, the island viewer: the real island with 1 m lidar ground round Wailua, a free camera
(phone: stick + drag to look + ▲▼; computer: WASD, drag, Space/C, wheel for speed), places to jump to,
🧍 walk mode, and 🔍 to compare the 1 m ground with the old ~13.7 m.

The couple, Kimberly and Mark Smith (Joshua's Character Builder characters, on GDM's fast body; her live body
running), stand on the home lot: 👫 Couple to see them, 👫 Walk them to walk them round a circle, 🤰 −1% / +1% (hold to keep going) to
test her belly (her milk follows it: none to 30 %, full at 130 %).

Next: roads, houses and waterways.

## Terrain
- `tools/lidar/`: fetches NOAA's 1 m lidar of Kaua'i and makes heightmap tiles from it
  (run by `.github/workflows/fetch-lidar.yml` on GitHub's servers).
- `data/lidar/<area>/`: the raw 1 m tiles it makes (see that folder's `manifest.json` and `preview.png`).
- `tools/terrain/bake_layers.py`: makes the three layers the game draws (`public/terrain/`): 1 m Wailua,
  a 14 km region at 13.7 m, and the whole island at 109 m (the last two from GDM's island).
- `src/terrain/`: reads and draws them (chunks that get more detailed as the camera nears).

## Sources
Systems and files reused from other projects are listed in `SOURCES.md` with where they came from.
