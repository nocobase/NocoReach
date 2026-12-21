import type { ReactElement } from 'react';
// 访问 (client/pages/data-website/): the page GA4's reports were redrawn on (2026-10-14), with the server's answers
// stubbed — 今天 with 实时, the eight figures, the channel shares (GA4's AI Assistant among them), the report tables and a row's detail.
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import english from '../../shared/i18n/en.json';
import chinese from '../../shared/i18n/zh.json';
import { setDictionary } from '../../client/i18n';
import DataWebsite from '../../client/pages/data-website/index';
import { GoogleConnection } from '../../client/pages/google-connection';
import { WorkspaceCacheProvider } from '../../client/pages/workspace-cache';
import { useHandOffSources } from '../../client/components/reach/hand-off-slot';
import { GA4_REALTIME_IDLE_MS } from '../../shared/ga4-cache.js';

vi.mock('recharts', async (original) => {
  const actual = await original<typeof import('recharts')>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) => (
      <actual.ResponsiveContainer width={600} height={260}>
        {children}
      </actual.ResponsiveContainer>
    ),
  };
});

const { action, project } = vi.hoisted(() => ({
  action: vi.fn(),
  project: {
    id: 1,
    name: 'Site',
    domains: ['x.com'],
    analyticsPropertyId: '123',
    searchConsoleProperty: 'sc-domain:x.com',
  },
}));
vi.mock('../../client/hooks/use-business-access', () => ({
  useBusinessAccess: () => ({ can: true, isPending: false }),
}));
vi.mock('../../client/lib/nocoreach-api', async (original) => ({
  ...(await original<typeof import('../../client/lib/nocoreach-api')>()),
  nocobaseClient: { action, wrapRequests: () => {} },
}));
vi.mock('../../client/pages/reach-data', () => ({
  useProject: () => ({ project }),
  useUnsavedWarning: () => {},
}));
vi.mock('../../client/pages/sync-panel', () => ({ SyncPanel: () => null }));
vi.mock('../../client/components/reach/confirm', () => ({
  confirmAction: async () => true,
}));
// The workspace cache belongs to a signed-in session.
vi.mock('@nocobase/app-plugin-authentication/client', () => ({
  useAuthentication: () => ({
    session: { user: { id: 'u' }, session: { id: 'test-session' } },
    isPending: false,
  }),
}));
vi.mock('@nocobase/app-plugin-authorization/client', () => ({
  useAuthorizationRevision: () => 0,
  useCan: () => ({ can: true, isPending: false, error: null }),
}));

const values = (sessions: number, extra: Record<string, number> = {}) => ({
  users: Math.round(sessions * 0.8),
  newUsers: Math.round(sessions * 0.5),
  sessions,
  engaged: Math.round(sessions * 0.6),
  duration: sessions * 80,
  views: sessions * 3,
  events: sessions * 9,
  keyEvents: Math.round(sessions / 50),
  keyEventRate: 0.02,
  ...extra,
});
const row = (
  key: string,
  dims: Record<string, string>,
  sessions: number,
  extra: Record<string, unknown> = {},
) => ({ key, dims, ...values(sessions), ...extra });
const sourceRow = (
  source: string,
  medium: string,
  channel: string,
  sessions: number,
  extra: Record<string, unknown> = {},
) =>
  row(
    `${source}\u0001${medium}\u0001${channel}`,
    {
      sessionSource: source,
      sessionMedium: medium,
      sessionDefaultChannelGroup: channel,
    },
    sessions,
    extra,
  );
type RowBody = { table: string; dims: Record<string, string> };
// A row's detail. Referral's is a saved copy of the window a day earlier (the report covers 10-04 to 10-10), with its
// sources over those days: two of GA4's three, holding 224 of its 300 sessions. Email's sources GA4 left out.
const rowDetail = ({ table, dims }: RowBody) => {
  const detail = {
    connected: true,
    daily: days(4, 7, 10),
    previousDaily: days(27, 7, 8),
    totals: { current: values(100), previous: values(80) },
  };
  if (table !== 'channel') return detail;
  const channel = dims.sessionDefaultChannelGroup;
  if (channel === 'Email') return { ...detail, sources: null };
  if (channel !== 'Referral') return { ...detail, sources: [], sourceCount: 0 };
  return {
    ...detail,
    window: { ...report.window, start: '2026-10-03', end: '2026-10-09' },
    totals: { current: values(300), previous: values(250) },
    sources: [
      sourceRow('aocr.org', 'referral', 'Referral', 128),
      sourceRow('cn.bing.com', 'referral', 'Referral', 96),
    ],
    sourceCount: 3,
  };
};
const days = (from: number, n: number, base: number) =>
  Array.from({ length: n }, (_, i) => ({
    date: `2026-10-${String(from + i).padStart(2, '0')}`,
    ...values(base + i),
  }));
