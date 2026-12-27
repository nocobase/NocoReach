import { describe, expect, it } from 'vitest';
import { resolveAppRuntime } from '@nocobase/app-client/runtime';
import type { AppClientRegisteredRoute } from '@nocobase/app-client/plugins';
import {
  firstSettingsMenuPage,
  resolveSettingsMenu,
} from '@nocobase/app-client';
import appRuntime from '../../client/runtime.js';
import { permissionPageCatalog } from '../../client/pages/settings/permission-catalog.js';
import {
  buildRouteNavigation,
  buildSettingsNavigation,
  buildPersonalSettingsNavigation,
  routeKey,
} from '../../client/routing/route-navigation.js';
import { systemSettingsMenu } from '../../client/config/settings-menu.js';

const { routes } = await resolveAppRuntime(appRuntime);

function pages(
  tree: readonly AppClientRegisteredRoute[],
): AppClientRegisteredRoute[] {
  return tree.flatMap((route) => [
    ...(route.componentLoader ? [route] : []),
    ...pages(route.children ?? []),
  ]);
}
const all = pages(routes);
const first = (denied: Set<string>) =>
  firstSettingsMenuPage(
    resolveSettingsMenu(
      buildSettingsNavigation(routes, denied),
      systemSettingsMenu,
    ),
  );

describe('NocoReach settings with the installed plugins', () => {
  it('keeps the workspace and a single settings entry with Users first', () => {
    const menu = buildRouteNavigation(routes, new Set());
    expect(
      menu.filter(({ route }) => route.name === 'settingsHome'),
    ).toHaveLength(1);
    expect(
      menu
        .find(({ route }) => route.name === 'nav-settings')
        ?.children.map(({ route }) => route.path),
    ).toEqual(expect.arrayContaining(['/members', '/keys', '/schedules']));
    expect(first(new Set())?.path).toBe('/settings/users');
    expect(all.filter((route) => route.path === '/inbox')).toHaveLength(1);
    expect(all.map((route) => route.path)).toEqual(
      expect.arrayContaining([
        '/settings/roles',
        '/settings/appearance',
        '/settings/notifications',
        '/settings/authentication',
        '/settings/automation/schedules',
        '/me/security',
        '/me/preferences',
      ]),
    );
  });
  it('filters the entry and default destination independently of project membership', () => {
    const denied = new Set(
      all
        .filter((r) => r.surface === 'systemSettings' && r.authz !== 'skip')
        .map(routeKey),
    );
    expect(
      buildRouteNavigation(routes, denied).some(
        ({ route }) => route.name === 'settingsHome',
      ),
    ).toBe(false);
    expect(buildSettingsNavigation(routes, denied)).toEqual([]);
    expect(buildPersonalSettingsNavigation(routes, denied)).not.toHaveLength(0);
    denied.delete(
      routeKey(all.find((route) => route.path === '/settings/users')!),
    );
    expect(first(denied)?.path).toBe('/settings/users');
  });
  it('keeps personal preferences out of the role editor', () => {
    const catalog = permissionPageCatalog(routes);
    expect(catalog.settings.length).toBeGreaterThan(0);
    expect(catalog.navigation.map(({ route }) => route.name)).toContain(
      'nav-settings',
    );
    expect(
      catalog.navigation.some(
        ({ route }) => route.surface === 'personalSettings',
      ),
    ).toBe(false);
    expect(
      all
        .filter((r) => r.surface === 'personalSettings')
        .every((r) => r.authz === 'skip'),
    ).toBe(true);
  });
});
