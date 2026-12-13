import type { WebModule } from '../../core/module.ts';
import { GroupScreen } from './GroupScreen.tsx';

/** Groups (T07): the Group tab. Invitations follow in T08. */
export const groupsWebModule: WebModule = { name: 'groups', screens: [{ tab: 'group', component: GroupScreen }] };
