# Where reused things come from

| What | From | Notes |
| --- | --- | --- |
| Island world mapping (56 km square, lon/lat box, 64 x 64 grid of 875 m) | Galaxy Defenders: Motherlands, `Game/public/island/kauai/manifest.json` (from Beyond Extinction) | the numbers only, so our tiles line up with GDM's island |
| 1 m terrain | NOAA, 2013 USACE NCMP Topobathy Lidar DEM (LMSL): Kauai, HI (dataset 9335) | public data, fetched by the lidar workflow |
| Island heights: `public/terrain/island.png` (GDM's `overview.png`, copied) and `region.png` (cut from GDM's 8 x 8 `kauai/height` tiles) | Galaxy Defenders: Motherlands `Game/public/island/kauai/` (copied there from Beyond Extinction; AWS Terrain Tiles, z14) | baked by `tools/terrain/bake_layers.py` |
| Terrarium height encoding (R*256 + G + B/256 - 32768) | the same as GDM and Beyond Extinction | |
| The sea: `src/world/ocean.ts` (swell, ripples, reef colours, surf, sky sheen) | GDM `Game/src/world/island/ocean.ts` (from Beyond Extinction's `KauaiStreamScene.ts`) | changed: our (0, 0) is the grid centre; two shoreline pictures (whole island + 2 m Wailua from the lidar); reaches 90 km; pictures handed in by the loader |
| Ripples picture `public/terrain/water_normal.png` | GDM `Game/public/island/textures/water_normal.png` (from Beyond Extinction) | copied as-is |
| The couple's bodies: GDM's fast body, its looks list and the live body (`vendor/gdm/src/`) | GDM `Game/src/`, commit `c07b6b0` | copied unchanged; see `vendor/README.md` |
| Playing them (`src/player/player.ts`): pace rings and winded, motion, body turning, camera rig, vitals (heart, breathing, stamina, energy...), vitals panel, breathing sound, pregnancy chart (`vendor/gdm/src/input`, `camera`, `vitals`, `audio`, `heroine/pregnancyPlan.ts`) | GDM `Game/src/`, commit `c07b6b0` | copied unchanged; linked up as GDM's `main.ts` does (its order and numbers: WINDED_IN, WET_HOLD, zoom start, training, volumes) |
| The on-screen controls (`vendor/gdm/src/ui/hud.ts`, `hud.css`, `input/controls.ts`): MOVE stick, pace rings, top pace, view switch, camera stick, CAM styles, 🔄, ⚙ Settings, notices | GDM `Game/src/`, commit `c07b6b0` | copied unchanged; the guns' buttons, 🔦, 🚽, crouch/prone and the prompt hidden by `src/style.css`; GDM's Settings panel fitted to this game by `src/ui/settingsFit.ts` (every row kept; what this game can't do yet greyed out with the reason, a few notes written again, our 1 m ground and TESTS rows added in its look) |
| Settings -> Edit controls (`vendor/gdm/src/ui/layoutEditor.ts`) and the pause menu (`ui/pauseMenu.ts`, `pauseMenu.css`) | GDM `Game/src/`, commit `c07b6b0` | copied unchanged (v0.7.0) |
| The stage, the rotate cover and its styles (`index.html` #stage, #rotate-cover; `src/style.css`) | GDM `Game/index.html` (c07b6b0) | copied; the cover's loading part shows our loading card's numbers |
| Kimberly's breathing (`public/audio/breathing/female-*.mp3`, `female.json`) | GDM `Game/public/audio/breathing/` (Joshua's ElevenLabs files, leveled by GDM's `scripts/make_breathing.py`) | copied as-is |
| The Character Builder's code they use (`vendor/charb/src/`) | GDM `Char_B/src/` (builder `0e66b62`, v0.9.76) | copied unchanged |
| The builder's files the Smiths load (`public/charb/`, 18 files, 45 MB) | GDM `Char_B/public/` (builder `0e66b62`) | copied unchanged; `public/charb/FILES.json` lists them |
| Kimberly and Mark Smith (`data/characters/`) | Joshua's Character Builder export, 2026-11-27 (with her uploaded fabric picture) | `looks.json`: Kimberly at 0 % belly and 0 % milk at his word |
| Their baked looks (`public/heroines/kimberly/`, `mark/`) | made by GDM's bake page (`Game/bake.html`, `scripts/bake_heroine.py`) on a local, unpushed copy of GDM with these two looks added, her fabric picture put in the builder's picture store first; `skinHeight.webp` by GDM's `scripts/make_skin_height.py` | re-bake after changing either look |

| App icon (`public/icons/`, `public/favicon.png`; original in `data/art/`) | made by Joshua with Wonder AI, 2026-11-27 | resized only (192 and 180 cropped a little tighter so the faces read at home-screen size) |
| Offline play (`vite.config.ts` pwa(), `src/core/offline.ts`) | adapted from GDM's `vite.config.ts` pwa() | simpler; adds "save everything" after the first visit, and finds kept files with ignoreVary (see the comment there) |
| The business's buttons and cards (`src/game/ui/economyUi.ts`, `economy.css`) | look and tap handling from GDM `Game/src/ui/hud.ts` / `hud.css` (94eec0d) | written new in their look |
| The shed's shop (`src/game/mowers/shop.css`) | GDM's Settings panel look (`hud.css`, 94eec0d) | written new in its look |
| The yards' plants (`src/world/flora/`) | adapted from GDM `Game/src/world` tree models and tree placing (94eec0d) | new Kauaʻi kinds drawn in code; instanced; kinds share draws |
| Seeded random numbers (mulberry32, in lots and flora) | public-domain mulberry32 | as-is |
| Sitting on a riding mower or in the pickup (`src/game/mowers/rider.ts`): GDM's seat numbers `SEAT_TOP` 0.505 m and `SEAT_BACK` 0.37 m (`riders.ts`), the body's own `seatFor()`, and keeping a body seated by asking `sitFor(seconds, true)` each frame | GDM `Game/src/world/home/homeBlocks.ts` (SEAT_TOP), `homeLayout.ts` (SEAT_BACK), `homeMindBody.ts` (`sitFor(SIT_AHEAD, true)`), commit 94eec0d | the numbers and the way of using GDM's own API; no code copied. The footboards are built SEAT_TOP under and SEAT_BACK ahead of each seat |
| Hands on the steering wheel and levers (`rider.ts`), and on the push mowers' grips (`crew.ts`) | this game's own `src/game/game.ts` `grip()` (v0.9.0), which follows GDM main.ts's chair backrest grip (`gripPose`, `reach`, `moveReach`, `hold`) | `grip()` moved into `crew.ts` unchanged but for whose mower it is; the wheel's and levers' grips are new |
| The trailer's hitch (`src/game/vehicles/trailer.ts`) | the textbook tractrix ("a trailer follows its hitch"), written new | no code from elsewhere |
