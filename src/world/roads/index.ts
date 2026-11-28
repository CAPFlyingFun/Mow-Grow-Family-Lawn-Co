// ============================================================================
// index.ts: STREAM C's FRONT DOOR (roads). The game needs `loadBakedRoads` (once, while loading) and `createRoads`;
// the rest is here for other streams (B's auto-travel and G's cars can walk the graph itself).
// ============================================================================
export { createRoads, type Roads, type RoadsOptions } from './roads';
export { loadBakedRoads, lonLatToWorld, worldToLonLat, type BakedRoads, type RoadKind } from './format';
export { RoadGraph, roadLabel, type RoadInfo, type Edge } from './graph';
export type { StreetIn } from './network';
