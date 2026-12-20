import type { WebModule } from '../../core/module.ts';
import { AccountSection, ProfileHeader, SessionActions } from './AccountSection.tsx';
import { AuthScreen } from './AuthScreen.tsx';

/** Sign-in (T06, T09) and the account settings on the Me screen (T21). */
export const authWebModule: WebModule = { name: 'auth', screens: [], signIn: AuthScreen, meSection: ProfileHeader, settingsSection: AccountSection, settingsEnd: SessionActions };
