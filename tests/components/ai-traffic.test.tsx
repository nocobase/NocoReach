import type { ReactElement } from 'react';
// AI Search › AI traffic (client/pages/ai-traffic.tsx), the page's first tab since 2026-12-18, with the server's answer
// stubbed: it opens without a tab in the URL and without DataForSEO, shows the figures against the site, each AI's
// share, AI against the other channels and the tables, and an AI's row opens its sources and landing pages.
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import english from '../../shared/i18n/en.json';
import { setDictionary } from '../../client/i18n';
import AiSearch from '../../client/pages/ai-search';
import { WorkspaceCacheProvider } from '../../client/pages/workspace-cache';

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
vi.mock('../../client/pages/hand-off-bar', () => ({ HandOffBar: () => null }));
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

const figures = (sessions: number, keyEvents: number) => ({
  sessions,
  users: Math.round(sessions * 0.9),
  engaged: Math.round(sessions * 0.6),
  keyEvents,
});
const traffic = {
  connected: true,
  cutoff: '2026-12-16',
  settledThrough: '2026-12-14',
  window: {
    start: '2025-12-17',
    end: '2026-12-16',
    days: 365,
    previousStart: '2024-12-17',
    previousEnd: '2025-12-16',
  },
  grain: 'month',
  totals: { current: figures(1500, 90), previous: figures(1000, 60) },
  site: {
    current: { sessions: 100000, engaged: 50000, keyEvents: 3000 },
    previous: { sessions: 90000, engaged: 45000, keyEvents: 2500 },
  },
  providers: [
    {
      name: 'ChatGPT',
      ...figures(1000, 70),
      previousSessions: 700,
      sources: [
        { source: 'chatgpt.com', medium: 'ai-assistant', sessions: 600 },
        { source: 'chatgpt.com', medium: 'referral', sessions: 400 },
      ],
    },
    {
      name: 'Doubao',
      ...figures(400, 15),
      previousSessions: 0,
      sources: [
        { source: 'www.doubao.com', medium: 'referral', sessions: 400 },
      ],
    },
    {
      name: 'Perplexity',
      ...figures(100, 5),
      previousSessions: 300,
      sources: [{ source: 'perplexity.ai', medium: 'referral', sessions: 100 }],
    },
  ],
  trend: [
    {
      period: '2025-12',
      start: '2025-12-17',
      end: '2025-12-31',
      values: { ChatGPT: 40 },
    },
    {
      period: '2026-01',
      start: '2026-01-01',
      end: '2026-01-31',
      values: { ChatGPT: 80, Perplexity: 30 },
    },
    {
      period: '2026-02',
      start: '2026-02-01',
      end: '2026-02-28',
      values: { ChatGPT: 90, Doubao: 50 },
    },
  ],
  channels: [
    { channel: 'Organic Search', sessions: 60000 },
    { channel: 'Direct', sessions: 30000 },
    { channel: 'Referral', sessions: 8500 },
    { channel: 'AI', sessions: 1500, ai: true },
  ],
  landing: [
    {
      page: '/cn',
      sessions: 500,
      keyEvents: 20,
      providers: [
        { name: 'Doubao', sessions: 300 },
        { name: 'ChatGPT', sessions: 200 },
      ],
    },
    {
      page: '/pricing',
      sessions: 300,
      keyEvents: 30,
      providers: [{ name: 'ChatGPT', sessions: 300 }],
    },
  ],
  countries: [
    {
      id: 'US',
      name: 'United States',
      sessions: 800,
      siteSessions: 40000,
      providers: [{ name: 'ChatGPT', sessions: 800 }],
    },
  ],
  missing: [],
  complete: true,
};

