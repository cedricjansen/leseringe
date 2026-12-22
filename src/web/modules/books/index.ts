import type { WebModule } from '../../core/module.ts';
import { ActivityDot } from './ActivityDot.tsx';
import { AddScreen } from './AddScreen.tsx';
import { BoardScreen } from './BoardScreen.tsx';
import { BookPage } from './BookPage.tsx';
import { GroupSeasonCard, MemberDots } from './MemberDots.tsx';
import { MyProfile, PersonProfile } from './MyProfile.tsx';
import { StatusBar } from './StatusBar.tsx';

// For the map (T16): covers, the rings' countries, and a signal when books change.
export { BookCover } from './BookCover.tsx';
// FR-LIST-002: on the map's card and under "Reading now" on the Group tab.
export { Bookmark } from './Bookmark.tsx';
export { loadRegions, onBooksChanged } from './data.ts';
// FR-STATS-007: the book tower falls as the rings do.
export { fall } from './stacks.ts';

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
  bookPage: BookPage,
  tabDots: ActivityDot,
  person: { Profile: PersonProfile, Badge: MemberDots, GroupSeason: GroupSeasonCard },
};
