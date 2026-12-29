import { ApiClientError, NavigationGuardProvider } from '@nocobase/app-client';
import {
  TestI18nProvider,
  createTestI18nRuntime,
} from '@nocobase/i18n/testing';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
  cleanup,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import enUS from '../../client/locales/en-US.js';
import zhCN from '../../client/locales/zh-CN.js';
import SchedulesPage from '../../client/pages/schedules/index.js';
import EditDialog from '../../client/pages/schedules/edit.js';
import HistoryDrawer from '../../client/pages/schedules/history.js';
import { dailyTime, type Schedule } from '../../client/pages/schedules/data.js';
import { prepareLocale } from '../../client/i18n/index.js';

const mocks = vi.hoisted(() => ({ api: { request: vi.fn() }, toast: vi.fn() }));
vi.mock('@nocobase/app-client', async (original) => ({
  ...(await original<typeof import('@nocobase/app-client')>()),
  useApiClient: () => mocks.api,
}));
vi.mock('../../client/components/ui/toast.js', () => ({
  toast: { add: mocks.toast },
}));
// Project names for the run history; the workspace cache behind useProjects is not part of this page.
vi.mock('../../client/pages/reach-data.js', () => ({
  useProjects: () => ({ projects: [{ id: 1, name: 'NocoBloom' }] }),
}));
const schedule: Schedule = {
  id: 'schedule-1',
  key: 'nocoreach.daily-analysis',
  title: 'Daily analysis',
  description: 'Server description.',
  cron: '0 9 * * *',
  timezone: 'UTC',
  enabled: true,
  lifecycleState: 'active',
  scheduleStatus: 'active',
  targetState: 'ready',
  runCount: 6,
  completedCount: 5,
  lastRunAt: '2026-10-15T09:00:00Z',
  nextRunAt: '2026-10-16T09:00:00Z',
};
const occurrence = {
  id: 'run-1',
  status: 'succeeded',
  startedAt: '2026-10-15T09:00:00Z',
  finishedAt: '2026-10-15T09:02:00Z',
  resultSummary: { projects: { '1': { ok: true, items: 5 } } },
};
let current: Schedule;
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
// jsdom has no layout observer; actual popup layout is checked in the browser.
beforeAll(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterAll(() => {
  HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  vi.unstubAllGlobals();
});
beforeEach(() => {
  current = { ...schedule };
  mocks.toast.mockReset();
  mocks.api.request
    .mockReset()
    .mockImplementation(
      async ({ path, method }: { path: string; method?: string }) => {
        if (method === 'POST') {
          current = {
            ...current,
            enabled: path.endsWith('/enable'),
            scheduleStatus: path.endsWith('/enable') ? 'active' : 'paused',
          };
          return { data: current };
        }
        if (path.includes('/occurrences'))
          return { data: [occurrence], meta: {} };
        if (path === 'scheduler/schedules/schedule-1') return { data: current };
        return { data: [current], meta: { page: 1, pageSize: 20, total: 1 } };
      },
    );
});
afterEach(cleanup);
// Moves through history from outside the dialog, as the browser's back button does.
const historyRef: { current?: ReturnType<typeof useNavigate> } = {};
function BrowserHistory() {
  const navigate = useNavigate();
  useEffect(() => {
    historyRef.current = navigate;
  }, [navigate]);
  return null;
}
const history = (to: string | number) =>
  void (typeof to === 'number'
    ? historyRef.current!(to)
    : historyRef.current!(to));
async function mount(path = '/schedules', locale = 'en-US') {
  const runtime = await createTestI18nRuntime({
    locale,
    application: {
      namespace: 'nocoreach',
      resources: locale === 'zh-CN' ? zhCN : enUS,
    },
  });
  return render(
    <TestI18nProvider runtime={runtime}>
      <MemoryRouter initialEntries={[path]}>
        <NavigationGuardProvider>
          <Routes>
            <Route path='/schedules' element={<SchedulesPage />}>
              <Route path=':scheduleId' element={<HistoryDrawer />} />
              <Route path=':scheduleId/edit' element={<EditDialog />} />
            </Route>
            <Route path='/elsewhere' element={<p>Elsewhere</p>} />
          </Routes>
          <BrowserHistory />
        </NavigationGuardProvider>
      </MemoryRouter>
    </TestI18nProvider>,
  );
}
const posts = () =>
  mocks.api.request.mock.calls.filter(([r]) => r.method === 'POST');
async function menu(name: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'More actions' }));
  await user.click(await screen.findByRole('menuitem', { name }));
}

