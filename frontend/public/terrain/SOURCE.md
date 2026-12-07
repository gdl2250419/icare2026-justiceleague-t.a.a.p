# Terrain tiles

Terrarium-encoded elevation PNGs, zoom 7, x 105–109, y 56–62 (≈ 2.8°N–21.9°N, 115.3°E–129.4°E).

- Source: AWS Open Data "Terrain Tiles" (formerly Mapzen), `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`
- Underlying data: SRTM, GMTED2010, ETOPO1 and others. Attribution: "Terrain Tiles: Mapzen / AWS Open Data, SRTM, GMTED2010, ETOPO1".
- Decoding: `elevation_m = (R * 256 + G + B / 256) - 32768`
- Bundled locally so the dashboard works offline. Used only for the visual relief, not for any statistic.
