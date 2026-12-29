import {
  compareNavigationOrder,
  resolveAppClientContributions,
  type AppClientRegisteredRoute,
  type AppClientRouteComponentLoader,
} from '@nocobase/app-client/plugins';
import { describe, expect, it } from 'vitest';

import applicationRoutes from '../../client/routes.ts';
import { CONTENT_WORKSHOP } from '../../client/lib/features.ts';
import { REACH_PAGES } from '../../shared/access-pages.js';

describe('app client routes', () => {
  it('keeps the landing page and the authentication pages', () => {
    // The authentication plugin and this application have to agree on these paths: it sends an unknown visitor to
    // /login, sends a signed-in user who opens a guest page back to /, and mails a reset link to /reset-password,
    // while the sign-in form links to /register and /forgot-password. Only their presence is asserted, so a page the
    // application adds is not a defect. Whether these four are guest pages is not checked here either: app-client
    // refuses any route that claims one of those paths without `auth: 'guest'`.
    expect(pagePaths(resolveRoutes().routes)).toEqual(
      expect.arrayContaining([
        '/',
        '/login',
        '/register',
        '/forgot-password',
        '/reset-password',
        // The page `deviceAuthorization()`'s verificationUri names, where a CLI's sign-in is approved.
        '/device',
        '/agents',
        '/agents/runner',
        '/agents/runtimes',
        '/agents/runtimes/connect',
        '/agents/models',
        '/agents/usage',
        '/agents/chat/new',
        '/agents/chat/:onlineAgentId',
        '/schedules',
        '/schedules/:scheduleId',
        '/schedules/:scheduleId/edit',
        '/proxy-profiles',
        '/proxy-profiles/proxy',
        '/proxy-profiles/new',
        '/proxy-profiles/:profileId/edit',
      ]),
    );
  });

  it('mounts both settings surfaces alongside existing project URLs', () => {
    expect(pagePaths(resolveRoutes().routes)).toEqual(
      expect.arrayContaining([
        '/settings',
        '/settings/database-explorer',
        '/me',
        '/me/preferences',
        '/members',
        '/keys',
        '/schedules',
      ]),
    );
  });

  it('keeps retired agent URLs out of the route tree', () => {
    expect(
      pagePaths(resolveRoutes().routes).filter((path) =>
        ['/project-ai', '/online-agents'].some(
          (retired) => path === retired || path.startsWith(`${retired}/`),
        ),
      ),
    ).toEqual([]);
  });

  it('loads every page component', async () => {
    const resolved = resolveRoutes();
    const loaders = [...componentLoadersIn(resolved.routes)];
    // The trees above are filtered by loader, so an empty list would make the loop below pass without loading
    // anything at all.
    expect(loaders).not.toHaveLength(0);

    for (const componentLoader of loaders) {
      // The registered loader is already the wrapped one, so awaiting it holds every page to the contract that its
      // module default-exports a component. A page that moved or lost its default export fails here.
      await expect(componentLoader()).resolves.toMatchObject({
        default: expect.any(Function),
      });
    }
  }, 90000);

  it('pins the page authorization of every signed-in page', () => {
    // A stored page grant records the page's `authz` resource id (`authorizedAs`), not its route `name`: changing an
    // id is a data change that has to migrate the grants that reference it, not a refactor — so changing this list
    // deliberately is the point. A new page that requires sign-in adds an entry here, because a page that checks
    // access is a new grant somebody has to be given.
    const resolved = resolveRoutes();
    const pages = pageAuthorizations(resolved.routes);

    // The landing page and the inbox opted out of page authorization, so they are reachable by every signed-in user.
    expect(pages.slice(0, 2)).toEqual([
      { name: 'home', authorizedAs: null },
      { name: 'inbox', authorizedAs: null },
    ]);
    // NocoReach's pages (client/nocoreach-routes.ts) follow. They decide who may use them themselves — the member gate
    // in the browser and NocoReach's policy on every action — so each one opts out as well and no page checks a stored
    // grant. A page that does check one is a grant to migrate and to give out: list it here.
    expect(pages.slice(2)).not.toHaveLength(0);
    // Content workshop keeps its page identity, so existing permission sets still name it, while it is hidden.
    const hidden = [
      'demo-data',
      ...(CONTENT_WORKSHOP ? [] : ['content-workshop']),
    ];
    for (const name of REACH_PAGES.filter((name) => !hidden.includes(name)))
      expect(pages).toContainEqual({ name, authorizedAs: name });
    expect(
      pages.filter(
        (page) =>
          page.authorizedAs !== null &&
          !REACH_PAGES.includes(page.name as never) &&
          ![
            'network-proxy',
            'proxy-profile-new',
            'proxy-profile-edit',
          ].includes(page.name),
      ),
    ).toEqual([
      { name: 'result-all-detail', authorizedAs: 'result-detail' },
      { name: 'runner-agents', authorizedAs: 'nocoreach.runnerAgents' },
      { name: 'runtimes', authorizedAs: 'runtimes' },
      { name: 'runtimesConnect', authorizedAs: 'runtimes' },
      { name: 'models', authorizedAs: 'nocoreach.models' },
      { name: 'usage', authorizedAs: 'nocoreach.usage' },
      { name: 'member-invite', authorizedAs: 'members' },
      { name: 'role-new', authorizedAs: 'members' },
      { name: 'role-edit', authorizedAs: 'members' },
      { name: 'member-roles', authorizedAs: 'members' },
      { name: 'member-password', authorizedAs: 'members' },
      { name: 'keys', authorizedAs: 'members' },
      { name: 'key-new', authorizedAs: 'members' },
      { name: 'key-history', authorizedAs: 'members' },
      { name: 'schedules', authorizedAs: 'scheduler.schedules' },
      { name: 'schedule-edit', authorizedAs: 'scheduler.schedules' },
      { name: 'schedule-detail', authorizedAs: 'scheduler.schedules' },
      { name: 'databaseExplorer', authorizedAs: 'settings.databaseExplorer' },
    ]);
  });

  it('places scheduled tasks under Settings with the Scheduler API permission', () => {
    const settings = applicationRoutes[1]?.routes.find(
      (route) => route.name === 'nav-settings',
    );
    const schedules = settings?.children?.find(
      (route) => route.name === 'schedules',
    );
    expect(schedules).toMatchObject({
      path: '/schedules',
      navigation: { title: 'schedules.title' },
      authz: {
        resource: { type: 'page', id: 'scheduler.schedules' },
        action: 'access',
      },
    });
    expect(schedules?.children?.[0]).not.toHaveProperty('authz');
  });

  it('places Members & roles and API keys directly under Settings, with roles as a members tab', () => {
    const settings = applicationRoutes[1]?.routes.find(
      (route) => route.name === 'nav-settings',
    );
    const children = settings?.children ?? [];
    const memberPages = ['members', 'keys'] as const;

    expect(children.map((route) => route.name)).toEqual(
      expect.arrayContaining(memberPages),
    );
    expect(children.some((route) => route.name === 'nav-access')).toBe(false);
    expect(children.some((route) => route.name === 'roles')).toBe(false);

    expect(
      memberPages.map((name) => {
        const route = children.find((child) => child.name === name);
        return {
          name: route?.name,
          path: route?.path,
          title: route?.navigation?.title,
          order: route?.navigation?.order,
          authz: route?.authz,
        };
      }),
    ).toEqual([
      {
        name: 'members',
        path: '/members',
        title: 'nocoreach.nav.members',
        order: 2,
        authz: {
          resource: { type: 'page', id: 'members' },
          action: 'access',
        },
      },
      {
        name: 'keys',
        path: '/keys',
        title: 'nocoreach.nav.apiKeys',
        order: 4,
        authz: {
          resource: { type: 'page', id: 'members' },
          action: 'access',
        },
      },
    ]);
    expect(
      children.find((route) => route.name === 'members')?.children,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'member-invite', path: 'invite' }),
        expect.objectContaining({
          name: 'member-roles',
          path: ':memberId/roles',
        }),
        expect.objectContaining({
          name: 'member-password',
          path: ':memberId/password',
        }),
        expect.objectContaining({ name: 'role-new', path: 'roles/new' }),
        expect.objectContaining({ name: 'role-edit', path: 'roles/:roleKey' }),
      ]),
    );
    expect(children.find((route) => route.name === 'keys')?.children).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'key-new', path: 'new' }),
        expect.objectContaining({
          name: 'key-history',
          path: ':ownerId/:keyId',
        }),
      ]),
    );
  });

  it('lists Keywords and AI search first in Search & market, tagged SEO and GEO, and moves nothing else', () => {
    const findGroup = (name: string) =>
      resolveRoutes().routes.find((route) => route.name === name);
    const search = findGroup('nav-search');
    // The group keeps its place among the top-level entries.
    expect(search?.navigation).toMatchObject({
      title: 'nocoreach.nav.search',
      order: 5,
    });
    expect(
      [...(search?.children ?? [])]
        .sort(compareNavigationOrder)
        .map((route) => ({
          name: route.name,
          path: route.path,
          tag: route.navigation?.tag,
          authz: route.authz,
        })),
    ).toEqual(
      [
        ['saved-keywords', '/keywords', 'nocoreach.nav.seoTag'],
        ['ai-search', '/ai-search', 'nocoreach.nav.geoTag'],
        ['search-growth', '/seo-opportunities', undefined],
        ['data-trends', '/trends', undefined],
        ['domain-overview', '/research/domain', undefined],
        ['backlinks', '/backlinks', undefined],
      ].map(([name, path, tag]) => ({
        name,
        path,
        tag,
        authz: { resource: { type: 'page', id: name }, action: 'access' },
      })),
    );
    // The option tags these two entries only.
    const tagged = (routes: readonly AppClientRegisteredRoute[]): string[] =>
      routes.flatMap((route) => [
        ...(route.navigation?.tag ? [route.name] : []),
        ...tagged(route.children ?? []),
      ]);
    expect(tagged(resolveRoutes().routes)).toEqual([
      'saved-keywords',
      'ai-search',
    ]);
  });

  it('keeps the inbox out of the application navigation', () => {
    // The inbox is reached from the header's inbox button, so it deliberately declares no menu entry.
    expect(
      applicationRoutes[0].routes.find((route) => route.name === 'inbox'),
    ).not.toHaveProperty('navigation');
  });
});

