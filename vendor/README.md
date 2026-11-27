# vendor/: copied code, never edited here

| Folder | What | From |
| --- | --- | --- |
| `gdm/src/` | the files of Galaxy Defenders: Motherlands that make its two characters (the fast body, its looks, the live body) | `CAPFlyingFun/Galaxy-Defenders-Motherlands`, `Game/src/`, commit `c07b6b0` (2026-11-27) |
| `charb/src/` | the files of GDM's `Char_B/src/` (its copy of the Custom Character Builder System, builder commit `0e66b62`, v0.9.76) that those use | the same GDM commit |

**Only the files they need** (270, found by following their imports from `createFastHeroine`, `openLiveBody` and
`LOOKS`, type-only imports included), each copied unchanged to the same path. Nothing else of either repo.

**Their models and pictures are not copied.** They are read from GDM's live site
(`https://capflyingfun.github.io/Galaxy-Defenders-Motherlands/`, its `heroines/` and `charb/` folders): see
`vite.config.ts` (`gdmFiles`), which changes `import.meta.env.BASE_URL` in these files as they are bundled.

**THE BOUNDARY:** the game talks to them only through `src/characters/couple.ts` (`createFastHeroine`, `openLiveBody`,
`setPosition`, `setYaw`, `setGround`, `setWalk`, `update`). To update: copy the same files again from a newer GDM
commit (and any new ones their imports now reach), change the commits above, build, and test. Fixes belong in GDM
(or the builder) first, then are copied here.
