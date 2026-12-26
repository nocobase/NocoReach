import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DataHealth } from '../../server/nocoreach/data-health.js';

const now = '2026-10-02T10:00:00.000Z';
const at = '2026-10-02T09:00:00.000Z';
const previous = '2026-10-02T02:00:00.000Z';
const ids = [
  'gsc',
  'ga4',
  'site',
  'github',
  'github-traffic',
  'repo',
  'discourse',
  'packages',
  'hackernews',
  'youtube',
  'bilibili',
  'reddit',
  'trends',
  'competitors',
  'x',
  'discord',
  'slack',
  'rank',
  'daily-analysis',
];

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse(now), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

function sources(phase: 'first' | 'mixed' | 'recovered') {
  const first = phase === 'first',
    mixed = phase === 'mixed';
  const success = first ? null : mixed ? previous : at;
  const last = first
    ? null
    : {
        at,
        ok: !mixed,
        lastSuccessAt: success,
        errors: mixed ? ['timeout'] : [],
      };
  const partial = mixed
    ? { at, ok: true, errors: ['partial'], lastSuccessAt: at }
    : last;
  const runs = new Set(['1']);
  const state = (value: unknown) => ({ runs, state: async () => value });
  const terms = ['term'];
  const channel = { status: 'active', channels: [] };
  const check = { at, repo: 'ok', branch: 'ok' };
  return new DataHealth({
    link: async () => ({
      get: (key: string) =>
        ['ga4PropertyId', 'gscSiteUrl'].includes(key) ? 'selected' : null,
    }),
    env: () => true,
    sync: {
      status: async () => ({
        lastSyncAt: success,
        scheduleEnabled: true,
        coverage: [],
        jobs: mixed
          ? [
              { source: 'gsc', status: 'retrying', updatedAt: at },
              {
                source: 'ga4',
                status: 'failed',
                errorCode: 'invalid_grant',
                finishedAt: at,
              },
            ]
          : [],
      }),
    },
    siteContent: {
      brief: async () => ({
        sites: [{ confirmedAt: previous }],
        refresh: last,
        pages: 1,
        fetched: 0,
      }),
    },
    github: state({ repo: 'org/lib', token: {}, lastSync: partial }),
    taskExecution: {
      agents: {
        doc: async () => ({
          repos: first
            ? [{}]
            : mixed
              ? [
                  { check: { ...check, at: previous } },
                  {
                    repo: 'org/site',
                    baseBranch: 'main',
                    check: { ...check, branch: 'missing' },
                  },
                ]
              : [{ check }],
        }),
      },
    },
    community: state({ origin: 'https://example.org', lastSync: last }),
    packages: state({ packages: [{ name: 'lib' }], lastSync: partial }),
    hackernews: state({ terms, lastSync: last }),
    youtube: {
      status: async () => ({
        terms,
        configured: true,
        dataforseo: true,
        syncing: first,
        lastSync: partial,
        repeatedMisses: [],
        total: 0,
      }),
    },
    bilibili: {
      status: async () => ({
        terms,
        connected: true,
        checking: first,
        verifiedAt: success,
        lastRun: mixed
          ? { ...last, partial: true, errorCode: 'timeout' }
          : last,
        total: 0,
      }),
    },
    reddit: state({ terms, lastRun: last, dataThrough: '2026-09-29' }),
    trends: state({
      terms,
      lastRun: mixed ? { ...last, uncertain: true } : last,
      latest: { at: success },
    }),
    competitors: {
      ...state({
        list: [{ name: 'example' }],
        lastRun: mixed ? { ...last, configError: true } : last,
        track: first ? {} : { example: { checkedAt: previous } },
      }),
      checking: first,
    },
    xSource: state({ terms, lastRun: last, cap: 5 }),
    chat: state({
      discord: channel,
      slack: channel,
      lastRun: last,
      lastRuns: { slack: partial },
    }),
    rankTracking: state({
      keywords: [{}],
      lastRun: last,
      checks: success ? { term: [{ at: success }] } : {},
    }),
    analysis: {
      status: async () => ({
        running: first,
        last,
        schedule: { enabled: true, cron: '0 11 * * *', timezone: 'UTC' },
      }),
    },
  });
}

