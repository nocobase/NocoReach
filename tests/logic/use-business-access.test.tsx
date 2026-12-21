import { renderHook, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { useBusinessAccess } from '../../client/hooks/use-business-access';

// A member's role reaches the projects they belong to through grants on `$member`, not on each project id; checking
// only the project id told every ordinary member they could not comment on a task.

const { grants } = vi.hoisted(() => ({
  grants: [] as { id: string; actions: string[] }[],
}));
vi.mock('@nocobase/app-plugin-authorization/client', () => {
  const client = {
    can: ({
      resource,
      action,
    }: {
      resource: { type: string; id: string };
      action: string;
    }) =>
      Promise.resolve(
        resource.type === 'nocoreach' &&
          grants.some(
            (grant) =>
              (grant.id === '*' || grant.id === resource.id) &&
              grant.actions.includes(action),
          ),
      ),
    invalidate: vi.fn(),
  };
  return {
    useAuthorizationClient: () => client,
    useAuthorizationRevision: () => 1,
  };
});

const check = async (action: string, projectId: string | number) => {
  const { result } = renderHook(() => useBusinessAccess(action, projectId));
  await waitFor(() => expect(result.current.isPending).toBe(false));
  return result.current.can;
};

test('a member-scoped grant reaches a project, an application action does not borrow it', async () => {
  grants.splice(0, grants.length, {
    id: '$member',
    actions: ['nrTaskWork.command.comment'],
  });
  expect(await check('nrTaskWork.command.comment', 1)).toBe(true);
  expect(await check('nrTaskWork.command.setOwner', 1)).toBe(false);
  expect(await check('nrTaskWork.command.comment', '$app')).toBe(false);
});

test('a grant on every project or on the project itself still counts', async () => {
  grants.splice(
    0,
    grants.length,
    { id: '*', actions: ['nrTaskWork.advance'] },
    { id: '2', actions: ['nrPlaybooks.save'] },
  );
  expect(await check('nrTaskWork.advance', 1)).toBe(true);
  expect(await check('nrPlaybooks.save', 2)).toBe(true);
  expect(await check('nrPlaybooks.save', 1)).toBe(false);
});
