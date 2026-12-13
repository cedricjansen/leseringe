import type { WebModule } from '../../core/module.ts';
import { AuthScreen } from './AuthScreen.tsx';

/** Sign-in with email and password (T06). Google and passkeys follow in T09. */
export const authWebModule: WebModule = { name: 'auth', screens: [], signIn: AuthScreen };