test('first reads keep source order within pending and use site confirmation as success', async () => {
  const { checkedAt, items } = await sources('first').list('1');
  expect(checkedAt).toBe(now);
  expect(items.map((i) => [i.id, i.state, i.lastSuccessAt])).toEqual([
    ...ids.filter((id) => id !== 'site').map((id) => [id, 'pending', null]),
    ['site', 'healthy', previous],
  ]);
  expect(items.find((i) => i.id === 'site').nextSyncAt).toBe(now);
  expect(items.find((i) => i.id === 'discourse').messageText.key).toBe(
    'dataHealth.firstSyncRunning',
  );
});

test('mixed results preserve source-specific success times, remedies and stable severity order', async () => {
  const { items } = await sources('mixed').list('1');
  expect(items.map((i) => [i.id, i.state, i.lastSuccessAt, i.fix])).toEqual([
    ['repo', 'failing', previous, 'settings'],
    ['x', 'failing', null, 'retry'],
    ['discord', 'failing', null, 'retry'],
    ['gsc', 'warning', previous, 'wait'],
    ['ga4', 'warning', previous, 'settings'],
    ['site', 'warning', previous, 'retry'],
    ['github', 'warning', at, 'retry'],
    ['discourse', 'warning', previous, 'retry'],
    ['packages', 'warning', at, 'retry'],
    ['hackernews', 'warning', previous, 'retry'],
    ['youtube', 'warning', at, 'retry'],
    ['bilibili', 'warning', previous, 'retry'],
    ['reddit', 'warning', previous, 'retry'],
    ['trends', 'warning', previous, 'verify'],
    ['competitors', 'warning', previous, 'settings'],
    ['slack', 'warning', at, 'retry'],
    ['rank', 'warning', previous, 'retry'],
    ['daily-analysis', 'warning', previous, 'retry'],
    ['github-traffic', 'healthy', at, undefined],
  ]);
  const row = (id: string) => items.find((i) => i.id === id);
  expect(row('reddit')).toMatchObject({
    dataThrough: '2026-09-29',
    nextSyncAt: null,
  });
  expect(row('discord').retry.body).toEqual({ platform: 'discord' });
  expect(row('trends').retry.action).toBe('retry');
  expect(row('bilibili').messageText.key).toBe('dataHealth.partialUpdate');
  expect(row('site').nextSyncAt).toBe('2026-10-02T09:15:00.000Z');
});

test('recovery clears fixes and restores source order and normal schedules', async () => {
  const { items } = await sources('recovered').list('1');
  expect(items.map((i) => [i.id, i.state, i.lastSuccessAt, i.fix])).toEqual(
    ids.map((id) => [id, 'healthy', at, undefined]),
  );
  expect(items.find((i) => i.id === 'reddit').nextSyncAt).toBe(
    '2026-10-09T09:00:00.000Z',
  );
  expect(items.find((i) => i.id === 'daily-analysis').nextSyncAt).toBe(
    '2026-10-02T11:00:00.000Z',
  );
});

test('keyword-only trends retry the uncertain keyword but schedule from the most recent run', async () => {
  const trends = {
    state: async () => ({
      keywords: [
        {
          id: 'old',
          lastRun: {
            at: previous,
            ok: false,
            errors: ['timeout'],
            uncertain: true,
          },
        },
        { id: 'new', lastRun: { at, ok: true }, latest: { at } },
      ],
    }),
  };
  const { items } = await new DataHealth({ trends }).list('1');
  expect(items).toMatchObject([
    {
      id: 'trends',
      state: 'warning',
      fix: 'verify',
      lastSuccessAt: at,
      nextSyncAt: '2026-10-09T09:00:00.000Z',
      retry: { body: { keywordId: 'old' } },
    },
  ]);
});
