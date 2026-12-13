import { defineModule } from '../../core/module.ts';

export { appRolesOf, createUser, findUser, grantAppRole, revokeAppRole, usersWithAppRole, type User } from './db/users.ts';

/** App role that may grant app admin rights to others (FR-RBAC-003). */
export const APP_ADMIN = 'app_admin';

/** Core module: users and app-wide roles. Sign-in methods follow in T06 and T09. */
export const authModule = defineModule({
  name: 'auth',
  core: true,
});
