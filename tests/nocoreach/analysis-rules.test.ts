import { systemMessageKey } from '../../shared/i18n/messages';
// @ts-nocheck
// Ported from the classic NocoReach unit tests (tests/unit/analysis-rules.test.cjs) with node:test replaced by vitest.
import { test, vi } from 'vitest';
vi.setConfig({ testTimeout: 60000 });
import assert from 'node:assert/strict';
import en from '../../shared/i18n/en.json';
import {
  RULES,
  ruleOf,
  normalize,
  resolver,
  AnalysisRules,
} from '../../server/nocoreach/analysis-rules.js';
import { computeAll } from '../../server/nocoreach/signals.js';
import { withRules, SYSTEM } from '../../server/nocoreach/daily-analysis.js';

test('every registered signal prefix resolves to its rule', () => {
  assert.equal(new Set(RULES.map((r) => r.id)).size, RULES.length);
  for (const rule of RULES) {
    assert.ok(rule.match.length, rule.id);
    for (const prefix of rule.match)
      assert.equal(ruleOf(prefix), rule.id, prefix);
  }
  assert.equal(ruleOf('unknown:example'), null);
  assert.equal(resolver({}).on('unknown'), false);
});

function signalInputs(date: string) {
  const now = Date.parse(date);
  const day = (ago: number) =>
    new Date(now - ago * 86400000).toISOString().slice(0, 10);
  const recent = day(2),
    retainedFrom = day(60);
  const list = <T>(count: number, make: (i: number) => T) =>
    Array.from({ length: count }, (_, i) => make(i));
  const daily = <T>(make: (ago: number) => T) =>
    Object.fromEntries(list(56, (i) => [day(i + 1), make(i + 1)]));
  const history = list(56, (i) => {
    const count = i < 28 ? 500 : 100;
    return {
      date: day(i + 1),
      clicks: count,
      impressions: count * 10,
      views: count,
      sessions: count,
      conversions: count,
    };
  });
  const url = 'https://example.com/docs';
  const points = list(8, (i) => (i < 4 ? 10 : 90));
  const trend = {
    risingSeen: { atlas: recent },
    latest: {
      terms: ['cms'],
      at: recent,
      rising: [{ query: 'atlas', value: 500 }],
      points: points.map((value) => ({ value, values: [value] })),
    },
  };
  const platforms = ['discord', 'slack'];
  return {
    now,
    end: day(1),
    searchHistory: history,
    webHistory: history,
    referral: history,
    queries: [
      {
        page: url,
        keyword: 'atlas',
        clicks: 1,
        previous: 200,
        impressions: 2000,
        previousImpressions: 2000,
        position: 12,
      },
      {
        page: 'https://example.com/blog',
        keyword: 'blog',
        clicks: 100,
        impressions: 1000,
        previousImpressions: 1000,
        position: 2,
      },
    ],
    pages: [
      { page: url, views: 2000, conversions: 0 },
      { page: '/blog', views: 1000, conversions: 100 },
    ],
    site: {
      pages: [
        {
          type: 'docs',
          url,
          title: 'Atlas',
          fetchedAt: recent,
          words: 80,
          lastmod: day(900),
          noindex: true,
        },
      ],
    },
    rt: {
      keywords: ['drop', 'lost', 'enter'].map((id) => ({ id, keyword: id })),
      checks: {
        drop: [
          { at: day(8), position: 2, url },
          { at: recent, position: 20, url },
        ],
        lost: [
          { at: day(8), position: 3, url },
          { at: recent, position: null },
        ],
        enter: [
          { at: day(8), position: 15, url },
          { at: recent, position: 4, url },
        ],
      },
    },
    gh: {
      repo: 'org/app',
      daily: daily((i) => ({ stars: i === 1 ? 1000 : 10 })),
      releases: [{ tag: 'v2', publishedAt: recent }],
      traffic: {
        views: daily((i) => ({ count: i <= 7 ? 500 : 100 })),
        referrers: {
          [day(3)]: [],
          [recent]: [{ referrer: 'docs', count: 500 }],
        },
      },
    },
    ght: {
      topics: ['cms'],
      weekly: {
        cms: Object.fromEntries(
          list(5, (i) => [day(i * 7), i === 0 ? 500 : 10]),
        ),
      },
      lastRun: { day: date },
      stars: { 'org/rival': { [date]: 1000, [day(7)]: 100, [day(28)]: 90 } },
    },
    cw: {
      list: [{ id: 'rival', repo: 'org/rival', name: 'Rival' }],
      events: ['release', 'page', 'page', 'page', 'page', 'page'].map(
        (type) => ({ type, at: recent, competitorId: 'rival', url }),
      ),
    },
    cm: {
      categories: { 1: 'Support' },
      topics: list(6, (i) => ({
        title: i < 3 ? 'Atlas' : 'Sync',
        categoryId: 1,
        replies: 0,
        views: 10,
        createdAt: recent,
      })),
    },
    pk: {
      packages: [
        { id: 'app', name: 'app' },
        { id: 'lib', name: 'lib' },
      ],
      daily: {
        app: daily((i) => (i <= 28 ? 1000 : 100)),
        lib: daily(() => 100),
      },
    },
    hn: {
      terms: ['cms'],
      retainedFrom,
      mentions: list(10, (i) => ({
        id: i,
        type: i ? 'comment' : 'story',
        points: 500,
        createdAt: recent,
        title: 'Example',
      })),
    },
    rd: {
      retainedFrom,
      posts: list(10, () => ({ postedAt: recent, subreddit: 'cms' })),
    },
    tr: { ...trend, keywords: [{ ...trend, id: 'cms', keyword: 'cms' }] },
    xs: {
      terms: ['cms'],
      counts: daily((i) => (i <= 7 ? 100 : 5)),
      posts: [
        {
          id: 'popular',
          text: 'example',
          createdAt: recent,
          metrics: { likes: 1000, reposts: 10 },
        },
      ],
    },
    ch: {
      discord: { status: 'active' },
      slack: { status: 'active' },
      retainedFrom,
      daily: daily((i) => ({
        discord: i <= 7 ? 500 : 100,
        slack: i <= 7 ? 500 : 100,
      })),
      messages: platforms.flatMap((platform) =>
        list(10, () => ({
          platform,
          text: 'hello',
          question: true,
          createdAt: recent,
        })),
      ),
    },
    ai: {
      brands: [
        {
          at: recent,
          spec: { platform: 'google' },
          result: {
            share: [
              { own: true, mentions: 1 },
              { own: false, mentions: 100 },
            ],
            questions: list(10, (i) => ({
              question: 'new' + i,
              ownCited: false,
            })),
          },
          previous: {
            result: {
              questions: list(10, (i) => ({
                question: 'old' + i,
                volume: 100,
              })),
            },
          },
        },
      ],
      answers: [
        { question: 'Which CMS?', models: { claude: { mentioned: false } } },
      ],
    },
  };
}

