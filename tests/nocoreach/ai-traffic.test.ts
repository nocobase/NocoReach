// @ts-nocheck
// AI Search › AI traffic: which GA4 sources are an AI's (ai-providers.ts) and the tab's data from GA4's rows
// (ai-traffic.ts), read through WebsiteReport against canned GA4 Data API responses.
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  AI_ROWS_FILTER,
  aiProviderOf,
  providerOf,
} from '../../server/nocoreach/ai-providers.js';
import {
  aiTrafficOf,
  aiTrafficRequests,
  periodsOf,
} from '../../server/nocoreach/ai-traffic.js';
import { WebsiteReport } from '../../server/nocoreach/website-report.js';
import { windowFor } from '../../server/nocoreach/data-views.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('which sources are an AI', () => {
  test('a known AI by its site or the utm_source it adds, as a whole name only', () => {
    expect(providerOf('chatgpt.com', 'referral')).toBe('ChatGPT');
    expect(providerOf('chatgpt.com', 'ai-assistant')).toBe('ChatGPT');
    expect(providerOf('openai', '(not set)')).toBe('ChatGPT');
    expect(providerOf('perplexity.ai', 'referral')).toBe('Perplexity');
    expect(providerOf('gemini.google.com', 'referral')).toBe('Gemini');
    expect(providerOf('copilot.microsoft.com', 'referral')).toBe(
      'Microsoft Copilot',
    );
    expect(providerOf('www.doubao.com', 'referral')).toBe('Doubao');
    expect(providerOf('yuanbao.tencent.com', 'referral')).toBe('Yuanbao');
    expect(providerOf('yiyan.baidu.com', 'referral')).toBe('ERNIE');
    expect(providerOf('metaso.cn', 'referral')).toBe('Metaso');
    expect(providerOf('chatglm.cn', 'referral')).toBe('Zhipu Qingyan');
    expect(providerOf('you.com', 'referral')).toBe('You.com');
    // Production tagged this site You.com before 2026-12-18.
    expect(providerOf('gh-bs.alayou.com', 'referral')).toBeNull();
    expect(aiProviderOf('mychatgpt-clone.io referral')).toBeNull();
    expect(aiProviderOf('notkimi.com referral')).toBeNull();
  });

  test('Brave Search and Kagi count as search; an unknown source GA4 files as an AI assistant counts under its name', () => {
    expect(providerOf('search.brave.com', 'referral')).toBeNull();
    expect(providerOf('kagi.com', 'referral')).toBeNull();
    expect(providerOf('google', 'organic')).toBeNull();
    expect(providerOf('newai.example', 'ai-assistant')).toBe('newai.example');
    expect(providerOf('', 'ai-assistant')).toBeNull();
  });

  test("GA4's filter is RE2: no lookbehind, and it keeps every row a term is in", () => {
    const values = AI_ROWS_FILTER.orGroup.expressions.map(
      (e) => e.filter.stringFilter.value,
    );
    for (const v of values) expect(v).not.toMatch(/\(\?<[!=]/);
    const kept = (source: string, medium: string) =>
      new RegExp(values[0], 'i').test(source) ||
      new RegExp(values[1], 'i').test(medium);
    expect(kept('gh-bs.alayou.com', 'referral')).toBe(true);
    expect(kept('newai.example', 'ai-assistant')).toBe(true);
    expect(kept('google', 'organic')).toBe(false);
  });
});

describe('the window', () => {
  test('twelve months are drawn by month, each cut to the days inside the window', () => {
    const w = windowFor('2026-12-16', '12m');
    const periods = periodsOf(w);
    expect(periods).toHaveLength(13);
    expect(periods[0]).toEqual({
      period: '2025-12',
      start: '2025-12-17',
      end: '2025-12-31',
    });
    expect(periods[1]).toEqual({
      period: '2026-01',
      start: '2026-01-01',
      end: '2026-01-31',
    });
    expect(periods.at(-1)).toEqual({
      period: '2026-12',
      start: '2026-12-01',
      end: '2026-12-16',
    });
    expect(aiTrafficRequests(w)[3].dimensions.map((d) => d.name)[0]).toBe(
      'yearMonth',
    );
  });

  test('28 days are drawn by day; the whole period reads no period before it', () => {
    const w = windowFor('2026-12-16', '28');
    expect(periodsOf(w)).toHaveLength(28);
    const requests = aiTrafficRequests(w);
    expect(requests).toHaveLength(7);
    expect(requests[3].dimensions[0].name).toBe('date');
    expect(requests[1].dateRanges.map((r) => r.name)).toEqual([
      'current',
      'previous',
    ]);
    const all = windowFor('2026-12-16', 'all', null, null, '2025-01-01');
    expect(aiTrafficRequests(all)[1].dateRanges).toEqual([
      { startDate: '2025-01-01', endDate: '2026-12-16' },
    ]);
  });
});

