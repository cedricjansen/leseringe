import { createElement, lazy, Suspense } from 'react';
import type { WebModule } from '../../core/module.ts';
import { MapSkeleton } from './MapSkeleton.tsx';

// FR-STATS-003, FR-STATS-004: where a book is, for journeys.
export { bookPlace, RINGS, type LonLat, type Ring } from './pins.ts';

// The map library is large: loaded only when the Map tab first opens.
const MapScreen = lazy(() => import('./MapScreen.tsx'));

function LazyMap() {
  return createElement(Suspense, { fallback: createElement('div', { className: 'map-screen' }, createElement(MapSkeleton)) }, createElement(MapScreen));
}

/** The world map (T16): the Map tab. */
export const mapWebModule: WebModule = {
  name: 'map',
  screens: [{ tab: 'map', component: LazyMap }],
};
