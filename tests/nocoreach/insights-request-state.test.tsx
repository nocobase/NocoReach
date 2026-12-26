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
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  connectLocale,
  setDictionary,
  useNocoReachLocale,
} from '../../client/i18n';
import locales from '../../client/locales';
import english from '../../shared/i18n/en.json';
import chinese from '../../shared/i18n/zh.json';
import {
  GOOGLE_LOCAL_CACHE_MS,
  GOOGLE_PROGRESS_CACHE_MS,
} from '../../shared/google-cache';
import StrategyPage from '../../client/pages/strategy/index';
import DataGitHub from '../../client/pages/data-github';
import { NocoReachHttpError } from '../../client/lib/nocoreach-api';
import { WorkspaceCacheProvider } from '../../client/pages/workspace-cache';

const { action, tasks, fixture } = vi.hoisted(() => ({
  action: vi.fn(),
  tasks: vi.fn(),
  fixture: {
    project: 1,
    session: { user: { id: 'tester' }, session: { id: 'session-a' } },
    revision: 0,
  },
}));
vi.mock('@nocobase/app-plugin-authentication/client', () => ({
  useAuthentication: () => ({ session: fixture.session, isPending: false }),
}));
vi.mock('@nocobase/app-plugin-authorization/client', () => {
  const client = {
    revision: () => fixture.revision,
    can: () => Promise.resolve(true),
  };
  return {
    useAuthorizationClient: () => client,
    useAuthorizationRevision: () => fixture.revision,
    useCan: () => ({ can: true, isPending: false, error: null }),
  };
});
vi.mock('../../client/lib/nocoreach-api', async (original) => ({
  ...(await original<typeof import('../../client/lib/nocoreach-api')>()),
  nocobaseClient: { action, wrapRequests: vi.fn() },
}));
vi.mock('../../client/pages/reach-data', () => ({
  useProject: () => ({
    project: { id: fixture.project, name: 'Test project', domains: [] },
  }),
  taskRecords: (id: number) => tasks(id),
  useUnsavedWarning: () => {},
}));
vi.mock('../../client/pages/me', () => ({
  useMe: () => ({ me: { id: 'tester' }, mine: () => true, can: () => true }),
  taskOwner: () => 'tester',
}));
vi.mock('../../client/components/app-shell/nav-badges', () => ({
  refreshNavBadges: vi.fn(),
  // Sources not read yet: links into data pages stay as they are.
  useNavSources: () => null,
}));

