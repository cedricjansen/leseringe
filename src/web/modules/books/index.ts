import type { WebModule } from '../../core/module.ts';
import { AddScreen } from './AddScreen.tsx';
import { MemberDots } from './MemberDots.tsx';
import { MyProfile, PersonProfile } from './MyProfile.tsx';

/** Books (T10, T11): the Add tab, the profile on the Me screen, and how people show in groups. */
export const booksWebModule: WebModule = {
  name: 'books',
  screens: [{ tab: 'add', component: AddScreen }],
  meSection: MyProfile,
  person: { Profile: PersonProfile, Badge: MemberDots },
};
