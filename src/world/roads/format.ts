// ============================================================================
// format.ts: THE BAKED ROADS FILE (public/roads/wailua.json) and THE MAP MATHS that puts OpenStreetMap's roads on
// our island.
//
// WHERE THE FILE COMES FROM: the "Fetch roads" GitHub Action (.github/workflows/fetch-roads.yml) asks OpenStreetMap
// (through its Overpass API) for Wailua's and Kapaʻa's roads and runs tools/roads/bake_roads.py, which turns them
// into this small file. Claude's workspace can't reach the internet, so until Joshua runs the Action the file isn't
// there, and the game uses a stand-in network instead (standIn.ts): nothing breaks either way.
//
// THE MAP MATHS (the same as the terrain's: tools/lidar/fetch_lidar.py, from GDM's island manifest): the island is a
// 56 km square laid on straight lines of longitude and latitude, so a world spot and a lon/lat are simple
// proportions of each other. No map projection: at Kauaʻi's size the stretch this leaves is about 0.1 %, and it is
// the SAME stretch the ground has, so the roads land on the ground's own roads, ditches and bridges.
//   x = ((lon - LON_MIN) / (LON_MAX - LON_MIN) - 0.5) * 56000      (metres east of the island grid's centre)
//   z = ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN) - 0.5) * 56000      (metres south of it)
// bake_roads.py has the same numbers; roadsCheck.ts checks the two agree.
// ============================================================================

/** GDM's island square (its manifest.json "bbox"), the same numbers fetch_lidar.py uses. */
export const ISLAND_BOX = { lonMin: -159.81139, lonMax: -159.26861, latMin: 21.80252, latMax: 22.30748, size: 56000 } as const;

/** A longitude/latitude to world metres (x east, z south). */
export function lonLatToWorld(lon: number, lat: number): { x: number; z: number } {
  const B = ISLAND_BOX;
  return {
    x: ((lon - B.lonMin) / (B.lonMax - B.lonMin) - 0.5) * B.size,
    z: ((B.latMax - lat) / (B.latMax - B.latMin) - 0.5) * B.size,
  };
}

/** World metres back to longitude/latitude (for the readout, and for the check). */
export function worldToLonLat(x: number, z: number): { lon: number; lat: number } {
  const B = ISLAND_BOX;
  return {
    lon: B.lonMin + (x / B.size + 0.5) * (B.lonMax - B.lonMin),
    lat: B.latMax - (z / B.size + 0.5) * (B.latMax - B.latMin),
  };
}

/**
 * What kind of road (OpenStreetMap's "highway" tag, the few we keep). "procedural" is ours: a neighbourhood street
 * made by the game (stream D's), and "connector" the short bit of road that joins one to the real roads.
 */
export type RoadKind =
  | 'primary' | 'secondary' | 'tertiary' | 'residential' | 'unclassified' | 'link'
  | 'procedural' | 'connector';

/** One road's description in the baked file (several pieces, "edges", can share one). */
export interface BakedRoad {
  /** Its name, shortened as signs do ("Kūhiō Hwy", "Kuamoʻo Rd"); "" when OpenStreetMap has none. */
  readonly n: string;
  /** Its kind. */
  readonly k: RoadKind;
  /** Lanes, both ways together (OpenStreetMap's "lanes", or the kind's usual number). */
  readonly l: number;
  /** One way only (the points then run the way traffic goes). */
  readonly o?: 1;
  /** Speed limit, km/h (OpenStreetMap's "maxspeed", or the kind's usual one). */
  readonly s: number;
  /** Its route number, if any ("56" for Kūhiō Hwy, Hawaiʻi Route 56). */
  readonly ref?: string;
}

/**
 * THE FILE. Roads are cut into EDGES that run from one JUNCTION to the next (where roads meet, or a road ends), as
 * a road graph wants them: then finding a way is going from junction to junction.
 */
export interface BakedRoads {
  /** Always 'mg-roads-1' (so a wrong file, such as a web page answering for a missing one, is never read as roads). */
  readonly format: 'mg-roads-1';
  readonly source: string;
  readonly license: string;
  /** When it was fetched (ISO date). */
  readonly fetched: string;
  /** The box asked for (degrees). */
  readonly bbox: { readonly south: number; readonly west: number; readonly north: number; readonly east: number };
  readonly roads: readonly BakedRoad[];
  /** Junctions, as x, z pairs one after another (world metres, to 0.1 m). */
  readonly junctions: readonly number[];
  /**
   * Edges: [road index, junction a, junction b, points (x, z pairs from a to b, a and b included), bridge (1: a bridge,
   * so it is drawn straight across from end to end instead of on the ground: the Wailua River bridge)].
   */
  readonly edges: ReadonlyArray<readonly [number, number, number, readonly number[], (0 | 1)?]>;
}

/** Is this what bake_roads.py writes? (A missing file in the Vite preview comes back as the game's own web page.) */
export function isBakedRoads(v: unknown): v is BakedRoads {
  const b = v as Partial<BakedRoads> | null;
  return !!b && b.format === 'mg-roads-1' && Array.isArray(b.roads) && Array.isArray(b.junctions) && Array.isArray(b.edges);
}

/**
 * LOAD THE BAKED ROADS, or null when there are none yet (the Action not run: the stand-in is used then). Never throws:
 * a bad or missing file is the same as none. `base` is the game's base address (import.meta.env.BASE_URL).
 */
export async function loadBakedRoads(base: string, file = 'roads/wailua.json'): Promise<BakedRoads | null> {
  try {
    const r = await fetch(`${base}${file}`);
    if (!r.ok) return null;
    const v: unknown = await r.json();
    return isBakedRoads(v) ? v : null;
  } catch {
    return null; // (no file: the preview's own page came back, which isn't JSON; or no signal and never kept)
  }
}