const requests = { tasks, metrics: vi.fn(), summary: vi.fn() };
// Waiting tasks sit in the day's conversation: with none waiting the block says nothing.
const blocks = [
  {
    kind: 'tasks',
    title: 'strategy.taskStatus',
    empty: null,
    // The card with a tag, two task lines and View all.
    skeletons: 4,
  },
  {
    kind: 'metrics',
    title: 'strategy.keyMetrics',
    empty: 'strategy.noDataYet',
    // The window line, then five tiles of a label, a number and a sparkline.
    skeletons: 16,
  },
  {
    kind: 'summary',
    title: 'strategy.currentSituation',
    empty: 'strategy.noCurrentSituation',
    skeletons: 8,
  },
] as const;
const values = {
  tasks: [{ id: 1, title: 'Known task', status: 'todo' }],
  metrics: {
    cards: [
      { id: 'gsc', metrics: [{ key: 'clicks', value: 12345, change: null }] },
    ],
  },
  summary: {
    areas: [
      {
        id: 'site',
        title: 'Site',
        items: [
          {
            key: 'known',
            text: 'Known situation',
            values: [],
            source: 'site',
            to: '/website',
          },
        ],
      },
    ],
  },
};
const known = {
  tasks: 'Known task',
  metrics: '12,345',
  summary: 'Known situation',
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((r, fail) => {
    resolve = r;
    reject = fail;
  });
  return { promise, resolve, reject };
}
let disconnect: (() => void) | undefined;
beforeEach(() => {
  sessionStorage.clear();
  fixture.project = 1;
  fixture.session.session.id = 'session-a';
  fixture.revision = 0;
  tasks.mockReset().mockResolvedValue([]);
  requests.metrics.mockReset().mockResolvedValue({ cards: [] });
  requests.summary.mockReset().mockResolvedValue({ areas: [] });
  action
    .mockReset()
    .mockImplementation(
      async (
        resource: string,
        operation: string,
        options: { body: { projectId: number } },
      ) => {
        if (resource === 'nrStrategy')
          return operation === 'state'
            ? { revision: 1, goal: null, proposals: [] }
            : {
                project: {},
                evidence: { periodDays: 28, availableThrough: null },
              };
        if (resource === 'nrAnalysis')
          return { running: false, last: null, runs: [], schedule: null };
        if (resource === 'nrPlaybooks') return { revision: 1, playbooks: [] };
        if (resource === 'nrHealth') return { items: [] };
        if (resource === 'nrDataViews')
          return requests.metrics(options.body.projectId);
        if (resource === 'nrInsights')
          return requests.summary(options.body.projectId);
        throw new Error(`Unexpected request ${resource}/${operation}`);
      },
    );
});
afterEach(() => {
  cleanup();
  disconnect?.();
  setDictionary(null);
  vi.restoreAllMocks();
});
function Page({ report = false }: { report?: boolean }) {
  useNocoReachLocale();
  return report ? <DataGitHub /> : <StrategyPage />;
}
async function setup(locale = 'en-US', report = false) {
  let visible = true;
  const runtime = new I18nRuntime({
    defaultLocale: locale,
    locales: ['en-US', 'zh-CN'],
    applicationNamespace: 'nocoreach',
  });
  runtime.registerApplicationNamespace('nocoreach', locales);
  await runtime.init();
  disconnect = connectLocale(runtime);
  const tree = () => (
    <I18nProvider runtime={runtime}>
      <MemoryRouter>
        <WorkspaceCacheProvider>
          {visible && <Page report={report} />}
        </WorkspaceCacheProvider>
      </MemoryRouter>
    </I18nProvider>
  );
  const view = render(tree());
  return {
    rerender: () => view.rerender(tree()),
    show: (next: boolean) => {
      visible = next;
      view.rerender(tree());
    },
  };
}
type View = Awaited<ReturnType<typeof setup>>;
// No block has a Refresh of its own (the page's one runs the analysis again): each is read again on the next visit,
// the metrics once their local cache has expired.
async function refresh(
  block: (typeof blocks)[number],
  view: View,
  section: HTMLElement,
) {
  expect(within(section).queryByRole('button', { name: 'Refresh' })).toBeNull();
  if (block.kind === 'metrics') {
    const later = Date.now() + GOOGLE_LOCAL_CACHE_MS;
    vi.spyOn(Date, 'now').mockReturnValue(later);
  }
  view.show(false);
  view.show(true);
  return (
    await screen.findAllByRole('region', { name: english[block.title] })
  )[0];
}
for (const block of blocks) {
  it.each(['en-US', 'zh-CN'])(
    `${block.kind}: initial failure is independent and retry restores real empty state (%s)`,
    async (locale) => {
      const copy = locale === 'en-US' ? english : chinese;
      requests[block.kind].mockRejectedValueOnce(
        new Error('private failure details'),
      );
      await setup(locale);
      const section = await screen.findByRole('region', {
        name: copy[block.title],
      });
      expect(await within(section).findByRole('alert')).toHaveTextContent(
        copy['strategy.blockFailed'],
      );
      if (block.empty)
        expect(within(section).queryByText(copy[block.empty])).toBeNull();
      expect(screen.queryByText('private failure details')).toBeNull();
      // The other blocks finished loading (the waiting tasks, empty here, take no room).
      for (const other of blocks.filter(
        (b) => b.kind !== block.kind && b.empty,
      )) {
        expect(
          (
            await screen.findAllByRole('region', { name: copy[other.title] })
          )[0],
        ).toHaveAttribute('aria-busy', 'false');
      }
      await userEvent.click(
        within(section).getByRole('button', { name: copy['common.retry'] }),
      );
      await waitFor(() =>
        expect(within(section).queryByRole('alert')).toBeNull(),
      );
      if (block.empty)
        expect(
          within(section).getAllByText(copy[block.empty]).length,
        ).toBeGreaterThan(0);
      else
        expect(
          screen.queryByRole('region', { name: copy[block.title] }),
        ).toBeNull();
      expect(requests[block.kind]).toHaveBeenCalledTimes(2);
      for (const other of blocks.filter((b) => b.kind !== block.kind))
        expect(requests[other.kind]).toHaveBeenCalledTimes(1);
    },
  );
  it(`${block.kind}: loading, known data, failed refresh and recovery remain distinct`, async () => {
    const pending = deferred<unknown>();
    requests[block.kind]
      .mockReturnValueOnce(pending.promise)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(values[block.kind]);
    const view = await setup();
    let section = (
      await screen.findAllByRole('region', { name: english[block.title] })
    )[0];
    // The first read shows skeletons shaped like the loaded block, not a line of text.
    expect(
      within(section)
        .getByRole('status', { name: english['common.loading'] })
        .querySelectorAll('[data-slot="skeleton"]'),
    ).toHaveLength(block.skeletons);
    expect(
      within(section).queryByText(english['common.loadingLoading']),
    ).toBeNull();
    if (block.empty)
      expect(within(section).queryByText(english[block.empty])).toBeNull();
    await act(async () => pending.resolve(values[block.kind]));
    expect(
      within(section).getByText(known[block.kind], { exact: false }),
    ).toBeInTheDocument();
    section = await refresh(block, view, section);
    expect(await within(section).findByRole('alert')).toHaveTextContent(
      english['strategy.blockStale'],
    );
    expect(
      within(section).getByText(known[block.kind], { exact: false }),
    ).toBeInTheDocument();
    await userEvent.click(
      within(section).getByRole('button', { name: 'Retry' }),
    );
    await waitFor(() =>
      expect(within(section).queryByRole('alert')).toBeNull(),
    );
    expect(
      within(section).getByText(known[block.kind], { exact: false }),
    ).toBeInTheDocument();
  });
}
it.each(['project', 'session', 'revision'])(
  'isolates all known data after a %s change and ignores late responses',
  async (scope) => {
    for (const b of blocks) requests[b.kind].mockResolvedValue(values[b.kind]);
    const view = await setup();
    await screen.findByText(known.summary);
    const late = deferred<unknown>();
    tasks
      .mockReturnValueOnce(late.promise)
      .mockRejectedValue(new Error('new scope unavailable'));
    // Visit the page again: the waiting tasks are read again and that read stays pending.
    view.show(false);
    view.show(true);
    await waitFor(() => expect(tasks).toHaveBeenCalledTimes(2));
    requests.metrics.mockRejectedValue(new Error('new scope unavailable'));
    requests.summary.mockRejectedValue(new Error('new scope unavailable'));
    if (scope === 'project') fixture.project = 2;
    if (scope === 'session') fixture.session.session.id = 'session-b';
    if (scope === 'revision') fixture.revision++;
    view.rerender();
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(3));
    await act(async () =>
      late.resolve([{ id: 99, title: 'Late private task', status: 'todo' }]),
    );
    for (const text of [...Object.values(known), 'Late private task'])
      expect(screen.queryByText(text, { exact: false })).toBeNull();
  },
);

