import databaseExplorerRoutes from './pages/settings/database-explorer/routes.js';
import personalSettingsRoutes from './pages/me/routes.js';
import settingsShellRoutes from './pages/settings/shell-routes.js';
import {
  defineAppRoutes,
  type AppClientRouteContribution,
} from '@nocobase/app-client/plugins';

import { nocoReachRoutes } from './nocoreach-routes.js';

const appRoutes: AppClientRouteContribution = defineAppRoutes([
  {
    // Every signed-in user reaches the landing page. `authz: 'skip'` takes it out of page authorization entirely, so
    // no permission change can leave a user signed in with nowhere to land.
    authz: 'skip',
    auth: 'required',
    // NocoReach starts on 洞察 (/home); this entry only sends the application's root there.
    componentLoader: () => import('./pages/home.js'),
    name: 'home',
    path: '/',
  },
  {
    // The header's inbox button is where a user looks for messages, so this page is reached from there. Declaring no
    // navigation keeps a second menu entry from pointing at the one destination the button already owns. The plugin's
    // API answers each person's own messages only, so the page needs no authorization of its own.
    authz: 'skip',
    auth: 'required',
    componentLoader: () => import('./pages/inbox.js'),
    name: 'inbox',
    path: '/inbox',
  },
  {
    authz: 'skip',
    auth: 'required',
    componentLoader: () => import('./pages/access/accept.js'),
    name: 'member-invitations',
    path: '/member-invitations',
  },
  {
    authz: 'skip',
    auth: 'required',
    componentLoader: () => import('./pages/access/accept.js'),
    name: 'member-invitation-accept',
    path: '/member-invitations/:invitationId',
  },
  {
    auth: 'guest',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/login.js'),
    name: 'login',
    path: '/login',
  },
  {
    auth: 'guest',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/register.js'),
    name: 'register',
    path: '/register',
  },
  {
    auth: 'guest',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/forgot-password.js'),
    name: 'forgot-password',
    path: '/forgot-password',
  },
  {
    auth: 'guest',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/reset-password.js'),
    name: 'reset-password',
    path: '/reset-password',
  },
  {
    // Where a command line's sign-in sends the person to approve it (`pages/auth/device.tsx`). Optional rather than
    // required so it renders outside the shell, like the sign-in pages; the page sends a guest to sign in and back.
    auth: 'optional',
    authz: 'skip',
    componentLoader: () => import('./pages/auth/device.js'),
    name: 'device',
    path: '/device',
  },
]);

// The System settings shell shows only the modules a viewer may open. The Users and Authorization plugins contribute
// their modules to the same shell as Database Explorer, `@nocobase/app-plugin-scheduler` adds Workflows and automation ›
// Schedules, and `@nocobase/app-plugin-notification` adds Messages › Notifications.
export function createApplicationRoutes(): readonly AppClientRouteContribution[] {
  return [
    appRoutes,
    nocoReachRoutes,
    settingsShellRoutes,
    personalSettingsRoutes,
    databaseExplorerRoutes,
  ];
}

const routes: readonly AppClientRouteContribution[] = createApplicationRoutes();

export default routes;
