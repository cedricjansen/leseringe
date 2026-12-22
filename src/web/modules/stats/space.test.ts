import { describe, expect, it } from 'vitest';
import de from './i18n/de.json';
import en from './i18n/en.json';
import es from './i18n/es.json';
import is from './i18n/is.json';
import { bigNumber, COMPARISONS, flight, laps, nameOf, pickComparison, spaceWords } from './space.ts';

const LANGUAGES = { en, de, es, is } as const;
const words = (language: keyof typeof LANGUAGES) => (key: string, values: Record<string, string | number> = {}) => {
  const text = (LANGUAGES[language] as Record<string, string>)[key.replace(/^stats\./, '')];
  if (text === undefined) throw new Error(`${language}: no text for ${key}`);
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
};
const by = (name: string) => COMPARISONS.find((c) => nameOf(c) === name) ?? expect.fail(name);

describe('FR-STATS-014: kilometres in space', () => {
  it('has the Sun, every planet and Pluto, moons, both galaxies, Star Wars and Star Trek, each once and with its drawing', () => {
    const names = COMPARISONS.map(nameOf);
    expect(new Set(names).size).toBe(names.length);
    for (const planet of ['sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'moon']) expect(names).toEqual(expect.arrayContaining([`${planet}:round`, `${planet}:line`]));
    expect(names).toEqual(expect.arrayContaining(['earth:round', 'milkyway:line', 'andromeda:line', 'deathstar:round', 'falcon:row', 'enterprise:row', 'enterprise:time', 'borg:row']));
    const drawings = Object.keys(import.meta.glob('./data/space/*.svg'));
    for (const { key } of COMPARISONS) expect(drawings).toContain(`./data/space/${key}.svg`);
  });

  it('shows every comparison before one comes back; no ships when there is not even one', () => {
    const shown = new Set<string>();
    const first = COMPARISONS.map(() => nameOf(pickComparison(shown, 50_000)));
    expect(new Set(first).size).toBe(COMPARISONS.length);
    expect(COMPARISONS.map(nameOf)).toContain(nameOf(pickComparison(shown, 50_000)));
    expect(shown.size).toBe(1);
    const few = new Set<string>();
    for (let i = 0; i < 60; i++) expect(nameOf(pickComparison(few, 2))).not.toMatch(/borg|:time/);
  });

  it('says it in every language, for few and for many kilometres', () => {
    for (const language of ['en', 'de', 'es', 'is'] as const)
      for (const kilometres of [5, 13_477, 400_000, 5e6, 2e9])
        for (const comparison of COMPARISONS)
          for (const own of [true, false]) {
            const { text, joke } = spaceWords(comparison, kilometres, language, words(language), own);
            expect(`${text} ${joke ?? ''}`).not.toMatch(/undefined|NaN|\{|\}|Infinity/);
          }
  });

  it('counts laps, shares, ships and time', () => {
    const say = (name: string, km: number, own = true) => spaceWords(by(name), km, 'en', words('en'), own);
    expect(say('deathstar:round', 13_477).text).toBe('27× around the Death Star');
    expect(say('earth:round', 13_477).text).toBe('34% of the way around the Earth');
    expect(say('moon:line', 120_000).text).toBe('31% of the way to the Moon');
    expect(say('mars:line', 13_477, false)).toEqual({ text: '0.025% of the way to Mars', joke: 'Only 4,050 more seasons to go.' });
    expect(say('andromeda:line', 13_477, false).text).toBe('Just setting off for Andromeda');
    expect(say('destroyer:row', 13_477).text).toBe('8,423 Star Destroyers nose to tail');
    expect(say('enterprise:time', 900_000).text).toBe('The Enterprise needs 3 seconds at warp 1');
  });

  it('writes big numbers so that they can be read', () => {
    expect([999, 4051.3, 999_999, 3.5e6, 5.46e7, 2.365e19].map((n) => bigNumber(n, 'en', words('en')))).toEqual(['999', '4,051', '1\u00a0million', '3.5\u00a0million', '55\u00a0million', '24\u00a0quintillion']);
    expect(bigNumber(1e9, 'de', words('de'))).toBe('1\u00a0Milliarde');
    expect(bigNumber(2.5e12, 'es', words('es'))).toBe('2,5\u00a0billones de');
  });

  it('flies straight: up with the own kilometres, the rest as a time-lapse, always onwards, there at the end', () => {
    for (const [own, target] of [[13_477, 384_400], [13_477, 2.4e19], [13_477, 400]] as const) {
      const steps = Array.from({ length: 101 }, (_, i) => flight(own, target, i / 100));
      steps.slice(1).forEach((step, i) => {
        expect(step.at).toBeGreaterThanOrEqual(steps[i]?.at ?? 0);
        expect(step.gone).toBeGreaterThanOrEqual(steps[i]?.gone ?? 0);
      });
      expect(steps[0]).toMatchObject({ at: 0, up: 0, earth: 0, target: 0, whole: 0, sign: 0 });
      expect(steps[100]).toMatchObject({ up: 1, earth: 1, target: 1, whole: 1, rush: 0, sign: 0 });
      expect((steps[100]?.at ?? 0) / target).toBeCloseTo(1);
      // The sign shows only while there is a time-lapse.
      expect(steps.some((step) => step.sign === 1)).toBe(own < target);
      if (own < target) expect(steps[32]?.at).toBeCloseTo(own);
    }
    expect([laps(0.3), laps(2.25), laps(34.5)]).toEqual([0.3, 2.25, 3.5]);
  });
});