it.each(['session', 'revision'])(
  'keeps the committed report while dates are edited, but drops it after a %s change',
  async (scope) => {
    action.mockResolvedValue({ connected: false });
    const view = await setup('en-US', true);
    await screen.findByRole('button', { name: 'Connect GitHub' });
    const dataViewRequests = () =>
      action.mock.calls.filter(([resource]) => resource === 'nrDataViews');
    const initialRequests = dataViewRequests().length;

    await userEvent.click(screen.getByRole('button', { name: 'Custom' }));
    expect(dataViewRequests()).toHaveLength(initialRequests);

    // Custom opens its calendar; a picked day only starts a draft.
    await userEvent.click(
      within(screen.getAllByRole('grid')[0]).getAllByRole('button')[0],
    );
    expect(
      screen.getByRole('button', { name: 'Connect GitHub' }),
    ).toBeInTheDocument();
    // The open calendar announces its months; the report itself shows no loading status.
    expect(
      screen
        .queryAllByRole('status')
        .filter((status) => !status.closest('[data-slot=calendar]')),
    ).toHaveLength(0);
    expect(dataViewRequests()).toHaveLength(initialRequests);

    if (scope === 'session') fixture.session.session.id = 'session-b';
    else fixture.revision++;
    view.rerender();
    expect(screen.queryByRole('button', { name: 'Connect GitHub' })).toBeNull();
    await waitFor(() =>
      expect(dataViewRequests()).toHaveLength(initialRequests + 1),
    );

    await screen.findByRole('button', { name: 'Connect GitHub' });
    expect(dataViewRequests()).toHaveLength(initialRequests + 1);
  },
);

