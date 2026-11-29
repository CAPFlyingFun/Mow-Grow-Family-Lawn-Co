# Mow & Grow: Family Lawn Co. — Development Plan

**Status: APPROVED by Joshua, 2026-11-28** (written at v0.8.4). **Phase 1 joined up in v0.9.0:** streams A (business), B (mowers and shed), D (the street) and E (grass and plants) are built and wired together in `src/game/game.ts`. This file is the order of work for everyone, people
and agents: each work stream keeps its own section up to date as it goes. GAME_DESIGN.md holds the design itself.

---

## 1. The game in one paragraph

Kimberly and Mark Smith start a family lawn-care business in Wailua on Kauaʻi, with one old reel mower. You play them
(swap between them, GDM's controls and bodies), mow lawns for money, buy and upgrade better mowers, then a pickup and a
trailer, take contracts further out, and, around the time Kimberly is pregnant, hire staff — which unlocks the IDLE game:
crews mowing for you while you are away, the business growing town by town (Wailua → Kapaʻa → Līhuʻe → Poʻipū → Mānā)
until you run the whole island. A short story (rival Garrett Kalani, baby Hope, the islet Moku Iki, the storm clean-up)
runs on top. Idle is the main game, like Anthill Airways; the story pauses while you play idle.

## 2. Where we are (v0.8.4, live)

| Done | Where |
|---|---|
| The whole island at true scale: 1 m lidar round Wailua, 13.7 m region, 109 m island; sea; floating origin (sharp up close) | `src/terrain`, `src/world/ocean.ts`, `tools/` |
| PWA: plays offline, files kept on the phone, loading screen with ETA and stall check | `src/core`, `vite.config.ts` |
| Kimberly and Mark (GDM bodies, live body, pregnancy, milk), swap 🔄 | `src/characters` |
| GDM's movement, vitals, breathing, winded, camera styles, HUD, Settings, Edit controls, pause cover | `src/player`, `src/ui`, `vendor/gdm` |
| First gameplay: 3 neighbours' lawns (grass that sways, cut stripes, regrows), reel mower with hands on the grips, pay at 95 %, money saved | `src/game` |

## 3. Rules every stream follows

1. **GDM's files are never edited here** (`vendor/gdm`, `vendor/charb`). A change GDM needs is made in GDM first,
   pushed with Joshua's OK, then copied over again (`vendor/README.md` says which commit).
2. **The two games never touch each other**: Mow & Grow's settings and layouts are kept under `mg.*` names.
3. **Reuse before building**: GDM, Beyond Extinction, Anthill Airways, Ant Scout and the Character Builder are
   references; anything taken from them is copied (never linked) and written down in `SOURCES.md`.
4. **Every on-screen piece** is in GDM's look and movable in Edit controls (`addControls`).
5. **Joshua's phone decides performance**: give an opinion, build what he asks, measure on his phone (FPS line).
   Budget for now: 55+ FPS on his iPhone 15 Plus, whole download under ~100 MB, everything works offline.
6. **Pushing**: only when Joshua says "good to push"; one push at a time, after the last deploy succeeded and 5 minutes
   have passed. Version bumped each push; the version shows on the loading screen.
7. **Comments explain the why**, in plain words, with Joshua's own words and the date where a decision came from him.

## 4. How the agents work together (once approved)

- **One integrator (the main Claude session)** owns `src/main.ts`, `index.html`, `package.json`, this plan, and every
  merge and push. Stream agents never push.
- **Each stream agent** works in its own git worktree/branch (`stream/<name>`), inside the folders its stream owns
  (table below), and talks to the rest of the game only through the small interfaces in `src/game/contracts.ts`
  (made first, by the integrator). It ends each task with: what changed, how it was tested (screenshots from the one
  shared preview), and anything another stream needs.
- **Merging**: the integrator merges a stream when it builds, type-checks and looks right in the preview, bumps the
  version, and asks Joshua "good to push or wait?". Streams that touch the same file wait their turn.
- **At most 3–4 streams at once**, so reviews stay careful and the phone budget is watched.

## 5. The work streams

Each has: what it owns, what it builds, what it reuses, and "done when". Order inside a stream is top to bottom.

### A. Game core & economy — `src/game/core/`, `src/game/economy/`
- **Save system**: one versioned save (`mg.save.v2`) for money, owned mowers/vehicles, upgrades, customers, staff,
  story progress, the clock; save on every change and on leaving; old v1 save carried over.
- **Game clock**: Fast (24-min day) / Relaxed (~1 h day) / Real Hawaiʻi time, set in Settings, the story may override;
  day/night sky later. Lawns grow by game time instead of real minutes.
- **Jobs**: customers with a lawn, a price, how often (weekly / fortnightly), what they care about. Early jobs from
  door-knocking and flyers; later the 📱 business phone app (job board, accept/decline, map).
- **Quality score** (Joshua: coverage, neatness, stripes, speed, care): each job graded 1–5 ⭐; tips, repeat bookings
  and word of mouth from it.
- **Offline**: timers keep running while away, then wait for the player; idle income capped (~8 h).
- *Done when*: a day of jobs can be booked, done, graded and paid, closed and reopened with nothing lost.

### B. Mowers, vehicles & the shop — `src/game/mowers/`, `src/game/vehicles/`
- **The mower list** (approved 2026-11-27): reel (free) → corded electric $500 → gas push $1k → self-propelled $2k →
  cordless $3.5k → wide walk-behind $6k → lawn tractor $10k → zero-turn $20k → stand-on $35k → **Cloud Nine** AC cab
  $60k (Kimberly to 36 weeks) → late game: 72″ zero-turn $80k, robot $25k, batwing $150k. Each modelled from shapes,
  as the reel mower is, sized and shaped like the real thing.
- **Upgrades, Hill Climb style**: tracks (engine/speed, blades/cut width, deck/quality, tires/grip on slopes,
  fuel/battery), 10 levels each, level 1 = 5 % of the mower's price, +40 % a level.
- **Buy / sell / trade in**: sell 50 % (+50 % of upgrades), trade-in 60 % (+50 %); personal fleet and business fleet
  kept apart; staff get the same model or one step down; fleet size by staff count.
- **Riding mowers driven**, then the **pickup truck**, then **trailers** (load the mower up a ramp), later dump truck,
  box truck, flatbed. Light-sim driving (Truck Driving Simulator touch), and **auto-travel** Lords Mobile style (ETA
  from the real road distance, a 🛻 on the map, speed-ups earned in game, recall).
- **Pregnancy limits** (Joshua, 2026-11-28): any mower to 28 weeks (stand-on counts as riding); then powered push
  mowers when needed and the Cloud Nine to 36, riding preferred from 30; no hand reel after 28; field work stops at 36.
  Play her on the big mower and him on the small one (or the other way): **each of them can have a mower out**.
- *Done when*: buy the gas push mower with lawn money, upgrade it, mow faster and better; then drive the pickup with
  the mower on a trailer to a job.

### C. Roads & the town — `src/world/roads/`, `tools/roads/`
- **Real main roads** (Kūhiō Hwy, Kuamoʻo Rd...) from OpenStreetMap, fetched by a GitHub Action (as the lidar is),
  baked to a small file; **procedural neighbourhood streets** between them (hybrid, decided 2026-11-27).
- Roads drawn on the ground (asphalt, lines, verges), following the 1 m terrain; the road graph kept for driving,
  auto-travel ETAs and AI cars.
- *Done when*: Wailua's real roads and one procedural neighbourhood are drawn, and a route from home to a job can be
  found on them.

### D. Houses, lots & yards — `src/world/lots/`
- **Lots along the streets**: each lot a house, a driveway, and a yard whose lawn has a real shape (front and back,
  round beds, paths, trees to mow round), replacing today's floating rectangles.
- **Procedural houses** in island styles (plantation cottage, beach house, family home, church, beach park), low
  detail from far, inside only where the story needs it; GDM's `world/home` (rooms, doors, navigation) reused for the
  couple's own house near the water.
- **15–25 properties** in the starting area first (decided 2026-11-27), more once the game works well.
- *Done when*: a street of real-looking homes with yards, each one a customer the jobs system can book.
- **Status (2026-11-28, `stream/house`, the home stream)**: Joshua, "what about going in the house to eat and explore,
  I wasn't able to walk up or down the stairs… a personal inventory with a house key 🔑". Built and self-tested, not yet
  wired in (the integrator wires it: `src/world/home/wire.ts` `wireHome`, one call from game.ts). PORCHES, DECKS, STEPS
  (a smooth ramp), LANAIS AND CARPORTS are walked on (`world/lots/floors.ts`, the player's `floorAt`), their railings
  and the steps' sides stop you (`yards.ts` `rails`, `streetWalls.ts`). THE HOME (`src/world/home/`, GDM's home system
  copied and adapted: SOURCES.md) has our bedroom, the nursery 👶, a bathroom, the kitchen, the living room, the entry
  and the hall inside D's house body; its front door (GDM's door) opens at OPEN DOOR with the house key and locks itself
  behind you; FRIDGE / PANTRY (GDM's food panel), DRINK WATER, USE TOILET, SHOWER, SIT DOWN, LIE DOWN, GET UP; the roof
  fades while the camera is inside. THE BAGS 🎒 (`src/game/inventory/`): each of them's own, a house key in each, saved.
  `src/world/home/selftest.ts` (77 checks). For the mind (F): `home.spots()` and `home.life.start(who, objectId, slotId)`.

### E. Landscaping & grass — `src/world/flora/`, `src/game/lawn*`
- **GDM's island flora copied over** (trees, palms, shrubs, its ground textures), placed on the lots and round town.
- **Grass at scale**: near lawns as today's tufts, far lawns as a flat textured patch, so a whole street costs little;
  grass that grows by game time; weeds, leaves and edges later as extra job types (edging, hedge trimming, leaf
  blowing, planting) — the "Grow" in Mow & Grow.
- **Waterways**: GDM's `hydro.ts` streams and rivers (the Wailua River) brought over.
- *Done when*: Wailua looks like a green island town, and 20 lawns on screen still run at 55+ FPS on Joshua's phone.

### F. AI brain 🧠 — `src/mind/` (copied from GDM `mind/`)
- **GDM's mind copied** (needs, feelings, activities, commitment, decision log), renamed and given lawn work: the one
  you are not playing gets on with their day (rest, eat, help, mow).
- **Mowing in real patterns**: stripes along the long side, a perimeter lap first, turning at the ends, diagonals for
  variety; the same planner later drives staff and robot mowers.
- **Staff**: hired workers with skills, levels, pay, happiness, training (a few hand-written, the rest generated),
  each crew going to its jobs on its own — the idle game.
- *Done when*: switch to Kimberly and Mark finishes the lawn he started, in neat stripes, by himself.
- **Status (2026-11-28, `stream/mind`)**: built and self-tested, not yet wired in. `src/mind/` has GDM's mind copied and
  given lawn work, the mowing planner (`mowPlan.ts`: laps round the edge and the beds, stripes along the long side,
  diagonals on odd weeks), the path follower (`follow.ts`: pure pursuit, the mower turned on the spot at stripe ends)
  and `createCompanion` (`companion.ts`). `src/mind/selftest.ts` (run with esbuild + node, as the mowers' one) checks
  coverage ≥ 97 % on a rectangle, an L and a lawn with a bed, mow vs rest by stamina, Kimberly's weeks, and Mark
  finishing a lawn he started by himself. The integrator wires it (Player `steer`/`put`, game.ts, main.ts).
- **The rig and the hybrid mowing path (2026-11-28, `stream/mind`, after v0.10.7)**: Kimberly got stuck in fence lines
  and walked into the house on Joshua's iPhone; his answer, "a hybrid mowing path… it uses A*, but also the preset
  patterns… think of it like a truck 🛻 and trailer", and "messy at first and it automatically gets better the more you
  do it and level up". Built: the person and the push mower as one rig (`rig.ts`: never spun on the spot, a turning
  radius, pulled back where there is no room, the person stepping out to the side along a wall: the hitch), hybrid A*
  with Reeds-Shepp shots round the house, beds, trees and fences (`hybridAStar.ts`, `reedsShepp.ts`), the patterns as
  runs joined by it (`mowJob.ts`: neat laps and stripes, nearest grass, messy wandering, then a sweep of what is left),
  a mowing skill that grows with every square metre mown, saved, levels 1-10 (`skill.ts`), walking round the walls
  (`planWalk`), and `rigStep` for the played person's mower (it trails their turn, within 50°). `selftest.ts` now
  also mows four real lots of D's street in each pattern and at each skill: never inside a wall (person or deck),
  ≥ 97 % of every lawn piece cut, and draws each as a top-down picture into `test-out/`.

### G. Town life — `src/world/people/` (Anthill Airways' crowd approach)
- Neighbours walking, kids, dogs; cars and trucks on the roads; customers who come out to pay or chat; Garrett
  Kalani's crew competing for jobs.
- *Done when*: Wailua feels lived in without costing the phone more than ~5 FPS.

### H. Story — `src/story/`
- The approved outline as chapters with triggers (money, jobs done, weeks along), short dialogue in GDM's look,
  pregnancy beats (scan, kicks, the birth, baby Hope), the storm clean-up, Moku Iki; Story mode pauses for Idle.
- *Done when*: chapter 1 plays from the first lawn to buying the first new mower.

## 6. The order (phases)

**Phase 1 — a real first neighbourhood (3–4 streams at once):** A (save, clock, jobs, quality) · B (shop, the first
three push mowers, upgrades) · D (one street of houses with real yards) · E (GDM flora; grass at scale).
→ *Playable*: walk your street, mow real yards, get rated, buy and upgrade mowers, everything saved.

**Phase 2 — on the road (started 2026-11-28, v0.9.1: Joshua, "Keep working"):** C (roads) · B (riding mowers, pickup, trailer, auto-travel) · F (the couple's mind,
mowing patterns) · A (phone app, map).
→ *Playable*: drive to jobs across Wailua; the one you are not playing works too.

**Phase 3 — the business grows:** F (staff, crews: the idle game) · G (town life, the rival) · H (story chapters 1–3)
· A (idle income, offline timers) · D (Kapaʻa).
→ *Playable*: hire staff, earn while away, the story begins.

**Phase 4 — the island:** more towns, branches, bigger vehicles, the rest of the story, polish, cloth that settles and
freezes, postpartum, performance passes.

## 7. Joshua's decisions (2026-11-28)

*Later the same day (Phase 2):* the couple's personalities as F guessed (Mark very hard-working and active; Kimberly
neat, affectionate, social): "Yes". Away on another job: "Depends on the job… maybe some are 1 person and other are 2
person jobs. You can select who you take or play as, but can alternate between them anytime." → jobs will say how many
people they need; you pick who goes; the one at home keeps on with their day (F); swap any time.


1. Plan approved.
2. Phase 1 starts with streams **A, B, D and E** at once.
3. **The couple's own lawn is the tutorial** (unpaid), at their home near the water, before mowing for the neighbours.
4. **Lawns need mowing weekly** (game time; a Fast day is 24 minutes).
5. **Prices stay** ($0.20 a m² + $5 call-out); upgrades and equipment cost more, to keep it engaging.
