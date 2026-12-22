/** FR-STATS-014: what the group's kilometres are compared with. */

/** round: laps around it. line: the straight way there. row: ships nose to tail. time: how long a ship takes. */
export type Kind = 'round' | 'line' | 'row' | 'time';

export interface Comparison {
  readonly key: string;
  readonly kind: Kind;
  /** Once around it, the way there, one ship's length, or what the ship flies in a second. */
  readonly km: number;
  /** Has a joke of its own (`stats.space.joke.<key>.<kind>`). */
  readonly joke?: true;
}

const LIGHT_YEAR = 9.4607e12;
const PARSEC = 3.0857e13;
const around = (radius: number) => 2 * Math.PI * radius;
const round = (key: string, radius: number, joke?: true): Comparison => ({ key, kind: 'round', km: around(radius), ...(joke && { joke }) });
const line = (key: string, km: number, joke?: true): Comparison => ({ key, kind: 'line', km, ...(joke && { joke }) });
const row = (key: string, km: number, joke?: true): Comparison => ({ key, kind: 'row', km, ...(joke && { joke }) });

/** Where every trip starts, also before the first kilometre. */
export const HOME = round('earth', 6378.1);

/** Sources: data/README.md. Radii at the equator (moons: mean), planets at their closest to the Earth. */
export const COMPARISONS: readonly Comparison[] = [
  HOME,
  round('sun', 695_700),
  line('sun', 149.6e6, true),
  round('mercury', 2440.5),
  line('mercury', 77.3e6),
  round('venus', 6051.8),
  line('venus', 38.2e6, true),
  round('mars', 3396.2),
  line('mars', 54.6e6, true),
  round('jupiter', 71_492),
  line('jupiter', 588.5e6),
  round('saturn', 60_268),
  line('saturn', 1205.5e6),
  round('uranus', 25_559),
  line('uranus', 2580.6e6),
  round('neptune', 24_764),
  line('neptune', 4319e6),
  round('pluto', 1188, true),
  line('pluto', 4284.7e6),
  round('moon', 1737.4),
  line('moon', 384_400),
  round('phobos', 11.08, true),
  round('io', 1821.5, true),
  round('europa', 1560.8),
  round('ganymede', 2631.2),
  round('callisto', 2410.3),
  round('titan', 2574.8),
  round('enceladus', 252.1),
  round('mimas', 198.2, true),
  round('triton', 1352.6),
  line('iss', 400, true),
  line('voyager', 25.9e9, true),
  line('proxima', 4.2465 * LIGHT_YEAR),
  line('milkyway', 26_000 * LIGHT_YEAR),
  line('andromeda', 2.5e6 * LIGHT_YEAR, true),
  round('deathstar', 80, true),
  round('tatooine', 5232.5, true),
  round('hoth', 3600),
  round('endor', 2450),
  row('falcon', 0.03475, true),
  row('destroyer', 1.6),
  line('hyper', 12 * PARSEC, true),
  row('enterprise', 0.289, true),
  { key: 'enterprise', kind: 'time', km: 299_792.458, joke: true },
  round('ds9', 0.7259),
  row('borg', 3.04, true),
  line('vulcan', 16.3 * LIGHT_YEAR, true),
];

export const nameOf = ({ key, kind }: Comparison): string => `${key}:${kind}`;

/** Another comparison, none a second time before all have been shown. Marks it as shown. */
export function pickComparison(shown: Set<string>, kilometres: number, random: () => number = Math.random): Comparison {
  // Less than one ship, or no time at all, says nothing.
  const fitting = COMPARISONS.filter(({ kind, km }) => (kind === 'row' ? kilometres >= km : kind !== 'time' || kilometres >= km / 10));
  let left = fitting.filter((comparison) => !shown.has(nameOf(comparison)));
  if (left.length === 0) {
    shown.clear();
    left = fitting;
  }
  const picked = left[Math.floor(random() * left.length)] ?? HOME;
  shown.add(nameOf(picked));
  return picked;
}

/** A share this small is only "just left". */
const TINY = 0.0001;

type Text = (key: string, values?: Record<string, string | number>) => string;

const UNITS = [18, 15, 12, 9, 6] as const;

