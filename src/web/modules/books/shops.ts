/**
 * FR-PAGE-005: where to get a book: searches at the shops, by ISBN, else by title and author.
 * Plain links: no tracking or affiliate codes, and the app itself never asks the shops anything.
 */
export interface ShopLink {
  readonly name: string;
  readonly url: string;
}

/** Amazon's store for the app's language, refined by the device's region where it helps. */
export function amazonHost(language: string, deviceLocales: readonly string[]): string {
  const base = language.split('-')[0]?.toLowerCase();
  const region = (deviceLocales.map((l) => l.split('-')[1]?.toUpperCase()).find(Boolean) ?? language.split('-')[1]?.toUpperCase()) ?? '';
  // German readers in Germany, Austria and Switzerland all shop at amazon.de.
  if (base === 'de') return 'amazon.de';
  if (base === 'es') return region === 'MX' ? 'amazon.com.mx' : 'amazon.es';
  if (base === 'en') return region === 'GB' ? 'amazon.co.uk' : region === 'CA' ? 'amazon.ca' : region === 'AU' ? 'amazon.com.au' : 'amazon.com';
  return 'amazon.com';
}

export function shopLinks(book: { readonly title: string; readonly author: string | null; readonly isbn: string | null }, language: string, deviceLocales: readonly string[]): ShopLink[] {
  const words = book.isbn ?? [book.title, book.author?.split(',')[0]].filter(Boolean).join(' ');
  const q = encodeURIComponent(words);
  return [
    { name: 'Amazon', url: `https://www.${amazonHost(language, deviceLocales)}/s?k=${q}&i=stripbooks` },
    { name: 'Thalia', url: `https://www.thalia.de/suche?sq=${q}` },
    { name: 'Hugendubel', url: `https://www.hugendubel.de/de/search/advanced?keywords=${q}` },
    { name: 'genialokal.de', url: `https://www.genialokal.de/suche/?q=${q}` },
    {
      name: 'Google Books',
      url: book.isbn ? `https://books.google.com/books?vid=ISBN${book.isbn}` : `https://www.google.com/search?tbm=bks&q=${q}`,
    },
  ];
}
