import { memo } from 'react';
import type { Ring } from '../map/index.ts';
import type { Region } from './regions.ts';
import { REGION_OF, ringOf } from './regions.ts';
import { DOTS } from './world.ts';

/** The land of the schematic map; regions already read in their ring's colour. */
export const WorldDots = memo(function WorldDots({ unread }: { readonly unread?: readonly Region[] }) {
  const colour = (country: string): string => {
    const region = REGION_OF[country];
    const ring: Ring | null = unread && region && !unread.includes(region) ? ringOf(region) : null;
    return ring ? `var(--ring-${ring})` : 'var(--dot)';
  };
  return (
    <g fill="none" strokeWidth="2.1" strokeLinecap="round">
      {Object.entries(DOTS).map(([country, path]) => (
        <path key={country} d={path} stroke={colour(country)} />
      ))}
    </g>
  );
});
