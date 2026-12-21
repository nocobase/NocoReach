import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBusinessAccess } from '../../client/hooks/use-business-access';

type Grant = { resource: { type: string; id: string }; actions: string[] };
const state = vi.hoisted(() => ({ permissions: [] as Grant[] }));
// The authorization client's own matching: a grant counts for its exact resource id or for `*`.
const client = {
  can: async ({
    resource,
    action,
  }: {
    resource: { type: string; id: string };
    action: string;
  }) =>
    state.permissions.some(
      (grant) =>
        grant.resource.type === resource.type &&
        (grant.resource.id === '*' || grant.resource.id === resource.id) &&
        grant.actions.includes(action),
    ),
  invalidate: () => {},
};
vi.mock('@nocobase/app-plugin-authorization/client', () => ({
  useAuthorizationClient: () => client,
  useAuthorizationRevision: () => 1,
}));
afterEach(cleanup);

const can = async (action: string, projectId: string | null) => {
  const { result } = renderHook(() => useBusinessAccess(action, projectId));
  if (projectId !== null)
    await waitFor(() => expect(result.current.isPending).toBe(false));
  return result.current.can;
};

it('counts a member-project grant for a project and not for application actions', async () => {
  state.permissions = [
    {
      resource: { type: 'nocoreach', id: '$member' },
      actions: ['nrTasks.createManual'],
    },
  ];
  expect(await can('nrTasks.createManual', '3')).toBe(true);
  expect(await can('nrTaskWork.advance', '3')).toBe(false);
  expect(await can('nrTasks.createManual', '$app')).toBe(false);
  expect(await can('nrTasks.createManual', null)).toBe(false);
});

it('still reads grants on every project or on the project itself', async () => {
  state.permissions = [
    {
      resource: { type: 'nocoreach', id: '*' },
      actions: ['nrTasks.createManual'],
    },
    {
      resource: { type: 'nocoreach', id: '4' },
      actions: ['nrTaskWork.advance'],
    },
  ];
  expect(await can('nrTasks.createManual', '3')).toBe(true);
  expect(await can('nrTaskWork.advance', '4')).toBe(true);
  expect(await can('nrTaskWork.advance', '3')).toBe(false);
});
