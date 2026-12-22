import type { Ring } from '../map/index.ts';
import type { SeasonBook } from './journey.ts';

/** FR-STATS-009: the regions of the world, each under one ring, with every country of the rings once. */
const LIST = {
  northernEurope: { ring: 'europe', countries: 'DK EE FI FO GB IE IS LT LV NO SE' },
  westernEurope: { ring: 'europe', countries: 'AT BE CH DE FR LI LU MC NL' },
  southernEurope: { ring: 'europe', countries: 'AD AL BA CY ES GI GR HR IT ME MK MT PT RS SI SM VA' },
  easternEurope: { ring: 'europe', countries: 'BG BY CZ HU MD PL RO RU SK UA' },
  middleEast: { ring: 'asia', countries: 'AE BH IL IQ IR JO KW LB OM PS QA SA SY TR YE AM AZ GE' },
  centralAsia: { ring: 'asia', countries: 'KG KZ TJ TM UZ AF MN' },
  southAsia: { ring: 'asia', countries: 'BD BT IN LK MV NP PK' },
  eastAsia: { ring: 'asia', countries: 'CN HK JP KP KR MO TW' },
  southeastAsia: { ring: 'asia', countries: 'BN ID KH LA MM MY PH SG TH TL VN' },
  northAfrica: { ring: 'africa', countries: 'DZ EG EH LY MA SD TN' },
  westAfrica: { ring: 'africa', countries: 'BF BJ CI CV GH GM GN GW LR ML MR NE NG SL SN TG' },
  centralAfrica: { ring: 'africa', countries: 'AO CD CF CG CM GA GQ ST TD' },
  eastAfrica: { ring: 'africa', countries: 'BI DJ ER ET KE KM MG MU MW MZ RW SC SO SS TZ UG ZM ZW' },
  southernAfrica: { ring: 'africa', countries: 'BW LS NA SZ ZA' },
  australiaAndNewZealand: { ring: 'oceania', countries: 'AU NZ' },
  pacificIslands: { ring: 'oceania', countries: 'FJ FM KI MH NR PG PW SB TO TV VU WS' },
  northAmerica: { ring: 'americas', countries: 'CA US GL' },
  centralAmerica: { ring: 'americas', countries: 'BZ CR GT HN MX NI PA SV' },
  caribbean: { ring: 'americas', countries: 'AG BB BS CU DM DO GD HT JM KN LC PR TT VC' },
  southAmerica: { ring: 'americas', countries: 'AR BO BR CL CO EC GY PE PY SR UY VE' },
} as const satisfies Readonly<Record<string, { readonly ring: Ring; readonly countries: string }>>;

export type Region = keyof typeof LIST;
export const REGIONS = Object.keys(LIST) as readonly Region[];
export const ringOf = (region: Region): Ring => LIST[region].ring;

/** Country code → region. */
export const REGION_OF: Readonly<Record<string, Region>> = Object.fromEntries(REGIONS.flatMap((region) => LIST[region].countries.split(' ').map((country) => [country, region])));

/** FR-STATS-009: the regions and rings none of these books comes from. A book without a country still counts for its ring. */
export function unexplored(finished: readonly SeasonBook[]): { readonly regions: readonly Region[]; readonly rings: readonly Ring[] } {
  const read = new Set(finished.map((entry) => REGION_OF[entry.book.country ?? '']));
  const rings = new Set(finished.map((entry) => entry.book.ring));
  return { regions: REGIONS.filter((region) => !read.has(region)), rings: [...new Set(REGIONS.map(ringOf))].filter((ring) => !rings.has(ring)) };
}