describe('automatic runs', () => {
  it('lists the daily analysis as a table row in plain words and keeps scheduler states out of it', async () => {
    await mount('/schedules', 'zh-CN');
    expect(
      await screen.findByRole('heading', { name: '自动运行' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: '上次运行' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('5 条建议')).toBeInTheDocument();
    expect(screen.getByText('每天 09:00')).toBeInTheDocument();
    expect(screen.getByText('已开启')).toBeInTheDocument();
    // A run that went well carries no status of its own.
    expect(screen.queryByText('完成')).toBeNull();
    // The explanation sits behind ⓘ.
    expect(screen.queryByText(/更新到“洞察”和“机会”/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '关于“每日分析”' }));
    expect(
      await screen.findByText(/更新到“洞察”和“机会”/u),
    ).toBeInTheDocument();
    expect(screen.queryByText('0 9 * * *')).toBeNull();
    expect(screen.queryByText('就绪')).toBeNull();
    expect(screen.queryByText('Server description.')).toBeNull();
    // One item: no pagination.
    expect(screen.queryByRole('navigation')).toBeNull();
    // Other automatic work and its link to Data sources are behind the ⓘ beside the title, not grey text.
    expect(screen.queryByRole('link', { name: '去数据接入查看' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '其他自动工作' }));
    expect(
      await screen.findByRole('link', { name: '去数据接入查看' }),
    ).toHaveAttribute('href', '/connections?tab=health');
  });
  it('shows each schedule as a card with its fields and menu on phones', async () => {
    // jsdom has no matchMedia, which the page reads as a wide screen; a phone matches no width query.
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList;
    try {
      await mount();
      const card = await screen.findByRole('listitem');
      expect(screen.queryByRole('table')).toBeNull();
      expect(within(card).getByText('Daily analysis')).toBeInTheDocument();
      expect(within(card).getByText('On')).toBeInTheDocument();
      expect(within(card).getByText('Schedule')).toBeInTheDocument();
      expect(within(card).getByText('Last run')).toBeInTheDocument();
      expect(within(card).getByText('Next run')).toBeInTheDocument();
      expect(
        await within(card).findByText('5 suggestions'),
      ).toBeInTheDocument();
      expect(
        within(card).getByRole('button', { name: 'Run history' }),
      ).toHaveAttribute('href', '/schedules/schedule-1');
      await menu('Technical details');
      expect(await screen.findByRole('dialog')).toBeInTheDocument();
    } finally {
      // @ts-expect-error jsdom has no matchMedia of its own to restore.
      delete window.matchMedia;
    }
  });
  it('applies a pause that finishes after the window crossed from cards to the table', async () => {
    // A width the test moves across the breakpoint, telling the page as a browser would.
    let wide = false;
    const listeners = new Set<() => void>();
    window.matchMedia = (query: string) =>
      ({
        get matches() {
          return wide;
        },
        media: query,
        addEventListener: (_: string, listener: () => void) =>
          listeners.add(listener),
        removeEventListener: (_: string, listener: () => void) =>
          listeners.delete(listener),
      }) as unknown as MediaQueryList;
    try {
      await mount();
      await screen.findByRole('listitem');
      await menu('Pause');
      const defaultRequest = mocks.api.request.getMockImplementation()!;
      let finish!: () => void;
      mocks.api.request.mockImplementation((options) =>
        options.method === 'POST'
          ? new Promise((resolve) => {
              finish = () => resolve(defaultRequest(options));
            })
          : defaultRequest(options),
      );
      const dialog = await screen.findByRole('alertdialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));
      act(() => {
        wide = true;
        listeners.forEach((listener) => listener());
      });
      expect(await screen.findByRole('table')).toBeInTheDocument();
      await act(async () => finish());
      expect(
        await screen.findByText('Paused', { selector: '[data-slot="badge"]' }),
      ).toBeInTheDocument();
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'success',
          title: '“Daily analysis” is paused.',
        }),
      );
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'More actions' }));
      expect(
        await screen.findByRole('menuitem', { name: 'Turn on' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Pause' })).toBeNull();
    } finally {
      // @ts-expect-error jsdom has no matchMedia of its own to restore.
      delete window.matchMedia;
    }
  });
  it('shows the scheduler details only on request', async () => {
    await mount();
    await menu('Technical details');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('0 9 * * *')).toBeInTheDocument();
    expect(within(dialog).getByText('Ready')).toBeInTheDocument();
    expect(
      within(dialog).getByText('nocoreach.daily-analysis'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('6')).toBeInTheDocument();
  });
  it('asks before pausing, updates the returned state, and turns on without a dialog', async () => {
    await mount();
    await menu('Pause');
    const dialog = await screen.findByRole('alertdialog');
    expect(posts()).toHaveLength(0);
    expect(dialog).toHaveTextContent('A run already started finishes');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));
    expect(
      await screen.findByText('Paused', { selector: '[data-slot="badge"]' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Paused, no automatic runs')).toBeInTheDocument();
    await menu('Turn on');
    await waitFor(() =>
      expect(mocks.api.request).toHaveBeenCalledWith({
        method: 'POST',
        path: 'scheduler/schedules/schedule-1/enable',
      }),
    );
    expect(
      await screen.findByText('On', { selector: '[data-slot="badge"]' }),
    ).toBeInTheDocument();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'success' }),
    );
  });
  it('keeps a failed pause in the dialog and prevents duplicate submissions', async () => {
    await mount();
    await menu('Pause');
    let reject!: (error: Error) => void;
    mocks.api.request.mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        }),
    );
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));
    expect(
      within(dialog).getByRole('button', { name: 'Saving…' }),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    ).toBeDisabled();
    await act(async () => reject(new Error('private upstream secret')));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'The request failed',
    );
    expect(dialog).not.toHaveTextContent('private upstream secret');
    expect(within(dialog).getByRole('button', { name: 'Pause' })).toBeEnabled();
  });
  it.each([401, 403, 404])(
    'handles HTTP %s without leaking the response or offering retry',
    async (status) => {
      mocks.api.request.mockRejectedValue(
        new ApiClientError('private response', {
          status,
          method: 'GET',
          url: '/fixture',
        }),
      );
      await mount();
      expect(await screen.findByRole('alert')).not.toHaveTextContent(
        'private response',
      );
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      if (status === 401)
        expect(
          screen.getByRole('button', { name: 'Sign in again' }),
        ).toBeInTheDocument();
    },
  );
  it('keeps the list page in overlay links and pages through the server', async () => {
    await mount('/schedules?page=2');
    expect(
      await screen.findByRole('button', { name: 'Run history' }),
    ).toHaveAttribute('href', '/schedules/schedule-1?page=2');
    expect(mocks.api.request).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'scheduler/schedules?page=2&pageSize=20&visibility=business',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() =>
      expect(mocks.api.request).toHaveBeenCalledWith(
        expect.objectContaining({
          path: 'scheduler/schedules?page=1&pageSize=20&visibility=business',
        }),
      ),
    );
    // Changing the time is in the row's "…" menu and opens the time dialog over the same page.
    await menu('Change time');
    expect(
      await screen.findByRole('dialog', {
        name: 'Change the time of “Daily analysis”',
      }),
    ).toBeInTheDocument();
  });
  it('opens the run history by project name, loads the opaque cursor, and clears extra records on refresh', async () => {
    const defaultImplementation = mocks.api.request.getMockImplementation()!;
    mocks.api.request.mockImplementation((input) => {
      if (input.path.includes('/occurrences?pageSize=20'))
        return Promise.resolve(
          input.path.includes('pageToken=')
            ? {
                data: [
                  {
                    ...occurrence,
                    id: 'run-2',
                    status: 'failed',
                    reason: 'Model unavailable',
                    resultSummary: {},
                  },
                ],
                meta: {},
              }
            : { data: [occurrence], meta: { nextPageToken: 'opaque+cursor/' } },
        );
      return defaultImplementation(input);
    });
    await mount('/schedules/schedule-1');
    const drawer = await screen.findByRole('dialog');
    expect(
      await within(drawer).findByText('Daily analysis · Run history'),
    ).toBeInTheDocument();
    expect(
      await within(drawer).findByText('5 suggestions'),
    ).toBeInTheDocument();
    // One project that went well: no project line, no status, and no summary for a single run.
    expect(within(drawer).queryByText(/NocoBloom/u)).toBeNull();
    expect(within(drawer).queryByText('Done')).toBeNull();
    expect(within(drawer).queryByText(/last 1 run/iu)).toBeNull();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Load more' }));
    expect(
      await within(drawer).findByText('Model unavailable'),
    ).toBeInTheDocument();
    expect(within(drawer).getByText('Failed')).toBeInTheDocument();
    expect(
      within(drawer).getByText('1 of the last 2 runs had a problem'),
    ).toBeInTheDocument();
    expect(mocks.api.request).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'scheduler/schedules/schedule-1/occurrences?pageSize=20&pageToken=opaque%2Bcursor%2F',
      }),
    );
    fireEvent.click(within(drawer).getByRole('button', { name: 'Refresh' }));
    await waitFor(() =>
      expect(within(drawer).queryByText('Model unavailable')).toBeNull(),
    );
    expect(
      await within(drawer).findByRole('button', { name: 'Load more' }),
    ).toBeInTheDocument();
  });
  it('names the projects of a run only when there are several, with a failed one in red', async () => {
    const defaultImplementation = mocks.api.request.getMockImplementation()!;
    mocks.api.request.mockImplementation((input) => {
      if (input.path.includes('/occurrences'))
        return Promise.resolve({
          data: [
            {
              ...occurrence,
              status: 'failed',
              // The Scheduler's summary of the same failure, by project id.
              reason: '项目 2：AI service did not answer',
              resultSummary: {
                projects: {
                  '1': { ok: true, items: 5 },
                  '2': { ok: false, error: 'AI service did not answer' },
                },
              },
            },
          ],
          meta: {},
        });
      return defaultImplementation(input);
    });
    await mount('/schedules/schedule-1');
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('NocoBloom 5')).toBeInTheDocument();
    expect(
      within(drawer).getByText(/Project 2 failed: AI service did not answer/u),
    ).toHaveClass('text-destructive');
    // The projects say it by name; the Scheduler's summary is not repeated.
    expect(within(drawer).queryByText(/项目 2：/u)).toBeNull();
    // The list page's last-run cell names the failed project without the reason.
    expect(await screen.findByText('Project 2 failed')).toHaveClass(
      'text-destructive',
    );
  });
  it.each([401, 403, 404])(
    'hides the whole run history when pagination returns %s',
    async (status) => {
      const original = mocks.api.request.getMockImplementation()!;
      mocks.api.request.mockImplementation((input) => {
        if (input.path.includes('pageToken='))
          return Promise.reject(
            new ApiClientError('denied', {
              status,
              method: 'GET',
              url: '/fixture',
            }),
          );
        if (input.path.includes('/occurrences?pageSize=20'))
          return Promise.resolve({
            data: [occurrence],
            meta: { nextPageToken: 'next' },
          });
        return original(input);
      });
      await mount('/schedules/schedule-1');
      const drawer = await screen.findByRole('dialog');
      await within(drawer).findByText('5 suggestions');
      fireEvent.click(
        within(drawer).getByRole('button', { name: 'Load more' }),
      );
      await within(drawer).findByRole('alert');
      expect(within(drawer).queryByText('5 suggestions')).toBeNull();
      expect(
        within(drawer).queryByText('Daily analysis · Run history'),
      ).toBeNull();
    },
  );
  it('clears the rows when a refresh reports revoked access', async () => {
    await mount();
    await screen.findByText('Daily analysis');
    mocks.api.request.mockRejectedValue(
      new ApiClientError('denied', {
        status: 403,
        method: 'GET',
        url: '/fixture',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByRole('alert');
    expect(screen.queryByText('Daily analysis')).toBeNull();
  });
  it('reloads the list and ends the confirmation when the task was removed', async () => {
    await mount();
    await menu('Pause');
    const dialog = await screen.findByRole('alertdialog');
    const defaultImplementation = mocks.api.request.getMockImplementation()!;
    mocks.api.request.mockImplementation((input) => {
      if (input.method === 'POST')
        return Promise.reject(
          new ApiClientError('gone', {
            status: 404,
            method: 'POST',
            url: '/fixture',
          }),
        );
      if (input.path.startsWith('scheduler/schedules?'))
        return Promise.resolve({
          data: [],
          meta: { page: 1, pageSize: 20, total: 0 },
        });
      return defaultImplementation(input);
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pause' }));
    expect(await screen.findByText('No automatic runs')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  it('shows the empty state and offers nothing for a definition the application dropped', async () => {
    mocks.api.request.mockResolvedValueOnce({
      data: [],
      meta: { page: 1, pageSize: 20, total: 0 },
    });
    const view = await mount();
    expect(await screen.findByText('No automatic runs')).toBeInTheDocument();
    view.unmount();
    current = {
      ...current,
      enabled: false,
      lifecycleState: 'inactive',
      scheduleStatus: 'paused',
    };
    await mount();
    await screen.findByText('Daily analysis');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    expect(
      await screen.findByRole('menuitem', { name: 'Change time' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(
      await screen.findByRole('menuitem', { name: 'Turn on' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'Run now' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
  it('ignores the old page response after navigation', async () => {
    const defaultImplementation = mocks.api.request.getMockImplementation()!;
    let finishOld!: (value: unknown) => void;
    let pending = false;
    mocks.api.request.mockImplementation((input) => {
      if (pending && input.path.startsWith('scheduler/schedules?')) {
        pending = false;
        return new Promise((resolve) => {
          finishOld = resolve;
        });
      }
      return defaultImplementation(input);
    });
    await mount('/schedules?page=2');
    await screen.findByText('Daily analysis');
    pending = true;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    const oldSignal = mocks.api.request.mock.calls.findLast(([r]) =>
      r.path.startsWith('scheduler/schedules?'),
    )![0].signal as AbortSignal;
    // Navigation can happen through links or browser back while a refresh is pending.
    cleanup();
    await mount('/schedules?page=1');
    await screen.findByText('Daily analysis');
    await act(async () =>
      finishOld({
        data: [{ ...schedule, title: 'Stale private task' }],
        meta: { page: 2, pageSize: 20, total: 21 },
      }),
    );
    expect(oldSignal.aborted).toBe(true);
    expect(screen.queryByText('Stale private task')).toBeNull();
  });
  it('aborts a pending request on unmount', async () => {
    mocks.api.request.mockImplementation(() => new Promise(() => {}));
    const view = await mount();
    const signal = mocks.api.request.mock.calls[0]![0].signal as AbortSignal;
    view.unmount();
    expect(signal.aborted).toBe(true);
  });
});

it('changes the time from a deep link, starting from the server, and shows the new time in the row', async () => {
  const defaultRequest = mocks.api.request.getMockImplementation()!;
  mocks.api.request.mockImplementation(async (options) => {
    if (options.method === 'PUT') {
      expect(options.json).toEqual({ time: '14:30', timezone: 'UTC' });
      current = { ...current, cron: '30 14 * * *' };
      return { data: current };
    }
    return defaultRequest(options);
  });
  await mount('/schedules/schedule-1/edit?page=2', 'zh-CN');
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(dialog).toHaveTextContent('修改“每日分析”的时间'));
  const input = await within(dialog).findByLabelText(/^每天/);
  expect(input).toHaveValue('09:00');
  // UTC midnight in UTC: when most sources update.
  expect(dialog).toHaveTextContent('多数数据源每天约 00:00 更新');
  fireEvent.change(input, { target: { value: '14:30' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '保存' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(await screen.findByText('每天 14:30')).toBeInTheDocument();
  expect(
    mocks.api.request.mock.calls.filter(([r]) => r.method === 'PUT'),
  ).toHaveLength(1);
});

it('rejects an invalid time without saving and keeps server details out of a failed save', async () => {
  const defaultRequest = mocks.api.request.getMockImplementation()!;
  mocks.api.request.mockImplementation(async (options) => {
    if (options.method === 'PUT') throw new Error('private stack');
    return defaultRequest(options);
  });
  await mount('/schedules/schedule-1/edit');
  const dialog = await screen.findByRole('dialog');
  const input = await within(dialog).findByLabelText(/^Every day at/);
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'Enter a valid time',
  );
  expect(
    mocks.api.request.mock.calls.filter(([r]) => r.method === 'PUT'),
  ).toHaveLength(0);
  fireEvent.change(input, { target: { value: '07:15' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(
    await within(dialog).findByText('The request failed. Try again.'),
  ).toBeInTheDocument();
  expect(dialog).not.toHaveTextContent('private stack');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('marks the daily time as required', async () => {
  await mount('/schedules/schedule-1/edit');
  const dialog = await screen.findByRole('dialog');
  const input = await within(dialog).findByLabelText(/^Every day at/);
  expect(input).toHaveAttribute('aria-required', 'true');
  expect(input.labels?.[0]).toHaveTextContent('Every day at*');
});

describe('leaving the time form', () => {
  // The discard question renders with the application locale, outside the page's i18n runtime.
  beforeEach(() => prepareLocale('en-US'));
  afterEach(() => prepareLocale('zh-CN'));
  const ask = () => screen.findByRole('alertdialog');
  const edit = async (from?: string) => {
    await mount(from ?? '/schedules/schedule-1/edit');
    if (from) act(() => void history('/schedules/schedule-1/edit'));
    const dialog = await screen.findByRole('dialog');
    const input = await within(dialog).findByLabelText(/^Every day at/);
    return { dialog, input };
  };

  it.each([
    [
      'Cancel',
      (dialog: HTMLElement) =>
        fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })),
    ],
    [
      'the close button',
      (dialog: HTMLElement) =>
        fireEvent.click(within(dialog).getByRole('button', { name: 'Close' })),
    ],
  ])(
    'asks before %s discards a changed time, and keeping on editing keeps it',
    async (_, leave) => {
      const { dialog, input } = await edit();
      fireEvent.change(input, { target: { value: '14:30' } });
      leave(dialog);
      const question = await ask();
      expect(question).toHaveTextContent('Discard unsaved changes?');
      fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
      );
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(input).toHaveValue('14:30');
      leave(dialog);
      fireEvent.click(
        within(await ask()).getByRole('button', { name: 'Discard' }),
      );
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
      );
      expect(
        mocks.api.request.mock.calls.filter(([r]) => r.method === 'PUT'),
      ).toHaveLength(0);
    },
  );

  it('asks before browser back leaves a changed time', async () => {
    const { input } = await edit('/elsewhere');
    fireEvent.change(input, { target: { value: '14:30' } });
    act(() => void history(-1));
    fireEvent.click(
      within(await ask()).getByRole('button', { name: 'Cancel' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(input).toHaveValue('14:30');
    // A declined pop is undone by moving forward again on the next task; wait for it as a person would.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    act(() => void history(-1));
    fireEvent.click(
      within(await ask()).getByRole('button', { name: 'Discard' }),
    );
    expect(await screen.findByText('Elsewhere')).toBeInTheDocument();
  });

  it('closes without asking when nothing changed or the time was changed back', async () => {
    const { dialog, input } = await edit();
    fireEvent.change(input, { target: { value: '14:30' } });
    fireEvent.change(input, { target: { value: '09:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('closes without asking after a save', async () => {
    const defaultRequest = mocks.api.request.getMockImplementation()!;
    mocks.api.request.mockImplementation(async (options) => {
      if (options.method === 'PUT') {
        current = { ...current, cron: '30 14 * * *' };
        return { data: current };
      }
      return defaultRequest(options);
    });
    const { dialog, input } = await edit();
    fireEvent.change(input, { target: { value: '14:30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('has the browser ask before a reload only while the time is changed', async () => {
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const { input } = await edit();
    expect(unload()).toBe(false);
    fireEvent.change(input, { target: { value: '14:30' } });
    expect(unload()).toBe(true);
    fireEvent.change(input, { target: { value: '09:00' } });
    expect(unload()).toBe(false);
  });

  it.each([
    ['succeeds', true],
    ['fails', false],
  ])(
    'keeps browser back from leaving while a save is in flight, then %s',
    async (_, succeeds) => {
      const defaultRequest = mocks.api.request.getMockImplementation()!;
      let answer: () => void = () => {};
      mocks.api.request.mockImplementation((options) => {
        if (options.method !== 'PUT') return defaultRequest(options);
        return new Promise((resolve, reject) => {
          answer = () =>
            succeeds
              ? resolve({ data: { ...current, cron: '30 14 * * *' } })
              : reject(new Error('private stack'));
        });
      });
      const { dialog, input } = await edit('/elsewhere');
      fireEvent.change(input, { target: { value: '14:30' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() =>
        expect(
          mocks.api.request.mock.calls.filter(([r]) => r.method === 'PUT'),
        ).toHaveLength(1),
      );
      act(() => history(-1));
      // The declined pop is undone on the next task; let it settle before reading the page.
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.queryByText('Elsewhere')).not.toBeInTheDocument();
      await act(async () => answer());
      if (succeeds) {
        await waitFor(() =>
          expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        return;
      }
      expect(
        await within(dialog).findByText('The request failed. Try again.'),
      ).toBeInTheDocument();
      expect(input).toHaveValue('14:30');
      act(() => history(-1));
      fireEvent.click(
        within(await ask()).getByRole('button', { name: 'Discard' }),
      );
      expect(await screen.findByText('Elsewhere')).toBeInTheDocument();
    },
  );
});

it('confirms a manual run and reuses its request id after an uncertain failure', async () => {
  const defaultRequest = mocks.api.request.getMockImplementation()!;
  const ids: string[] = [];
  mocks.api.request.mockImplementation(async (options) => {
    if (options.path.endsWith('/trigger')) {
      ids.push(options.json.requestId);
      if (ids.length === 1) throw new Error('private token');
      return { data: { occurrenceId: 'manual-1' } };
    }
    return defaultRequest(options);
  });
  await mount();
  await menu('Run now');
  expect(ids).toHaveLength(0);
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Run now' }));
  await waitFor(() =>
    expect(
      within(dialog).getByRole('button', { name: 'Run now' }),
    ).not.toBeDisabled(),
  );
  expect(screen.queryByText('private token')).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Run now' }));
  await waitFor(() => expect(ids).toHaveLength(2));
  expect(ids[0]).toBe(ids[1]);
  await waitFor(() =>
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
  );
});

it('searches timezones, names them plainly, and saves the selection', async () => {
  const defaultRequest = mocks.api.request.getMockImplementation()!;
  current = { ...current, timezone: 'America/New_York' };
  mocks.api.request.mockImplementation(async (options) => {
    if (options.method === 'PUT') {
      expect(options.json).toEqual({
        time: '09:00',
        timezone: 'Asia/Shanghai',
      });
      current = {
        ...current,
        timezone: 'Asia/Shanghai',
        nextRunAt: '2026-10-17T01:00:00Z',
      };
      return { data: current };
    }
    return defaultRequest(options);
  });
  await mount('/schedules/schedule-1/edit');
  const picker = await screen.findByRole('combobox', { name: 'Timezone' });
  expect(picker).toHaveTextContent('Eastern Time · America/New_York');
  fireEvent.click(picker);
  const search = await screen.findByPlaceholderText(
    'Search timezones, e.g. Shanghai',
  );
  fireEvent.change(search, { target: { value: 'Shanghai' } });
  fireEvent.click(await screen.findByRole('option', { name: 'Asia/Shanghai' }));
  expect(picker).toHaveTextContent('China Standard Time · Asia/Shanghai');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  expect(await screen.findByText('China Standard Time')).toBeInTheDocument();
});

it('reads the daily time from five- and six-field crons only', () => {
  expect(dailyTime('0 9 * * *')).toBe('09:00');
  expect(dailyTime('0 30 7 * * *')).toBe('07:30');
  expect(dailyTime('*/5 * * * *')).toBeNull();
  expect(dailyTime('0 9 * * 1')).toBeNull();
});
