# Map data

From [Natural Earth](https://www.naturalearthdata.com/) 5.1.2 (public domain), reduced to what the
map needs:

- `countries.json`: every country's outline from the 1:110m admin-0 countries, coordinates to two
  decimals; `c` is the ISO code where the app knows the country. Drawn when zoomed out, so the
  world view needs no map tiles, and tinted in ring colours.
  Two spikes without any width were taken out of Sudan's outline: the map library filled them wrongly,
  as a dark sliver.
- `points.json`: each known country's label point from the 1:50m admin-0 countries, where its
  pins sit.
