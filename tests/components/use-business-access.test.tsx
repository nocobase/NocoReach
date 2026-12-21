import { renderHook, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { useBusinessAccess } from '../../client/hooks/use-business-access';

// The session snapshot as the server sends it: a role limited to its holder's projects is granted on `$member`.
const grants = vi.hoisted(() => ({
  list: [] as { id: string; action: string }[],
}));
const client = {
  can: ({
    resource,
    action,
  }: {
    resource: { type: string; id: string };
    action: string;
  }) =>
    Promise.resolve(
      grants.list.some(
        (grant) =>
          resource.type === 'nocoreach' &&
          (grant.id === '*' || grant.id === resource.id) &&
          grant.action === action,
      ),
    ),
  invalidate: () => {},
};
vi.mock('@nocobase/app-plugin-authorization/client', () => ({
  useAuthorizationClient: () => client,
  useAuthorizationRevision: () => 0,
}));

async function check(action: string, projectId: string | number) {
  const { result } = renderHook(() => useBusinessAccess(action, projectId));
  await waitFor(() => expect(result.current.isPending).toBe(false));
  return result.current.can;
}

test('a member-scoped grant covers the project being viewed', async () => {
  grants.list = [{ id: '$member', action: 'nrAnalysis.run' }];
  expect(await check('nrAnalysis.run', 7)).toBe(true);
  expect(await check('nrAnalysis.judge', 7)).toBe(false);
});

test('project, every-project and application grants keep their reach', async () => {
  grants.list = [
    { id: '7', action: 'nrAnalysis.run' },
    { id: '*', action: 'nrAnalysis.status' },
    { id: '$app', action: 'nrMembers.list' },
  ];
  expect(await check('nrAnalysis.run', 7)).toBe(true);
  expect(await check('nrAnalysis.run', 8)).toBe(false);
  expect(await check('nrAnalysis.status', 8)).toBe(true);
  expect(await check('nrMembers.list', '$app')).toBe(true);
  expect(await check('nrMembers.list', 7)).toBe(false);
});

test('a member-scoped grant does not reach application settings', async () => {
  grants.list = [{ id: '$member', action: 'nrMembers.list' }];
  expect(await check('nrMembers.list', '$app')).toBe(false);
});
