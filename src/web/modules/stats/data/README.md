# World dots

`world.json`: for each country the SVG path of its dots (`h0` lines with round ends) on a Miller map
from 56° south to 78° north, 360 units wide, in staggered rows 3 units apart. Worked out from the
country outlines in `src/server/modules/books/data/borders.json` (Natural Earth, public domain). French Guiana (`GF`) is
kept apart from France, so that reading a French book does not colour South America.

# Things to compare the book tower with

`things.json`: the app's own drawings, each 100 units tall and standing on the ground, with the
thing's real height in centimetres. Shapes are short lists: `r` x, y, width, height, colour, corner;
`c` x, y, radius, colour; `e` x, y, two radii, colour; `p` path, colour; `l` path, colour, line
width; `g` transform, shapes. The colours B, Y, G, R are the rings', K is the dark tone; others as in
CSS. The names are in `i18n/*.json` under `thing.<key>`.

# Things in space

`space/*.svg`: the app's own drawings, 100 units square. The sizes and distances are in `../space.ts`:

- Radii of the Sun and the planets, and the planets' smallest distance from the Earth: NASA planetary
  fact sheets (nssdc.gsfc.nasa.gov/planetary/factsheet). Moons' mean radii: JPL
  (ssd.jpl.nasa.gov/sats/phys_par). Voyager 1: one light-day, reached in November 2026 (NASA).
- Proxima Centauri, the middle of the Milky Way, 40 Eridani (Vulcan's star): Wikipedia. Andromeda:
  NASA, 2.5 million light-years.
- From films and series, so not measured by anyone: Falcon 34.75 m and Star Destroyer 1,600 m
  (starwars.com databank); Death Star 160 km; Tatooine 10,465 km, Hoth 7,200 km and Endor 4,900 km
  across (swapi.dev); Enterprise 289 m and Borg cube 3.04 km (Memory Alpha, Ex Astris Scientia);
  Deep Space Nine 1,451.82 m across.