const report = {
  connected: true,
  cutoff: '2026-10-10',
  window: {
    start: '2026-10-04',
    end: '2026-10-10',
    days: 7,
    previousStart: '2026-09-27',
    previousEnd: '2026-10-03',
  },
  totals: {
    current: values(1000, { duration: 102 * 800 }),
    previous: values(800),
  },
  changes: {
    channel: [
      {
        key: 'Organic Search',
        current: { views: 2000, users: 500 },
        previous: { views: 1600, users: 400 },
      },
      {
        key: 'Referral',
        current: { views: 1000, users: 300 },
        previous: { views: 800, users: 240 },
      },
    ],
    page: [
      { key: '/docs', current: { views: 900 }, previous: { views: 600 } },
      { key: '/', current: { views: 600 }, previous: { views: 550 } },
    ],
  },
  daily: days(4, 9, 100),
  previousDaily: days(27, 4, 90).map((d, i) => ({
    ...d,
    date: `2026-09-${27 + i}`,
  })),
  tables: {
    channel: [
      row(
        'Organic Search',
        { sessionDefaultChannelGroup: 'Organic Search' },
        600,
      ),
      row('Referral', { sessionDefaultChannelGroup: 'Referral' }, 300),
      row('AI Assistant', { sessionDefaultChannelGroup: 'AI Assistant' }, 70),
    ],
    // GA4's own source / medium rows: google / cpc of Paid Search and Paid Shopping is one row with GA4's 41 users.
    sourceMedium: [
      row(
        'google\u0001organic',
        { sessionSource: 'google', sessionMedium: 'organic' },
        580,
      ),
      row(
        'chatgpt.com\u0001referral',
        { sessionSource: 'chatgpt.com', sessionMedium: 'referral' },
        70,
        { ai: 'ChatGPT' },
      ),
      row(
        'google\u0001cpc',
        { sessionSource: 'google', sessionMedium: 'cpc' },
        50,
        { users: 41 },
      ),
    ],
    campaign: [],
    landing: [
      row('/docs?x=1', { landingPagePlusQueryString: '/docs?x=1' }, 200),
    ],
    page: [
      row('/docs', { pagePath: '/docs' }, 100, {
        title: 'Docs',
        queries: [
          {
            keyword: 'nocobase docs',
            clicks: 9,
            impressions: 300,
            position: 3,
          },
        ],
      }),
    ],
    event: [
      row('sign_up', { eventName: 'sign_up' }, 0, {
        events: 40,
        keyEvents: 40,
      }),
    ],
    newVsReturning: [
      row('new', { newVsReturning: 'new' }, 750),
      row('returning', { newVsReturning: 'returning' }, 250),
    ],
    device: [row('desktop', { deviceCategory: 'desktop' }, 810)],
    country: [
      row(
        'US\u0001United States',
        { countryId: 'US', country: 'United States' },
        400,
      ),
    ],
    browser: [],
    os: [],
    language: [],
  },
  missing: ['city'],
};
// `website` answers the figures with the tables shown before a tab is opened; `websiteTables` the rest, asked for once
// the page shows (website-report.ts, `period` and `periodTables`).
const FIRST = ['channel', 'sourceMedium', 'event', 'newVsReturning', 'device'];
type Full = typeof report;
const firstOf = (full: Full) => ({
  ...full,
  tables: Object.fromEntries(
    Object.entries(full.tables).filter(([n]) => FIRST.includes(n)),
  ),
  changes: { channel: full.changes.channel },
  missing: full.missing.filter((n) => FIRST.includes(n)),
});
const restOf = (full: Full) => ({
  connected: full.connected,
  cutoff: full.cutoff,
  window: full.window,
  tables: Object.fromEntries(
    Object.entries(full.tables).filter(([n]) => !FIRST.includes(n)),
  ),
  changes: { page: full.changes.page },
  missing: full.missing.filter((n) => !FIRST.includes(n)),
});
const hours = Array.from({ length: 24 }, (_, h) => ({
  hour: h,
  today: h < 14 ? 50 : null,
  yesterday: 45,
  lastWeek: 52,
}));
const today = {
  connected: true,
  timeZone: 'Asia/Shanghai',
  date: '2026-10-14',
  lastWeekDate: '2026-10-07',
  time: '14:20',
  through: 14,
  hours,
  totals: {
    today: { users: 398, views: 1284, sessions: 512, keyEvents: 9 },
    yesterday: { users: 350, views: 1146, sessions: 480, keyEvents: 7 },
    lastWeek: { users: 410, views: 1338, sessions: 530, keyEvents: 8 },
  },
  fullDay: { yesterday: 1080, lastWeek: 1248 },
  sources: [
    {
      source: 'google',
      medium: 'organic',
      sessions: 214,
      users: 200,
      ai: null,
    },
    {
      source: 'chatgpt.com',
      medium: 'referral',
      sessions: 48,
      users: 40,
      ai: 'ChatGPT',
    },
  ],
};
const live = {
  connected: true,
  fetchedAt: '2026-10-14T06:20:00Z',
  users: 37,
  views: 120,
  eventCount: 400,
  keyEvents: 2,
  perMinute: Array.from({ length: 30 }, (_, i) => i % 5),
  pages: [{ title: 'Docs', users: 9, views: 14 }],
  countries: [{ id: 'US', name: 'United States', users: 20 }],
  cities: [],
  devices: [{ name: 'desktop', users: 30 }],
  events: [{ name: 'page_view', count: 120 }],
};

