import type { WebRegistry } from './core/module.ts';
import { authWebModule } from './modules/auth/index.ts';
import { booksWebModule } from './modules/books/index.ts';
import { groupsWebModule } from './modules/groups/index.ts';
import { mapWebModule } from './modules/map/index.ts';
import { notificationsWebModule } from './modules/notifications/index.ts';
import { photosWebModule } from './modules/photos/index.ts';
import { statsWebModule } from './modules/stats/index.ts';

/**
 * Screens of every module built into the app. To add one: create its folder under
 * modules/ and add one line here. The order is the order of their sections on the Me screen
 * (one's photo and name, then the profile, as in the mockup) and on the Settings screen
 * (the account, then notifications).
 */
export const webRegistry: WebRegistry = [authWebModule, booksWebModule, photosWebModule, notificationsWebModule, groupsWebModule, mapWebModule, statsWebModule];
