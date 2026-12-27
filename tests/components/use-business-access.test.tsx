import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, test, vi } from 'vitest';
import { MemberProjectsContext } from '../../client/hooks/member-projects';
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

// The projects the signed-in person joined, as the member provider passes them down.
let joined: readonly string[] | undefined = ['7'];

async function check(action: string, projectId: string | number) {
  const { result } = renderHook(() => useBusinessAccess(action, projectId), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemberProjectsContext.Provider value={joined}>
        {children}
      </MemberProjectsContext.Provider>
    ),
  });
  await waitFor(() => expect(result.current.isPending).toBe(false));
  return result.current.can;
}

test('a member-scoped grant covers only a project its holder joined', async () => {
  joined = ['7'];
  grants.list = [{ id: '$member', action: 'nrAnalysis.run' }];
  expect(await check('nrAnalysis.run', 7)).toBe(true);
  expect(await check('nrAnalysis.judge', 7)).toBe(false);
  expect(await check('nrAnalysis.run', 8)).toBe(false);
});

test('one person viewing every project may run the analysis only where they joined', async () => {
  joined = ['7'];
  grants.list = [
    { id: '*', action: 'nrAnalysis.status' },
    { id: '$member', action: 'nrAnalysis.run' },
  ];
  expect(await check('nrAnalysis.status', 7)).toBe(true);
  expect(await check('nrAnalysis.run', 7)).toBe(true);
  expect(await check('nrAnalysis.status', 8)).toBe(true);
  expect(await check('nrAnalysis.run', 8)).toBe(false);
});

test('a member-scoped grant waits for the joined projects and reaches none without them', async () => {
  grants.list = [{ id: '$member', action: 'nrAnalysis.run' }];
  joined = undefined;
  const { result } = renderHook(() => useBusinessAccess('nrAnalysis.run', 7), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemberProjectsContext.Provider value={joined}>
        {children}
      </MemberProjectsContext.Provider>
    ),
  });
  expect(result.current).toMatchObject({ isPending: true, can: false });
  joined = [];
  expect(await check('nrAnalysis.run', 7)).toBe(false);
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
