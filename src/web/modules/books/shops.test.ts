import { describe, expect, it } from 'vitest';
import { amazonHost, shopLinks } from './shops.ts';

describe('FR-PAGE-005: links to the shops', () => {
  it('finds the book by ISBN at Amazon, Thalia, Hugendubel, genialokal.de and Google Books; no Apple Books', () => {
    const links = shopLinks({ title: 'Pachinko', author: 'Min Jin Lee', isbn: '9781455563937' }, 'de', ['de-DE']);
    expect(links.map((l) => l.name)).toEqual(['Amazon', 'Thalia', 'Hugendubel', 'genialokal.de', 'Google Books']);
    expect(links.map((l) => l.url)).toEqual([
      'https://www.amazon.de/s?k=9781455563937&i=stripbooks',
      'https://www.thalia.de/suche?sq=9781455563937',
      'https://www.hugendubel.de/de/search/advanced?keywords=9781455563937',
      'https://www.genialokal.de/suche/?q=9781455563937',
      'https://books.google.com/books?vid=ISBN9781455563937',
    ]);
  });

  it('without an ISBN, by title and the first author', () => {
    const links = shopLinks({ title: 'Die Ärzte & ich', author: 'A. Autor, B. Zweite', isbn: null }, 'de', []);
    expect(links[0]?.url).toBe('https://www.amazon.de/s?k=Die%20%C3%84rzte%20%26%20ich%20A.%20Autor&i=stripbooks');
    expect(links[4]?.url).toBe('https://www.google.com/search?tbm=bks&q=Die%20%C3%84rzte%20%26%20ich%20A.%20Autor');
  });

  it('uses the Amazon store of the user\'s language', () => {
    expect(amazonHost('de', ['de-AT'])).toBe('amazon.de');
    expect(amazonHost('en', ['en-GB'])).toBe('amazon.co.uk');
    expect(amazonHost('en', ['en-US'])).toBe('amazon.com');
    expect(amazonHost('en', [])).toBe('amazon.com');
    expect(amazonHost('es-MX', [])).toBe('amazon.com.mx');
  });

  it('carries no tracking or affiliate codes', () => {
    for (const link of shopLinks({ title: 'X', author: null, isbn: null }, 'en', ['en-US'])) {
      expect(link.url).not.toMatch(/tag=|ref=|utm_|affiliate|partner/i);
      expect(link.url.startsWith('https://')).toBe(true);
    }
  });
});
