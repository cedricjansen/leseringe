import type { StyleSpecification } from 'maplibre-gl';
import countries from './data/countries.json';
import type { Ring } from './pins.ts';

/** The map's colours, read from the page's CSS so light and dark mode match the app. */
export interface MapColours {
  readonly sea: string;
  readonly land: string;
  readonly border: string;
  readonly label: string;
  readonly halo: string;
  readonly rings: Readonly<Record<Ring, string>>;
}

/** Where map data comes from; the app passes these requests through its own server. */
export const TILE_ORIGIN = 'https://tiles.openfreemap.org/';
/** Below this zoom the map draws its built-in outlines and asks for no tiles. */
export const TILES_FROM_ZOOM = 3;

/** NFR-UI-012: the map's credit, shown from the info button in the map's controls. */
export const CREDITS = [
  { name: 'OpenFreeMap', url: 'https://openfreemap.org' },
  { name: '© OpenMapTiles', url: 'https://www.openmaptiles.org/' },
  { name: '© OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' },
  { name: 'Natural Earth', url: 'https://www.naturalearthdata.com/' },
] as const;

const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> ' +
  '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> ' +
  'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · ' +
  '<a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a>';

/** The built-in outlines, each with the ring it is tinted in (none for unknown countries). */
export function landWithRings(tint: Readonly<Record<string, Ring>>) {
  const land = countries as { type: 'FeatureCollection'; features: { type: 'Feature'; properties: { c?: string }; geometry: unknown }[] };
  return {
    ...land,
    features: land.features.map((f) => ({ ...f, properties: { ring: (f.properties.c && tint[f.properties.c]) || 'none' } })),
  };
}

/**
 * FR-MAP-001: a quiet world map in the app's colours. Zoomed out, the land is the built-in
 * outline tinted in ring colours; from TILES_FROM_ZOOM on, OpenStreetMap's water, borders and
 * names take over and the tint fades.
 */
export function mapStyle(colours: MapColours, language: string, land: ReturnType<typeof landWithRings>): StyleSpecification {
  const ringColour = ['match', ['get', 'ring'], ...Object.entries(colours.rings).flat(), 'rgba(0,0,0,0)'];
  const name = ['coalesce', ['get', `name:${language}`], ['get', 'name:latin'], ['get', 'name']];
  return {
    version: 8,
    glyphs: `${TILE_ORIGIN}fonts/{fontstack}/{range}.pbf`,
    sources: {
      // Not simplified: each country would be on its own, and far out neighbours then overlap in dark spots.
      land: { type: 'geojson', data: land as never, tolerance: 0, attribution: ATTRIBUTION },
      osm: { type: 'vector', url: `${TILE_ORIGIN}planet`, maxzoom: 12 },
    },
    layers: [
      // Zoomed out the background is the sea; with tiles, it is land and the sea is drawn.
      {
        id: 'background',
        type: 'background',
        paint: { 'background-color': ['step', ['zoom'], colours.sea, TILES_FROM_ZOOM, colours.land] as never },
      },
      { id: 'land', type: 'fill', source: 'land', maxzoom: TILES_FROM_ZOOM, paint: { 'fill-color': colours.land } },
      { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', minzoom: TILES_FROM_ZOOM, paint: { 'fill-color': colours.sea } },
      {
        id: 'ring-tint',
        type: 'fill',
        source: 'land',
        paint: {
          'fill-color': ringColour as never,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.32, TILES_FROM_ZOOM, 0.2, 6, 0] as never,
        },
      },
      {
        id: 'land-borders',
        type: 'line',
        source: 'land',
        maxzoom: TILES_FROM_ZOOM,
        paint: { 'line-color': colours.border, 'line-width': 0.5 },
      },
      {
        id: 'borders',
        type: 'line',
        source: 'osm',
        'source-layer': 'boundary',
        minzoom: TILES_FROM_ZOOM,
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]] as never,
        paint: { 'line-color': colours.border, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 8, 1.4] as never },
      },
      {
        id: 'countries',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'place',
        minzoom: TILES_FROM_ZOOM,
        maxzoom: 7,
        filter: ['==', ['get', 'class'], 'country'] as never,
        layout: { 'text-field': name as never, 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-max-width': 8 },
        paint: { 'text-color': colours.label, 'text-halo-color': colours.halo, 'text-halo-width': 1.2 },
      },
      {
        id: 'cities',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'place',
        minzoom: 5,
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]] as never,
        layout: { 'text-field': name as never, 'text-font': ['Noto Sans Regular'], 'text-size': 12 },
        paint: { 'text-color': colours.label, 'text-halo-color': colours.halo, 'text-halo-width': 1.2 },
      },
    ],
  };
}
