# Where reused things come from

| What | From | Notes |
| --- | --- | --- |
| Island world mapping (56 km square, lon/lat box, 64 x 64 grid of 875 m) | Galaxy Defenders: Motherlands, `Game/public/island/kauai/manifest.json` (from Beyond Extinction) | the numbers only, so our tiles line up with GDM's island |
| 1 m terrain | NOAA, 2013 USACE NCMP Topobathy Lidar DEM (LMSL): Kauai, HI (dataset 9335) | public data, fetched by the lidar workflow |
| Island heights: `public/terrain/island.png` (GDM's `overview.png`, copied) and `region.png` (cut from GDM's 8 x 8 `kauai/height` tiles) | Galaxy Defenders: Motherlands `Game/public/island/kauai/` (copied there from Beyond Extinction; AWS Terrain Tiles, z14) | baked by `tools/terrain/bake_layers.py` |
| Terrarium height encoding (R*256 + G + B/256 - 32768) | the same as GDM and Beyond Extinction | |