it('does not query custom drafts until a valid range is applied', async () => {
  action.mockResolvedValue({ connected: false });
  await setup('en-US', true);
  await screen.findByRole('button', { name: 'Connect GitHub' });
  const dataViewRequests = () =>
    action.mock.calls.filter(([resource]) => resource === 'nrDataViews');
  const initialRequests = dataViewRequests().length;

  await userEvent.click(screen.getByRole('button', { name: 'Custom' }));
  // The calendar replaces its day buttons when it rerenders, so look them up for each click.
  const days = () =>
    within(screen.getAllByRole('grid')[0]).getAllByRole('button');
  // Each day's cell carries its yyyy-mm-dd date.
  const [from, to] = days()
    .slice(0, 2)
    .map((day) => day.closest('td')!.getAttribute('data-day'));
  await userEvent.click(days()[0]);
  await userEvent.click(days()[1]);
  expect(dataViewRequests()).toHaveLength(initialRequests);

  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() =>
    expect(dataViewRequests()).toHaveLength(initialRequests + 1),
  );
  expect(dataViewRequests().at(-1)?.[2].body).toMatchObject({
    range: 'custom',
    from,
    to,
  });
});

it.each([401, 403, 404])(
  'hides cached content and avoids retry after HTTP %s',
  async (status) => {
    requests.summary
      .mockResolvedValueOnce(values.summary)
      .mockRejectedValueOnce(
        new NocoReachHttpError('private error', status, {}),
      );
    const view = await setup();
    let section = await screen.findByRole('region', {
      name: english['strategy.currentSituation'],
    });
    await within(section).findByText(known.summary);
    section = await refresh(blocks[2], view, section);
    expect(await within(section).findByRole('alert')).not.toHaveTextContent(
      'private error',
    );
    expect(within(section).queryByText(known.summary)).toBeNull();
    expect(within(section).queryByRole('button', { name: 'Retry' })).toBeNull();
    if (status === 401)
      expect(
        within(section).getByRole('button', {
          name: english['common.signAgain'],
        }),
      ).toBeInTheDocument();
  },
);

