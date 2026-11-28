// ============================================================================
// mind/bridge.ts: FROM THEIR VITALS TO THE MIND'S NEEDS. The mind knows nothing of the game's vitals (GDM's
// heroineVitals, copied unchanged in vendor/gdm): it reads plain numbers (types.ts NeedsSnapshot). This turns one
// reading of a character's vitals into those numbers, as GDM's `world/home/mindBridge.ts` (commit 94eec0d) does.
// (Only a type is imported from vendor/gdm: nothing of GDM runs in the mind.)
// ============================================================================
import type { VitalsReading } from '../../vendor/gdm/src/vitals/heroineVitals';
import type { NeedsSnapshot } from './types';

/** Their needs as the mind reads them, from one reading of their vitals. */
export function needsFromReading(r: VitalsReading): NeedsSnapshot {
  return {
    food: r.food, water: r.water, energy: r.energy, fatigue: r.fatigue,
    // (stamina as a share of what their energy allows now: GDM's own)
    stamina: r.staminaPool > 0.001 ? r.stamina / r.staminaPool : 0,
    mood: r.mood, asleep: r.asleep,
  };
}
