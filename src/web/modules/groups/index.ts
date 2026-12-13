import type { WebModule } from '../../core/module.ts';
import { GroupScreen, GroupSwitcher } from './GroupScreen.tsx';

/** Groups (T07, T08): the Group tab, and the group switcher for the board and map (T12). */
export const groupsWebModule: WebModule = { name: 'groups', screens: [{ tab: 'group', component: GroupScreen }], groupSwitcher: GroupSwitcher };
