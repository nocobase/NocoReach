import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBusinessAccess } from '../../client/hooks/use-business-access';
import {
  MemberProjectsContext,
  type MemberProjects,
} from '../../client/hooks/member-projects';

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

const member = (...projects: string[]): MemberProjects => ({
  pending: false,
  projects: new Set(projects),
});
const can = async (
  action: string,
  projectId: string | null,
  membership: MemberProjects | null = member('3'),
) => {
  const { result } = renderHook(() => useBusinessAccess(action, projectId), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemberProjectsContext.Provider value={membership}>
        {children}
      </MemberProjectsContext.Provider>
    ),
  });
  if (projectId !== null)
    await waitFor(() => expect(result.current.isPending).toBe(false));
  return result.current.can;
};

it('counts a member-project grant only for the projects the person belongs to', async () => {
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
  // Another project the person sees through a role on every project, without belonging to it.
  expect(await can('nrTasks.createManual', '5')).toBe(false);
  expect(await can('nrTasks.createManual', '3', null)).toBe(false);
  expect(await can('nrTasks.createManual', '3', { pending: false })).toBe(
    false,
  );
});

it("waits for the person's projects before answering for a project", async () => {
  state.permissions = [
    {
      resource: { type: 'nocoreach', id: '$member' },
      actions: ['nrTasks.createManual'],
    },
  ];
  let membership: MemberProjects = { pending: true };
  const { result, rerender } = renderHook(
    () => useBusinessAccess('nrTasks.createManual', '3'),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemberProjectsContext.Provider value={membership}>
          {children}
        </MemberProjectsContext.Provider>
      ),
    },
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(result.current).toMatchObject({ can: false, isPending: true });
  membership = member('3');
  rerender();
  await waitFor(() =>
    expect(result.current).toMatchObject({ can: true, isPending: false }),
  );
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
