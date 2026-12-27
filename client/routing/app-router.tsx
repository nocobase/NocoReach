import { NavBadgeProvider } from '../components/app-shell/nav-badges.js';
import {
  GuestAuthentication,
  RequiredAuthentication,
} from '@nocobase/app-plugin-authentication/client';
import type { AppClientRegisteredRoute } from '@nocobase/app-client/plugins';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useHref,
  useLocation,
} from 'react-router';

import { EMPTY_ARRAY } from '#lib/constants';
import { useCountNavigations } from '#lib/navigation-count';

import { PermissionGenerationProvider } from '#hooks/use-permission-generation';
import { MeProvider } from '../pages/me.js';
import { WorkspaceCacheProvider } from '../pages/workspace-cache.js';
import { TaskDraftNavigationGuard } from '../pages/task-detail/drafts.js';
import { AppLayout } from '../layouts/app-layout.js';
import { RouteTreeProvider } from './route-context.js';
import { withSettingsShell } from './settings-shell.js';
import { filterRouteTree, matchRouteTree } from './route-navigation.js';
import { renderRouteTree } from './route-tree.js';
import { StandalonePageLayout } from './standalone-page-layout.js';
import { SessionPreparation } from './session-preparation.js';
import { SettingsRedirect } from './settings-redirect.js';
import { SETTINGS_REDIRECTS } from '#lib/settings-redirects';
import { useShellConfig } from '#lib/shell-config';

export interface AppRouterProps {
  readonly clientRoutes: readonly AppClientRegisteredRoute[];
}

function hasStandaloneRoutes(
  routes: readonly AppClientRegisteredRoute[],
): boolean {
  return routes.some(
    (route) =>
      route.layout === 'none' ||
      (route.children && hasStandaloneRoutes(route.children)),
  );
}

function RequiredPageLayout({
  routes,
}: {
  readonly routes: readonly AppClientRegisteredRoute[];
}): ReactElement {
  const { pathname } = useLocation();
  // Select the layout from the same route tree that renders the pages, preserving match priority across layouts.
  const standalone = matchRouteTree(routes, pathname)?.some(
    ({ route }) => route.componentLoader && route.layout === 'none',
  );
  // Pages without the application layout still know the route tree, so a child page can find its parent (`BackButton`).
  return standalone ? (
    <RouteTreeProvider routes={routes}>
      <StandalonePageLayout />
    </RouteTreeProvider>
  ) : (
    <AppLayout routes={routes} />
  );
}

export function AppRouter({ clientRoutes }: AppRouterProps): ReactElement {
  // `client.systemSettings.enabled: false` mounts no System settings page, so `/settings` is not found.
  const settingsEnabled = useShellConfig().systemSettings.enabled;
  const routeGroups = useMemo(() => {
    // Settings pages render in the same shell, under the application's own Settings group.
    const mounted = settingsEnabled
      ? clientRoutes
      : clientRoutes.filter((route) => route.surface !== 'systemSettings');
    const routes = withSettingsShell(mounted);
    const required = filterRouteTree(
      routes,
      (route) => route.auth === 'required',
    );
    return {
      guest: routes.filter((route) => route.auth === 'guest'),
      optional: routes.filter((route) => route.auth === 'optional'),
      required,
      hasStandalone: hasStandaloneRoutes(required),
      hasSystemSettings: mounted.some(
        (route) => route.surface === 'systemSettings',
      ),
    };
  }, [clientRoutes, settingsEnabled]);

  usePreloadOpenedPage(routeGroups.required);
  usePreloadLinks(routeGroups.required);
  // Ends hand-overs a navigation must end, such as Insights' reuse of the reads an access re-check interrupted.
  useCountNavigations();

  return (
    <Routes>
      <Route
        element={
          <RequiredAuthentication>
            <SessionPreparation>
              {/* Keep business identity and reports inside the official session boundary. */}
              <PermissionGenerationProvider>
                <MeProvider>
                  <WorkspaceCacheProvider>
                    <TaskDraftNavigationGuard />
                    <NavBadgeProvider>
                      <Outlet />
                    </NavBadgeProvider>
                  </WorkspaceCacheProvider>
                </MeProvider>
              </PermissionGenerationProvider>
            </SessionPreparation>
          </RequiredAuthentication>
        }
      >
        <Route
          element={
            routeGroups.hasStandalone ? (
              <RequiredPageLayout routes={routeGroups.required} />
            ) : (
              <AppLayout routes={routeGroups.required} />
            )
          }
        >
          {renderRouteTree(routeGroups.required)}
        </Route>
      </Route>

      <Route
        element={
          <GuestAuthentication>
            <Outlet />
          </GuestAuthentication>
        }
      >
        <Route element={<StandalonePageLayout />}>
          {renderRouteTree(routeGroups.guest)}
        </Route>
      </Route>

      <Route element={<StandalonePageLayout />}>
        {renderRouteTree(routeGroups.optional)}
      </Route>

      {/* Settings pages moved under `/settings` keep their former URLs (`#lib/settings-redirects`). */}
      {routeGroups.hasSystemSettings &&
        SETTINGS_REDIRECTS.map(([from]) => (
          // `/users/*` also matches `/users` itself.
          <Route key={from} path={`${from}/*`} element={<SettingsRedirect />} />
        ))}

      <Route path='*' element={<Navigate to='/' replace />} />
    </Routes>
  );
}

/**
 * Starts downloading the code of the page the application was opened at, beside the session, member and permission
 * reads its route waits for. The code is public: signing in and the access check still decide what renders.
 */
function usePreloadOpenedPage(
  routes: readonly AppClientRegisteredRoute[],
): void {
  const { pathname } = useLocation();
  const [opened] = useState(pathname);
  useEffect(() => {
    for (const { route } of matchRouteTree(routes, opened) ?? EMPTY_ARRAY)
      // ClientRoute loads it again and reports a failure itself.
      route.componentLoader?.().catch(() => undefined);
  }, [routes, opened]);
}

/** Warm public route modules only. The normal guards still own all permission and data reads. */
function usePreloadLinks(routes: readonly AppClientRegisteredRoute[]) {
  const base = useHref('/');
  useEffect(() => {
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    if (connection?.saveData) return;
    const root = base.endsWith('/') ? base : base + '/';
    const started = new Set<
      NonNullable<AppClientRegisteredRoute['componentLoader']>
    >();
    let timer: number | undefined;
    function intent(event: Event) {
      const link =
        event.target instanceof Element && event.target.closest('a[href]');
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.hasAttribute('download') ||
        link.target === '_blank' ||
        link.origin !== window.location.origin ||
        !link.pathname.startsWith(root)
      )
        return;
      if (
        event instanceof MouseEvent &&
        event.relatedTarget instanceof Node &&
        link.contains(event.relatedTarget)
      )
        return;
      window.clearTimeout(timer);
      if (event.type === 'pointerout') return;
      const path = link.pathname.slice(root.length - 1);
      const load = () => {
        for (const { route } of matchRouteTree(routes, path) ?? EMPTY_ARRAY) {
          const loader = route.componentLoader;
          if (!loader || started.has(loader)) continue;
          started.add(loader);
          void loader().catch(() => started.delete(loader));
        }
      };
      if (event.type === 'pointerover') timer = window.setTimeout(load, 65);
      else load();
    }
    const events = ['pointerover', 'pointerout', 'pointerdown', 'focusin'];
    for (const event of events) document.addEventListener(event, intent, true);
    return () => {
      window.clearTimeout(timer);
      for (const event of events)
        document.removeEventListener(event, intent, true);
    };
  }, [base, routes]);
}