/** This application's own contribution, registered the way the client runtime registers it. */
function resolveRoutes() {
  return resolveAppClientContributions([
    {
      packageName: '@nocobase/app-template-default',
      routes: applicationRoutes,
      source: 'application',
    },
  ]);
}

/**
 * The paths of the pages a route tree registers. A menu group names no component, so it carries no path of its own
 * and inherits its parent's — filtering on `componentLoader` is what keeps that inherited path out of the list.
 */
function pagePaths(routes: readonly AppClientRegisteredRoute[]): string[] {
  return routes.flatMap((route) => [
    ...(route.componentLoader ? [route.path] : []),
    ...pagePaths(route.children ?? []),
  ]);
}

/** Every page loader in a tree, at any depth. */
function componentLoadersIn(
  routes: readonly AppClientRegisteredRoute[],
): AppClientRouteComponentLoader[] {
  return routes.flatMap((route) => [
    ...(route.componentLoader ? [route.componentLoader] : []),
    ...componentLoadersIn(route.children ?? []),
  ]);
}

/** Page authorization comes directly from the registered tree. */
function pageAuthorizations(
  routes: readonly AppClientRegisteredRoute[],
): { name: string; authorizedAs: string | null }[] {
  return routes.flatMap((route) => [
    ...(route.componentLoader && route.auth === 'required'
      ? [
          {
            name: route.name,
            authorizedAs:
              route.authz === 'skip'
                ? null
                : route.authz === 'unrestricted'
                  ? 'unrestricted'
                  : route.authz.resource.type === 'page'
                    ? route.authz.resource.id
                    : `${route.authz.resource.type}:${route.authz.resource.id}`,
          },
        ]
      : []),
    ...pageAuthorizations(route.children ?? []),
  ]);
}
