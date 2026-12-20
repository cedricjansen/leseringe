import { InfoGlyph } from '../../core/icons.tsx';
import { openBook } from '../../core/navigate.ts';
import { onThemeChange } from '../../core/theme.ts';
import { MapSkeleton } from './MapSkeleton.tsx';
import { AttributionControl, Map as MapLibre, Marker, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../core/api.ts';
import { ALL_GROUPS } from '../../core/groupChoice.ts';
import { useI18n } from '../../core/i18n.ts';
import { useGroupSwitcher, useSession } from '../../core/session.ts';
import { initialOf, photoUrl, usePhotoVersions } from '../../core/avatar.tsx';
import { BookCover, loadRegions, onBooksChanged } from '../books/index.ts';
import { clusterElement, pinElement } from './markers.ts';
import { borderBounds, CLUSTER_PROPERTIES, insideBorder, pinFeatures, placeOf, RINGS, tintRings, type Border, type LonLat, type MapPin, type Ring } from './pins.ts';
import { landWithRings, mapStyle, TILE_ORIGIN, type MapColours } from './style.ts';

// The map's worker comes from this site, as a file: the content security policy allows no
// workers made from page code (NFR-SEC-009).
setWorkerUrl(workerUrl);

/** The whole world, as first shown without pins. */
const WORLD = { center: [15, 30] as [number, number], zoom: 0.8 };
const MIN_ZOOM = 0;
const MAX_ZOOM = 12;
/** Close enough that pins of one country stand apart. */
const PIN_ZOOM = 8;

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

/** A country's name in the reader's language. */
function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** About a metre: enough for a pin. */
const round = (value: number) => Math.round(value * 1e5) / 1e5;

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
  const { t, language, locale } = useI18n();
  const { user: me } = useSession();
  const groups = useGroupSwitcher();
  const [group, setGroup] = useState<string | null>(groups ? null : ALL_GROUPS);
  const [pins, setPins] = useState<readonly MapPin[] | null>(null);
  // NFR-UX-003: a skeleton until the map has drawn itself the first time.
  const [drawn, setDrawn] = useState(false);
  const [tint, setTint] = useState<Record<string, Ring> | null>(null);
  const [shown, setShown] = useState<readonly MapPin[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [changes, setChanges] = useState(0);
  // FR-MAP-006: one's own pin being moved, inside its country's outline.
  const [move, setMove] = useState<{ readonly pin: MapPin; readonly border: Border } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const placed = useRef<LonLat | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const byBook = useRef(new Map<string, MapPin>());
  const fitted = useRef(false);
  // Whether the map has loaded once. (maplibre's isStyleLoaded() is also false while tiles
  // load, and its "load" event comes only once.)
  const ready = useRef(false);
  const photos = usePhotoVersions();
  const labels = useRef({ t, language, locale, photos });
  useEffect(() => {
    const changedPhotos = labels.current.photos !== photos;
    labels.current = { t, language, locale, photos };
    // FR-PROF-002: a new photo shows on the pins at once: they are drawn afresh.
    if (changedPhotos && map.current) {
      for (const marker of markers.current.values()) marker.remove();
      markers.current.clear();
      map.current.triggerRepaint();
    }
  }, [t, language, locale, photos]);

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
    const { t: text, photos: versions } = labels.current;
    const keep = new Set<string>();
    for (const feature of instance.querySourceFeatures('pins')) {
      const properties = feature.properties as Record<string, unknown>;
      const [lon = 0, lat = 0] = (feature.geometry as { coordinates: number[] }).coordinates;
      const clusterId = typeof properties['cluster_id'] === 'number' ? properties['cluster_id'] : null;
      // A pin is drawn afresh when its book changes state (started, finished), a cluster when its
      // books change: the key names what the marker shows (FR-MAP-002, FR-MAP-004).
      const key =
        clusterId === null
          ? `p${String(properties['book'])}:${String(properties['done'])}`
          : `c${String(clusterId)}:${String(properties['point_count'])}:${RINGS.map((ring) => String(properties[ring] ?? 0)).join(',')}`;
      if (keep.has(key)) continue;
      keep.add(key);
      // A pin already drawn follows its place: it may just have been moved (FR-MAP-006).
      const drawn = markers.current.get(key);
      if (drawn) {
        const at = drawn.getLngLat();
        if (at.lng !== lon || at.lat !== lat) drawn.setLngLat([lon, lat]);
        continue;
      }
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
          initial: initialOf(pin.user.displayName),
          label: text(done ? 'map.pinFinished' : 'map.pinStarted', { name: pin.user.displayName, title: pin.book.title }),
          photo: photoUrl(pin.user.id, versions),
        });
        const bookId = pin.book.id;
        element.addEventListener('click', (event) => {
          event.stopPropagation();
          // The book as it is now, not as it was when the pin was drawn.
          setShown([byBook.current.get(bookId) ?? pin]);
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
    // Top right, where no panel ever covers it.
    instance.addControl(new AttributionControl({ compact: true }), 'top-right');
    // The credit starts folded into its ⓘ button; a tap opens it.
    instance.once('load', () => {
      ready.current = true;
      setDrawn(true);
      box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    });
    instance.on('click', () => setShown(null));
    instance.on('render', drawMarkers);
    // Also once everything has loaded: the last frame may come before the pins' data is ready.
    instance.on('idle', drawMarkers);
    // Light and dark mode follow the choice in Settings or the device, also while the map is open (NFR-UI-015).
    const stopRecolour = onThemeChange(() => instance.setStyle(mapStyle(readColours(), labels.current.language, land), { diff: true }));
    map.current = instance;
    const shownMarkers = markers.current;
    return () => {
      stopRecolour();
      for (const marker of shownMarkers.values()) marker.remove();
      shownMarkers.clear();
      instance.remove();
      map.current = null;
      ready.current = false;
    };
  }, [tint, language, drawMarkers]);

  // FR-MAP-002: the pins, clustered (FR-MAP-004); the first time, the view fits them.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !pins) return undefined;
    byBook.current = new Map(pins.map((pin) => [pin.book.id, pin]));
    // The open list follows: a book just finished shows as finished, a deleted one goes.
    setShown((current) => {
      if (!current) return current;
      const fresh = current.map((pin) => byBook.current.get(pin.book.id)).filter((pin): pin is MapPin => pin !== undefined);
      return fresh.length > 0 ? fresh : null;
    });
    const data = pinFeatures(pins);
    const place = () => {
      const source = instance.getSource('pins') as GeoJSONSource | undefined;
      if (source) source.setData(data as never);
      else {
        instance.addSource('pins', {
          type: 'geojson',
          data: data as never,
          cluster: true,
          // Pins are 46 px: nearer than this, they merge.
          clusterRadius: 48,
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
    if (ready.current) place();
    else instance.once('load', place);
    return () => {
      instance.off('load', place);
    };
  }, [pins, tint, language]);

  // FR-MAP-006: while a pin is moved, its country stands out, the pin can be dragged (or a place
  // tapped) inside it, and it springs back from anywhere outside.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !move || !pins) return undefined;
    const { pin, border } = move;
    const colour = readColours().rings[pin.book.ring];
    placed.current ??= placeOf(pin);
    const others = pinFeatures(pins.filter((p) => p.book.id !== pin.book.id));
    const done = pin.book.status === 'finished';
    const element = pinElement({
      ring: pin.book.ring,
      done,
      initial: initialOf(pin.user.displayName),
      label: labels.current.t('map.moving', { title: pin.book.title }),
      photo: photoUrl(pin.user.id, labels.current.photos),
    });
    element.classList.add('moving');
    const marker = new Marker({ element, draggable: true });
    const start = () => {
      (instance.getSource('pins') as GeoJSONSource | undefined)?.setData(others as never);
      instance.addSource('moving-border', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: border as never } } });
      instance.addLayer({ id: 'moving-fill', type: 'fill', source: 'moving-border', paint: { 'fill-color': colour, 'fill-opacity': 0.25 } });
      instance.addLayer({ id: 'moving-line', type: 'line', source: 'moving-border', paint: { 'line-color': colour, 'line-width': 2.5 } });
      instance.fitBounds(borderBounds(border), { padding: { top: 150, bottom: 230, left: 40, right: 80 }, maxZoom: 9, duration: 400 });
      marker.setLngLat([...(placed.current ?? placeOf(pin))] as [number, number]).addTo(instance);
    };
    const inside = (at: LonLat) => insideBorder(border, at);
    const onDrag = () => {
      const { lng, lat } = marker.getLngLat();
      element.classList.toggle('outside', !inside([lng, lat]));
    };
    const onDragEnd = () => {
      const { lng, lat } = marker.getLngLat();
      element.classList.remove('outside');
      if (inside([lng, lat])) {
        placed.current = [lng, lat];
        setMoveError(null);
      } else {
        marker.setLngLat([...(placed.current ?? placeOf(pin))] as [number, number]);
        setMoveError(labels.current.t('map.outside', { country: countryName(pin.book.country ?? '', labels.current.locale) }));
      }
    };
    const onTap = (event: { lngLat: { lng: number; lat: number } }) => {
      const at: LonLat = [event.lngLat.lng, event.lngLat.lat];
      if (inside(at)) {
        placed.current = at;
        marker.setLngLat([...at] as [number, number]);
        setMoveError(null);
      } else {
        setMoveError(labels.current.t('map.outside', { country: countryName(pin.book.country ?? '', labels.current.locale) }));
      }
    };
    marker.on('drag', onDrag);
    marker.on('dragend', onDragEnd);
    instance.on('click', onTap);
    if (ready.current) start();
    else instance.once('load', start);
    return () => {
      instance.off('load', start);
      instance.off('click', onTap);
      marker.remove();
      if (instance.getLayer('moving-line')) instance.removeLayer('moving-line');
      if (instance.getLayer('moving-fill')) instance.removeLayer('moving-fill');
      if (instance.getSource('moving-border')) instance.removeSource('moving-border');
      (instance.getSource('pins') as GeoJSONSource | undefined)?.setData(pinFeatures(pins) as never);
    };
  }, [move, pins]);

  /** A book picked from a cluster's list: the map zooms in until its own pin shows (FR-MAP-004). */
  const showPin = (pin: MapPin) => {
    const instance = map.current;
    if (!instance) return;
    setShown([pin]);
    instance.flyTo({ center: [...placeOf(pin)] as [number, number], zoom: Math.max(instance.getZoom(), PIN_ZOOM), duration: 900 });
  };

  const startMove = async (pin: MapPin) => {
    if (!pin.book.country) return;
    const result = await api<{ coordinates: Border }>('GET', `books/borders/${pin.book.country}`);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    placed.current = null;
    setShown(null);
    setMoveError(null);
    setMove({ pin, border: result.data.coordinates });
  };

  /** Saves the moved pin (a place) or puts it back to its automatic place (null). */
  const finishMove = async (to: 'placed' | 'automatic') => {
    if (!move) return;
    const at = placed.current ?? placeOf(move.pin);
    setSaving(true);
    const result =
      to === 'placed'
        ? await api<{ pin: LonLat | null }>('PUT', `books/${move.pin.book.id}/pin`, { lon: round(at[0]), lat: round(at[1]) })
        : await api<{ pin: LonLat | null }>('DELETE', `books/${move.pin.book.id}/pin`);
    setSaving(false);
    if (!result.ok) {
      setMoveError(t(result.data.error === 'outside_country' ? 'map.outside' : 'map.moveFailed', { country: countryName(move.pin.book.country ?? '', locale) }));
      return;
    }
    const id = move.pin.book.id;
    setPins((current) => current?.map((p) => (p.book.id === id ? { ...p, pin: result.data.pin } : p)) ?? null);
    setMove(null);
  };

  const changeGroup = useCallback((value: string) => {
    setGroup((current) => {
      if (current !== value) {
        setShown(null);
        setMove(null);
        fitted.current = false;
      }
      return value;
    });
  }, []);

  const zoom = (how: 'in' | 'out' | 'world') => {
    const instance = map.current;
    if (!instance) return;
    if (!move) setShown(null);
    if (how === 'world') instance.easeTo({ center: WORLD.center, zoom: WORLD.zoom });
    else if (how === 'in') instance.zoomIn();
    else instance.zoomOut();
  };

  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });

  return (
    <div className="map-screen">
      <div ref={box} className="map-canvas" role="region" aria-label={t('map.label')} />
      {!drawn && <MapSkeleton />}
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
          {shown.map((pin) => {
            const { user, book } = pin;
            return (
            <div key={book.id} className="row">
              <button type="button" className="map-book" onClick={() => showPin(pin)} aria-label={t('map.showPin', { title: book.title, name: user.displayName })}>
                <BookCover title={book.title} ring={book.ring} coverUrl={book.coverUrl} small />
                <span className="grow">
                  <span className="sub">
                    {user.displayName} · {t(book.status === 'finished' ? 'map.finished' : 'map.started')} ·{' '}
                    {day.format(new Date(book.finishedAt ?? book.startedAt))}
                  </span>
                  <b className="one">{book.title}</b>
                  {book.author && <span className="sub one">{book.author}</span>}
                </span>
              </button>
              {/* FR-PAGE-001: the book's page from the map's list. */}
              <button type="button" className="info" aria-label={t('map.bookPage', { title: book.title })} onClick={() => openBook({ bookId: book.id })}>
                <InfoGlyph />
              </button>
              {user.id === me.id && book.country && (
                <button type="button" className="link small" onClick={() => void startMove(pin)}>
                  {t('map.move')}
                </button>
              )}
            </div>
            );
          })}
        </div>
      )}
      {move && (
        <div className="map-books map-move" role="region" aria-label={t('map.moveLabel')}>
          <p>{t('map.moveHint', { title: move.pin.book.title, country: countryName(move.pin.book.country ?? '', locale) })}</p>
          {moveError && (
            <p className="error" role="alert">
              {moveError}
            </p>
          )}
          <div className="map-move-actions">
            <button type="button" className="primary" disabled={saving} onClick={() => void finishMove('placed')}>
              {t('map.save')}
            </button>
            {move.pin.pin && (
              <button type="button" className="link" disabled={saving} onClick={() => void finishMove('automatic')}>
                {t('map.automatic')}
              </button>
            )}
            <button type="button" className="link" disabled={saving} onClick={() => setMove(null)}>
              {t('confirm.cancel')}
            </button>
          </div>
        </div>
      )}
      {pins?.length === 0 && <p className="map-empty sub">{t('map.empty')}</p>}
    </div>
  );
}