function renderPage(path = '/ai-search') {
  const router = createMemoryRouter(
    [
      {
        element: (
          <WorkspaceCacheProvider>
            <Outlet />
          </WorkspaceCacheProvider>
        ),
        children: [{ path: '/ai-search', element: <AiSearch /> }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('AI Search › AI traffic', () => {
  beforeEach(() => {
    sessionStorage.clear();
    action.mockImplementation(async (resource: string, name: string) => {
      if (resource === 'nrDataViews' && name === 'aiTraffic') return traffic;
      // DataForSEO is not connected: the other tabs ask to connect it.
      if (resource === 'nrKeywords' && name === 'status')
        return { configured: false, verifiedAt: null, monthlyBudgetUsd: 5 };
      if (resource === 'nrAiSearch' && name === 'list') return [];
      return {};
    });
  });
  afterEach(() => {
    action.mockReset();
    cleanup();
    act(() => setDictionary(null));
  });

  it('opens first, without DataForSEO, on the last 12 months', async () => {
    renderPage();
    const tabs = screen.getAllByRole('tab');
    expect(tabs[0]).toHaveTextContent('AI 流量');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    await screen.findByText('AI 带来的会话');
    expect(screen.queryByText('先接入 DataForSEO')).toBeNull();
    const call = action.mock.calls.find(([, name]) => name === 'aiTraffic');
    expect(call?.[2]).toMatchObject({
      body: { projectId: 1, range: '12m', acceptSaved: true },
    });
  });

  it('shows the figures against the site, each AI with its Chinese name, and AI among the channels', async () => {
    renderPage();
    const tiles = await screen.findByRole('group', { name: '指标' });
    const tile = (key: string) =>
      tiles.querySelector(`[data-ai-figure='${key}']`) as HTMLElement;
    expect(tile('sessions')).toHaveTextContent('1,500');
    expect(tile('sessions')).toHaveTextContent('50%');
    expect(tile('share')).toHaveTextContent('1.5%');
    expect(tile('share')).toHaveTextContent('相当于自然搜索的 2.5%');
    expect(tile('engagement')).toHaveTextContent('全站 50.0%');
    expect(tile('keyEvents')).toHaveTextContent('占全站关键事件的 3.0%');
    expect(screen.getByText('每月 AI 带来的会话')).toBeInTheDocument();
    const share = document.querySelector('[data-ai-share]') as HTMLElement;
    expect(
      within(share)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['ChatGPT66.7%', '豆包26.7%', 'Perplexity6.7%']);
    const channels = document.querySelector(
      '[data-ai-channels]',
    ) as HTMLElement;
    expect(within(channels).getByText('AI')).toBeInTheDocument();
    expect(within(channels).getByText('自然搜索')).toBeInTheDocument();
  });

  it('lists the AIs, landing pages and regions; an AI opens its sources and pages', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('AI 带来的会话');
    const table = document.querySelector('[data-ai-table]') as HTMLElement;
    expect(
      within(table).getByRole('tab', { name: 'AI 平台 3' }),
    ).toBeInTheDocument();
    expect(within(table).getByText('新出现')).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: '豆包' }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('豆包')).toBeInTheDocument();
    expect(drawer.querySelector('[data-ai-drawer-sources]')).toHaveTextContent(
      'www.doubao.com / referral400',
    );
    expect(drawer.querySelector('[data-ai-drawer-pages]')).toHaveTextContent(
      '/cn300',
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(within(table).getByRole('tab', { name: '着陆页 2' }));
    expect(within(table).getByRole('link', { name: '/cn' })).toHaveAttribute(
      'href',
      'https://x.com/cn',
    );
    expect(within(table).getByText('豆包、ChatGPT')).toBeInTheDocument();
    await user.click(within(table).getByRole('tab', { name: '国家/地区 1' }));
    expect(within(table).getByText('2.0%')).toBeInTheDocument();
  });

  it('keeps the other tabs on DataForSEO, and their links on Questions', async () => {
    const user = userEvent.setup();
    const router = renderPage();
    await screen.findByText('AI 带来的会话');
    await user.click(screen.getByRole('tab', { name: '问题' }));
    expect(router.state.location.search).toBe('?tab=questions');
    await screen.findByText('先接入 DataForSEO');
  });

  it('asks to connect GA4 before there is any', async () => {
    action.mockImplementation(async (resource: string, name: string) =>
      resource === 'nrDataViews' && name === 'aiTraffic'
        ? { connected: true, cutoff: null }
        : { configured: false, verifiedAt: null, monthlyBudgetUsd: 5 },
    );
    act(() => setDictionary(english));
    renderPage();
    await screen.findByText(
      'Once GA4 is connected, the visits AI brings to the site show up here',
    );
    expect(
      screen.getByRole('button', { name: 'Connect GA4' }),
    ).toBeInTheDocument();
  });
});
