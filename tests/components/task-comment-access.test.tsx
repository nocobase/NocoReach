import { NavigationGuardProvider } from '@nocobase/app-client';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setDictionary } from '../../client/i18n';
import { TaskDraftProvider } from '../../client/pages/task-detail/drafts';
import type { TaskData } from '../../client/pages/task-execution-types';
import TaskPage from '../../client/pages/task-work';
import english from '../../shared/i18n/en.json';

// A view-only member could type in Activity and press Send, and only then learned the comment was refused. The task
// page now asks for the comment permission first: without it Activity is read-only and the review card no longer
// invites a comment; a member who may comment keeps the message box even on a task someone else owns.

const { action, grants } = vi.hoisted(() => ({
  action: vi.fn(),
  grants: new Set<string>(),
}));
vi.mock('../../client/lib/nocoreach-api', async (original) => {
  const module =
    await original<typeof import('../../client/lib/nocoreach-api')>();
  return {
    ...module,
    nocobaseClient: {
      ...module.nocobaseClient,
      action: (resource: string, command: string, options?: object) =>
        action(resource, command, options),
      wrapRequests: vi.fn(),
    },
  };
});
vi.mock('../../client/hooks/use-business-access', () => ({
  useBusinessAccess: (name: string) => ({
    can: grants.has(name),
    isPending: false,
    retry: vi.fn(),
  }),
}));
vi.mock('../../client/pages/reach-data', () => ({
  useProject: () => ({ project: { id: 5 } }),
}));
// The reader is not the task's owner, so the step itself stays with the owner either way.
vi.mock('../../client/pages/me', () => ({
  useMe: () => ({ me: { id: '9' }, can: () => false }),
}));
vi.mock('../../client/components/app-shell/nav-badges', () => ({
  refreshNavBadges: vi.fn(),
}));

// A page change waiting for its owner's review, with one comment already in Activity.
function waitingReview(): TaskData {
  return {
    task: {
      id: 1,
      title: 'Rewrite the home page title',
      brief: 'Win back clicks',
      evidence: { no: 1 },
    },
    work: {
      revision: 3,
      stage: 'flow',
      plan: null,
      planVersion: 0,
      step: 0,
      stageIndex: 1,
      humanOwnerId: '1',
      humanOwnerName: 'Super Admin',
      flow: {
        id: 'optimize-page',
        name: 'Improve existing page',
        version: 1,
        stages: [
          { key: 'change', name: 'Change', kind: 'agent', mode: 'change' },
          { key: 'review', name: 'Review and publish', kind: 'review' },
        ],
      },
      results: [
        {
          id: 'artifact-1',
          stepId: 'change',
          planVersion: 0,
          version: 1,
          content: 'Shorter title.',
          createdAt: '2026-12-01T02:00:00Z',
          createdBy: 'agent',
        },
      ],
      history: [
        {
          at: '2026-12-01T03:00:00Z',
          actor: '1',
          action: 'comment',
          comment: 'Keep the brand name at the end.',
        },
      ],
    },
    runs: [],
    artifacts: [],
    reviews: [],
  } as unknown as TaskData;
}

function renderTask() {
  return render(
    <MemoryRouter initialEntries={['/actions/1']}>
      <NavigationGuardProvider>
        <TaskDraftProvider>
          <Routes>
            <Route path='/actions/:taskId' element={<TaskPage />} />
          </Routes>
        </TaskDraftProvider>
      </NavigationGuardProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  setDictionary(english);
  grants.clear();
  action.mockImplementation((resource: string, command: string) =>
    Promise.resolve(
      resource === 'nrPlaybooks'
        ? { playbooks: [] }
        : command === 'get'
          ? waitingReview()
          : command === 'members'
            ? [{ id: '1', name: 'Super Admin' }]
            : [],
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test('a view-only member reads Activity without a message box or an invitation to comment', async () => {
  renderTask();
  const activity = await screen.findByRole('region', { name: 'Activity' });
  expect(
    within(activity).getByText('Keep the brand name at the end.'),
  ).toBeTruthy();
  expect(within(activity).queryByRole('textbox')).toBeNull();
  expect(within(activity).queryByRole('button', { name: 'Send' })).toBeNull();
  expect(screen.getByText('Super Admin reviews this.')).toBeTruthy();
  expect(screen.queryByText(/You can leave a comment/)).toBeNull();
});

test('a member who may comment keeps the message box on a task someone else owns', async () => {
  grants.add('nrTaskWork.advance');
  grants.add('nrTaskWork.command.comment');
  renderTask();
  const activity = await screen.findByRole('region', { name: 'Activity' });
  expect(
    within(activity).getByRole('textbox', {
      name: english['taskDetail.noteExecutor'],
    }),
  ).toBeTruthy();
  expect(within(activity).getByRole('button', { name: 'Send' })).toBeTruthy();
  expect(
    screen.getByText(
      'Super Admin reviews this. You can leave a comment in Activity.',
    ),
  ).toBeTruthy();
});
