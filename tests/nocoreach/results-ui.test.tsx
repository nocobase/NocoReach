import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import ResultsPage from '../../client/pages/results/index.js';
import AllResultsPage from '../../client/pages/results/all.js';
import ResultDetailPage from '../../client/pages/results/detail.js';
import { NocoReachHttpError } from '../../client/lib/nocoreach-api.js';
import { setDictionary } from '../../client/i18n/index.js';
import english from '../../shared/i18n/en.json';
const { action, fixture } = vi.hoisted(() => ({
  action: vi.fn(),
  fixture: { project: 1 },
}));
vi.mock('../../client/pages/reach-data.js', () => ({
  useProject: () => ({ project: { id: fixture.project } }),
}));
// The drawer's own close is RouteOverlay's; here only where it is told to go matters.
vi.mock('../../client/components/route-drawer.js', () => ({
  RouteDrawer: ({
    children,
    closeTo,
  }: {
    children: React.ReactNode;
    closeTo: unknown;
  }) => <div data-close-to={JSON.stringify(closeTo)}>{children}</div>,
}));
vi.mock('../../client/lib/nocoreach-api.js', async (original) => ({
  ...(await original<typeof import('../../client/lib/nocoreach-api.js')>()),
  nocobaseClient: { action, wrapRequests: vi.fn() },
}));
beforeEach(() => {
  action.mockReset();
  fixture.project = 1;
  setDictionary(english);
});
afterEach(cleanup);
const row = {
  taskId: '11',
  taskNo: 11,
  title: 'Completed task A',
  taskState: 'done',
  closed: false,
  archived: false,
  simulated: false,
  occurredAt: null,
  pages: [],
  status: 'unavailable',
  latest: null,
  phase: 'delivered',
  nextDay: null,
  nextDate: null,
};
it('distinguishes a true empty result from a failed read and a failed refresh', async () => {
  action.mockResolvedValueOnce({ items: [], total: 0 });
  render(
    <MemoryRouter>
      <AllResultsPage />
    </MemoryRouter>,
  );
  expect(
    await screen.findByText(english['results.board.empty']),
  ).toBeInTheDocument();
  action.mockRejectedValueOnce(new Error('network'));
  fireEvent.click(
    screen.getByRole('button', { name: english['results.refresh'] }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    english['results.stale'],
  );
  expect(
    screen.getByRole('button', { name: english['common.retry'] }),
  ).toBeInTheDocument();
});
it('discards protected stale results when access is revoked', async () => {
  action.mockResolvedValueOnce({ items: [row], total: 1 });
  render(
    <MemoryRouter>
      <AllResultsPage />
    </MemoryRouter>,
  );
  expect(
    await screen.findByText('T-11 · Completed task A'),
  ).toBeInTheDocument();
  action.mockRejectedValueOnce(new NocoReachHttpError('Forbidden', 403, {}));
  fireEvent.click(
    screen.getByRole('button', { name: english['results.refresh'] }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    english['results.noAccess'],
  );
  expect(
    screen.queryByRole('button', { name: english['common.retry'] }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText('T-11 · Completed task A')).not.toBeInTheDocument();
});
it('ignores a late previous-project response after a project switch', async () => {
  const old = Promise.withResolvers<{ items: (typeof row)[]; total: number }>();
  action
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce({ items: [], total: 0 });
  const view = render(
    <MemoryRouter>
      <AllResultsPage />
    </MemoryRouter>,
  );
  fixture.project = 2;
  view.rerender(
    <MemoryRouter>
      <AllResultsPage />
    </MemoryRouter>,
  );
  expect(
    await screen.findByText(english['results.board.empty']),
  ).toBeInTheDocument();
  old.resolve({ items: [row], total: 1 });
  await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('T-11 · Completed task A')).not.toBeInTheDocument();
});
const board = (overrides: object = {}) => ({
  window: { start: '2026-07-19', end: '2026-10-16' },
  total: 3,
  counts: {
    live: 2,
    delivered: 1,
    up: 1,
    down: 1,
    flat: 0,
    insufficient: 1,
    waiting: 0,
  },
  totals: { clicks: { before: 300, after: 360, tasks: 2 }, views: null },
  changes: [
    {
      taskId: '8',
      taskNo: 8,
      title: 'Rewrite the title',
      liveDate: '2026-09-12T00:00:00.000Z',
      status: 'up',
      day: 28,
      metric: 'clicks',
      before: 100,
      after: 200,
      percent: 100,
      lacking: null,
      nextDay: null,
      nextDate: null,
    },
    {
      taskId: '9',
      taskNo: 9,
      title: 'Add internal links',
      liveDate: '2026-10-01T00:00:00.000Z',
      status: 'down',
      day: 7,
      metric: 'impressions',
      before: 6071,
      after: 4318,
      percent: -28.9,
      lacking: null,
      nextDay: 28,
      nextDate: '2026-11-01',
    },
    {
      taskId: '10',
      taskNo: 10,
      title: 'Add examples',
      liveDate: '2026-10-25T00:00:00.000Z',
      status: 'insufficient',
      day: 7,
      metric: null,
      before: null,
      after: null,
      percent: null,
      lacking: { day: 7, clicks: 19, impressions: 35, views: 6 },
      nextDay: 28,
      nextDate: '2026-11-22',
    },
  ],
  attention: [
    {
      ...row,
      taskId: '9',
      taskNo: 9,
      title: 'Add internal links',
      phase: 'live',
      status: 'down',
      occurredAt: '2026-10-01T00:00:00.000Z',
      nextDay: 28,
      nextDate: '2026-11-01',
    },
    {
      ...row,
      taskId: '14',
      taskNo: 14,
      title: 'Write the pricing FAQ',
      phase: 'delivered',
      taskState: 'done',
    },
  ],
  ...overrides,
});
const renderBoard = (url = '/results') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path='/results' element={<ResultsPage />} />
      </Routes>
    </MemoryRouter>,
  );
it('shows the work of the period: counts, page totals, each change and what needs a look', async () => {
  action.mockResolvedValueOnce(board());
  renderBoard('/results?days=28');
  expect(action).toHaveBeenCalledWith('nrTaskWork', 'board', {
    method: 'POST',
    body: { projectId: '1', range: '28' },
    unwrap: 'data',
  });
  expect(await screen.findByText('+60')).toBeInTheDocument();
  expect(screen.getByText('300 → 360 · ↑ 20%')).toBeInTheDocument();
  expect(
    screen.getByText(english['results.board.noTotals']),
  ).toBeInTheDocument();
  // Each change names the metric it was judged by; one with too little data has no bar and says what there was.
  const change = (name: string) =>
    screen.getAllByRole('link', { name })[0].closest('li')!;
  const bar = (item: HTMLElement) => item.querySelector('.relative.h-2');
  expect(change('T-8 · Rewrite the title')).toHaveTextContent(
    'Up · Search clicks 100 → 200 · ↑ 100% · day 28',
  );
  expect(change('T-9 · Add internal links')).toHaveTextContent(
    /Down · Search impressions 6,071 → 4,318 · ↓ 29% · day 7 · Day 28 result around Nov 1/,
  );
  expect(
    within(change('T-9 · Add internal links')).getByText('Down'),
  ).toHaveClass('text-nr-ink-red');
  expect(bar(change('T-9 · Add internal links'))).not.toBeNull();
  expect(change('T-10 · Add examples')).toHaveTextContent(
    /Not enough data: Search clicks 19, Search impressions 35, Views 6 in the 7 days before and after going live, too few to judge · Day 28 result around Nov 22/,
  );
  expect(bar(change('T-10 · Add examples'))).toBeNull();
  // A result opens its drawer over the dashboard, keeping the period.
  for (const link of screen.getAllByRole('link', {
    name: 'T-9 · Add internal links',
  }))
    expect(link).toHaveAttribute('href', '/results/9?days=28');
  expect(
    screen.getByRole('link', { name: english['results.board.viewAll'] }),
  ).toHaveAttribute('href', '/results/all?days=28');
  // Only work with an outcome: a finished delivery reads Delivered; nothing waits to go live.
  expect(
    screen.getByText(english['results.phase.delivered']),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      english['results.board.deliveredAlso'].replace('{0}', '1'),
    ),
  ).toBeInTheDocument();
  const rows = screen.getAllByRole('row');
  expect(rows[1]).toHaveTextContent('T-9 · Add internal links');
  expect(rows[2]).toHaveTextContent('T-14 · Write the pricing FAQ');
});
it('explains how a change is judged, in the numbers the server judges by', async () => {
  action.mockResolvedValueOnce(board());
  renderBoard();
  const title = await screen.findByText(english['results.board.changes']);
  fireEvent.click(
    within(title).getByRole('button', { name: english['common.info'] }),
  );
  expect(
    await screen.findByText(english['results.board.judgeTitle']),
  ).toBeInTheDocument();
  for (const [metric, enough] of [
    ['Search clicks', 40],
    ['Search impressions', 200],
    ['Views', 40],
  ])
    expect(
      screen.getByText(`${metric}: at least ${enough} across both periods`),
    ).toBeInTheDocument();
  expect(
    screen.getByText(/^A change under 15% counts as “No clear change”\./),
  ).toBeInTheDocument();
});
it('opens on 90 days and says so inside each card when nothing went live', async () => {
  action.mockResolvedValueOnce(
    board({
      total: 0,
      counts: { ...board().counts, live: 0, delivered: 0, up: 0, down: 0 },
      totals: { clicks: null, views: null },
      changes: [],
      attention: [],
    }),
  );
  renderBoard();
  expect(action.mock.calls[0][2].body).toEqual({
    projectId: '1',
    range: '90',
  });
  expect(
    await screen.findByText(english['results.board.noChanges']),
  ).toBeInTheDocument();
  expect(screen.getByText(english['results.board.empty'])).toBeInTheDocument();
  expect(screen.getAllByText(english['results.board.noTotals'])).toHaveLength(
    2,
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});
it('keeps the numbers after a failed refresh and drops them when access is gone', async () => {
  action.mockResolvedValueOnce(board());
  renderBoard();
  expect(await screen.findByText('+60')).toBeInTheDocument();
  action.mockRejectedValueOnce(new Error('network'));
  fireEvent.click(
    screen.getByRole('button', { name: english['results.refresh'] }),
  );
  expect(await screen.findByText(english['results.stale'])).toBeInTheDocument();
  expect(screen.getByText('+60')).toBeInTheDocument();
  action.mockRejectedValueOnce(new NocoReachHttpError('Forbidden', 403, {}));
  fireEvent.click(
    screen.getByRole('button', { name: english['results.refresh'] }),
  );
  expect(
    await screen.findByText(english['results.noAccess']),
  ).toBeInTheDocument();
  expect(screen.queryByText('+60')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: english['common.retry'] }),
  ).not.toBeInTheDocument();
});
it('reloads the board for another period', async () => {
  action.mockResolvedValue(board());
  renderBoard();
  await screen.findByText('+60');
  fireEvent.click(
    screen.getByRole('button', { name: english['common.last28Days'] }),
  );
  await waitFor(() =>
    expect(action.mock.calls.at(-1)?.[2].body).toEqual({
      projectId: '1',
      range: '28',
    }),
  );
});

