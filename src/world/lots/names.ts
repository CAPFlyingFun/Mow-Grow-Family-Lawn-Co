// ============================================================================
// names.ts: WHO LIVES ON THE STREET, AND THE COLOURS THEIR HOUSES ARE PAINTED.
//
// OWNERS: island-flavoured family names as you'd find them on a Kauaʻi mailbox: Hawaiian, Japanese, Filipino,
// Portuguese, Chinese and haole (mainland) families, side by side as they are in Wailua. Today's three neighbours
// (game.ts, v0.8.0: "The Akanas", "Mrs. Lee", "The Silvas") always stay, and always get the three lots nearest
// the couple's own, so the first customers are still next door.
//
// THE PALETTE: the brief's "tasteful island palette" (white, sage, pale blue, butter yellow, coral, with green or red
// tin roofs), in soft, slightly sun-faded shades, as island paint goes after a few years of salt air. Each house gets
// a wall colour, a roof colour and a trim colour (window frames, posts, railings) from these.
// ============================================================================

/** A customer: how the game knows them (`id`, kept in saved games: today's three keep game.ts's ids) and their name. */
export interface Owner { readonly id: string; readonly name: string }

/** Today's three neighbours (game.ts YARDS, same ids, so money already earned from them still counts): kept, and
 *  placed nearest the couple's home. */
export const FIRST_NEIGHBOURS: readonly Owner[] = [
  { id: 'akana', name: 'The Akanas' },
  { id: 'lee', name: 'Mrs. Lee' },
  { id: 'silva', name: 'The Silvas' },
];

/** Everyone else on the street, mixed as Kauaʻi's families are. */
export const OTHER_OWNERS: readonly Owner[] = [
  { id: 'kealoha', name: 'The Kealohas' },          // Hawaiian
  { id: 'kahale', name: 'Auntie Leilani Kahale' },
  { id: 'kahananui', name: 'The Kahananuis' },
  { id: 'nakamura', name: 'The Nakamuras' },        // Japanese
  { id: 'fujimoto', name: 'Mr. & Mrs. Fujimoto' },
  { id: 'yamashiro', name: 'The Yamashiros' },
  { id: 'bautista', name: 'The Bautistas' },        // Filipino
  { id: 'agbayani', name: 'The Agbayanis' },
  { id: 'pascua', name: 'Mrs. Pascua' },
  { id: 'medeiros', name: 'The Medeiros' },         // Portuguese
  { id: 'rapozo', name: 'The Rapozos' },
  { id: 'freitas', name: 'The Freitas' },
  { id: 'wong', name: 'The Wongs' },                // Chinese
  { id: 'johnson', name: 'The Johnsons' },          // haole
  { id: 'thompson', name: 'Mr. Thompson' },
  { id: 'miller', name: 'The Millers' },
];

/** The church on the street, and the county's beach park (they pay too: the church's big community lawn is a contract). */
export const CHURCH_OWNER: Owner = { id: 'church', name: 'Wailua Community Church' };
export const PARK_OWNER: Owner = { id: 'park', name: 'Kauaʻi County Parks' };
/** The couple's own (contracts.ts: owner "Home"). */
export const HOME_OWNER: Owner = { id: 'home', name: 'Home' };

/** Wall colours (sRGB hex): white, sage, pale blue, butter yellow, coral, and a few in between. */
export const WALLS = [
  '#f4f1e8', // plantation white
  '#eceee4', // salt white
  '#b9c9a7', // sage
  '#a9bf9c', // deeper sage
  '#b8d2de', // pale blue
  '#a6c4d6', // sky blue
  '#f1dc9a', // butter yellow
  '#ead08a', // sun yellow
  '#ec9f86', // coral
  '#e8b49c', // pale coral
  '#d9c7ae', // sand
] as const;

/** Tin roof colours: greens and reds (a corrugated tin roof painted, as old plantation houses have), and a weathered grey. */
export const ROOFS = [
  '#3f6b4c', // plantation green
  '#4f7a56', // lighter green
  '#2f5640', // deep green
  '#9b3b33', // barn red
  '#b04a3c', // brighter red
  '#7e4038', // rust red
  '#8a8f8f', // weathered tin
] as const;

/** Trim (window frames, posts, railings, fascia): mostly white, sometimes a dark wood. */
export const TRIMS = ['#ffffff', '#fbfaf5', '#f2efe6', '#6b5544'] as const;

/** Window glass seen from outside in daylight: dark, a little blue (the "darker panels" of the brief). */
export const GLASS = '#2c3a44';
/** Doors: wood and a few painted ones. */
export const DOORS = ['#7a5236', '#5e3f2a', '#2f5640', '#9b3b33', '#355a78'] as const;