// The same observations at two different reporting dates must produce exactly these keys.
const expectedByRule = {
  'gsc-low-ctr': ['gsc-low-ctr:/docs'],
  'gsc-near-first': ['gsc-near-first:/docs'],
  'gsc-click-drop': ['gsc-click-drop:/docs'],
  'gsc-site': ['gsc-site-clicks', 'gsc-site-impressions'],
  'ga4-site': ['ga4-site-conversions', 'ga4-site-sessions', 'ga4-site-views'],
  'ga4-github-referral': ['ga4-github-referral'],
  'ga4-low-conversion': ['ga4-low-conversion:/docs'],
  'site-stale': ['site-stale:/docs'],
  'site-thin': ['site-thin:/docs'],
  audit: ['audit-noindex'],
  'github-star-spike': ['github-star-spike'],
  'github-release': ['github-release:v2'],
  'github-topic-heat': ['github-topic:cms'],
  'github-rival-stars': ['github-rival-stars:org/rival'],
  'github-views-change': ['github-views-change'],
  'github-referrer': ['github-referrer:docs'],
  'community-theme': ['community-covered:atlas', 'community-gap:sync'],
  'community-digest': ['community-digest'],
  'community-unanswered': ['community-unanswered'],
  'community-category': ['community-category:Support'],
  'packages-downloads': ['packages-downloads', 'packages-downloads:app'],
  'hn-spike': ['hn-spike'],
  'hn-story': ['hn-story:0'],
  rank: [
    'rank-drop:drop',
    'rank-lost:lost',
    'rank-page:/docs',
    'rank-top10:enter',
  ],
  'reddit-new': ['reddit-new'],
  'trends-rising': ['trends-kw-rising:cms', 'trends-rising'],
  'trends-move': ['trends-kw-move:cms', 'trends-move'],
  'competitor-pages': ['competitor-pages:rival'],
  'competitor-release': ['competitor-release:rival'],
  'x-rise': ['x-rise'],
  'x-hot': ['x-hot:popular'],
  'chat-open': ['discord-open', 'slack-open'],
  'chat-volume': ['discord-volume', 'slack-volume'],
  'ai-share': ['ai-share:google'],
  'ai-uncited': ['ai-uncited:google'],
  'ai-dropped': ['ai-dropped:google'],
  'ai-answer': ['ai-answer:Which CMS?'],
};

test.each(['2026-06-01', '2027-01-15'])(
  'keeps signal identities and rule attribution on %s',
  (date) => {
    const { ranked, found } = computeAll(signalInputs(date), {});
    assert.deepEqual(
      ranked.map((s) => s.key).sort(),
      Object.values(expectedByRule).flat().sort(),
    );
    for (const [id, keys] of Object.entries(expectedByRule)) {
      assert.equal(found[id], keys.length, id);
      for (const key of keys) assert.equal(ruleOf(key), id, key);
    }
  },
);

