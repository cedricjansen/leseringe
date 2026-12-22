# World dots

`world.json`: for each country the SVG path of its dots (`h0` lines with round ends) on a Miller map
from 56° south to 78° north, 360 units wide, in staggered rows 3 units apart. Worked out from the
country outlines in `src/server/modules/books/data/borders.json` (Natural Earth, public domain). French Guiana (`GF`) is
kept apart from France, so that reading a French book does not colour South America.
