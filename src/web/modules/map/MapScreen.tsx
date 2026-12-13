import { AttributionControl, Map as MapLibre, Marker, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../core/api.ts';
import { ALL_GROUPS } from '../../core/groupChoice.ts';
import { useI18n } from '../../core/i18n.ts';
import { useGroupSwitcher } from '../../core/session.ts';
import { BookCover, loadRegions, onBooksChanged } from '../books/index.ts';
import { clusterElement, pinElement } from './markers.ts';
import { CLUSTER_PROPERTIES, pinFeatures, RINGS, tintRings, type MapPin, type Ring } from './pins.ts';
import { landWithRings, mapStyle, TILE_ORIGIN, type MapColours } from './style.ts';

// The map's worker comes from this site, as a file: the content security policy allows no
// workers made from page code (NFR-SEC-009).
setWorkerUrl(workerUrl);

/** The whole world, as first shown without pins. */
const WORLD = { center: [15, 30] as [number, number], zoom: 0.8 };
const MIN_ZOOM = 0;
const MAX_ZOOM = 12;

function readColours(): MapColours {
  const css = getComputedStyle(document.documentElement);
  const value = (name: string) => css.getPropertyValue(name).trim();
  return {
    sea: value('--sea'),
    land: value('--land'),
    border: value('--map-border'),
    label: value('--sub'),
    halo: value('--land'),
    rings: Object.fromEntries(RINGS.map((ring) => [ring, value(`--ring-${ring}`)])) as Record<Ring, string>,
  };
}

/** Map data asks go through the app's own server (NFR-SEC-019): the device never asks the map service. */
function throughApp(url: string): { url: string } {
  return url.startsWith(TILE_ORIGIN) ? { url: `${window.location.origin}/api/map/tiles/${url.slice(TILE_ORIGIN.length)}` } : { url };
}

/**
 * The Map tab (FR-MAP-001 to FR-MAP-004, FR-GROUP-004): the world in ring colours, filling the
 * screen behind the bars, with a pin per book of the chosen group; nearby pins merge into
 * clusters. Tapping a pin or cluster lists its books.
 */
export default function MapScreen() {
  const { t, language } = useI18n();
  const groups = useGroupSwitcher();
  const [group, setGroup] = useState<string | null>(groups ? null : ALL_GROUPS);
  const [pins, setPins] = useState<readonly MapPin[] | null>(null);
  const [tint, setTint] = useState<Record<string, Ring> | null>(null);
  const [shown, setShown] = useState<readonly MapPin[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [changes, setChanges] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const byBook = useRef(new Map<string, MapPin>());
  const fitted = useRef(false);
  const labels = useRef({ t, language });
  useEffect(() => {
    labels.current = { t, language };
  }, [t, language]);

  useEffect(() => onBooksChanged(() => setChanges((n) => n + 1)), []);

  // FR-MAP-001: which ring each country is tinted in.
  useEffect(() => {
    let current = true;
    void loadRegions().then((regions) => {
      if (current && regions) setTint(tintRings(regions.countries as Record<Ring, readonly string[]>));
    });
    return () => {
      current = false;
    };
  }, []);

  // FR-MAP-002, FR-GROUP-004: the chosen group's books.
  useEffect(() => {
    if (group === null) return undefined;
    let current = true;
    void api<{ pins: MapPin[] }>('GET', `books/map?group=${encodeURIComponent(group)}`).then((result) => {
      if (!current) return;
      setFailed(!result.ok);
      if (result.ok) setPins(result.data.pins);
    });
    return () => {
      current = false;
    };
  }, [group, changes]);

  /** FR-MAP-004: draws a marker for each pin or cluster the map shows now. */
  const drawMarkers = useCallback(() => {
    const instance = map.current;
    if (!instance?.getSource('pins') || !instance.isSourceLoaded('pins')) return;
    const { t: text } = labels.current;
    const keep = new Set<string>();
    for (const feature of instance.querySourceFeatures('pins')) {
      const properties = feature.properties as Record<string, unknown>;
      const [lon = 0, lat = 0] = (feature.geometry as { coordinates: number[] }).coordinates;
      const clusterId = typeof properties['cluster_id'] === 'number' ? properties['cluster_id'] : null;
      const key = clusterId === null ? `p${String(properties['book'])}` : `c${String(clusterId)}`;
      if (keep.has(key)) continue;
      keep.add(key);
      if (markers.current.has(key)) continue;
      let element: HTMLButtonElement;
      if (clusterId !== null) {
        const total = Number(properties['point_count'] ?? 0);
        const counts = Object.fromEntries(RINGS.map((ring) => [ring, Number(properties[ring] ?? 0)]));
        element = clusterElement({ counts, total, label: text('map.cluster', { count: total }) });
        element.addEventListener('click', (event) => {
          event.stopPropagation();
          void (instance.getSource('pins') as GeoJSONSource).getClusterLeaves(clusterId, 200, 0).then((leaves) => {
            const books = leaves.map((leaf) => byBook.current.get(String(leaf.properties?.['book']))).filter((pin): pin is MapPin => pin !== undefined);
            setShown(books.sort((a, b) => (b.book.finishedAt ?? b.book.startedAt).localeCompare(a.book.finishedAt ?? a.book.startedAt)));
          });
        });
      } else {
        const pin = byBook.current.get(String(properties['book']));
        if (!pin) continue;
        const done = pin.book.status === 'finished';
        element = pinElement({
          ring: pin.book.ring,
          done,
          initial: Array.from(pin.user.displayName)[0]?.toLocaleUpperCase() ?? '?',
          label: text(done ? 'map.pinFinished' : 'map.pinStarted', { name: pin.user.displayName, title: pin.book.title }),
        });
        element.addEventListener('click', (event) => {
          event.stopPropagation();
          setShown([pin]);
        });
      }
      markers.current.set(key, new Marker({ element }).setLngLat([lon, lat]).addTo(instance));
    }
    for (const [key, marker] of markers.current) {
      if (!keep.has(key)) {
        marker.remove();
        markers.current.delete(key);
      }
    }
  }, []);

  // FR-MAP-001, FR-MAP-003: the map, once the ring tint is known.
  useEffect(() => {
    if (!box.current || !tint) return undefined;
    const land = landWithRings(tint);
    const instance = new MapLibre({
      container: box.current,
      style: mapStyle(readColours(), language, land),
      center: WORLD.center,
      zoom: WORLD.zoom,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      renderWorldCopies: true,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      transformRequest: throughApp,
    });
    instance.touchZoomRotate.disableRotation();
    instance.keyboard.disableRotation();
    instance.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    // The credit starts folded into its ⓘ button; a tap opens it.
    instance.once('load', () => box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
    instance.on('click', () => setShown(null));
    instance.on('render', drawMarkers);
    // Also once everything has loaded: the last frame may come before the pins' data is ready.
    instance.on('idle', drawMarkers);
    // Light and dark mode follow the device, also while the map is open.
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const recolour = () => instance.setStyle(mapStyle(readColours(), labels.current.language, land), { diff: true });
    scheme.addEventListener('change', recolour);
    map.current = instance;
    const shownMarkers = markers.current;
    return () => {
      scheme.removeEventListener('change', recolour);
      for (const marker of shownMarkers.values()) marker.remove();
      shownMarkers.clear();
      instance.remove();
      map.current = null;
    };
  }, [tint, language, drawMarkers]);

  // FR-MAP-002: the pins, clustered (FR-MAP-004); the first time, the view fits them.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !pins) return undefined;
    byBook.current = new Map(pins.map((pin) => [pin.book.id, pin]));
    const data = pinFeatures(pins);
    const place = () => {
      const source = instance.getSource('pins') as GeoJSONSource | undefined;
      if (source) source.setData(data as never);
      else {
        instance.addSource('pins', {
          type: 'geojson',
          data: data as never,
          cluster: true,
          clusterRadius: 36,
          clusterMaxZoom: MAX_ZOOM - 1,
          clusterProperties: CLUSTER_PROPERTIES as never,
        });
        // Invisible: the markers draw the pins; the layer makes the map load them.
        instance.addLayer({ id: 'pins', type: 'circle', source: 'pins', paint: { 'circle-opacity': 0, 'circle-radius': 1 } });
      }
      for (const marker of markers.current.values()) marker.remove();
      markers.current.clear();
      if (!fitted.current && data.features.length > 0) {
        fitted.current = true;
        const lons = data.features.map((f) => f.geometry.coordinates[0]);
        const lats = data.features.map((f) => f.geometry.coordinates[1]);
        const west = Math.min(...lons);
        const south = Math.min(...lats);
        const east = Math.max(...lons);
        const north = Math.max(...lats);
        const camera = instance.cameraForBounds(
          [
            [west, south],
            [east, north],
          ],
          { padding: { top: 140, bottom: 170, left: 30, right: 70 }, maxZoom: 4 },
        );
        // A phone in portrait cannot show the whole world's width: then the middle of the pins,
        // as far out as the map goes.
        instance.jumpTo(camera ?? { center: [(west + east) / 2, (south + north) / 2], zoom: MIN_ZOOM });
      }
    };
    if (instance.isStyleLoaded()) place();
    else instance.once('load', place);
    return () => {
      instance.off('load', place);
    };
  }, [pins, tint, language]);

  const changeGroup = useCallback((value: string) => {
    setGroup((current) => {
      if (current !== value) {
        setShown(null);
        fitted.current = false;
      }
      return value;
    });
  }, []);

  const zoom = (how: 'in' | 'out' | 'world') => {
    const instance = map.current;
    if (!instance) return;
    setShown(null);
    if (how === 'world') instance.easeTo({ center: WORLD.center, zoom: WORLD.zoom });
    else if (how === 'in') instance.zoomIn();
    else instance.zoomOut();
  };

  const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' });

  return (
    <div className="map-screen">
      <div ref={box} className="map-canvas" role="region" aria-label={t('map.label')} />
      <div className="map-over">
        <h1>{t('tab.map')}</h1>
        {groups && <groups.Switcher value={group} onChange={changeGroup} allowAll />}
        {failed && (
          <p className="error" role="alert">
            {t('map.error')}
          </p>
        )}
      </div>
      <div className="map-zoom">
        <button type="button" aria-label={t('map.zoomIn')} onClick={() => zoom('in')}>
          +
        </button>
        <button type="button" aria-label={t('map.zoomOut')} onClick={() => zoom('out')}>
          −
        </button>
        <button type="button" aria-label={t('map.world')} onClick={() => zoom('world')}>
          🌍
        </button>
      </div>
      {shown && shown.length > 0 && (
        <div className="map-books list" role="region" aria-label={t('map.books')}>
          {shown.map(({ user, book }) => (
            <div key={book.id} className="row">
              <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} small />
              <span className="grow">
                <span className="sub">
                  {user.displayName} · {t(book.status === 'finished' ? 'map.finished' : 'map.started')} ·{' '}
                  {day.format(new Date(book.finishedAt ?? book.startedAt))}
                </span>
                <b className="one">{book.title}</b>
                {book.author && <span className="sub one">{book.author}</span>}
              </span>
            </div>
          ))}
        </div>
      )}
      {pins?.length === 0 && <p className="map-empty sub">{t('map.empty')}</p>}
    </div>
  );
}
