// ============================================================================
// index.ts: STREAM D's FRONT DOOR (houses, lots and yards). The game needs only `createNeighbourhood`; the rest is
// here for the integrator and other streams (the lot details and the street's centre line).
// ============================================================================
export { createNeighbourhood, type Neighbourhood } from './neighbourhood';
export { planNeighbourhood, HOME_LOT, type NeighbourhoodPlan } from './plan';
export type { LotDetail, TreeSpot, HouseSpec, Box } from './yards';
export { lawnProblems } from './rings';
export { StreetFloors, houseLevel, lotFloors, type HouseLevel } from './floors';
export { worldToLot } from './yards';
export { lotToWorld } from './street';
