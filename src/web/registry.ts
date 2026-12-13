import type { WebRegistry } from './core/module.ts';
import { authWebModule } from './modules/auth/index.ts';
import { booksWebModule } from './modules/books/index.ts';
import { groupsWebModule } from './modules/groups/index.ts';
import { mapWebModule } from './modules/map/index.ts';

/**
 * Screens of every module built into the app. To add one: create its folder under
 * modules/ and add one line here. The order is the order of their sections on the Me screen:
 * the profile first, as in the mockup.
 */
export const webRegistry: WebRegistry = [booksWebModule, authWebModule, groupsWebModule, mapWebModule];
