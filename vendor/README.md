# vendor/: copied code, never edited here

| Folder | What | From |
| --- | --- | --- |
| `gdm/src/` | the files of Galaxy Defenders: Motherlands that make its characters' bodies (the fast body, its looks, the live body), and play them (pace, motion, body turning, the camera rig, the vitals, their panel, the breathing sound, the pregnancy chart), and GDM's on-screen controls (`ui/hud.ts`, `hud.css`, `input/controls.ts`) | `CAPFlyingFun/Galaxy-Defenders-Motherlands`, `Game/src/`, commit `c07b6b0` (2026-11-27) |
| `charb/src/` | the files of GDM's `Char_B/src/` (its copy of the Custom Character Builder System, builder commit `0e66b62`, v0.9.76) that those use | the same GDM commit |

**Only the files they need** (292, found by following their imports from `createFastHeroine`, `openLiveBody`,
`LOOKS`, and for playing them `Pace`, `PlayerMotion`, `BodyTurn`, `CameraRig`, `HeroineVitals`, `VitalsPanel`,
`BreathSound`, `Sound`, `PregnancyPlan`, `Hud` and `Controls`, type-only imports included; plus `ui/hud.css`), each copied unchanged to the same path. Since v0.7.0 also GDM's pause menu and its Settings -> Edit controls (`ui/pauseMenu.ts`, `ui/pauseMenu.css`, `ui/layoutEditor.ts`, the same commit). `ui/layoutEditor.ts` and `ui/hud.css` copied again from GDM v0.2.186 (commit c34921a, 2026-11-28: Edit controls in tabs, Reset without a restart, handles that match a scaled HUD; before that v0.2.185, 94eec0d): its `addControls`, so Mow & Grow's money and yard banners are in Edit controls too, and its own store for the arrangement (`<meta name="gdm-layout-key" content="mg.hudLayout">` in index.html), never GDM's. `core/textureSizes.ts` copied again from GDM v0.2.188 (commit 4de3fe9, 2026-11-29: `remakeAllTextures`, every sized picture made again when the phone gives the graphics back). Nothing else of either repo.

**Their files are this game's own:** `public/charb/` (the 18 builder files the Smiths load, copied unchanged from
GDM's `Char_B/public`, listed in `public/charb/FILES.json`) and `public/heroines/kimberly/`, `mark/` (their baked
looks, see SOURCES.md).

**Changed only as they are bundled** (`vite.config.ts` `vendorFit`; the files on disk stay as copied, and each change
stops the build with a message if a re-copy no longer fits): the builder finds its files under `charb/`; the live body
hands out its hidden builder room, and the room its control panel, so Kimberly's milk can be set.

**THE BOUNDARY:** the game talks to them only through `src/characters/couple.ts`, `smiths.ts` and
`src/player/player.ts` (which links the playing pieces up as GDM's `main.ts` does), and the vitals panel, `Hud`, `Controls`, the pause menu and the controls editor in `main.ts` (what of the HUD has no use here yet is hidden in `src/style.css`, and GDM's Settings panel is fitted to this game by `src/ui/settingsFit.ts` once made: never changed in its files) (`createFastHeroine`,
`openLiveBody`, `LOOKS`, `LOOK_GEAR`, `setPosition`, `setYaw`, `setGround`, `setWalk`, `setBelly`, `update`). To update: copy the same files again from a newer GDM
commit (and any new ones their imports now reach), change the commits above, build, and test. Fixes belong in GDM
(or the builder) first, then are copied here.
