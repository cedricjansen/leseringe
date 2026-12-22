import type { Registry } from './core/module.ts';
import { auditModule } from './modules/audit/index.ts';
import { authModule } from './modules/auth/index.ts';
import { booksModule } from './modules/books/index.ts';
import { groupsModule } from './modules/groups/index.ts';
import { mailModule } from './modules/mail/index.ts';
import { mapModule } from './modules/map/index.ts';
import { notificationsModule } from './modules/notifications/index.ts';
import { photosModule } from './modules/photos/index.ts';
import { statsModule } from './modules/stats/index.ts';
import { systemModule } from './modules/system/index.ts';

/**
 * Every module built into the app. config/app.yaml can only switch these on or off by name
 * (NFR-CFG-003). To add a module: create its folder under modules/ and add one line here.
 */
export const registry: Registry = [systemModule, auditModule, mailModule, authModule, groupsModule, notificationsModule(), booksModule, mapModule, photosModule, statsModule];
