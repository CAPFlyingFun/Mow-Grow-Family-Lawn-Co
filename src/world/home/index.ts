// ============================================================================
// index.ts: THE HOME's FRONT DOOR (the couple's own house, gone into: home.ts says how it fits together). The game needs
// `createHome` and `HomeUi`; the rest is here for the mind (stream F: `HomeSpot`, the layout's things) and the tests.
// ============================================================================
export { createHome, type Home, type HomeOptions, type HomeSpot } from './home';
export { HomeUi, HOME_CONTROLS } from './homeUi';
export { HomeLife, type HomeBodies, type Resident, type SeatBody } from './life';
export { FrontDoor, Door, DOOR } from './door';
export { generateHome, SMITH_HOME, type HomeLayout, type HomeSpec } from './layout';
export type { SmartObject, ObjectSlot, Vec2 } from './types';
