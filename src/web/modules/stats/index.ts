import type { WebModule } from '../../core/module.ts';
import { GroupWidgets } from './GroupWidgets.tsx';

/** Group widgets (T53, FR-STATS-001): the group's season below its members on the Group tab. */
export const statsWebModule: WebModule = {
  name: 'stats',
  screens: [],
  groupWidgets: GroupWidgets,
};
