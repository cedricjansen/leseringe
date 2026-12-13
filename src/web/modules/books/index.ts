import type { WebModule } from '../../core/module.ts';
import { AddScreen } from './AddScreen.tsx';
import { BoardScreen } from './BoardScreen.tsx';
import { MemberDots } from './MemberDots.tsx';
import { MyProfile, PersonProfile } from './MyProfile.tsx';
import { StatusBar } from './StatusBar.tsx';

/**
 * Books (T10 to T12): the Activity and Add tabs, the profile on the Me screen, the status bar,
 * and how people show in groups.
 */
export const booksWebModule: WebModule = {
  name: 'books',
  screens: [
    { tab: 'activity', component: BoardScreen },
    { tab: 'add', component: AddScreen },
  ],
  meSection: MyProfile,
  statusBar: StatusBar,
  person: { Profile: PersonProfile, Badge: MemberDots },
};