describe('the tab’s data', () => {
  const w = windowFor('2026-12-16', '12m');
  const rows = (
    dateRange: string | undefined,
    list: [string, string, string, number, number?, number?, number?][],
  ) =>
    list.map(
      ([channel, source, medium, sessions, users, engaged, keyEvents]) => ({
        sessionDefaultChannelGroup: channel,
        sessionSource: source,
        sessionMedium: medium,
        sessions,
        activeUsers: users ?? sessions,
        engagedSessions: engaged ?? 0,
        keyEvents: keyEvents ?? 0,
        ...(dateRange ? { dateRange } : {}),
      }),
    );
  const reports = () => [
    [
      {
        dateRange: 'current',
        sessions: 10000,
        engagedSessions: 5000,
        keyEvents: 400,
      },
      {
        dateRange: 'previous',
        sessions: 9000,
        engagedSessions: 4000,
        keyEvents: 300,
      },
    ],
    [
      ...rows('current', [
        ['Referral', 'chatgpt.com', 'referral', 60, 50, 40, 5],
        ['AI Assistant', 'chatgpt.com', 'ai-assistant', 40, 35, 30, 3],
        ['Referral', 'www.doubao.com', 'referral', 30, 30, 10, 1],
        ['Referral', 'gh-bs.alayou.com', 'referral', 500],
        ['AI Assistant', 'newai.example', 'ai-assistant', 2, 2, 1, 0],
      ]),
      ...rows('previous', [
        ['Referral', 'chatgpt.com', 'referral', 80],
        ['Referral', 'perplexity.ai', 'referral', 20],
      ]),
    ],
    [
      { sessionDefaultChannelGroup: 'Organic Search', sessions: 6000 },
      { sessionDefaultChannelGroup: 'Referral', sessions: 1590 },
      { sessionDefaultChannelGroup: 'AI Assistant', sessions: 42 },
    ],
    [
      {
        yearMonth: '202512',
        sessionSource: 'chatgpt.com',
        sessionMedium: 'referral',
        sessions: 10,
      },
      {
        yearMonth: '202606',
        sessionSource: 'chatgpt.com',
        sessionMedium: 'referral',
        sessions: 50,
      },
      {
        yearMonth: '202606',
        sessionSource: 'chatgpt.com',
        sessionMedium: 'ai-assistant',
        sessions: 25,
      },
      {
        yearMonth: '202611',
        sessionSource: 'www.doubao.com',
        sessionMedium: 'referral',
        sessions: 30,
      },
      {
        yearMonth: '202611',
        sessionSource: 'gh-bs.alayou.com',
        sessionMedium: 'referral',
        sessions: 500,
      },
    ],
    [
      {
        landingPagePlusQueryString: '/cn',
        sessionSource: 'chatgpt.com',
        sessionMedium: 'referral',
        sessions: 20,
        keyEvents: 2,
      },
      {
        landingPagePlusQueryString: '/cn/?utm_source=chatgpt.com',
        sessionSource: 'chatgpt.com',
        sessionMedium: 'ai-assistant',
        sessions: 15,
        keyEvents: 1,
      },
      {
        landingPagePlusQueryString: '/cn/',
        sessionSource: 'www.doubao.com',
        sessionMedium: 'referral',
        sessions: 25,
        keyEvents: 0,
      },
      {
        landingPagePlusQueryString: '/pricing',
        sessionSource: 'chatgpt.com',
        sessionMedium: 'referral',
        sessions: 40,
        keyEvents: 4,
      },
    ],
    [
      {
        countryId: 'CN',
        country: 'China',
        sessionSource: 'www.doubao.com',
        sessionMedium: 'referral',
        sessions: 30,
      },
      {
        countryId: 'US',
        country: 'United States',
        sessionSource: 'chatgpt.com',
        sessionMedium: 'referral',
        sessions: 70,
      },
      {
        countryId: 'US',
        country: 'United States',
        sessionSource: 'chatgpt.com',
        sessionMedium: 'ai-assistant',
        sessions: 30,
      },
    ],
    [
      { countryId: 'US', country: 'United States', sessions: 2000 },
      { countryId: 'CN', country: 'China', sessions: 3000 },
    ],
  ];

  test('one row per AI, its sources added up, against the site and the period before', () => {
    const v = aiTrafficOf(w, reports());
    expect(v.grain).toBe('month');
    expect(v.complete).toBe(true);
    expect(
      v.providers.map((p) => [p.name, p.sessions, p.previousSessions]),
    ).toEqual([
      ['ChatGPT', 100, 80],
      ['Doubao', 30, 0],
      ['newai.example', 2, 0],
    ]);
    expect(v.providers[0]).toMatchObject({
      users: 85,
      engaged: 70,
      keyEvents: 8,
    });
    expect(v.providers[0].sources).toEqual([
      { source: 'chatgpt.com', medium: 'referral', sessions: 60 },
      { source: 'chatgpt.com', medium: 'ai-assistant', sessions: 40 },
    ]);
    expect(v.totals.current.sessions).toBe(132);
    expect(v.totals.previous.sessions).toBe(100);
    expect(v.site.current).toEqual({
      sessions: 10000,
      engaged: 5000,
      keyEvents: 400,
    });
  });

  test('AI as a channel of its own, taken out of the channels GA4 put it in', () => {
    const v = aiTrafficOf(w, reports());
    expect(v.channels).toEqual([
      { channel: 'Organic Search', sessions: 6000 },
      { channel: 'Referral', sessions: 1500 },
      { channel: 'AI', sessions: 132, ai: true },
    ]);
  });

  test('months of the window with each AI, pages by path, regions against their own sessions', () => {
    const v = aiTrafficOf(w, reports());
    expect(v.trend).toHaveLength(13);
    expect(v.trend[0]).toMatchObject({
      period: '2025-12',
      values: { ChatGPT: 10 },
    });
    expect(v.trend.find((p) => p.period === '2026-06').values).toEqual({
      ChatGPT: 75,
    });
    expect(v.trend.find((p) => p.period === '2026-11').values).toEqual({
      Doubao: 30,
    });
    expect(v.trend.find((p) => p.period === '2026-03').values).toEqual({});
    expect(v.landing.map((l) => [l.page, l.sessions, l.keyEvents])).toEqual([
      ['/cn', 60, 3],
      ['/pricing', 40, 4],
    ]);
    expect(v.landing[0].providers).toEqual([
      { name: 'ChatGPT', sessions: 35 },
      { name: 'Doubao', sessions: 25 },
    ]);
    expect(v.countries.map((c) => [c.id, c.sessions, c.siteSessions])).toEqual([
      ['US', 100, 2000],
      ['CN', 30, 3000],
    ]);
  });

  test('a part GA4 refused is named and left empty', () => {
    const r = reports();
    r[4] = null;
    r[6] = null;
    const v = aiTrafficOf(w, r);
    expect(v.missing).toEqual(['landing', 'countrySessions']);
    expect(v.complete).toBe(false);
    expect(v.landing).toBeNull();
    expect(v.countries[0].siteSessions).toBeNull();
  });

  test('the whole period has no period before it', () => {
    const all = windowFor('2026-12-16', 'all', null, null, '2025-01-01');
    const r = reports();
    r[0] = [r[0][0]].map(({ dateRange, ...x }) => x);
    r[1] = r[1]
      .filter((x) => x.dateRange === 'current')
      .map(({ dateRange, ...x }) => x);
    const v = aiTrafficOf(all, r);
    expect(v.totals.previous).toBeNull();
    expect(v.site.previous).toBeNull();
    expect(v.providers[0].previousSessions).toBeNull();
    expect(v.totals.current.sessions).toBe(132);
  });
});

