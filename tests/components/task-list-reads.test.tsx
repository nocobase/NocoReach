import { I18nRuntime } from '@nocobase/i18n';
import { I18nProvider } from '@nocobase/i18n/client';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import {
  $t,
  connectLocale,
  setDictionary,
  useNocoReachLocale,
} from '../../client/i18n';
import locales from '../../client/locales';
import OptimizationWork from '../../client/pages/optimization-work';
import type { Work } from '../../client/pages/task-execution-types';
import {
  taskListPage,
  type TaskListPage,
  type TaskListQuery,
} from '../../shared/task-list';

// Tasks › List reads (PR #485 review): a read is shown only for the scope, search and page it answered, a change made
// on the list reads again what the page shows when the change is saved, a search typed on page 2 reads once, and the
// Current step sort pages one whole read instead of reading every task again for each page.

type Task = {
  id: number;
  title: string;
  brief: string;
  status: string;
  updatedAt: string;
  evidence: { no: number; work: Partial<Work> };
};
type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const { taskRecords, taskPage, action } = vi.hoisted(() => ({
  taskRecords: vi.fn<(projectId: number) => Promise<Task[]>>(),
  taskPage:
    vi.fn<
      (projectId: number, query: TaskListQuery) => Promise<TaskListPage<Task>>
    >(),
  action: vi.fn(async (..._args: unknown[]): Promise<unknown> => []),
}));
vi.mock('../../client/pages/me', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../client/pages/me')>()),
  useMe: () => ({
    me: { id: '1' },
    isAdmin: true,
    can: () => true,
    mine: () => true,
  }),
}));
vi.mock('../../client/pages/reach-data', () => ({
  useProject: () => ({ project: { id: 1, name: 'Example' } }),
  taskRecords,
  taskPage,
}));
vi.mock('../../client/lib/nocoreach-api', () => ({
  nocobaseClient: { wrapRequests: () => {}, action },
  resolvePortalUrl: (p: string) => p,
  getPortalBase: () => '/',
}));
vi.mock('@nocobase/app-plugin-agents/client/kit', () => ({
  useRunnerOptions: () => ({ options: [], loading: false, online: 0 }),
}));
vi.mock('../../client/components/app-shell/nav-badges', () => ({
  refreshNavBadges: vi.fn(),
}));
let disconnect: (() => void) | undefined;
afterEach(() => {
  cleanup();
  disconnect?.();
  disconnect = undefined;
  setDictionary(null);
  localStorage.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
});

// A task not started yet: closing it puts it away at once (archiveTask).
function task(no: number, title: string, work: Partial<Work> = {}): Task {
  return {
    id: 1000 + no,
    title,
    brief: '',
    status: '',
    updatedAt: `2026-12-01T00:${String(no % 60).padStart(2, '0')}:00Z`,
    evidence: {
      no,
      work: {
        revision: 1,
        stage: 'plan',
        plan: null,
        step: 0,
        results: [],
        history: [],
        humanOwnerId: '1',
        humanOwnerName: 'Super Admin',
        ...work,
      },
    },
  };
}
const answer = (tasks: Task[], query: TaskListQuery) =>
  taskListPage(tasks, query, { mine: () => true });

async function setup(path = '/actions') {
  const runtime = new I18nRuntime({
    defaultLocale: 'en-US',
    locales: ['zh-CN', 'en-US'],
    applicationNamespace: 'nocoreach',
  });
  runtime.registerApplicationNamespace('nocoreach', locales);
  await runtime.init();
  disconnect = connectLocale(runtime);
  function Page() {
    useNocoReachLocale();
    const location = useLocation();
    return (
      <>
        <output data-testid='query'>{location.search}</output>
        <OptimizationWork />
      </>
    );
  }
  render(
    <I18nProvider runtime={runtime}>
      <MemoryRouter initialEntries={[path]}>
        <Page />
      </MemoryRouter>
    </I18nProvider>,
  );
}
const loaded = () =>
  waitFor(() =>
    expect(
      screen.queryByRole('status', { name: $t('common.loadingTasks') }),
    ).not.toBeInTheDocument(),
  );
const scopeButton = (name: string) =>
  within(
    screen.getByRole('group', { name: $t('optimizationWork.scope') }),
  ).getByRole('button', { name: new RegExp(name) });
const titles = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent ?? '');