function renderPage(path = '/website') {
  const router = createMemoryRouter(
    [
      {
        element: (
          <WorkspaceCacheProvider>
            <Outlet />
          </WorkspaceCacheProvider>
        ),
        children: [
          { path: '/website', element: <DataWebsite /> },
          { path: '/other', element: <p>Other page</p> },
          { path: '/connection', element: <GoogleConnection projectId='1' /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

describe('访问', () => {
  beforeEach(() => {
    sessionStorage.clear();
    project.analyticsPropertyId = '123';
    project.searchConsoleProperty = 'sc-domain:x.com';
    action.mockImplementation(
      async (
        _resource: string,
        name: string,
        { body }: { body?: unknown } = {},
      ) => {
        if (name === 'website') return firstOf(report);
        if (name === 'websiteTables') return restOf(report);
        if (name === 'websiteToday') return today;
        if (name === 'websiteRealtime') return live;
        if (name === 'websiteRow') return rowDetail(body as RowBody);
        throw new Error(`unexpected ${name}`);
      },
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    action.mockReset();
    cleanup();
    act(() => setDictionary(null));
  });

  it('returns to cached traffic, today and realtime data without another request when navigating back', async () => {
    const { router } = renderPage();
    await screen.findByText('今天浏览量');
    await waitFor(() =>
      expect(
        action.mock.calls.filter(([, name]) => name === 'websiteRealtime'),
      ).toHaveLength(1),
    );
    await act(async () => router.navigate('/other'));
    await act(async () => router.navigate('/website'));
    await screen.findByText('今天浏览量');
    for (const name of [
      'website',
      'websiteTables',
      'websiteToday',
      'websiteRealtime',
    ])
      expect(
        action.mock.calls.filter(([, actionName]) => actionName === name),
      ).toHaveLength(1);
  });

  it.each(['website', 'websiteRow'])(
    'does not repeat a failed %s request when reopening the page or detail',
    async (failedAction) => {
      const original = action.getMockImplementation()!;
      action.mockImplementation(
        (resource: string, name: string, ...args: unknown[]) => {
          if (name === failedAction)
            return Promise.reject(new Error('quota exceeded'));
          return original(resource, name, ...args);
        },
      );
      const { router } = renderPage('/website?tab=geo');
      for (let i = 0; i < 3; i++) {
        if (failedAction === 'websiteRow') {
          await userEvent.click(
            await screen.findByRole('button', { name: '美国' }),
          );
          await within(await screen.findByRole('dialog')).findByText(
            'quota exceeded',
          );
          await userEvent.click(
            screen.getByRole('button', { name: '关闭详情' }),
          );
        } else {
          await screen.findByText('quota exceeded');
        }
        expect(
          action.mock.calls.filter(([, name]) => name === failedAction),
        ).toHaveLength(1);
        await act(async () => router.navigate('/other'));
        await act(async () => router.navigate('/website?tab=geo'));
      }
    },
  );

  it('reads realtime every half hour for the card and every minute while its details are open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage();
      await screen.findByText('今天浏览量');
      const reads = () =>
        action.mock.calls.filter(([, name]) => name === 'websiteRealtime')
          .length;
      await waitFor(() => expect(reads()).toBe(1));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5 * 60000);
      });
      expect(reads()).toBe(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(GA4_REALTIME_IDLE_MS);
      });
      expect(reads()).toBe(2);
      // Opening the details reads at once if the figure is over a minute old, then every minute.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2 * 60000);
      });
      fireEvent.click(screen.getByRole('button', { name: '实时详情' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(reads()).toBe(3);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3 * 60000);
      });
      expect(reads()).toBe(6);
      // The card asks for its figures only (two GA4 requests); the details for everything.
      const bodies = action.mock.calls
        .filter(([, name]) => name === 'websiteRealtime')
        .map(
          ([, , options]) => (options as { body: { summary?: boolean } }).body,
        );
      expect(bodies.map((b) => b.summary === true)).toEqual([
        true,
        true,
        false,
        false,
        false,
        false,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the newer figures the details read after they are closed', async () => {
    action.mockImplementation(
      async (_resource: string, name: string, options?: unknown) => {
        if (name === 'website') return firstOf(report);
        if (name === 'websiteTables') return restOf(report);
        if (name === 'websiteToday') return today;
        if (name === 'websiteRealtime')
          return (options as { body: { summary?: boolean } }).body.summary
            ? { ...live, summary: true, pages: [] }
            : { ...live, fetchedAt: '2026-10-14T06:25:00Z', users: 52 };
        throw new Error(`unexpected ${name}`);
      },
    );
    renderPage();
    const users = () =>
      document.querySelector('[data-realtime-users]')?.textContent;
    await waitFor(() => expect(users()).toBe('37'));
    await userEvent.click(screen.getByRole('button', { name: '实时详情' }));
    const drawer = await screen.findByRole('dialog');
    await within(drawer).findByText('Docs');
    await userEvent.click(
      within(drawer).getByRole('button', { name: '关闭详情' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(users()).toBe('52');
  });

  it('tries realtime again after a minute when it failed, though the card otherwise reads it every half hour', async () => {
    const original = action.getMockImplementation()!;
    let failures = 1;
    action.mockImplementation(
      (resource: string, name: string, ...args: unknown[]) => {
        if (name === 'websiteRealtime' && failures-- > 0)
          return Promise.reject(new Error('quota exceeded'));
        return original(resource, name, ...args);
      },
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage();
      await screen.findByText('今天浏览量');
      const reads = () =>
        action.mock.calls.filter(([, name]) => name === 'websiteRealtime')
          .length;
      await waitFor(() => expect(reads()).toBe(1));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(61 * 1000);
      });
      expect(reads()).toBe(2);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5 * 60000);
      });
      expect(reads()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("names in a row's detail the period its figures are from, when it shows the previous day's report", async () => {
    const original = action.getMockImplementation()!;
    action.mockImplementation(
      async (resource: string, name: string, ...args: unknown[]) => {
        const value = await original(resource, name, ...args);
        return name === 'websiteRow'
          ? {
              ...(value as object),
              window: { start: '2026-09-03', end: '2026-09-09' },
              refreshing: true,
              savedAt: Date.now(),
            }
          : value;
      },
    );
    renderPage('/website?tab=geo');
    await userEvent.click(await screen.findByRole('button', { name: '美国' }));
    const drawer = await screen.findByRole('dialog');
    expect(drawer.textContent).toContain('09-03 至 09-09');
    expect(
      drawer.querySelector('[data-row-figures] thead')!.textContent,
    ).toContain('09-03 至 09-09');
  });

  it('does not reuse a previous GA4 property after changing the project connection', async () => {
    const { router } = renderPage();
    await screen.findByText('今天浏览量');
    await act(async () => router.navigate('/other'));
    project.analyticsPropertyId = '456';
    await act(async () => router.navigate('/website'));
    await screen.findByText('今天浏览量');
    for (const name of ['website', 'websiteToday', 'websiteRealtime'])
      expect(
        action.mock.calls.filter(([, actionName]) => actionName === name),
      ).toHaveLength(2);
  });

  it('refreshes Search Console enrichment when only the Search Console resource changes', async () => {
    const { router } = renderPage();
    await screen.findByText('今天浏览量');
    await act(async () => router.navigate('/other'));
    project.searchConsoleProperty = 'sc-domain:new.example';
    await act(async () => router.navigate('/website'));
    await screen.findByText('今天浏览量');
    expect(
      action.mock.calls.filter(([, name]) => name === 'website'),
    ).toHaveLength(2);
    // Page rows' queries come with the other tables, so they are read again too.
    await waitFor(() =>
      expect(
        action.mock.calls.filter(([, name]) => name === 'websiteTables'),
      ).toHaveLength(2),
    );
    for (const name of ['websiteToday', 'websiteRealtime'])
      expect(
        action.mock.calls.filter(([, actionName]) => actionName === name),
      ).toHaveLength(1);
  });

  it.each(['select', 'disconnect'])(
    'invalidates cached reports after Google %s even before project identity changes',
    async (mutation) => {
      const original = action.getMockImplementation()!;
      let connected = true;
      action.mockImplementation(
        async (resource: string, name: string, options: unknown) => {
          if (resource === 'nrGoogle') {
            if (name === 'status')
              return {
                configured: true,
                authorized: connected,
                connection: {
                  ga4PropertyId: '123',
                  gscSiteUrl: 'sc-domain:x.com',
                },
              };
            if (name === 'resources')
              return {
                analytics: [{ id: '123', name: 'Site' }],
                searchConsole: [
                  { id: 'sc-domain:x.com', name: 'Old site' },
                  { id: 'sc-domain:new.example', name: 'New site' },
                ],
              };
            if (name === 'disconnect') connected = false;
            return {};
          }
          if (name === 'website' && !connected) return { connected: false };
          return original(resource, name, options);
        },
      );
      const { router } = renderPage();
      await screen.findByText('今天浏览量');
      const relatedKeys = [
        'website-tables',
        'search',
        'search-breakdown',
        'search-row',
        'search-index',
        'search-index-page',
        'search-sitemaps',
        'overview',
        'site-list',
        'content-page',
      ].map((prefix) => `nr-cache:data-view:${prefix}:1:fixture`);
      for (const key of [
        ...relatedKeys,
        'nr-cache:data-view:search:10:fixture',
      ])
        sessionStorage.setItem(
          key,
          JSON.stringify({ at: Date.now(), value: {} }),
        );
      await act(async () => router.navigate('/connection'));
      if (mutation === 'disconnect')
        await userEvent.click(
          await screen.findByRole('button', {
            name: chinese['google.disconnect'],
            exact: true,
          }),
        );
      else {
        await userEvent.click(
          await screen.findByRole('button', {
            name: chinese['google.changeResources'],
            exact: true,
          }),
        );
        await userEvent.selectOptions(
          await screen.findByRole('combobox', {
            name: chinese['google.searchConsoleProperty'],
          }),
          'sc-domain:new.example',
        );
        await userEvent.click(
          screen.getByRole('button', {
            name: chinese['google.confirmResources'],
            exact: true,
          }),
        );
      }
      await screen.findByRole('status');
      for (const key of relatedKeys)
        expect(sessionStorage.getItem(key)).toBeNull();
      expect(
        sessionStorage.getItem('nr-cache:data-view:search:10:fixture'),
      ).not.toBeNull();
      await act(async () => router.navigate('/website'));
      await waitFor(() =>
        expect(
          action.mock.calls.filter(([, name]) => name === 'website'),
        ).toHaveLength(2),
      );
      if (mutation === 'disconnect')
        expect(screen.queryByText('今天浏览量')).toBeNull();
      else {
        await screen.findByText('今天浏览量');
        // The other tables are read again too, not kept from the old connection.
        await waitFor(() =>
          expect(
            action.mock.calls.filter(([, name]) => name === 'websiteTables'),
          ).toHaveLength(2),
        );
      }
    },
  );

  it('shows 今天 with 实时 and today against yesterday and last week up to the same hour, and today’s sources', async () => {
    renderPage();
    const card = await screen
      .findByText('今天浏览量')
      .then((el) => el.closest('[data-today-card]') as HTMLElement);
    await waitFor(() => expect(within(card).getByText('37')).toBeTruthy());
    expect(within(card).getByText('1,284')).toBeTruthy();
    expect(within(card).getByText('昨天同时段')).toBeTruthy();
    expect(within(card).getByText('12%', { exact: false })).toBeTruthy();
    expect(
      within(card).getByText('截至 14:00 · GMT+8 · 每 10 分钟更新'),
    ).toBeTruthy();
    expect(within(card).getByText('ChatGPT')).toBeTruthy();
    await userEvent.click(
      within(card).getByRole('button', { name: /实时详情/ }),
    );
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('正在看的页面')).toBeTruthy();
    expect(within(drawer).getByText('美国')).toBeTruthy();
  });

  it('shows the day’s last read of 今天 at once, saying it is being replaced', async () => {
    const savedAt = Date.parse('2026-10-14T06:00:00Z');
    action.mockImplementation(
      async (
        _resource: string,
        name: string,
        init?: { body?: Record<string, unknown> },
      ) => {
        if (name === 'website') return firstOf(report);
        if (name === 'websiteTables') return restOf(report);
        if (name === 'websiteToday') {
          expect(init?.body?.acceptSaved).toBe(true);
          return {
            ...today,
            savedAt,
            refreshing: true,
            cacheExpiresAt: Date.now() + 5000,
          };
        }
        if (name === 'websiteRealtime') return live;
        throw new Error(`unexpected ${name}`);
      },
    );
    renderPage();
    const card = await screen
      .findByText('今天浏览量')
      .then((el) => el.closest('[data-today-card]') as HTMLElement);
    await waitFor(() => expect(within(card).getByText('1,284')).toBeTruthy());
    expect(card.querySelector('[data-saved-report="updating"]')).toBeTruthy();
  });

  it('says why 实时 could not be read, and which parts GA4 left out', async () => {
    const fallback = action.getMockImplementation()!;
    action.mockImplementation(async (resource: string, name: string) => {
      if (name === 'websiteRealtime')
        throw new Error(
          '没能从 GA4 读取数据：HTTP 429 · Exhausted concurrent requests quota.',
        );
      return fallback(resource, name);
    });
    renderPage();
    expect(
      await screen.findByText(
        '实时数据没有读出来：没能从 GA4 读取数据：HTTP 429 · Exhausted concurrent requests quota.',
      ),
    ).toBeTruthy();
    cleanup();
    action.mockImplementation(async (resource: string, name: string) =>
      name === 'websiteRealtime'
        ? {
            ...live,
            missing: [
              { part: 'cities', reason: 'HTTP 400 · Field city is not valid' },
            ],
          }
        : fallback(resource, name),
    );
    sessionStorage.clear();
    renderPage();
    const card = await screen
      .findByText('今天浏览量')
      .then((el) => el.closest('[data-today-card]') as HTMLElement);
    await waitFor(() => expect(within(card).getByText('37')).toBeTruthy());
    await userEvent.click(
      within(card).getByRole('button', { name: /实时详情/ }),
    );
    const drawer = await screen.findByRole('dialog');
    expect(
      within(drawer).getByText(
        '部分实时数据没有读出来：HTTP 400 · Field city is not valid',
      ),
    ).toBeTruthy();
  });

  it('shows GA4’s eight figures, one picking the line, and the channel shares with GA4’s AI 助手 among them', async () => {
    renderPage();
    const tiles = await screen.findByRole('group', { name: '指标' });
    expect(
      within(tiles)
        .getAllByRole('button')
        .filter((b) => b.hasAttribute('aria-pressed')),
    ).toHaveLength(8);
    expect(within(tiles).getByText('1 分 42 秒')).toBeTruthy();
    const newUsers = within(tiles).getByRole('button', {
      name: '新用户',
      pressed: false,
    });
    await userEvent.click(newUsers);
    expect(newUsers.getAttribute('aria-pressed')).toBe('true');
    expect(
      document
        .querySelector('[data-website-chart]')
        ?.getAttribute('data-website-chart'),
    ).toBe('newUsers');
    expect(tiles.querySelector('button button')).toBeNull();
    const channels = screen
      .getByRole('heading', { name: '渠道' })
      .closest('[data-slot=card]') as HTMLElement;
    expect(within(channels).getByText('自然搜索')).toBeTruthy();
    expect(within(channels).getByText('AI 助手')).toBeTruthy();
    expect(within(channels).getByText('7.0%')).toBeTruthy();
    expect(within(channels).queryByText('其中 AI 助手')).toBeNull();
  });

  it('notes data that may be off, with why and where in GA4, and marks the channel and figure it points at', async () => {
    const fallback = action.getMockImplementation()!;
    const suspect = {
      ...report,
      totals: {
        current: { ...report.totals.current, keyEventRate: 0.3 },
        previous: report.totals.previous,
      },
      tables: {
        ...report.tables,
        channel: [
          ...report.tables.channel,
          row('Unassigned', { sessionDefaultChannelGroup: 'Unassigned' }, 100, {
            engaged: 1,
          }),
        ],
      },
      changes: {
        ...report.changes,
        channel: [
          ...report.changes.channel,
          {
            key: 'Unassigned',
            current: { views: 200, users: 300 },
            previous: { views: 100, users: 100 },
          },
        ],
      },
    };
    action.mockImplementation(async (resource: string, name: string) =>
      name === 'website' ? suspect : fallback(resource, name),
    );
    renderPage();
    // Active users are picked: the note about the channel shows, one line with why and how to fix it in its ⓘ, and
    // the one about key events does not.
    const notes = await screen.findByRole('region', { name: '数据可能有问题' });
    expect(
      within(notes).getByText('「未分配」渠道可能混有机器人流量'),
    ).toBeTruthy();
    expect(screen.queryByText('怎么处理：')).toBeNull();
    await userEvent.click(
      within(notes).getByRole('button', {
        name: '「未分配」渠道可能混有机器人流量是什么',
      }),
    );
    expect(
      await screen.findByText(
        '它占会话 10.0%，互动率只有 1.0%，全站是 60.0%。',
      ),
    ).toBeTruthy();
    expect(screen.getAllByText('怎么处理：')).toHaveLength(1);
    await userEvent.keyboard('{Escape}');
    expect(within(notes).queryByText('关键事件率 30.0% 偏高')).toBeNull();
    expect(
      document.querySelector('[data-change-drivers]')?.textContent,
    ).toContain('未分配（可能是机器人流量）');
    // The key event figures carry a mark, and picking one shows its note instead.
    expect(
      [...document.querySelectorAll('[data-quality-mark]')].map((m) =>
        m.closest('[data-metric]')?.getAttribute('data-metric'),
      ),
    ).toEqual(['keyEvents', 'keyEventRate']);
    const tiles = screen.getByRole('group', { name: '指标' });
    await userEvent.click(
      within(tiles).getByRole('button', { name: '关键事件率', pressed: false }),
    );
    const keyNotes = screen.getByRole('region', { name: '数据可能有问题' });
    expect(within(keyNotes).getByText('关键事件率 30.0% 偏高')).toBeTruthy();
    expect(
      within(keyNotes).queryByText('「未分配」渠道可能混有机器人流量'),
    ).toBeNull();
    // The ⚠ before the channel opens the same explanation.
    const channels = screen
      .getByRole('heading', { name: '渠道' })
      .closest('[data-slot=card]') as HTMLElement;
    await userEvent.click(
      within(channels).getByRole('button', {
        name: '「未分配」渠道可能混有机器人流量',
      }),
    );
    expect(
      await screen.findAllByText(
        '它占会话 10.0%，互动率只有 1.0%，全站是 60.0%。',
      ),
    ).toHaveLength(1);
  });

  it('says where the picked figure’s change came from: channels with their shares, and the pages that moved most', async () => {
    renderPage();
    const drivers = () =>
      document.querySelector('[data-change-drivers]')?.textContent ?? '';
    await waitFor(() =>
      expect(drivers()).toBe(
        '活跃用户比前一期多了 160，主要来自自然搜索（+100）和引荐（+60）。',
      ),
    );
    const tiles = screen.getByRole('group', { name: '指标' });
    await userEvent.click(
      within(tiles).getByRole('button', { name: '浏览量', pressed: false }),
    );
    expect(drivers()).toBe(
      '浏览量比前一期多了 600，主要来自自然搜索（+400，占 67%）和引荐（+200，占 33%）。变化最大的页面：/docs（+300）和/（+50）。',
    );
    await userEvent.click(
      within(tiles).getByRole('button', { name: '互动率', pressed: false }),
    );
    expect(document.querySelector('[data-change-drivers]')).toBeNull();
  });

  it('reads the other tables as soon as the figures show, and a tab whose table is not there yet waits for it', async () => {
    const fallback = action.getMockImplementation()!;
    let answer!: (value: unknown) => void;
    action.mockImplementation(async (resource: string, name: string) =>
      name === 'websiteTables'
        ? new Promise((resolve) => (answer = resolve))
        : fallback(resource, name),
    );
    const tables = () =>
      action.mock.calls.filter(([, name]) => name === 'websiteTables');
    const { router } = renderPage();
    // Channels come with the figures; nothing waits for the other tables.
    await screen.findByRole('group', { name: '按什么看' });
    expect(document.querySelector('[data-tables-loading]')).toBeNull();
    await waitFor(() => expect(tables()).toHaveLength(1));
    await act(async () => router.navigate('/website?tab=geo'));
    expect(document.querySelector('[data-tables-loading]')).toBeTruthy();
    await act(async () => answer(restOf(report)));
    expect(await screen.findByRole('button', { name: '美国' })).toBeTruthy();
    expect(tables()).toHaveLength(1);
  });

  it('shows a failure of the other tables on their tabs only', async () => {
    const fallback = action.getMockImplementation()!;
    action.mockImplementation(async (resource: string, name: string) =>
      name === 'websiteTables'
        ? Promise.reject(new Error('quota exceeded'))
        : fallback(resource, name),
    );
    const { router } = renderPage('/website?tab=geo');
    expect(await screen.findByText('quota exceeded')).toBeTruthy();
    await act(async () => router.navigate('/website'));
    await screen.findByRole('group', { name: '按什么看' });
    expect(screen.queryByText('quota exceeded')).toBeNull();
    expect(document.querySelector('[data-tables-loading]')).toBeNull();
  });

  it('reads the other tables again when Retry is clicked, without searching a table that is not there', async () => {
    const fallback = action.getMockImplementation()!;
    let fail = true;
    action.mockImplementation(async (resource: string, name: string) =>
      name === 'websiteTables' && fail
        ? Promise.reject(new Error('quota exceeded'))
        : fallback(resource, name),
    );
    renderPage('/website?tab=geo');
    expect(await screen.findByText('quota exceeded')).toBeTruthy();
    // A failed read waits before it is asked again; Retry does not.
    expect(screen.queryByRole('textbox')).toBeNull();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('button', { name: '美国' })).toBeTruthy();
    expect(screen.queryByText('quota exceeded')).toBeNull();
    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('names the pages behind a change only when the other tables cover the same days as the figures', async () => {
    const fallback = action.getMockImplementation()!;
    action.mockImplementation(async (resource: string, name: string) =>
      name === 'websiteTables'
        ? {
            ...restOf(report),
            window: {
              ...report.window,
              start: '2026-10-03',
              end: '2026-10-09',
            },
            refreshing: true,
            savedAt: Date.now() - 60000,
          }
        : fallback(resource, name),
    );
    const { router } = renderPage('/website?tab=geo');
    // The copy of the previous window is shown on the tabs it holds, and said to be there…
    expect(await screen.findByRole('button', { name: '美国' })).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelectorAll('[data-saved-report]')).toHaveLength(1),
    );
    // …not above the figures, which are not a copy, nor on Channels, which come with them.
    await act(async () => router.navigate('/website'));
    await screen.findByRole('group', { name: '按什么看' });
    expect(document.querySelector('[data-saved-report]')).toBeNull();
    const tiles = screen.getByRole('group', { name: '指标' });
    await userEvent.click(
      within(tiles).getByRole('button', { name: '浏览量', pressed: false }),
    );
    expect(document.querySelector('[data-change-drivers]')?.textContent).toBe(
      '浏览量比前一期多了 600，主要来自自然搜索（+400，占 67%）和引荐（+200，占 33%）。',
    );
  });

  it('switches reports and dimensions, and opens a row with its days against the period before', async () => {
    const { router } = renderPage();
    // Traffic acquisition's views are buttons in its toolbar; Geography's a dropdown.
    const by = await screen.findByRole('group', { name: '按什么看' });
    expect(
      within(by).getByRole('button', { name: '渠道', pressed: true }),
    ).toBeTruthy();
    expect(screen.getAllByText('引荐').length).toBeGreaterThan(0);
    await userEvent.click(within(by).getByRole('button', { name: 'AI 助手' }));
    expect(router.state.location.search).toBe('?by=ai');
    const table = screen.getByRole('table');
    expect(within(table).queryByText('google')).toBeNull();
    expect(within(table).getByText('chatgpt.com')).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: '地区' }));
    expect(router.state.location.search).toBe('?tab=geo');
    await userEvent.click(screen.getByRole('button', { name: '美国' }));
    const drawer = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(action).toHaveBeenCalledWith(
        'nrDataViews',
        'websiteRow',
        expect.objectContaining({
          body: expect.objectContaining({
            cutoff: report.cutoff,
            table: 'country',
            dims: { countryId: 'US', country: 'United States' },
          }),
        }),
      ),
    );
    expect(
      within(drawer).getByRole('columnheader', { name: '前一期' }),
    ).toBeTruthy();
    expect(within(drawer).getAllByText('↑ 25%').length).toBeGreaterThan(0);
    await userEvent.click(
      within(drawer).getByRole('button', { name: '关闭详情' }),
    );
    await userEvent.click(screen.getByRole('combobox', { name: '按什么看' }));
    await userEvent.click(await screen.findByRole('option', { name: '城市' }));
    expect(
      screen.getByText('GA4 这次没有返回这张表，稍后刷新再看'),
    ).toBeTruthy();
  });

  it("lists a channel's top sources from its own detail and opens Source / medium for that channel alone", async () => {
    const { router } = renderPage();
    const channelReads = () =>
      action.mock.calls.filter(
        ([, name, o]) =>
          name === 'websiteRow' &&
          (o as { body: RowBody }).body.table === 'channel',
      );
    await userEvent.click(
      within(await screen.findByRole('table')).getByRole('button', {
        name: '引荐',
      }),
    );
    const drawer = await screen.findByRole('dialog');
    const top = drawer.querySelector('[data-top-sources]') as HTMLElement;
    expect(await within(top).findByText('aocr.org')).toBeTruthy();
    expect(within(top).getByText('cn.bing.com')).toBeTruthy();
    // The sources, the figures and the line all come from the detail's own days, a saved copy a day earlier.
    expect(drawer.textContent).toContain('10-03 至 10-09');
    expect(
      within(top).getByText(
        '已列出 3 个来源中的 2 个，占这个渠道 300 次会话中的 224 次',
      ),
    ).toBeTruthy();
    await userEvent.click(
      within(top).getByRole('button', {
        // GA4 has 3, the detail holds 2: the button promises the listed ones.
        name: '在「来源 / 媒介」中查看引荐已列出的 2 个来源',
      }),
    );
    expect(router.state.location.search).toBe(
      '?by=sourceMedium&channel=Referral',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    let table = await screen.findByRole('table');
    expect(within(table).getByText('aocr.org')).toBeTruthy();
    expect(within(table).getByText('cn.bing.com')).toBeTruthy();
    expect(within(table).queryByText('google')).toBeNull();
    expect(screen.getByText('渠道：引荐')).toBeTruthy();
    expect(document.querySelector('[data-sources-partial]')?.textContent).toBe(
      '已列出 3 个来源中的 2 个，占这个渠道 300 次会话中的 224 次',
    );
    expect(channelReads()).toHaveLength(1);
    // The list holds the detail's days, a day before the report's: its hand-off names them, without a share of the
    // site, whose totals cover other days.
    await userEvent.click(
      within(
        within(table).getByText('aocr.org').closest('tr') as HTMLElement,
      ).getByRole('checkbox'),
    );
    const { result } = renderHook(() => useHandOffSources());
    const brief = result.current
      .find((x) => x.playbookId === 'change-research')!
      .draft().brief;
    expect(brief).toContain('10-03 至 10-09');
    expect(brief).toContain('占全站 —');
    // A source of one channel reads those days in that channel.
    await userEvent.click(
      within(table).getByRole('button', { name: /aocr\.org/ }),
    );
    await screen.findByRole('dialog');
    await waitFor(() =>
      expect(action.mock.calls.at(-1)?.[2]).toMatchObject({
        body: {
          range: 'custom',
          from: '2026-10-03',
          to: '2026-10-09',
          table: 'sourceMedium',
          dims: {
            sessionSource: 'aocr.org',
            sessionMedium: 'referral',
            sessionDefaultChannelGroup: 'Referral',
          },
        },
      }),
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: '关闭详情',
      }),
    );
    // Every channel again: GA4's own rows, google / cpc once with GA4's deduplicated users.
    await userEvent.click(screen.getByRole('button', { name: '显示全部渠道' }));
    expect(router.state.location.search).toBe('?by=sourceMedium');
    table = screen.getByRole('table');
    const cpc = within(table).getAllByRole('button', { name: /cpc/ });
    expect(cpc).toHaveLength(1);
    const cells = within(cpc[0].closest('tr')!);
    expect(cells.getByText('50')).toBeTruthy();
    expect(cells.getByText('41')).toBeTruthy();
    expect(document.querySelector('[data-sources-partial]')).toBeNull();
  });

  // The channel's days are the report's: its sources still ask for those dates, not the rolling range, which the server
  // may answer with a saved copy of the day before (re-review 2026-12-18).
  it('a source of a channel list asks for the list’s dates when they are the report’s', async () => {
    const original = action.getMockImplementation()!;
    action.mockImplementation(
      (resource: string, name: string, ...args: unknown[]) => {
        const body = (args[0] as { body?: RowBody } | undefined)?.body;
        if (
          name === 'websiteRow' &&
          body?.table === 'channel' &&
          body.dims.sessionDefaultChannelGroup === 'Direct'
        )
          return Promise.resolve({
            connected: true,
            window: report.window,
            totals: { current: values(40), previous: values(30) },
            sources: [sourceRow('news.example', 'referral', 'Direct', 40)],
            sourceCount: 1,
          });
        return original(resource, name, ...args);
      },
    );
    renderPage('/website?by=sourceMedium&channel=Direct');
    const table = await screen.findByRole('table');
    await userEvent.click(
      within(table).getByRole('button', { name: /news\.example/ }),
    );
    await screen.findByRole('dialog');
    await waitFor(() =>
      expect(action.mock.calls.at(-1)?.[2]).toMatchObject({
        body: {
          range: 'custom',
          from: report.window.start,
          to: report.window.end,
          table: 'sourceMedium',
        },
      }),
    );
  });

  // A source opened from a channel's list shows only the list's days (10-03 to 10-09): a saved copy of other days is
  // not drawn while the new read runs, nor kept when it fails; the figures stay the list row's (aocr.org, 128 sessions).
  it.each(['succeeds', 'fails', 'is refused'])(
    'a source of a channel list shows only the list’s days when its refresh %s',
    async (outcome) => {
      const listDays = {
        start: '2026-10-03',
        end: '2026-10-09',
        days: 7,
        previousStart: '2026-09-26',
        previousEnd: '2026-10-02',
      };
      const original = action.getMockImplementation()!;
      let reads = 0;
      action.mockImplementation(
        (resource: string, name: string, ...args: unknown[]) => {
          const body = (args[0] as { body?: RowBody } | undefined)?.body;
          if (name !== 'websiteRow' || body?.table !== 'sourceMedium')
            return original(resource, name, ...args);
          reads += 1;
          if (reads === 1)
            // Yesterday's copy, answered while the new read runs.
            return Promise.resolve({
              connected: true,
              window: { ...listDays, start: '2026-10-02', end: '2026-10-08' },
              totals: { current: values(12), previous: values(10) },
              daily: days(2, 7, 1),
              previousDaily: days(25, 7, 1),
              savedAt: Date.now() - 86400000,
              refreshing: true,
              cacheExpiresAt: Date.now() + 50,
            });
          if (outcome === 'fails')
            return Promise.reject(new Error('quota exceeded'));
          if (outcome === 'is refused')
            return Promise.resolve({
              connected: true,
              window: { ...listDays, start: '2026-10-02', end: '2026-10-08' },
              totals: { current: values(12), previous: values(10) },
              daily: days(2, 7, 1),
              previousDaily: days(25, 7, 1),
              savedAt: Date.now() - 86400000,
              reason: 'HTTP 429',
              cacheExpiresAt: Date.now() + 60000,
            });
          return Promise.resolve({
            connected: true,
            window: listDays,
            totals: { current: values(25), previous: values(20) },
            daily: days(3, 7, 3),
            previousDaily: days(26, 7, 2),
            cacheExpiresAt: Date.now() + 60000,
          });
        },
      );
      vi.useFakeTimers({ shouldAdvanceTime: true });
      renderPage('/website?by=sourceMedium&channel=Referral');
      const table = await screen.findByRole('table');
      fireEvent.click(within(table).getByRole('button', { name: /aocr\.org/ }));
      const drawer = await screen.findByRole('dialog');
      const figures = () =>
        drawer.querySelector('[data-row-figures] tbody tr')!.textContent;
      const note = () =>
        drawer
          .querySelector('[data-same-days]')
          ?.getAttribute('data-same-days');
      await waitFor(() => expect(reads).toBe(1));
      expect(drawer.textContent).toContain('10-03 至 10-09');
      expect(note()).toBe('loading');
      expect(figures()).toContain('128');
      expect(figures()).not.toContain('12…');
      expect(drawer.querySelector('.nr-chart-box')).toBeNull();
      expect(drawer.textContent).not.toContain('10-02 至 10-08');
      // The copy is read again after GOOGLE_REFRESH_POLL_MS.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(reads).toBeGreaterThan(1);
      if (outcome === 'succeeds') {
        await waitFor(() => expect(figures()).toContain('25'));
        expect(note()).toBeUndefined();
        expect(drawer.querySelector('.nr-chart-box')).not.toBeNull();
      } else {
        await waitFor(() => expect(note()).toBe('failed'));
        expect(figures()).toContain('128');
        expect(figures()).not.toContain('12—');
        expect(drawer.querySelector('.nr-chart-box')).toBeNull();
        expect(drawer.textContent).toContain(
          '没能读取 10-03 至 10-09 的每日趋势，表中数字来自列表，稍后刷新再看。',
        );
      }
    },
  );

  it('opens a bookmarked channel filter, and says when GA4 left the channel’s sources out', async () => {
    renderPage('/website?by=sourceMedium&channel=Email');
    expect(
      await screen.findByText('GA4 这次没有返回这个渠道的来源，稍后刷新再看'),
    ).toBeTruthy();
    expect(screen.getByText('渠道：电子邮件')).toBeTruthy();
    cleanup();
    renderPage('/website?by=sourceMedium&channel=Referral');
    expect(
      within(await screen.findByRole('table')).getByText('aocr.org'),
    ).toBeTruthy();
  });

  it('lists pages with their search queries', async () => {
    renderPage('/website?tab=pages');
    expect(await screen.findByText('/docs')).toBeTruthy();
    expect(screen.getByText('Docs')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /\/docs/ }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('nocobase docs')).toBeTruthy();
  });

  it('reads in English, naming the reports GA4 left out', async () => {
    act(() => setDictionary(english));
    renderPage();
    const tiles = await screen.findByRole('group', { name: 'Metrics' });
    expect(within(tiles).getByText('Active users')).toBeTruthy();
    expect(within(tiles).getByText('1 min 42 s')).toBeTruthy();
    expect(
      within(
        screen
          .getByRole('heading', { name: 'Channel' })
          .closest('[data-slot=card]') as HTMLElement,
      ).getByText('AI assistant'),
    ).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: 'Traffic acquisition' }),
    ).toBeTruthy();
    expect(await screen.findByText('Views today')).toBeTruthy();
    await userEvent.click(
      screen.getByRole('button', { name: 'About the data' }),
    );
    expect(await screen.findByText("GA4 didn't return: City")).toBeTruthy();
    // A figure's ⓘ explains it in the page's language, and opening it does not pick the line.
    await userEvent.click(
      within(tiles).getByRole('button', { name: 'What is Active users' }),
    );
    expect(
      await screen.findByText(
        'People who visited in the selected period (deduplicated by GA4: a person counts once however often they came).',
      ),
    ).toBeTruthy();
    expect(
      within(tiles)
        .getByRole('button', { name: 'Active users' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    await userEvent.click(
      within(tiles).getByRole('button', { name: 'What is Sessions' }),
    );
    expect(
      within(tiles)
        .getByRole('button', { name: 'Sessions' })
        .getAttribute('aria-pressed'),
    ).toBe('false');
  });
  it('passes restored custom dates to the report and its row detail', async () => {
    renderPage('/website?days=custom&from=2026-09-01&to=2026-09-07');
    await screen.findByRole('group', { name: '按什么看' });
    expect(action).toHaveBeenCalledWith(
      'nrDataViews',
      'website',
      expect.objectContaining({
        body: expect.objectContaining({
          range: 'custom',
          from: '2026-09-01',
          to: '2026-09-07',
        }),
      }),
    );
    await userEvent.click(screen.getByRole('tab', { name: '地区' }));
    await userEvent.click(screen.getByRole('button', { name: '美国' }));
    await screen.findByRole('dialog');
    await waitFor(() =>
      expect(action).toHaveBeenCalledWith(
        'nrDataViews',
        'websiteRow',
        expect.objectContaining({
          body: expect.objectContaining({
            range: 'custom',
            from: '2026-09-01',
            to: '2026-09-07',
          }),
        }),
      ),
    );
  });
  it('starts a newly selected metric with every series visible', async () => {
    renderPage();
    await screen.findByRole('group', { name: '指标' });
    const chart = document.querySelector('[data-website-chart]') as HTMLElement;
    const legend = within(chart).getAllByRole('listitem');
    expect(legend.length).toBeGreaterThanOrEqual(2);
    const buttons = legend.map((item) => within(item).getByRole('button'));
    for (const button of buttons) await userEvent.click(button);
    expect(
      buttons.every(
        (button) => button.getAttribute('aria-pressed') === 'false',
      ),
    ).toBe(true);
    await userEvent.click(
      within(
        document.querySelector('[data-metric=views]') as HTMLElement,
      ).getByRole('button', { name: '浏览量' }),
    );
    const next = document.querySelector(
      '[data-website-chart="views"]',
    ) as HTMLElement;
    const visible = within(next)
      .getAllByRole('listitem')
      .map((item) => within(item).getByRole('button'));
    expect(visible.length).toBeGreaterThanOrEqual(2);
    expect(
      visible.every((button) => button.getAttribute('aria-pressed') === 'true'),
    ).toBe(true);
  });
});
