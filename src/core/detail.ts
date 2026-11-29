// ============================================================================
// detail.ts: ONE "DETAIL" SETTING FOR THE WHOLE WORLD (a global level of detail, v0.10.5).
//
// Joshua, 2026-11-28 (at 33-37 FPS on his iPhone): "the FPS is still great for mobile and above 30… if it was below 25
// I would be worried or need to adjust some settings but can add a global LOD". Then, of the plan: "don't change screen
// sharpness, only everything else".
//
// Settings -> WORLD -> Detail: High (as the game always was), Medium, Low, or Auto. Each part of the world reads its own
// share from here every frame and draws in full detail only that far out (the rest stays drawn simply, as before):
//
//                              Low     Medium   High
//     grass tufts (E)          20 m    30 m     45 m
//     plants in detail (E)     25 m    40 m     60 m and more (each kind its own)
//     roads in detail (C)      200 m   300 m    450 m
//     houses in detail (D)     60 m    90 m     120 m
//
// AUTO steps down a level when the frame rate stays under 30 for a few seconds, and back up when it has room to spare
// (main.ts `autoDetail`). The screen's sharpness is never touched (Joshua).
// ============================================================================

export type DetailLevel = 'high' | 'medium' | 'low';

/** Each part's share of its full-detail distance, at each level. */
export const DETAIL_SHARES: Record<DetailLevel, { readonly grass: number; readonly plants: number; readonly roads: number; readonly houses: number }> = {
  high: { grass: 1, plants: 1, roads: 1, houses: 1 },
  medium: { grass: 30 / 45, plants: 40 / 60, roads: 300 / 450, houses: 90 / 120 },
  low: { grass: 20 / 45, plants: 25 / 60, roads: 200 / 450, houses: 60 / 120 },
};

let level: DetailLevel = 'high';
let changes = 0;

/** The level now. */
export function detailLevel(): DetailLevel { return level; }
/** Set the level (Settings, or Auto). */
export function setDetailLevel(l: DetailLevel): void { if (l !== level) { level = l; changes++; } }
/** Each part's share now. */
export function detail(): (typeof DETAIL_SHARES)[DetailLevel] { return DETAIL_SHARES[level]; }
/** Goes up by one each time the level changes: a part that builds things ahead keeps it and rebuilds when it moves. */
export function detailChanges(): number { return changes; }