it('offers to sign in again when the session has ended, and sends no request for an invalid period', async () => {
  action.mockRejectedValueOnce(new NocoReachHttpError('Unauthorized', 401, {}));
  renderBoard();
  expect(
    (await screen.findByText(english['common.signAgain'])).closest('a'),
  ).toHaveAttribute('href', '/login');
  expect(
    screen.queryByRole('button', { name: english['common.retry'] }),
  ).not.toBeInTheDocument();
  cleanup();
  action.mockReset();
  renderBoard('/results?days=custom&from=2026-10-10&to=2026-10-01');
  expect(
    await screen.findByText(english['rangePicker.reversedDates']),
  ).toBeInTheDocument();
  expect(action).not.toHaveBeenCalled();
});
it('lists the period with its own filters, and clearing them keeps the period', async () => {
  action.mockResolvedValue({ items: [], total: 0 });
  render(
    <MemoryRouter
      initialEntries={['/results/all?days=28&q=docs&status=delivered']}
    >
      <Routes>
        <Route path='/results/all' element={<AllResultsPage />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByText(english['results.noMatches'])).toBeVisible();
  expect(action).toHaveBeenLastCalledWith('nrTaskWork', 'results', {
    method: 'POST',
    body: {
      projectId: '1',
      range: '28',
      page: 1,
      order: 'desc',
      q: 'docs',
      status: 'delivered',
    },
    unwrap: 'data',
  });
  fireEvent.click(
    screen.getAllByRole('button', { name: english['results.clear'] }).at(-1)!,
  );
  expect(
    screen.getByRole('textbox', { name: english['results.search'] }),
  ).toHaveFocus();
  await waitFor(() =>
    expect(action).toHaveBeenLastCalledWith('nrTaskWork', 'results', {
      method: 'POST',
      body: { projectId: '1', range: '28', page: 1, order: 'desc' },
      unwrap: 'data',
    }),
  );
  expect(
    await screen.findByText(english['results.board.empty']),
  ).toBeInTheDocument();
});
it('closes the result drawer back to the view it was opened from, without its checkpoint', async () => {
  action.mockReturnValue(new Promise(() => {}));
  const { container } = render(
    <MemoryRouter initialEntries={['/results/all/7?days=28&q=docs&day=28']}>
      <Routes>
        <Route path='/results/all/:taskId' element={<ResultDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(
    JSON.parse(
      container
        .querySelector('[data-close-to]')!
        .getAttribute('data-close-to')!,
    ),
  ).toEqual({ pathname: '..', search: '?days=28&q=docs' });
});

it('shows a skeleton shaped like the board on the first read', () => {
  action.mockReturnValue(new Promise(() => {}));
  renderBoard();
  expect(
    screen.getByRole('status', { name: english['common.loading'] }),
  ).toBeInTheDocument();
});
it('explains an invalid period on the full list instead of an empty page', async () => {
  render(
    <MemoryRouter
      initialEntries={[
        '/results/all?days=custom&from=2026-10-10&to=2026-10-01',
      ]}
    >
      <Routes>
        <Route path='/results/all' element={<AllResultsPage />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(
    await screen.findByText(english['rangePicker.reversedDates']),
  ).toBeInTheDocument();
  expect(action).not.toHaveBeenCalled();
});

it('says a result archived after it finished is archived, and never calls a stopped task done', async () => {
  action.mockResolvedValueOnce({
    items: [
      {
        ...row,
        taskId: '21',
        taskNo: 21,
        title: 'Pricing FAQ',
        archived: true,
      },
      {
        ...row,
        taskId: '22',
        taskNo: 22,
        title: 'Title rewrite',
        phase: 'live',
        status: 'waiting',
        taskState: 'closed',
        closed: true,
      },
    ],
    total: 2,
  });
  render(
    <MemoryRouter initialEntries={['/results/all?days=28']}>
      <Routes>
        <Route path='/results/all' element={<AllResultsPage />} />
      </Routes>
    </MemoryRouter>,
  );
  const archived = await screen.findByText('T-21 · Pricing FAQ');
  expect(archived.closest('td')).toHaveTextContent(
    `${english['results.taskState.done']} · ${english['results.archived']}`,
  );
  const stopped = screen.getByText('T-22 · Title rewrite').closest('td')!;
  expect(stopped).toHaveTextContent(english['results.taskState.closed']);
  expect(stopped).not.toHaveTextContent(english['results.taskState.done']);
});
it('says who found each task in All results', async () => {
  action.mockResolvedValueOnce({
    items: [
      { ...row, found: { by: 'ai', via: 'opportunity' } },
      {
        ...row,
        taskId: '12',
        taskNo: 12,
        title: 'Completed task B',
        found: { by: 'person', via: 'newTask', name: 'Esther' },
      },
    ],
    total: 2,
  });
  render(
    <MemoryRouter>
      <AllResultsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Found by AI')).toBeInTheDocument();
  expect(screen.getByText('Found by Esther')).toBeInTheDocument();
});
it('shows each result as a card on a phone, with its menu and the controls in two rows', async () => {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  try {
    action.mockResolvedValue({ items: [row], total: 1 });
    render(
      <MemoryRouter initialEntries={['/results/all?days=90&q=task']}>
        <Routes>
          <Route path='/results/all' element={<AllResultsPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const name = await screen.findByRole('link', {
      name: 'T-11 · Completed task A',
    });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const card = name.closest('li')!;
    expect(card).toHaveTextContent(english['results.phase.delivered']);
    expect(card).toHaveTextContent(english['results.change']);
    expect(card).toHaveTextContent(english['results.timeUnknown']);
    expect(
      screen.getByRole('combobox', { name: english['rangePicker.dateRange'] }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: english['results.newestFirst'] }),
    );
    await waitFor(() =>
      expect(action).toHaveBeenLastCalledWith(
        'nrTaskWork',
        'results',
        expect.objectContaining({
          body: expect.objectContaining({ order: 'asc', q: 'task' }),
        }),
      ),
    );
    fireEvent.click(
      within(card).getByRole('button', {
        name: english['common.moreActions'].replace(
          '{0}',
          'T-11 · Completed task A',
        ),
      }),
    );
    expect(
      await screen.findByRole('menuitem', {
        name: english['results.originalTask'],
      }),
    ).toHaveAttribute('href', '/actions/11');
    expect(
      screen.getByRole('menuitem', { name: english['results.viewResult'] }),
    ).toHaveAttribute('href', '/results/all/11?days=90&q=task&order=asc');
  } finally {
    vi.unstubAllGlobals();
  }
});