test('settings are made safe: unknown rules dropped, numbers kept in range, focus and watch days bounded', () => {
  const c = normalize({
    rules: {
      'site-thin': { enabled: false, values: { maxWords: 5, other: 1 } },
      nope: { enabled: false },
      'gsc-low-ctr': { values: { maxCtr: '3' } },
    },
    focus: ' 社区优先 '.padEnd(1200, 'x'),
    watchDays: 40,
  });
  assert.deepEqual(c.rules, {
    'site-thin': { enabled: false, values: { maxWords: 30 } },
    'gsc-low-ctr': { values: { maxCtr: 3 } },
  });
  assert.equal(c.focus.length, 1000);
  assert.equal(c.watchDays, 28);
  const r = resolver(c);
  assert.equal(r.on('site-thin'), false);
  assert.equal(r.on('gsc-near-first'), true);
  assert.equal(r.value('gsc-low-ctr', 'maxCtr'), 3);
  assert.equal(r.value('gsc-low-ctr', 'minImpressions'), 500);
  assert.equal(normalize({}).watchDays, 14);
  assert.throws(() => r.value('site-thin', 'nope'));
});

test('the rules use the project numbers and switches when they look for changes', () => {
  const input = {
    now: Date.parse('2026-10-08'),
    queries: [],
    pages: [{ page: 'https://e.com/docs/a', views: 100, conversions: 0 }],
    site: {
      pages: [
        {
          type: 'docs',
          url: 'https://e.com/docs/a',
          title: 'A',
          fetchedAt: '2026-10-01',
          words: 120,
        },
      ],
    },
  };
  const found = (c) =>
    computeAll(input, c).ranked.filter((s) => s.key.startsWith('site-thin:'))
      .length;
  assert.equal(found(), 1);
  assert.equal(computeAll(input).found['site-thin'], 1);
  assert.equal(
    found({ rules: { 'site-thin': { values: { maxWords: 100 } } } }),
    0,
    'a page of 120 words is not short when the limit is 100',
  );
  assert.equal(
    found({ rules: { 'site-thin': { enabled: false } } }),
    0,
    'a rule switched off finds nothing',
  );
});

test('the prompt reads the longest watch and the team focus; settings are saved and shown with the last run', async () => {
  const p = withRules(SYSTEM, { watchDays: 21, focus: '社区问题优先' });
  assert.ok(p.includes('不超过 21 天'));
  assert.ok(!p.includes('{watchDays}'));
  assert.ok(
    p.endsWith(
      '团队写的侧重点（判断值得做、先观察、不用做和排优先级时参考）：社区问题优先',
    ),
  );
  assert.ok(withRules(SYSTEM, null).includes('不超过 14 天'));
  let stored = null;
  const repo = {
    findOne: async () => (stored ? { id: 1, get: () => stored } : null),
    create: async ({ values }) => {
      stored = values.payload;
    },
    update: async ({ values }) => {
      stored = values.payload;
    },
  };
  const rules = new AnalysisRules({
    db: {
      getRepository: () => repo,
      sequelize: { transaction: async (fn) => fn({}), query: async () => [] },
    },
    signals: {
      last: async () => ({
        computedAt: 't',
        found: { 'site-thin': 4 },
        total: 52,
        missing: ['x'],
      }),
    },
    strategy: {
      state: async () => ({
        insights: {
          generatedAt: 'g',
          evidence: { signals: { items: new Array(40) } },
          signalReviews: {
            a: { verdict: 'do' },
            b: { verdict: 'watch' },
            c: { verdict: 'watch' },
          },
        },
      }),
    },
  });
  await rules.save(1, {
    rules: { 'site-thin': { values: { maxWords: 200 } } },
    focus: '社区优先',
  });
  await rules.save(1, { watchDays: 10 });
  assert.deepEqual(
    stored.schemes[0].config,
    {
      rules: { 'site-thin': { values: { maxWords: 200 } } },
      focus: '社区优先',
      watchDays: 10,
    },
    'a later save keeps what it does not change',
  );
  const v = await rules.view(1),
    thin = v.rules.find((r) => r.id === 'site-thin');
  assert.deepEqual(
    [thin.params[0].value, thin.found, thin.enabled],
    [200, null, true],
  );
  assert.equal(
    v.last,
    null,
    'unversioned history cannot be attributed to current rules',
  );
});

test('every rule name, explanation, number label and unit has English', () => {
  for (const r of RULES)
    for (const t of [
      r.label,
      r.description,
      ...r.params.flatMap((x) =>
        [x.label, x.unit].filter((u) => u && u !== '%'),
      ),
    ])
      assert.ok(systemMessageKey(t) in en, `no English for ${t}`);
});