for (const block of blocks) {
  it.each([401, 403, 404])(
    `${block.kind}: discards unavailable cached results before a later page visit after HTTP %s`,
    async (status) => {
      const pending = deferred<unknown>();
      requests[block.kind]
        .mockResolvedValueOnce(values[block.kind])
        .mockRejectedValueOnce(
          new NocoReachHttpError('unavailable', status, {}),
        )
        .mockReturnValueOnce(pending.promise);
      const view = await setup();
      let section = (
        await screen.findAllByRole('region', { name: english[block.title] })
      )[0];
      await within(section).findByText(known[block.kind], { exact: false });
      section = await refresh(block, view, section);
      await within(section).findByRole('alert');
      expect(
        within(section).queryByText(known[block.kind], { exact: false }),
      ).toBeNull();
      if (block.kind === 'metrics')
        expect(
          sessionStorage.getItem(
            'nr-cache:data-view:overview:1:{"range":"7","sameWindow":true}',
          ),
        ).toBeNull();

      // The primary reads succeed again; the section's own revalidation is still pending.
      view.show(false);
      view.show(true);
      if (block.kind === 'metrics') {
        // Cached failures avoid repeated reads during the Google report cooldown,
        // while unavailable report data must remain absent on every visit.
        section = (
          await screen.findAllByRole('region', {
            name: english[block.title],
          })
        )[0];
        await within(section).findByRole('alert');
        expect(requests.metrics).toHaveBeenCalledTimes(2);
        expect(within(section).queryByText(known.metrics)).toBeNull();
        expect(
          sessionStorage.getItem(
            'nr-cache:data-view:overview:1:{"range":"7","sameWindow":true}',
          ),
        ).toBeNull();
        const later = Date.now() + GOOGLE_PROGRESS_CACHE_MS;
        vi.spyOn(Date, 'now').mockReturnValue(later);
        view.show(false);
        view.show(true);
      }
      await waitFor(() =>
        expect(requests[block.kind]).toHaveBeenCalledTimes(3),
      );
      section = screen.getAllByRole('region', {
        name: english[block.title],
      })[0];
      expect(within(section).getByRole('status')).toBeInTheDocument();
      expect(
        within(section).queryByText(known[block.kind], { exact: false }),
      ).toBeNull();
      await act(async () => pending.resolve(values[block.kind]));
      expect(
        within(section).getByText(known[block.kind], { exact: false }),
      ).toBeInTheDocument();
    },
  );
}

it.each([401, 403, 404])(
  'a late HTTP %s from the previous session cannot erase the new session cache',
  async (status) => {
    const late = deferred<unknown>();
    requests.metrics.mockReturnValueOnce(late.promise);
    const view = await setup();
    await waitFor(() => expect(requests.metrics).toHaveBeenCalledTimes(1));
    requests.metrics.mockResolvedValue(values.metrics);
    fixture.session.session.id = 'session-b';
    view.rerender();
    await screen.findByText('12,345');
    const key = 'nr-cache:data-view:overview:1:{"range":"7","sameWindow":true}';
    const saved = sessionStorage.getItem(key);
    expect(saved).not.toBeNull();
    await act(async () =>
      late.reject(
        new NocoReachHttpError('expired previous session', status, {}),
      ),
    );
    expect(sessionStorage.getItem(key)).toBe(saved);
    expect(screen.getByText('12,345')).toBeInTheDocument();
  },
);

it('starts the tasks with the state and reads each dependency once', async () => {
  const state = deferred<unknown>();
  const taskList = deferred<unknown>();
  const answer = action.getMockImplementation()!;
  action.mockImplementation(
    (resource: string, operation: string, options: never) =>
      resource === 'nrStrategy' && operation === 'state'
        ? state.promise
        : answer(resource, operation, options),
  );
  tasks.mockReturnValue(taskList.promise);
  requests.metrics.mockResolvedValue(values.metrics);
  requests.summary.mockResolvedValue(values.summary);
  await setup();
  // The tasks, the situation and the metrics all start while the state is still loading.
  await waitFor(() => {
    expect(tasks).toHaveBeenCalledTimes(1);
    expect(requests.summary).toHaveBeenCalledTimes(1);
    expect(requests.metrics).toHaveBeenCalledTimes(1);
  });
  await act(async () =>
    state.resolve({ revision: 1, goal: null, proposals: [] }),
  );
  await screen.findByText(known.summary, { exact: false });
  await screen.findByText(known.metrics);
  await act(async () => taskList.resolve(values.tasks));
  await screen.findByText(known.tasks, { exact: false });
  // Insights takes over the requests started for it instead of sending them again.
  expect(tasks).toHaveBeenCalledTimes(1);
  expect(requests.summary).toHaveBeenCalledTimes(1);
  expect(requests.metrics).toHaveBeenCalledTimes(1);
});