/** A number people can read: 4,051, 3.5 million, 24 quintillion. */
export function bigNumber(value: number, locale: string, t: Text): string {
  const format = (n: number, digits: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);
  // What rounds up to the next unit belongs to it.
  const unit = UNITS.find((power) => value >= 0.9995 * 10 ** power);
  if (unit === undefined) return format(value, value < 10 ? 1 : 0);
  const count = value / 10 ** unit;
  const text = format(count, count < 9.95 ? 1 : 0);
  return t(`stats.space.unit.${String(unit)}${text === '1' ? '.one' : ''}`, { count: text });
}

export interface Words {
  readonly text: string;
  readonly joke: string | null;
}

/** FR-STATS-014: the comparison in words, and a joke where there is one. */
export function spaceWords({ key, kind, km, joke }: Comparison, kilometres: number, locale: string, t: Text, preferJoke: boolean): Words {
  const share = kilometres / km;
  const big = (value: number) => bigNumber(value, locale, t);
  const percent = () => new Intl.NumberFormat(locale, { style: 'percent', ...(share >= 0.1 ? { maximumFractionDigits: 0 } : { maximumSignificantDigits: 2 }) }).format(share);
  const own = joke ? t(`stats.space.joke.${key}.${kind}`) : null;
  if (kind === 'row') return { text: t('stats.space.row', { count: big(share), ships: t(`stats.space.row.${key}`) }), joke: own };
  if (kind === 'time') {
    const [value, unit] = share < 90 ? [share, 'second'] : share < 5400 ? [share / 60, 'minute'] : [share / 3600, 'hour'];
    const time = new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: value < 10 ? 1 : 0 }).format(value);
    return { text: t('stats.space.time', { time }), joke: own };
  }
  const place = t(`stats.space.${kind}.${key}`);
  // How many more seasons as long as this one, for what is far away.
  const seasons = share < 0.01 ? t('stats.space.seasons', { count: big(1 / share - 1) }) : null;
  const state = share >= 1 ? 'times' : share < TINY ? 'tiny' : 'part';
  return {
    text: t(`stats.space.${kind}.is.${state}`, { place, count: share >= 1 ? big(share) : '', percent: share < 1 ? percent() : '' }),
    joke: preferJoke ? (own ?? seasons) : (seasons ?? own),
  };
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
/** Sets off and lands gently. */
export const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

/** The moment on the way: off from the Earth with the group's own kilometres, then the time-lapse to the target. */
export interface Flight {
  /** How far off the ground (0 to 1). */
  readonly up: number;
  /** The kilometres the scale shows. */
  readonly at: number;
  /** How far the scale and the dust have gone by (units of the drawing). */
  readonly gone: number;
  /** How fast things rush by (0 to 1). */
  readonly rush: number;
  /** How far the Earth has dropped away, how near the target is, how far the whole way shows, the sign (0 to 1). */
  readonly earth: number;
  readonly target: number;
  readonly whole: number;
  readonly sign: number;
}

/** By then the group's own kilometres have been flown (share of the whole time). */
export const LIFT_OFF = 0.28;

export function flight(kilometres: number, target: number, time: number): Flight {
  const there = kilometres >= target;
  const own = Math.min(kilometres, target);
  const off = smooth(time / LIFT_OFF);
  const lapse = smooth((time - 0.36) / 0.46);
  return {
    up: smooth(time / 0.24),
    // Without a time-lapse the way itself is spread over the whole flight; otherwise every moment multiplies it.
    at: there ? target * (0.4 * off + 0.6 * lapse) : lapse > 0 ? own * (target / own) ** lapse : own * off,
    gone: 70 * off + (there ? 900 : 3200) * lapse,
    rush: 4 * lapse * (1 - lapse),
    earth: clamp((time - 0.36) / 0.16) ** 2,
    target: smooth((time - 0.7) / 0.16),
    whole: smooth((time - 0.9) / 0.1),
    sign: there ? 0 : clamp((time - 0.36) / 0.04) * (1 - clamp((time - 0.84) / 0.04)),
  };
}

/** How far around it has come, in laps: whole laps beyond the third are not flown. */
export const laps = (share: number): number => (share < 1 ? share : Math.min(3, Math.floor(share)) + (share % 1));
