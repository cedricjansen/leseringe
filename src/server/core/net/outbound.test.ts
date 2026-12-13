import type { LookupAddress } from 'node:dns';
import { describe, expect, it } from 'vitest';
import { fetchAllowed, isAllowedUrl, isPrivateAddress, publicOnlyLookup, type RawResponse, type Transport } from './outbound.ts';

const OPTIONS = { allowHosts: ['books.example', /^img\d\.books\.example$/], accept: 'json', maxBytes: 1000, timeoutMs: 1000 } as const;
const json = (body: unknown): RawResponse => ({ status: 200, location: undefined, contentType: 'application/json; charset=utf-8', body: Buffer.from(JSON.stringify(body)) });
const redirect = (location: string): RawResponse => ({ status: 302, location, contentType: '', body: Buffer.alloc(0) });

describe('NFR-SEC-019: outgoing requests', () => {
  it('knows private, local and special addresses', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', 'not an address']) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
    for (const address of ['207.241.224.2', '142.250.185.78', '2607:f8b0:4005:80b::200e', '::ffff:8.8.8.8']) {
      expect(isPrivateAddress(address), address).toBe(false);
    }
  });

  it('asks only listed hosts, over HTTPS on the standard port, by name', () => {
    expect(isAllowedUrl(new URL('https://books.example/search'), OPTIONS.allowHosts)).toBe(true);
    expect(isAllowedUrl(new URL('https://img2.books.example/a.jpg'), OPTIONS.allowHosts)).toBe(true);
    for (const url of ['http://books.example/', 'https://books.example:8443/', 'https://user:pw@books.example/', 'https://evil.example/', 'https://books.example.evil.example/', 'https://127.0.0.1/', 'https://[::1]/']) {
      expect(isAllowedUrl(new URL(url), OPTIONS.allowHosts), url).toBe(false);
    }
  });

  it('refuses a name that resolves to a private address, also among several', async () => {
    const resolveTo = (addresses: LookupAddress[]) => ((_host: string, _options: object, callback: (error: null, list: LookupAddress[]) => void) => callback(null, addresses)) as never;
    const ask = (addresses: LookupAddress[]) =>
      new Promise<unknown>((resolve) => publicOnlyLookup(resolveTo(addresses))('books.example', { all: true }, (error, result) => resolve(error ?? result)));
    expect(await ask([{ address: '8.8.8.8', family: 4 }])).toEqual([{ address: '8.8.8.8', family: 4 }]);
    expect(await ask([{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }])).toBeInstanceOf(Error);
    expect(await ask([])).toBeInstanceOf(Error);
  });

  it('checks every redirect like the first request, and stops after three', async () => {
    const via = (...answers: RawResponse[]): Transport => {
      let i = 0;
      return async () => answers[i++] ?? json({});
    };
    expect((await fetchAllowed('https://books.example/a', OPTIONS, via(redirect('https://img1.books.example/b'), json({ ok: 1 })))).body.toString()).toBe('{"ok":1}');
    await expect(fetchAllowed('https://books.example/a', OPTIONS, via(redirect('https://evil.example/')))).rejects.toThrow(/allowed/);
    await expect(fetchAllowed('https://books.example/a', OPTIONS, via(redirect('http://books.example/')))).rejects.toThrow(/allowed/);
    const loop = via(redirect('/1'), redirect('/2'), redirect('/3'), redirect('/4'), json({}));
    await expect(fetchAllowed('https://books.example/a', OPTIONS, loop)).rejects.toThrow(/redirects/);
  });

  it('refuses answers of the wrong kind or too large', async () => {
    const answer = (response: RawResponse): Transport => async () => response;
    await expect(fetchAllowed('https://books.example/', OPTIONS, answer({ ...json({}), contentType: 'text/html' }))).rejects.toThrow(/kind/);
    await expect(fetchAllowed('https://books.example/', OPTIONS, answer(json({ x: 'y'.repeat(2000) })))).rejects.toThrow(/large/);
    await expect(fetchAllowed('https://books.example/', { ...OPTIONS, accept: 'image' }, answer({ ...json({}), contentType: 'image/svg+xml' }))).rejects.toThrow(/kind/);
  });
});
