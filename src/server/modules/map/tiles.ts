import type { OutboundRequest, OutboundResponse } from '../../core/net/outbound.ts';

/**
 * FR-MAP-001, NFR-SEC-019: the world map's data (OpenStreetMap vector tiles and fonts from
 * OpenFreeMap) comes through the app, so the reader's device never talks to the map service and
 * the page keeps its own-site-only content security policy. Only these paths are passed on.
 */
export const TILE_HOST = 'tiles.openfreemap.org';

/** What the app asks for, by path below https://tiles.openfreemap.org/. */
export type TilePath =
  | { readonly kind: 'tilejson' }
  | { readonly kind: 'tile'; readonly version: string; readonly z: number; readonly x: number; readonly y: number }
  | { readonly kind: 'font'; readonly stack: string; readonly range: string };

/** The fonts the app's map style uses. */
export const FONTS = ['Noto Sans Regular', 'Noto Sans Bold'] as const;
/** Deeper zooms are not offered: the map shows books by country. */
export const MAX_ZOOM = 12;

const TILE = /^planet\/(\d{8}_\d{6}_pt)\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.pbf$/;
const FONT = /^fonts\/([A-Za-z ]{1,40})\/(\d{1,5})-(\d{1,5})\.pbf$/;

/** Reads an asked-for path; undefined for anything else. */
export function parseTilePath(path: string): TilePath | undefined {
  if (path === 'planet') return { kind: 'tilejson' };
  const tile = TILE.exec(path);
  if (tile) {
    const [, version = '', zText = '', xText = '', yText = ''] = tile;
    const [z, x, y] = [Number(zText), Number(xText), Number(yText)];
    const size = 2 ** z;
    if (z > MAX_ZOOM || x >= size || y >= size) return undefined;
    return { kind: 'tile', version, z, x, y };
  }
  const font = FONT.exec(path);
  if (font) {
    const [, stack = '', fromText = '', toText = ''] = font;
    const [from, to] = [Number(fromText), Number(toText)];
    if (!(FONTS as readonly string[]).includes(stack) || from % 256 !== 0 || to !== from + 255 || to > 65535) return undefined;
    return { kind: 'font', stack, range: `${fromText}-${toText}` };
  }
  return undefined;
}

/** The address at the map service. */
export function upstreamUrl(path: TilePath): string {
  const base = `https://${TILE_HOST}`;
  if (path.kind === 'tilejson') return `${base}/planet`;
  if (path.kind === 'tile') return `${base}/planet/${path.version}/${String(path.z)}/${String(path.x)}/${String(path.y)}.pbf`;
  return `${base}/fonts/${encodeURIComponent(path.stack)}/${path.range}.pbf`;
}

export function requestFor(path: TilePath): OutboundRequest {
  return {
    allowHosts: [TILE_HOST],
    accept: path.kind === 'tilejson' ? 'json' : 'tile',
    gzip: true,
    maxBytes: 4_000_000,
    timeoutMs: 10_000,
  };
}

/** How long the reader's browser may keep it: tiles of a version never change. */
export function cacheSeconds(path: TilePath): number {
  if (path.kind === 'tilejson') return 3600;
  if (path.kind === 'tile') return 30 * 86_400;
  return 7 * 86_400;
}

/** Answers kept in memory, newest use last, up to a total size. */
export class TileCache {
  readonly #entries = new Map<string, OutboundResponse>();
  readonly #maxBytes: number;
  #bytes = 0;
  constructor(maxBytes: number) {
    this.#maxBytes = maxBytes;
  }
  get(key: string): OutboundResponse | undefined {
    const entry = this.#entries.get(key);
    if (entry) {
      this.#entries.delete(key);
      this.#entries.set(key, entry);
    }
    return entry;
  }
  set(key: string, entry: OutboundResponse): void {
    if (entry.body.length > this.#maxBytes) return;
    const old = this.#entries.get(key);
    if (old) {
      this.#bytes -= old.body.length;
      this.#entries.delete(key);
    }
    this.#entries.set(key, entry);
    this.#bytes += entry.body.length;
    for (const [oldest, value] of this.#entries) {
      if (this.#bytes <= this.#maxBytes) break;
      this.#entries.delete(oldest);
      this.#bytes -= value.body.length;
    }
  }
  get bytes(): number {
    return this.#bytes;
  }
}
