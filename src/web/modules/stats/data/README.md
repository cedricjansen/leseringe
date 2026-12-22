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
