import { describe, expect, it } from 'vitest';
import { detailsKey, fetchDetails, parseGoogleDetails, parseOpenLibraryDetails, plainParagraphs } from './details.ts';
import { normalIsbn, parseGoogleBooks, parseOpenLibrary } from './sources.ts';

describe('FR-PAGE-002: book details from the services', () => {
  it('reads Google Books, the description as plain text paragraphs (NFR-SEC-003)', () => {
    const details = parseGoogleDetails({
      items: [
        {
          volumeInfo: {
            publishedDate: '2017-02-07',
            publisher: 'Grand Central',
            pageCount: 496,
            language: 'en',
            industryIdentifiers: [{ identifier: '1455563935' }, { identifier: '9781455563937' }],
            description: '<p><b>A sweeping saga</b> of exile &amp; belonging.</p><p>Second<script>alert(1)</script> part.</p>',
            categories: ['Fiction / Literary', 'Fiction / Historical', 'fiction / literary'],
          },
        },
      ],
    });
    expect(details).toEqual({
      year: 2017,
      publisher: 'Grand Central',
      pages: 496,
      language: 'en',
      isbn: '9781455563937',
      description: ['A sweeping saga of exile & belonging.', // Markup is dropped; what was inside it stays as harmless text.
        'Secondalert(1) part.'],
      subjects: ['Literary', 'Historical'],
    });
  });

  it('leaves out what is missing or not plausible', () => {
    expect(parseGoogleDetails({ items: [{ volumeInfo: { pageCount: -3, language: 'English!', publisher: '' } }] })).toEqual({});
    expect(parseGoogleDetails({})).toBeNull();
    expect(parseOpenLibraryDetails({ docs: [] })).toBeNull();
  });

  it('reads Open Library: first publication, pages, one language', () => {
    expect(parseOpenLibraryDetails({ docs: [{ first_publish_year: 2017, publisher: ['Head of Zeus'], number_of_pages_median: 490, language: ['ger'], subject: ['Korea', 'Japan'] }] })).toEqual({
      year: 2017,
      publisher: 'Head of Zeus',
      pages: 490,
      language: 'de',
      subjects: ['Korea', 'Japan'],
    });
  });

  it('keeps descriptions short', () => {
    const long = plainParagraphs(`<p>${'a'.repeat(1500)}</p><p>${'b'.repeat(1500)}</p>`);
    expect(long?.join('').length).toBe(2000);
  });

  it('asks both services, Google Books first, the first publication year from Open Library; only the ISBN or title and author go out', async () => {
    const asked: string[] = [];
    const answer = await fetchDetails({ isbn: '9781455563937', title: 'Pachinko', author: 'Min Jin Lee' }, async (url) => {
      asked.push(url);
      const body = url.includes('googleapis')
        ? { items: [{ volumeInfo: { publishedDate: '2018', publisher: 'Google Press', description: 'Text' } }] }
        : { docs: [{ first_publish_year: 2017, publisher: ['OL Press'], number_of_pages_median: 490 }] };
      return { body: Buffer.from(JSON.stringify(body)), contentType: 'application/json' };
    });
    expect(answer).toEqual({ failed: false, details: { year: 2017, publisher: 'Google Press', pages: 490, description: ['Text'], isbn: '9781455563937' } });
    expect(asked.every((url) => url.includes('9781455563937') && !url.includes('Pachinko'))).toBe(true);
  });

  it('says when neither service answered, so nothing is kept', async () => {
    const answer = await fetchDetails({ isbn: null, title: 'Momo', author: 'Michael Ende' }, async () => {
      throw new Error('down');
    });
    expect(answer).toEqual({ failed: true, details: {} });
  });

  it('FR-PAGE-007: one key per book, by ISBN or cleaned title and author', () => {
    expect(detailsKey({ isbn: '9781455563937', title: 'x', author: null })).toBe('isbn:9781455563937');
    expect(detailsKey({ isbn: null, title: 'Pachinko!', author: 'Min-Jin Lee' })).toBe(detailsKey({ isbn: null, title: 'pachinko', author: 'min jin lee' }));
  });
});

describe('FR-PAGE-002: ISBNs from the search', () => {
  it('accepts ISBN-10 and ISBN-13 with a right check digit only', () => {
    expect(normalIsbn('978-1-4555-6393-7')).toBe('9781455563937');
    expect(normalIsbn('0-306-40615-2')).toBe('0306406152');
    expect(normalIsbn('080442957X')).toBe('080442957X');
    expect(normalIsbn('9781455563938')).toBeNull();
    expect(normalIsbn('12345')).toBeNull();
    expect(normalIsbn(42)).toBeNull();
  });

  it('search results carry an ISBN-13 when there is one', () => {
    expect(parseOpenLibrary({ docs: [{ title: 'Pachinko', isbn: ['1455563935', 'junk', '9781455563937'] }] })[0]?.isbn).toBe('9781455563937');
    expect(parseGoogleBooks({ items: [{ id: 'abcdefg', volumeInfo: { title: 'Pachinko', industryIdentifiers: [{ identifier: '1455563935' }] } }] })[0]?.isbn).toBe('1455563935');
    expect(parseOpenLibrary({ docs: [{ title: 'No ISBN' }] })[0]?.isbn).toBeNull();
  });
});
