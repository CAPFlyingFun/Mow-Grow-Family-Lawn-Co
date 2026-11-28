# 🌱 Mow & Grow: Family Lawn Co.

A stylized-realistic 3D family lawn-care business sim for desktop and mobile, set on a true-scale Kaua'i
(the same real island as Galaxy Defenders: Motherlands and Beyond Extinction). The couple's story starts in Wailua.

**Play / test:** https://capflyingfun.github.io/Mow-Grow-Family-Lawn-Co/ (Safari: Share -> Add to Home Screen. Open it once
with a signal and let "💾 saved for offline: all" show in the corner: from then on it plays with no signal at all.)

**Status:** the first playable: Kimberly and Mark on the island (Joshua's Character Builder characters, on GDM's fast
body; her live body running), played GDM's way with GDM's own controls: the MOVE stick with its pace rings and top
pace curve, the camera stick and view switch, CAM styles, 🔄 swap, the vitals card. Played on its side (landscape), as
GDM: held upright the game pauses behind GDM's rotate cover.

⚙ **Settings** is GDM's own panel, every row of it (`src/ui/settingsFit.ts`), with **Edit controls** (GDM's: drag and
size every control, kept on the phone) and our MOW & GROW TESTS (🎥 the free camera round the island, places to jump to,
its speeds, 🧍 walk). Working now: Game speed and the 1 m ground, Kimberly's detail, frame rate, sharpness, texture sizes,
skin depth, hair strands, live body and sharp parts (these four reload the game), pregnancy and her belly (±1% held keeps
going), skin shine, the vitals card, sound, camera, food and drink, the bathroom squat, get wet, training and clearing
the saved files. The rest is GREYED OUT with the reason under it (no sky, trees, rivers, shadows, outfits, toilet, house
or minds here yet). Choices are kept on the phone (`mg.settings`).

**Unlocking a greyed row** (when the game gets what it needs): take its line out of `UNAVAILABLE` in
`src/ui/settingsFit.ts`, and make it do its job in `main.ts` `onGraphicsChange` (GDM's own `main.ts` shows how each is
wired). The panel's rows themselves are GDM's (`vendor/gdm/src/ui/hud.ts`): never edit them here.

**Gameplay (v0.8.0, `src/game/`):** three neighbours' lawns near the home lot (laid on the flattest ground found
nearby, each with a sign and a price), the old reel push mower parked by the home lot (walk to its handle, PUSH or E; it
cuts a stripe; LET GO), pay when a lawn is 95 % mown (💵 top middle, kept on the phone), lawns grow back in 15 minutes.
Pushing caps the pace at a jog and tires them faster; Kimberly stops pushing mowers at 20 weeks.

Next: the shop (better mowers), the house, roads and waterways.

## Terrain
- `tools/lidar/`: fetches NOAA's 1 m lidar of Kaua'i and makes heightmap tiles from it
  (run by `.github/workflows/fetch-lidar.yml` on GitHub's servers).
- `data/lidar/<area>/`: the raw 1 m tiles it makes (see that folder's `manifest.json` and `preview.png`).
- `tools/terrain/bake_layers.py`: makes the three layers the game draws (`public/terrain/`): 1 m Wailua,
  a 14 km region at 13.7 m, and the whole island at 109 m (the last two from GDM's island).
- `src/terrain/`: reads and draws them (chunks that get more detailed as the camera nears).

## Sources
Systems and files reused from other projects are listed in `SOURCES.md` with where they came from.
