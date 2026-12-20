import type { WebModule } from '../../core/module.ts';
import { NotificationSection } from './NotificationSection.tsx';

/** Push notifications (T19, FR-NOTIF-001): switched on and chosen on the Me screen. */
export const notificationsWebModule: WebModule = {
  name: 'notifications',
  screens: [],
  settingsSection: NotificationSection,
};
