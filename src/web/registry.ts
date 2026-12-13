import type { WebRegistry } from './core/module.ts';
import { authWebModule } from './modules/auth/index.ts';
import { booksWebModule } from './modules/books/index.ts';
import { groupsWebModule } from './modules/groups/index.ts';

/**
 * Screens of every module built into the app. To add one: create its folder under
 * modules/ and add one line here.
 */
export const webRegistry: WebRegistry = [authWebModule, groupsWebModule, booksWebModule];