test('WebsiteReport reads the seven reports in one round and keeps the answer', async () => {
  const report = (
    dims: string[],
    metrics: string[],
    list: [string[], number[]][],
  ) => ({
    dimensionHeaders: dims.map((name) => ({ name })),
    metricHeaders: metrics.map((name) => ({ name })),
    rows: list.map(([d, m]) => ({
      dimensionValues: d.map((value) => ({ value })),
      metricValues: m.map((v) => ({ value: String(v) })),
    })),
  });
  const calls = [];
  const g = new WebsiteReport({
    token: async () => 't',
    app: { logger: { warn: () => {} } },
  });
  g.timeZone = async () => 'UTC';
  g.post = async (_id, _property, method, body) => {
    calls.push({ method, body });
    return {
      reports: body.requests.map((r) => {
        const dims = r.dimensions.map((d) => d.name),
          metrics = r.metrics.map((m) => m.name),
          named = r.dateRanges.length > 1;
        if (dims[0] === 'sessionDefaultChannelGroup' && dims.length === 3)
          return report([...dims, 'dateRange'], metrics, [
            [
              ['Referral', 'chatgpt.com', 'referral', 'current'],
              [9, 8, 6, 1],
            ],
            [
              ['Referral', 'chatgpt.com', 'referral', 'previous'],
              [5, 5, 3, 0],
            ],
          ]);
        if (!dims.length)
          return report(named ? ['dateRange'] : [], metrics, [
            [named ? ['current'] : [], [100, 50, 4]],
          ]);
        return report(dims, metrics, []);
      }),
    };
  };
  const w = windowFor('2026-12-16', '28');
  const v = await g.aiTraffic('1', '123', w, {
    cutoff: '2026-12-16',
    settledThrough: '2026-12-14',
  });
  expect(calls.map((c) => c.body.requests.length)).toEqual([5, 2]);
  expect(v.providers).toEqual([
    expect.objectContaining({
      name: 'ChatGPT',
      sessions: 9,
      previousSessions: 5,
    }),
  ]);
  expect(v.window).toEqual(w);
  expect(v.settledThrough).toBe('2026-12-14');
  await g.aiTraffic('1', '123', w, {
    cutoff: '2026-12-16',
    settledThrough: '2026-12-14',
  });
  expect(calls).toHaveLength(2);
});
