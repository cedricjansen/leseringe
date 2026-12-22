import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

/**
 * NFR-SEC-019: requests the server makes to other services. Only HTTPS, only to listed hosts,
 * never to private or local addresses (checked on the address actually connected to, so a name
 * that resolves differently later cannot slip through), redirects checked the same way, with a
 * time and size limit.
 */
export interface OutboundRequest {
  /** Hosts that may be asked, by exact name or pattern; redirects must stay among them. */
  readonly allowHosts: readonly (string | RegExp)[];
  /** What the answer must be. */
  readonly accept: 'json' | 'image' | 'tile';
  /** Ask for a gzip-compressed answer, kept compressed (maxBytes counts compressed bytes). */
  readonly gzip?: boolean;
  readonly maxBytes: number;
  readonly timeoutMs: number;
  /** A service's own key, sent as a header to exactly this host, never along a redirect to another. */
  readonly key?: { readonly host: string; readonly header: string; readonly value: string };
}

/** The headers of one request; the key only for its own host. */
export function headersFor(url: URL, options: OutboundRequest): Record<string, string> {
  return {
    accept: ACCEPT[options.accept],
    'user-agent': USER_AGENT,
    ...(options.gzip ? { 'accept-encoding': 'gzip' } : {}),
    ...(options.key && options.key.host === url.hostname ? { [options.key.header]: options.key.value } : {}),
  };
}

export interface OutboundResponse {
  readonly contentType: string;
  /** "gzip" when the body is still compressed. */
  readonly encoding?: 'gzip';
  readonly body: Buffer;
}

export class OutboundError extends Error {}

const MAX_REDIRECTS = 3;
const ACCEPT = {
  json: 'application/json',
  image: 'image/jpeg,image/png,image/gif,image/webp',
  tile: 'application/vnd.mapbox-vector-tile,application/x-protobuf',
} as const;
const CONTENT = {
  json: /^application\/json\b/i,
  image: /^image\/(jpeg|png|gif|webp)$/i,
  // Vector map tiles and map fonts (protocol buffers).
  tile: /^application\/(vnd\.mapbox-vector-tile|x-protobuf)$/i,
} as const;
/** Named generically: nothing about the person or the server is sent along. */
const USER_AGENT = 'Leseringe/1.0 (+https://leseringe.de)';

/** Addresses that are not on the public internet (RFC 6890 and friends). */
const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  PRIVATE.addSubnet(net, prefix, 'ipv4');
}
// IPv4 written as IPv6 (::ffff:a.b.c.d) is not listed here: BlockList would then match every
// IPv4 address. isPrivateAddress judges those by their IPv4 part.
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  PRIVATE.addSubnet(net, prefix, 'ipv6');
}

/** Whether an address is private, local or otherwise not a public internet host. */
export function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  if (family === 6) {
    // An IPv4 address written as IPv6 (::ffff:a.b.c.d) is judged as IPv4.
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped?.[1]) return PRIVATE.check(mapped[1], 'ipv4');
    return PRIVATE.check(address, 'ipv6');
  }
  return PRIVATE.check(address, 'ipv4');
}

/** Whether a URL may be asked: HTTPS on the standard port, to a listed host, no credentials. */
export function isAllowedUrl(url: URL, allowHosts: readonly (string | RegExp)[]): boolean {
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') return false;
  if (isIP(url.hostname.replace(/^\[|\]$/g, '')) !== 0) return false;
  return allowHosts.some((host) => (typeof host === 'string' ? host === url.hostname : host.test(url.hostname)));
}

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** Resolves a host name and refuses it if any of its addresses is private. */
export function publicOnlyLookup(resolve: typeof dnsLookup = dnsLookup) {
  return (hostname: string, options: { all?: boolean; family?: number | string }, callback: LookupCallback): void => {
    resolve(hostname, { all: true }, (error, addresses) => {
      if (error) {
        callback(error, '');
        return;
      }
      const list = addresses;
      if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) {
        const refused: NodeJS.ErrnoException = new Error(`Refused: ${hostname} resolves to a private address.`);
        refused.code = 'EPRIVATE';
        callback(refused, '');
        return;
      }
      if (options.all) callback(null, list);
      else {
        const first = list.find((a) => options.family === undefined || options.family === 0 || a.family === Number(options.family)) ?? list[0];
        callback(null, first?.address ?? '', first?.family);
      }
    });
  };
}

export interface RawResponse {
  readonly status: number;
  readonly location: string | undefined;
  readonly contentType: string;
  readonly encoding?: string | undefined;
  readonly body: Buffer;
}

/** One request, without following redirects. */
export type Transport = (url: URL, options: OutboundRequest) => Promise<RawResponse>;

/** The real transport: node's HTTPS client, connecting only to public addresses. */
export const httpsTransport: Transport = (url, options) =>
  new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'GET',
        headers: headersFor(url, options),
        lookup: publicOnlyLookup() as never,
        timeout: options.timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          resolve({ status, location: res.headers.location, contentType: '', body: Buffer.alloc(0) });
          return;
        }
        const declared = Number(res.headers['content-length'] ?? '0');
        if (declared > options.maxBytes) {
          res.destroy();
          reject(new OutboundError('Answer too large.'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > options.maxBytes) {
            res.destroy();
            reject(new OutboundError('Answer too large.'));
          } else chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({
            status,
            location: undefined,
            contentType: String(res.headers['content-type'] ?? ''),
            encoding: res.headers['content-encoding'],
            body: Buffer.concat(chunks),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new OutboundError('No answer in time.')));
    req.on('error', reject);
    // The whole exchange, redirects aside, ends after the time limit.
    setTimeout(() => req.destroy(new OutboundError('No answer in time.')), options.timeoutMs).unref();
    req.end();
  });

/** Asks an allowed service; follows up to three redirects, each checked like the first request. */
export async function fetchAllowed(address: string, options: OutboundRequest, transport: Transport = httpsTransport): Promise<OutboundResponse> {
  let url = new URL(address);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedUrl(url, options.allowHosts)) throw new OutboundError(`Not an allowed address: ${url.hostname}`);
    const response = await transport(url, options);
    if (response.status >= 300 && response.status < 400) {
      if (!response.location) throw new OutboundError('Redirect without a target.');
      url = new URL(response.location, url);
      continue;
    }
    if (response.status !== 200) throw new OutboundError(`Answer ${String(response.status)}.`);
    const contentType = response.contentType.split(';')[0]?.trim() ?? '';
    if (!CONTENT[options.accept].test(options.accept === 'json' ? response.contentType : contentType)) {
      throw new OutboundError('Unexpected kind of answer.');
    }
    if (response.body.length > options.maxBytes) throw new OutboundError('Answer too large.');
    const encoding = response.encoding?.trim().toLowerCase();
    if (encoding === 'gzip' && options.gzip) return { contentType, encoding: 'gzip', body: response.body };
    // Anything else compressed was not asked for and is not passed on.
    if (encoding && encoding !== 'identity') throw new OutboundError('Unexpected encoding.');
    return { contentType, body: response.body };
  }
  throw new OutboundError('Too many redirects.');
}