test('a close saved after the scope changed reads the new scope, and no other scope is shown while it is read', async () => {
  const user = userEvent.setup();
  const open = task(1, 'Open task');
  const closed = task(2, 'Closed earlier', {
    archivedAt: '2026-11-30T00:00:00Z',
  });
  let all = [open, closed];
  const closedRead = deferred<void>();
  taskPage.mockImplementation(async (_p, query) => {
    if (query.scope === 'closed' && taskPage.mock.calls.length === 2)
      await closedRead.promise;
    return answer(all, query);
  });
  const advance = deferred<unknown>();
  action.mockImplementation(async (resource: unknown, name: unknown) =>
    resource === 'nrTaskWork' && name === 'advance' ? advance.promise : [],
  );
  await setup();
  await loaded();
  expect(titles().join()).toContain('Open task');

  await user.click(
    screen.getByRole('button', {
      name: $t('common.moreActions', { 0: 'Open task' }),
    }),
  );
  await user.click(
    await screen.findByRole('menuitem', { name: $t('common.closeTask') }),
  );
  await user.click(scopeButton($t('common.closed')));

  // Closed is being read: Current's rows are not shown under it.
  expect(screen.queryByText('Open task')).not.toBeInTheDocument();
  expect(
    screen.getByRole('status', { name: $t('common.loadingTasks') }),
  ).toBeInTheDocument();
  await act(async () => closedRead.resolve());
  await loaded();
  expect(titles().join()).toContain('Closed earlier');

  // The close is saved now: the list reads Closed again, not the Current it was made on.
  const archived = {
    ...open,
    evidence: {
      ...open.evidence,
      work: { ...open.evidence.work, archivedAt: '2026-12-02T00:00:00Z' },
    },
  };
  all = [archived, closed];
  const before = taskPage.mock.calls.length;
  await act(async () =>
    advance.resolve({ task: {}, work: archived.evidence.work }),
  );
  await waitFor(() => expect(titles().join()).toContain('Open task'));
  const after = taskPage.mock.calls.slice(before).map(([, q]) => q.scope);
  expect(after).toEqual(['closed']);
  expect(scopeButton($t('common.closed'))).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(titles().join()).toContain('Closed earlier');
});

test('a search typed on page 2 reads its first page once', async () => {
  const user = userEvent.setup();
  const all = Array.from({ length: 60 }, (_, i) =>
    task(i + 1, i % 2 ? `Odd ${i + 1}` : `Even ${i + 1}`),
  );
  taskPage.mockImplementation(async (_p, query) => answer(all, query));
  await setup('/actions?page=2');
  await loaded();
  expect(taskPage).toHaveBeenCalledTimes(1);
  expect(taskPage.mock.calls[0][1].page).toBe(2);

  await user.type(
    screen.getByRole('textbox', { name: $t('optimizationWork.searchTasks') }),
    'Odd',
  );
  await waitFor(() =>
    expect(
      new URLSearchParams(screen.getByTestId('query').textContent ?? '').get(
        'q',
      ),
    ).toBe('Odd'),
  );
  await waitFor(() =>
    expect(
      new URLSearchParams(screen.getByTestId('query').textContent ?? '').has(
        'page',
      ),
    ).toBe(false),
  );
  await loaded();
  const reads = taskPage.mock.calls.slice(1).map(([, q]) => [q.q, q.page]);
  expect(reads).toEqual([['Odd', 1]]);
  expect(titles().every((t) => t.includes('Odd'))).toBe(true);
});

test('Current step reads every task once and pages, searches and filters that read', async () => {
  const user = userEvent.setup();
  const all = Array.from({ length: 60 }, (_, i) =>
    task(i + 1, `Task ${i + 1}`),
  );
  taskRecords.mockImplementation(async () => all);
  await setup('/actions?sort=step&order=asc');
  await loaded();
  expect(taskRecords).toHaveBeenCalledTimes(1);
  expect(titles()).toHaveLength(50);

  await user.click(
    screen.getByRole('button', { name: $t('tablePagination.next') }),
  );
  await waitFor(() => expect(titles()).toHaveLength(10));
  await user.type(
    screen.getByRole('textbox', { name: $t('optimizationWork.searchTasks') }),
    'Task 5',
  );
  await waitFor(() => expect(titles()).toHaveLength(11));
  expect(taskRecords).toHaveBeenCalledTimes(1);
  expect(taskPage).not.toHaveBeenCalled();
});
