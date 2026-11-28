# Mow & Grow: Family Lawn Co. — Game Design

Approved decisions, gathered in one place (2026-11-28). Where a number is a starting point to tune on Joshua's phone,
it says so. DEVELOPMENT_PLAN.md says in what order it gets built.

## 1. The pitch
A stylized-realistic 3D family lawn-care business on Kauaʻi at true scale, for phone and desktop (a PWA that plays
offline). Kimberly and Mark Smith start with one old reel mower and their own lawn, and grow the business until they
run the whole island. **Idle is the main game** (like Anthill Airways); a short story runs on top and pauses while
you play idle.

## 2. Modes and roles
- **Story mode** and **Idle mode**; the story pauses in Idle.
- Player roles blend as the business grows: hands-on (you mow), gradual management (you send staff), full automation
  (crews run themselves).

## 3. The couple
- **Kimberly and Mark Smith** (Joshua's Character Builder looks), played and swapped 🔄 with GDM's controls, bodies,
  vitals, breathing and winded poses. Mowing tires them like running does.
- **Kimberly's pregnancy** (one baby, Hope; twins later perhaps): off by default; on, the belly runs from 0 % to 130 % at
  full term (week 40), back to 20 % after the birth with a slow postpartum shrink over a few game weeks; milk from 30 %
  belly, full at 130 %. Quests and the story move her belly; Settings has the GDM-style control.
- **Field work while pregnant** (Joshua, 2026-11-28): any mower until 28 weeks (the stand-on counts as riding); then
  powered push mowers when needed (small yards, tight spots: never the hand-pushed reel) and the **Cloud Nine**
  air-conditioned mower to 36, riding preferred from 30. Play her on the big mower and him on the small one, or the
  other way round; the robot and the biggest mowers
  are late game; she chooses to stop field work at 36 weeks and works inside until the birth at 40.
- The one not played gets on with their day (GDM's mind, renamed and given lawn work).

## 4. The world
- **Kauaʻi at true scale**: 1 m lidar round Wailua, coarser further out; start in **Wailua** (east side), then
  **Kapaʻa → Līhuʻe → Poʻipū → Mānā Plain**. The islet **Moku Iki** stays as it is.
- **Roads**: real main roads (OpenStreetMap), procedural neighbourhood streets between them.
- **Starting area**: 15–25 mixed properties (cottages, beach houses, family homes, the church and community lawn, a
  beach park), more once the game works well. GDM's island plants and textures.
- **The couple's home** at the home lot near the water; **their own lawn is the tutorial** (unpaid), then the neighbours.

## 5. Jobs, customers and quality
- **Customers** come from door-knocking and flyers early, then the 📱 business phone app (job board, accept/decline, map).
- **Lawns need mowing weekly** (in game time).
- **Price**: $0.20 a square metre + $5 call-out (kept for now; upgrades and equipment cost more to keep it engaging).
- **Quality**, judged on coverage, neatness, stripes, speed and care (no damage): 1–5 ⭐, with tips, repeat bookings and
  word of mouth. A lawn counts as done at 95 % mown.

## 6. Time
- Three clocks, set in Settings (the story may override): **Fast** (a 24-minute day), **Relaxed** (about an hour),
  **Real Hawaiʻi time**.
- **Offline**: countdowns and timers keep running while away, then wait for the player (a 30-minute drive while away
  6 hours simply waits at the destination). Idle income capped at about 8 hours.
- **Speed-ups** are earned in game only, never bought with real money.

## 7. Mowers
| Mower | Price | Notes |
|---|---|---|
| Reel push mower | free | the shed's old one (in the game now) |
| Corded electric | $500 | |
| Gas push mower | $1,000 | |
| Self-propelled | $2,000 | |
| Cordless | $3,500 | |
| Wide commercial walk-behind | $6,000 | |
| Lawn tractor | $10,000 | first riding mower |
| Zero-turn | $20,000 | |
| Stand-on | $35,000 | |
| **Cloud Nine** (AC cab) | $60,000 | Kimberly can ride it to 36 weeks |
| 72″ zero-turn | $80,000 | late game |
| Robot mower | $25,000 | late game |
| Batwing tractor | $150,000 | late game |

- **Upgrades, Hill Climb Racing style**: tracks for engine/speed, blades/cut width, deck/quality, tires/grip, fuel or
  battery; 10 levels each; level 1 costs 5 % of the mower's price, each level 40 % more than the last.
- **Selling** pays 50 % of the price plus 50 % of the upgrades; **trading in** 60 % plus 50 %.
- **Personal fleet** (the couple's) and **business fleet** kept apart; staff get the same model or one step down; more
  staff allow more business mowers.

## 8. Vehicles and travel
- Pickup truck → trailers → dump truck, box truck, flatbed. Driving is light-sim (a touch of Truck Driving Simulator).
- **Auto-travel** (Lords Mobile style): an ETA from the real drive, a 🛻 moving on the map, the new area loading
  meanwhile; speed-ups and recall.

## 9. Staff and the idle game
- **Staffing unlocks around the time Kimberly is pregnant** — and with it the idle income.
- Staff: a few hand-written characters plus generated workers, each with skills, levels, training, pay and happiness.
- **The goal**: an HQ plus a branch in each town, the whole island mown (Island Coverage).

## 10. The story (approved outline)
The writer agent's outline is the base: the couple's first lawns in Wailua, the rival **Garrett Kalani**, the free
**storm clean-up** good deed that wins the town over, Kimberly's pregnancy and **baby Hope**, **Moku Iki**, and the
business growing across the island. Chapters and triggers come with the story stream (DEVELOPMENT_PLAN.md, H).

## 11. Look and feel
- Stylized-realistic; GDM's characters, controls, HUD, Settings and Edit controls, all in GDM's look; every on-screen
  piece movable; Mow & Grow's saved data kept apart from GDM's.
- Grass you can see cut: stripes, regrowth; real-shaped yards round beds, trees and paths.