it('shows tasks that answered before the state once Insights mounts', async () => {
  const state = deferred<unknown>();
  const answer = action.getMockImplementation()!;
  action.mockImplementation(
    (resource: string, operation: string, options: never) =>
      resource === 'nrStrategy' && operation === 'state'
        ? state.promise
        : answer(resource, operation, options),
  );
  tasks.mockResolvedValue(values.tasks);
  requests.summary.mockResolvedValue(values.summary);
  await setup();
  await waitFor(() => expect(tasks).toHaveBeenCalledTimes(1));
  // Let the tasks' answer settle well before the state's.
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () =>
    state.resolve({ revision: 1, goal: null, proposals: [] }),
  );
  await screen.findByText(known.tasks, { exact: false });
  await screen.findByText(known.summary, { exact: false });
  expect(tasks).toHaveBeenCalledTimes(1);
});

it('shows the state it last showed while a later visit reads it again', async () => {
  requests.summary.mockResolvedValue(values.summary);
  tasks.mockResolvedValue(values.tasks);
  const view = await setup();
  await screen.findByText(known.summary, { exact: false });
  const reads = () =>
    action.mock.calls.filter(
      ([resource, operation]) =>
        resource === 'nrStrategy' && operation === 'state',
    ).length;
  const before = reads();
  const state = deferred<unknown>();
  const answer = action.getMockImplementation()!;
  action.mockImplementation(
    (resource: string, operation: string, options: never) =>
      resource === 'nrStrategy' && operation === 'state'
        ? state.promise
        : answer(resource, operation, options),
  );
  view.show(false);
  view.show(true);
  await waitFor(() => expect(reads()).toBe(before + 1));
  // Insights is there at once, not its skeleton, while the state is read again.
  expect(screen.getByText(known.summary, { exact: false })).toBeInTheDocument();
  await act(async () =>
    state.resolve({ revision: 2, goal: null, proposals: [] }),
  );
  expect(screen.getByText(known.summary, { exact: false })).toBeInTheDocument();
  // Each dependency is still read once for the visit.
  expect(tasks).toHaveBeenCalledTimes(2);
  expect(requests.summary).toHaveBeenCalledTimes(2);
});

it('keeps the state it last showed, and says so, when reading it again fails', async () => {
  requests.summary.mockResolvedValue(values.summary);
  const view = await setup();
  await screen.findByText(known.summary, { exact: false });
  const answer = action.getMockImplementation()!;
  action.mockImplementation(
    (resource: string, operation: string, options: never) =>
      resource === 'nrStrategy' && operation === 'state'
        ? Promise.reject(new Error('state unavailable'))
        : answer(resource, operation, options),
  );
  view.show(false);
  view.show(true);
  expect(
    await screen.findByText("Couldn't load insights. Try again."),
  ).toBeInTheDocument();
  expect(screen.getByText(known.summary, { exact: false })).toBeInTheDocument();
});

it('reads again when the state fails and its retry succeeds', async () => {
  const answer = action.getMockImplementation()!;
  action.mockImplementationOnce(() =>
    Promise.reject(new Error('state unavailable')),
  );
  action.mockImplementation(answer);
  requests.summary.mockResolvedValue(values.summary);
  await setup();
  await userEvent.click(await screen.findByRole('button', { name: 'Reload' }));
  await screen.findByText(known.summary, { exact: false });
  // One read for the failed attempt, one for the retry the page shows: never an answer older than the retry.
  expect(requests.summary).toHaveBeenCalledTimes(2);
});
