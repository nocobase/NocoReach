import { fakeAgents, selectAgent, claim, finish } from './agents-fixture';
import { test, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { TaskService } from '../../server/nocoreach/execution/service.js';
import { ArticleTargets } from '../../server/nocoreach/articles/targets.js';
import { ArticleDelivery } from '../../server/nocoreach/articles/delivery.js';
import { NocoBaseArticles } from '../../server/nocoreach/articles/nocobase-api.js';
import { ARTICLE_TARGET_PRESETS } from '../../shared/article-publishing.js';
import { boardState } from '../../server/nocoreach/execution/model.js';
import { fakeGitHub, fakeNocoBase } from './article-fakes.js';
import { systemMessageText } from '../../shared/i18n/messages.js';
vi.setConfig({ testTimeout: 60000 });

const EXPORTER = { name: 'NocoBase-CMS', email: 'cms@example.com' };
const article = () => ({
  id: 7,
  slug: 'hello',
  status: 'published',
  title: 'Hello',
  description: 'Old summary',
  content: '# Hello\n\nEnglish body',
  title_cn: '你好',
  description_cn: '旧摘要',
  content_cn: '# 你好\n\n中文正文',
  title_ja: '',
  description_ja: '',
  content_ja: '',
  updatedAt: '2026-10-17T00:00:00.000Z',
});

// The task-flow.test.ts fixture, with a CMS publishing target (and optionally its Git export) attached.
async function fixture({
  downstream = false,
  news = null,
  language = '',
} = {}) {
  const state = {
    nrTasks: [
      {
        id: 1,
        projectId: '1',
        title: 'Improve the hello post',
        brief: 'Supplied evidence only',
        status: '待处理',
        evidence: {},
      },
    ],
    nrSnapshots: [],
    users: [{ id: 1, username: 'tester', roles: [{ name: 'admin' }] }],
  };
  let sequence = 100;
  const match = (r, filter = {}) =>
    Object.entries(filter).every(([k, v]) =>
      v && typeof v === 'object'
        ? v.$startsWith !== undefined && String(r[k]).startsWith(v.$startsWith)
        : String(r[k]) === String(v),
    );
  const row = (r) =>
    r
      ? {
          ...r,
          get: (k) => structuredClone(r[k]),
          toJSON: () => structuredClone(r),
        }
      : null;
  const repo = (name) => ({
    findOne: async ({ filter, filterByTk }) =>
      row(
        state[name].find((r) =>
          filterByTk !== undefined
            ? String(r.id) === String(filterByTk)
            : match(r, filter),
        ),
      ),
    find: async ({ filter, offset = 0, limit = 100 }) =>
      state[name]
        .filter((r) => match(r, filter))
        .slice(offset, offset + limit)
        .map(row),
    create: async ({ values }) => {
      const r = { id: sequence++, ...structuredClone(values) };
      state[name].push(r);
      return row(r);
    },
    update: async ({ filterByTk, values }) => {
      Object.assign(
        state[name].find((r) => String(r.id) === String(filterByTk)),
        structuredClone(values),
      );
    },
  });
  let tail = Promise.resolve();
  const values = new Map();
  const variables = {
    get: (k) => values.get(k),
    set: async (k, v) => values.set(k, v),
    cannotRead: () => false,
  };
  const cms = fakeNocoBase([article()]);
  const git = fakeGitHub(
    'org/site',
    {
      'content/articles/hello/index.md': '# Hello\n\nEnglish body',
      'content/articles/hello/index.cn.md': '# 你好\n\n中文正文',
    },
    EXPORTER,
  );
  // A second CMS (`news`): English and the Chinese body only, so other Chinese fields are left out there.
  const other = fakeNocoBase(news || []);
  const articleTargets = new ArticleTargets(variables, (_id, connection) =>
    connection === 'github'
      ? git.fetcher
      : (url, init) =>
          new URL(url).host === 'news.example.com'
            ? other.fetcher(url, init)
            : cms.fetcher(url, init),
  );
  await articleTargets.save('1', {
    revision: 0,
    secret: 'cms-key',
    target: {
      ...ARTICLE_TARGET_PRESETS['nocobase-api'],
      id: 'cms',
      name: 'NocoBase CMS',
      baseUrl: 'https://cms.example.com',
      pages: {
        en: 'https://www.example.com/en/blog/{slug}',
        zh: 'https://www.example.com/cn/blog/{slug}',
      },
      ...(downstream
        ? {
            downstream: {
              repo: 'org/site',
              branch: 'main',
              files: {
                en: 'content/articles/{slug}/index.md',
                zh: 'content/articles/{slug}/index.cn.md',
              },
              exporter: EXPORTER,
            },
          }
        : {}),
    },
  });
  if (news)
    await articleTargets.save('1', {
      revision: 1,
      secret: 'cms-key',
      target: {
        ...ARTICLE_TARGET_PRESETS['nocobase-api'],
        id: 'news',
        name: 'News',
        baseUrl: 'https://news.example.com',
        locales: ['en', 'zh'],
        fields: {
          ...ARTICLE_TARGET_PRESETS['nocobase-api'].fields,
          locales: {
            en: { title: 'title', description: 'description', body: 'content' },
            zh: { body: 'content_cn' },
          },
        },
        pages: { en: 'https://news.example.com/{slug}' },
      },
    });
  const p = {
    agents: fakeAgents(),
    articleTargets,
    // An uploaded image's address opens where the CMS that took it serves it.
    articles: new ArticleDelivery(articleTargets, (project, address) =>
      (other.state.served.has(address) ? other : cms).checkImage(
        project,
        address,
      ),
    ),
    project: async (id) => {
      if (id !== '1') throw Object.assign(Error('project'), { status: 404 });
      return {
        name: 'Synthetic',
        writingStyle: 'Plain',
        ...(language ? { language } : {}),
      };
    },
    db: {
      getRepository: repo,
      sequelize: {
        query: async () => {},
        transaction: (fn) => {
          const result = tail.then(async () => {
            const old = structuredClone(state);
            try {
              const after = [];
              const value = await fn({
                connection: {},
                afterCommit: (cb) => after.push(cb),
              });
              for (const cb of after) await cb();
              return value;
            } catch (e) {
              Object.assign(state, old);
              throw e;
            }
          });
          tail = result.catch(() => {});
          return result;
        },
      },
    },
    app: { resourceManager: { define: () => {} }, acl: { allow: () => {} } },
  };
  const s = new TaskService(p, {
    prepare: async () => ({}),
    invoke: async () => ({ content: '' }),
  });
  const command = async (command, body = {}) =>
    s.update(
      '1',
      {
        taskId: '1',
        revision: (await s.get('1', '1')).work.revision,
        requestId: randomUUID(),
        command,
        ...body,
      },
      '1',
      'Tester',
    );
  const view = () => s.get('1', '1');
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));
  };
  await selectAgent({ s });
  return {
    s,
    state,
    cms,
    git,
    news: other,
    articleTargets,
    command,
    view,
    settle,
  };
}
const review = (d) => d.work.results[d.work.stageIndex - 1];

async function draftAndApprove(
  f,
  draft = {
    locales: { zh: { body: '# 你好\n\n改写后的中文正文，包含新的内链。' } },
    verifyText: '改写后的中文正文',
    summary: 'Rewrote the Chinese body',
  },
) {
  const { run } = await claim(f);
  expect(run.mode).toBe('article');
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '改了中文正文。',
    article: draft,
  });
  let d = await f.view();
  expect(d.work.flow.stages[d.work.stageIndex].kind).toBe('review');
  d = await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
  });
  await f.settle();
  return { run, d };
}

test('an article task reads the CMS source, drafts without a repository and publishes only the approved fields', async () => {
  const f = await fixture();
  let d = await f.view();
  expect(d.articleTargets).toEqual([
    expect.objectContaining({
      id: 'cms',
      name: 'NocoBase CMS',
      kind: 'nocobase-api',
      // The public page patterns, so the task page can link the article, and the CMS a draft is published in (Open
      // CMS); never the key.
      pages: {
        en: 'https://www.example.com/en/blog/{slug}',
        zh: 'https://www.example.com/cn/blog/{slug}',
      },
      cmsUrl: 'https://cms.example.com',
    }),
  ]);
  expect(JSON.stringify(d.articleTargets)).not.toMatch(/cms-key/);
  d = await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  expect(d.work.article).toMatchObject({
    targetId: 'cms',
    articleId: '7',
    slug: 'hello',
    title: 'Hello',
  });
  d = await f.command('startTask', { playbookId: 'optimize-page' });
  expect(d.work.delivery).toMatchObject({
    kind: 'article',
    targetId: 'cms',
    articleId: '7',
  });
  const { run } = await claim(f);
  expect(run.mode).toBe('article');
  expect(run.input.repo).toBeNull();
  expect(run.input.article).toMatchObject({
    action: 'update',
    target: { locales: ['en', 'zh', 'ja'] },
    source: { slug: 'hello', locales: { zh: { body: '# 你好\n\n中文正文' } } },
  });
  expect(run.capabilitySnapshot).toEqual(['article.draft']);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '改了中文正文。',
    article: { locales: { zh: { body: '# 你好\n\n第一版' } } },
  });
  d = await f.view();
  const stage = d.work.flow.stages[d.work.stageIndex];
  expect(review(d).article).toMatchObject({
    targetId: 'cms',
    articleId: '7',
    baseVersion: '2026-10-17T00:00:00.000Z',
    changes: ['zh.body'],
  });
  // The owner edits the draft in NocoReach: a new immutable version, reviewed and approved as such.
  d = await f.command('editArticleDraft', {
    stageKey: stage.key,
    artifactId: review(d).id,
    article: {
      locales: {
        zh: { body: '# 你好\n\n人工修改后的中文正文。' },
        en: { description: 'A new summary' },
      },
      verifyText: '人工修改后的中文正文',
    },
  });
  const edited = review(d);
  expect(edited.version).toBe(2);
  expect(edited.article.changes).toEqual(['en.description', 'zh.body']);
  d = await f.command('approveStage', {
    stageKey: stage.key,
    artifactId: edited.id,
  });
  expect(d.work.release).toMatchObject({
    state: 'publishing',
    article: { artifactId: edited.id },
  });
  await f.settle();
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    verifyText: '人工修改后的中文正文',
    pages: [
      'https://www.example.com/en/blog/hello',
      'https://www.example.com/cn/blog/hello',
    ],
    article: {
      published: { articleId: '7', written: ['en.description', 'zh.body'] },
    },
  });
  const write = f.cms.state.requests.filter((r) => r.action === 'update');
  expect(write).toHaveLength(1);
  expect(write[0].body).toEqual({
    description: 'A new summary',
    content_cn: '# 你好\n\n人工修改后的中文正文。',
  });
  expect(d.work.history.map((e) => e.action)).toContain('articlePublished');
});

test('a CMS edit to the same field during review blocks publishing; rebasing keeps both versions for a new review', async () => {
  const f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  f.cms.edit(7, { content_cn: '编辑在 CMS 里同时修改了中文正文' });
  await draftAndApprove(f);
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'publish_conflict',
    article: {
      conflict: {
        reason: 'changed',
        fields: [
          { field: 'zh.body', current: '编辑在 CMS 里同时修改了中文正文' },
        ],
      },
    },
  });
  expect(boardState(d.work)).toBe('review');
  expect(f.cms.state.requests.some((r) => r.action === 'update')).toBe(false);
  const releaseKey = d.work.flow.stages[d.work.stageIndex].key;
  await expect(
    f.command('retryPublish', { stageKey: releaseKey }),
  ).rejects.toThrow();
  d = await f.command('rebaseArticle', { stageKey: releaseKey });
  const rebased = review(d);
  expect(d.work.flow.stages[d.work.stageIndex].kind).toBe('review');
  expect(rebased.article).toMatchObject({
    conflicts: [
      { field: 'zh.body', current: '编辑在 CMS 里同时修改了中文正文' },
    ],
    baseVersion: f.cms.state.rows[0].updatedAt,
  });
  expect(d.work.release).toBeUndefined();
  // The owner merges both versions by hand and approves again.
  d = await f.command('editArticleDraft', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: rebased.id,
    article: {
      locales: {
        zh: { body: '编辑在 CMS 里同时修改了中文正文\n\n加上 AI 的内链。' },
      },
    },
  });
  await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
  });
  await f.settle();
  d = await f.view();
  // The page check looks for what the merge added, not the CMS edit the page already showed (2026-11-04).
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    verifyText: '加上 AI 的内链。',
  });
  expect(f.cms.state.rows[0].content_cn).toBe(
    '编辑在 CMS 里同时修改了中文正文\n\n加上 AI 的内链。',
  );
});

test('a failed publish is visible and retried idempotently; only the approved version is published', async () => {
  const f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  f.cms.state.failNextWrite = '500-after-save';
  await draftAndApprove(f);
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'publish_failed',
    article: { error: 'unknown_outcome' },
  });
  const approved = d.work.release.article.artifactId;
  await f.command('retryPublish', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  await f.settle();
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    article: { artifactId: approved, published: { adopted: true } },
  });
  expect(
    f.cms.state.requests.filter((r) => r.action === 'update'),
  ).toHaveLength(1);
});

test('a failed publish records where it stopped and why, logs it, and a retry clears it', async () => {
  const f = await fixture({ downstream: true });
  const warn = vi.fn();
  f.s.p.app.logger = { warn };
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  // GitHub rate-limits the check of the website repository.
  const github = f.git.fetcher;
  f.git.fetcher = async () =>
    new Response('{"message":"API rate limit exceeded"}', { status: 429 });
  await draftAndApprove(f);
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'publish_failed',
    article: {
      error: 'unavailable',
      errorStep: 'downstream',
      errorDetail: 'github:429',
      errorAt: expect.any(String),
    },
  });
  expect(f.cms.state.requests.some((r) => r.action === 'update')).toBe(false);
  expect(warn).toHaveBeenCalledWith('NocoReach article publish failed', {
    projectId: '1',
    taskId: '1',
    targetId: 'cms',
    step: 'downstream',
    code: 'unavailable',
    detail: 'github:429',
  });
  f.git.fetcher = github;
  await f.command('retryPublish', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  await f.settle();
  d = await f.view();
  expect(d.work.release.state).toBe('exporting');
  for (const key of ['error', 'errorStep', 'errorDetail', 'errorAt'])
    expect(d.work.release.article[key]).toBeUndefined();
});

test('an unexpected error while publishing keeps its name and message', async () => {
  const f = await fixture();
  const warn = vi.fn();
  f.s.p.app.logger = { warn };
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  const update = vi
    .spyOn(NocoBaseArticles.prototype, 'update')
    .mockRejectedValueOnce(
      new TypeError("Cannot read properties of undefined (reading 'id')"),
    );
  try {
    await draftAndApprove(f);
  } finally {
    update.mockRestore();
  }
  const d = await f.view();
  const detail =
    "TypeError: Cannot read properties of undefined (reading 'id')";
  expect(d.work.release).toMatchObject({
    state: 'publish_failed',
    article: { error: 'unavailable', errorStep: 'write', errorDetail: detail },
  });
  expect(warn).toHaveBeenCalledWith(
    'NocoReach article publish failed',
    expect.objectContaining({ targetId: 'cms', step: 'write', detail }),
  );
});

test('downstream export: publishing waits for the exporter, and an overwrite afterwards is shown on the task', async () => {
  const f = await fixture({ downstream: true });
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  await draftAndApprove(f);
  let d = await f.view();
  expect(d.work.release.state).toBe('exporting');
  // Not exported yet.
  d.work.release.nextCheckAt = new Date(0).toISOString();
  f.state.nrTasks[0].evidence.work.release.nextCheckAt = new Date(
    0,
  ).toISOString();
  await f.s.articleFlow.tick();
  expect((await f.view()).work.release.state).toBe('exporting');
  f.git.push(
    { 'content/articles/hello/index.cn.md': f.cms.state.rows[0].content_cn },
    EXPORTER,
  );
  f.state.nrTasks[0].evidence.work.release.nextCheckAt = new Date(
    0,
  ).toISOString();
  f.s.articleFlow.checked.clear();
  await f.s.articleFlow.tick();
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    article: { exported: { commit: expect.any(String) } },
  });
  // An editor saves an old form in the CMS after publishing: accepted risk (b), shown on the task.
  f.cms.edit(7, { content_cn: '# 你好\n\n中文正文' });
  f.s.articleFlow.checked.clear();
  await f.s.articleFlow.tick();
  d = await f.view();
  expect(d.work.release.article.drift).toMatchObject({
    fields: [{ field: 'zh.body', current: '# 你好\n\n中文正文' }],
  });
  expect(d.work.history.map((e) => e.action)).toContain('articleDrift');
});

test('a Git-only edit of the article blocks publishing until it is taken into the draft', async () => {
  const f = await fixture({ downstream: true });
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  f.git.push(
    {
      'content/articles/hello/index.md':
        '# Hello\n\nEnglish body with a link from PR #185',
    },
    { name: 'Person', email: 'p@example.com' },
  );
  await draftAndApprove(f);
  const d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'publish_conflict',
    article: {
      conflict: {
        reason: 'downstream',
        divergence: [
          { path: 'content/articles/hello/index.md', field: 'en.body' },
        ],
      },
    },
  });
  expect(f.cms.state.requests.some((r) => r.action === 'update')).toBe(false);
});

test('a blog post goes to the default target, and the task page marks it', async () => {
  const f = await fixture();
  const targets = f.s.p.articleTargets;
  // A target view carries hasSecret, capabilities and its latest check; the saved settings must not.
  const { hasSecret, capabilities, check, ...cms } =
    targets.list('1').targets[0];
  void hasSecret;
  void capabilities;
  void check;
  await targets.save('1', {
    revision: 1,
    secret: 'cms-key',
    target: { ...cms, id: 'other', name: 'Other CMS' },
  });
  expect((await f.view()).articleTargets.map((t) => [t.id, t.default])).toEqual(
    [
      ['cms', true],
      ['other', false],
    ],
  );
  await targets.setDefault('1', { revision: 2, id: 'other' });
  expect((await f.view()).articleTargets.find((t) => t.default).id).toBe(
    'other',
  );
  const d = await f.command('startTask', { playbookId: 'blog-post' });
  expect(d.work.delivery).toMatchObject({
    kind: 'article',
    targetId: 'other',
    articleId: null,
  });
});

test('a blog post becomes a new article on the target; a code change to exported files cannot be approved', async () => {
  const f = await fixture({ downstream: true });
  let d = await f.command('startTask', { playbookId: 'blog-post' });
  expect(d.work.delivery).toMatchObject({
    kind: 'article',
    targetId: 'cms',
    articleId: null,
  });
  let { run } = await claim(f);
  expect(run.input.article.action).toBe('create');
  // A draft for a locale the target does not have is not a usable result.
  const plugin = f.s.p.agents.records.get(
    f.state.nrSnapshots.find((r) => r.key.endsWith(run.id)).payload.pluginRunId,
  );
  plugin.status = 'completed';
  plugin.summary = JSON.stringify({
    ok: true,
    content: 'New post',
    article: {
      slug: 'new-post',
      locales: { fr: { title: 'Bonjour', body: 'Corps' } },
    },
  });
  await f.s.runtime.sync(
    f.state.nrSnapshots.find((r) => r.key.endsWith(run.id)).payload,
  );
  d = await f.view();
  expect(d.runs[0]).toMatchObject({
    status: 'failed',
    error: 'invalid_agent_result',
  });
  await f.command('retryStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  await draftAndApprove(f, {
    slug: 'new-post',
    status: 'draft',
    locales: { en: { title: 'A new post', body: 'Body of the new post' } },
    summary: 'New post',
  });
  d = await f.view();
  // A new article waits in the CMS as a draft, whatever status the Agent wrote, for a person to publish it there.
  expect(d.work.release).toMatchObject({
    state: 'awaiting_cms',
    article: {
      draft: true,
      state: 'drafted',
      cms: { status: 'draft' },
      published: { slug: 'new-post' },
    },
  });
  expect(d.work.release.deadline).toBeUndefined();
  expect(boardState(d.work)).toBe('review');
  expect(f.cms.state.rows.find((r) => r.slug === 'new-post')).toMatchObject({
    status: 'drafted',
    title: 'A new post',
  });
  expect(d.work.history.at(-1)).toMatchObject({
    actor: 'system',
    action: 'articleDrafted',
    note: 'NocoBase CMS',
  });
  // Editing the draft in the CMS (its cover, layout, wording) is not an overwrite.
  const created = f.cms.state.rows.find((r) => r.slug === 'new-post');
  f.cms.edit(created.id, { title: 'A new post, edited in the CMS' });
  const due = () =>
    (f.state.nrTasks[0].evidence.work.release.article.cms.nextAt = new Date(
      0,
    ).toISOString());
  due();
  f.s.articleFlow.checked.clear();
  await f.s.articleFlow.tick();
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'awaiting_cms',
    article: { state: 'drafted', cms: { status: 'draft' } },
  });
  expect(d.work.release.article.drift).toBeUndefined();
  // Not read again before the next check is due.
  f.cms.edit(created.id, { status: 'published' });
  await f.s.articleFlow.tick();
  expect((await f.view()).work.release.state).toBe('awaiting_cms');
  due();
  await f.s.articleFlow.tick();
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'live',
    article: {
      state: 'published',
      cmsLive: { by: 'system', baselineKey: expect.any(String) },
    },
  });
  expect(d.work.history).toContainEqual(
    expect.objectContaining({
      actor: 'system',
      action: 'articleCmsLive',
      note: 'NocoBase CMS',
    }),
  );
  expect(d.work.history.some((e) => e.action === 'live')).toBe(false);
  // The overwrite watch compares with the article as it was published in the CMS, not with what was pushed.
  f.s.articleFlow.checked.clear();
  await f.s.articleFlow.tick();
  expect((await f.view()).work.release.article.drift).toBeUndefined();
  f.cms.edit(created.id, { title: 'Overwritten later' });
  f.s.articleFlow.checked.clear();
  await f.s.articleFlow.tick();
  expect((await f.view()).work.release.article.drift.fields).toEqual([
    {
      field: 'en.title',
      published: 'A new post, edited in the CMS',
      current: 'Overwritten later',
    },
  ]);

  // A code task in the same project: its PR edits a file the CMS exports.
  f.state.nrTasks.push({
    id: 2,
    projectId: '1',
    title: 'Code',
    brief: '',
    status: '待处理',
    evidence: {},
  });
  await f.s.agents.saveRepo('1', {
    repo: 'org/site',
    baseBranch: 'main',
    revision: 1,
  });
  const c = async (command, body = {}) =>
    f.s.update(
      '1',
      {
        taskId: '2',
        revision: (await f.s.get('1', '2')).work.revision,
        requestId: randomUUID(),
        command,
        ...body,
      },
      '1',
      'Tester',
    );
  d = await c('startTask', { playbookId: 'tech-fix', delivery: 'repo' });
  expect(d.work.delivery).toBeUndefined();
  ({ run } = await claim(f));
  expect(run.mode).toBe('plan');
  await finish(f, { taskId: '2', runId: run.id, ok: true, content: 'Plan' });
  d = await f.s.get('1', '2');
  await c('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: d.work.results[d.work.stageIndex - 1].id,
  });
  ({ run } = await claim(f));
  expect(run.input.protectedPaths).toEqual([
    'content/articles/{slug}/index.md',
    'content/articles/{slug}/index.cn.md',
  ]);
  await finish(f, {
    taskId: '2',
    runId: run.id,
    ok: true,
    content: 'Changed',
    pr: {
      url: 'https://github.com/org/site/pull/9',
      number: 9,
      branch: 'nocoreach/task-2',
      headSha: 'abc1234',
      files: [
        { path: 'content/articles/hello/index.md', additions: 1, deletions: 1 },
        { path: 'src/a.ts', additions: 1, deletions: 0 },
      ],
    },
  });
  d = await f.s.get('1', '2');
  expect(d.work.results[d.work.stageIndex - 1].pr.protected).toEqual([
    'content/articles/hello/index.md',
  ]);
  await expect(
    c('approveStage', {
      stageKey: d.work.flow.stages[d.work.stageIndex].key,
      artifactId: d.work.results[d.work.stageIndex - 1].id,
    }),
  ).rejects.toMatchObject({ status: 409 });
});

// Several targets (docs/ARTICLE-PUBLISHING.md): one draft, reviewed once, published to each target separately.
const newsRow = () => ({
  id: 70,
  slug: 'hello',
  status: 'published',
  title: 'Hello (news)',
  description: 'News summary',
  content: 'News English body',
  content_cn: '新闻中文正文',
  updatedAt: '2026-10-16T00:00:00.000Z',
});
const multiDraft = {
  locales: {
    zh: { title: '新标题', body: '# 你好\n\n改写后的中文正文，包含新的内链。' },
    en: { description: 'A new summary' },
  },
  verifyText: '改写后的中文正文',
  summary: 'Rewrote the Chinese body',
};
const updates = (cms) =>
  cms.state.requests.filter((r) => r.action === 'update');
async function startBoth(f) {
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  return f.command('startTask', {
    playbookId: 'optimize-page',
    delivery: { also: ['news'] },
  });
}
async function approveCurrent(f) {
  const d = await f.view();
  await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
  });
  await f.settle();
  return f.view();
}

test('several targets: the same slug elsewhere is updated, fields it cannot hold are left out, and both publish', async () => {
  const f = await fixture({ news: [newsRow()] });
  let d = await startBoth(f);
  expect(d.work.delivery).toMatchObject({
    targetId: 'cms',
    articleId: '7',
    also: [
      { targetId: 'news', articleId: '70', sourceKey: expect.any(String) },
    ],
  });
  const { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '改了中文正文。',
    article: multiDraft,
  });
  d = await f.view();
  expect(review(d).article.changes).toEqual([
    'en.description',
    'zh.body',
    'zh.title',
  ]);
  expect(review(d).article.also).toEqual([
    expect.objectContaining({
      targetId: 'news',
      articleId: '70',
      baseVersion: '2026-10-16T00:00:00.000Z',
      changes: ['en.description', 'zh.body'],
      skipped: ['zh.title'],
      slug: 'hello',
      title: 'Hello (news)',
    }),
  ]);
  d = await approveCurrent(f);
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    article: { state: 'published', published: { articleId: '7' } },
    also: [
      {
        targetId: 'news',
        state: 'published',
        published: { articleId: '70', written: ['en.description', 'zh.body'] },
      },
    ],
  });
  expect(d.work.release.pages).toEqual([
    'https://www.example.com/en/blog/hello',
    'https://www.example.com/cn/blog/hello',
    'https://news.example.com/hello',
  ]);
  expect(updates(f.news)[0].body).toEqual({
    description: 'A new summary',
    content_cn: '# 你好\n\n改写后的中文正文，包含新的内链。',
  });
  expect(updates(f.cms)).toHaveLength(1);
});

test('several targets: a conflict on one does not stop the other; rebasing does not write the published one again', async () => {
  const f = await fixture({ news: [newsRow()] });
  await startBoth(f);
  f.news.edit(70, { content_cn: '新闻编辑改了中文' });
  const { d: approved } = await draftAndApprove(f, multiDraft);
  void approved;
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'publish_conflict',
    article: { state: 'published' },
    also: [
      {
        state: 'publish_conflict',
        conflict: {
          reason: 'changed',
          fields: [{ field: 'zh.body', current: '新闻编辑改了中文' }],
        },
      },
    ],
  });
  expect(updates(f.cms)).toHaveLength(1);
  expect(updates(f.news)).toHaveLength(0);
  d = await f.command('rebaseArticle', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  const next = review(d).article;
  // The primary is based on what it published, so it holds no change of its own; its fields stay tracked.
  expect(next.changes).toEqual([]);
  expect(next.carried).toEqual(['en.description', 'zh.body', 'zh.title']);
  expect(next.also[0]).toMatchObject({
    articleId: '70',
    changes: ['en.description', 'zh.body'],
    conflicts: [{ field: 'zh.body', current: '新闻编辑改了中文' }],
  });
  d = await approveCurrent(f);
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    article: {
      state: 'published',
      published: {
        adopted: true,
        written: ['en.description', 'zh.body', 'zh.title'],
      },
    },
    also: [{ state: 'published' }],
  });
  expect(updates(f.cms)).toHaveLength(1);
  expect(updates(f.news)).toHaveLength(1);
});

// 2026-11-12: a new article is pushed to the CMS as a draft and waits there for a person to publish it.
const cmsDue = (f, leg = (r) => r.article) =>
  (leg(f.state.nrTasks[0].evidence.work.release).cms.nextAt = new Date(
    0,
  ).toISOString());
const freshPost = {
  slug: 'fresh',
  locales: {
    en: { title: 'Fresh post', body: 'A sentence only this new post has.' },
  },
  verifyText: 'A sentence only this new post has',
  summary: 'New post',
};

test('a draft deleted in the CMS can be pushed again, and I have published it goes live with the article then as the baseline', async () => {
  const f = await fixture();
  await f.command('startTask', { playbookId: 'blog-post' });
  await draftAndApprove(f, freshPost);
  let d = await f.view();
  const stageKey = d.work.flow.stages[d.work.stageIndex].key;
  expect(d.work.release.state).toBe('awaiting_cms');
  const first = f.cms.state.rows.find((r) => r.slug === 'fresh');
  f.cms.state.rows.splice(f.cms.state.rows.indexOf(first), 1);
  for (let i = 0; i < 2; i++) {
    cmsDue(f);
    await f.s.articleFlow.tick();
  }
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'awaiting_cms',
    article: { state: 'drafted', cms: { status: 'missing' } },
  });
  // Said once, not at every check.
  expect(
    d.work.history.filter((e) => e.action === 'articleDraftMissing'),
  ).toEqual([expect.objectContaining({ note: 'NocoBase CMS' })]);
  await f.command('repushDraft', { stageKey });
  await f.settle();
  d = await f.view();
  const again = f.cms.state.rows.find((r) => r.slug === 'fresh');
  expect(again).toMatchObject({ status: 'drafted', title: 'Fresh post' });
  expect(again.id).not.toBe(first.id);
  expect(d.work.release).toMatchObject({
    state: 'awaiting_cms',
    article: {
      state: 'drafted',
      articleId: String(again.id),
      cms: { status: 'draft' },
    },
  });
  expect(d.work.delivery.articleId).toBe(String(again.id));
  await expect(f.command('repushDraft', { stageKey })).rejects.toMatchObject({
    status: 409,
  });
  // I've published it: live at once; the overwrite watch reads the article once and compares with that.
  d = await f.command('confirmLive', { stageKey });
  expect(d.work.release).toMatchObject({
    state: 'live',
    article: { state: 'published', cmsLive: { by: '1' } },
  });
  f.cms.edit(again.id, { status: 'published', title: 'Fresh, as published' });
  f.s.articleFlow.checked.clear();
  await f.s.articleFlow.tick();
  d = await f.view();
  expect(d.work.release.article.cmsLive.baselineKey).toEqual(
    expect.any(String),
  );
  expect(d.work.release.article.drift).toBeUndefined();
  f.cms.edit(again.id, { title: 'Changed later' });
  f.s.articleFlow.checked.clear();
  await f.s.articleFlow.tick();
  expect((await f.view()).work.release.article.drift.fields).toEqual([
    {
      field: 'en.title',
      published: 'Fresh, as published',
      current: 'Changed later',
    },
  ]);
});

test('several targets: the task goes live when the primary is published in the CMS; the others keep being checked', async () => {
  const f = await fixture({ news: [] });
  await f.command('startTask', {
    playbookId: 'blog-post',
    delivery: { targetId: 'cms', also: ['news'] },
  });
  await draftAndApprove(f, freshPost);
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'awaiting_cms',
    article: { draft: true, state: 'drafted' },
    also: [{ draft: true, state: 'drafted', cms: { status: 'draft' } }],
  });
  expect(
    d.work.history
      .filter((e) => e.action === 'articleDrafted')
      .map((e) => e.note),
  ).toEqual(['NocoBase CMS', 'News']);
  f.news.edit(f.news.state.rows[0].id, { status: 'published' });
  cmsDue(f, (r) => r.also[0]);
  await f.s.articleFlow.tick();
  d = await f.view();
  // Another target published first: shown on its row, while the task still waits for the primary.
  expect(d.work.release).toMatchObject({
    state: 'awaiting_cms',
    article: { state: 'drafted' },
    also: [{ state: 'published', cms: { status: 'published' } }],
  });
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'articleCmsPublished',
    note: 'News',
  });
  f.cms.edit(f.cms.state.rows.find((r) => r.slug === 'fresh').id, {
    status: 'published',
  });
  cmsDue(f);
  await f.s.articleFlow.tick();
  expect((await f.view()).work.release.state).toBe('live');
});

test('several targets: a target still a draft when the primary goes live keeps being checked', async () => {
  const f = await fixture({ news: [] });
  await f.command('startTask', {
    playbookId: 'blog-post',
    delivery: { targetId: 'cms', also: ['news'] },
  });
  await draftAndApprove(f, freshPost);
  // Data sources › Blog CMS lists a target's latest article once it went live there, not when its draft was pushed.
  expect(await f.s.latestPublished('1')).toEqual({});
  f.cms.edit(f.cms.state.rows.find((r) => r.slug === 'fresh').id, {
    status: 'published',
  });
  cmsDue(f);
  cmsDue(f, (r) => r.also[0]);
  await f.s.articleFlow.tick();
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'live',
    article: { state: 'published' },
    also: [{ state: 'drafted', cms: { status: 'draft' } }],
  });
  expect(await f.s.latestPublished('1')).toEqual({
    cms: expect.objectContaining({
      slug: 'fresh',
      at: d.work.release.article.cmsLive.at,
    }),
  });
  f.news.edit(f.news.state.rows[0].id, { status: 'published' });
  cmsDue(f, (r) => r.also[0]);
  await f.s.articleFlow.tick();
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'live',
    also: [{ state: 'published', cmsLive: { by: 'system' } }],
  });
  expect((await f.s.latestPublished('1')).news).toMatchObject({
    slug: 'fresh',
    at: d.work.release.also[0].cmsLive.at,
  });
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'articleCmsPublished',
    note: 'News',
  });
});

test('a target that does not say whether the draft is published has its pages opened instead', async () => {
  const f = await fixture();
  await f.command('startTask', { playbookId: 'blog-post' });
  await draftAndApprove(f, freshPost);
  const read = f.s.p.articles.read.bind(f.s.p.articles);
  f.s.p.articles.read = async (...args) => {
    const { status: _, ...snap } = await read(...args);
    return snap;
  };
  const opened = [];
  let page = 'Nothing new yet';
  f.s.p.siteContent = {
    read: async (url) => (opened.push(url), { text: page }),
  };
  cmsDue(f);
  await f.s.articleFlow.tick();
  let d = await f.view();
  expect(opened).toEqual(['https://www.example.com/en/blog/fresh']);
  expect(d.work.release).toMatchObject({
    state: 'awaiting_cms',
    article: { cms: { status: 'unseen' } },
  });
  page = 'Fresh post. A sentence only this new post has.';
  cmsDue(f);
  await f.s.articleFlow.tick();
  d = await f.view();
  expect(d.work.release.state).toBe('live');
  expect(d.work.history).toContainEqual(
    expect.objectContaining({ action: 'articleCmsLive', actor: 'system' }),
  );
});

test('several targets: a failure on one is retried alone', async () => {
  const f = await fixture({ news: [newsRow()] });
  await startBoth(f);
  f.news.state.failNextWrite = 'timeout';
  await draftAndApprove(f, multiDraft);
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'publish_failed',
    article: { state: 'published' },
    also: [{ state: 'publish_failed', error: expect.any(String) }],
  });
  await f.command('retryPublish', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  await f.settle();
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    also: [{ state: 'published' }],
  });
  expect(updates(f.cms)).toHaveLength(1);
  expect(f.news.state.rows[0].content_cn).toBe(
    '# 你好\n\n改写后的中文正文，包含新的内链。',
  );
});

test('several targets: a new article whose slug is taken elsewhere becomes an update of that article after review', async () => {
  const f = await fixture({ news: [{ ...newsRow(), slug: 'new-post' }] });
  let d = await f.command('startTask', {
    playbookId: 'blog-post',
    delivery: { targetId: 'cms', also: ['news'] },
  });
  expect(d.work.delivery).toMatchObject({
    targetId: 'cms',
    articleId: null,
    also: [{ targetId: 'news', articleId: null, sourceKey: null }],
  });
  await draftAndApprove(f, {
    slug: 'new-post',
    locales: {
      en: { title: 'A new post', body: 'Body of the new post' },
      ja: { title: '新しい', body: '本文' },
    },
    summary: 'New post',
  });
  d = await f.view();
  expect(d.work.results.find((r) => r?.article)?.article.also[0]).toMatchObject(
    { articleId: null, skipped: ['ja'] },
  );
  expect(d.work.release).toMatchObject({
    state: 'publish_conflict',
    article: { state: 'drafted' },
    also: [{ state: 'publish_conflict', conflict: { reason: 'slug_taken' } }],
  });
  d = await f.command('rebaseArticle', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  expect(review(d).article.also[0]).toMatchObject({
    articleId: '70',
    slug: 'new-post',
    title: 'Hello (news)',
  });
  expect(d.work.delivery.also).toEqual([
    { targetId: 'news', articleId: '70', sourceKey: expect.any(String) },
  ]);
  d = await approveCurrent(f);
  // The primary's draft is still a draft: the task still waits for it in the CMS.
  expect(d.work.release).toMatchObject({
    state: 'awaiting_cms',
    article: { draft: true, state: 'drafted' },
    also: [{ state: 'published' }],
  });
  expect(
    f.cms.state.requests.filter((r) => r.action === 'create'),
  ).toHaveLength(1);
  expect(
    f.news.state.requests.filter((r) => r.action === 'create'),
  ).toHaveLength(0);
  expect(f.news.state.rows[0]).toMatchObject({
    title: 'A new post',
    content: 'Body of the new post',
  });
});

test('several targets: limits and unreadable targets stop the start', async () => {
  const f = await fixture({ news: [newsRow()] });
  await expect(
    f.command('startTask', {
      playbookId: 'blog-post',
      delivery: { targetId: 'cms', also: ['a', 'b', 'c', 'd', 'e'] },
    }),
  ).rejects.toMatchObject({ status: 400 });
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  const provider = f.s.p.articles.provider;
  f.s.p.articles.provider = (project, id) =>
    id === 'news'
      ? {
          findBySlug: async () => {
            throw new Error('down');
          },
        }
      : provider.call(f.s.p.articles, project, id);
  await expect(
    f.command('startTask', {
      playbookId: 'optimize-page',
      delivery: { also: ['news'] },
    }),
  ).rejects.toMatchObject({
    status: 502,
    message: expect.stringContaining('News'),
  });
  f.s.p.articles.provider = provider;
  expect((await f.view()).work.flow).toBeFalsy();
});

test('per-playbook targets: a playbook goes to its target, the repository, or the default', async () => {
  const f = await fixture({ news: [newsRow()] });
  const targets = f.articleTargets;
  await expect(
    targets.savePlaybooks('1', { revision: 1, playbookTargets: {} }),
  ).rejects.toThrow('articles.stale');
  await expect(
    targets.savePlaybooks('1', {
      revision: 2,
      playbookTargets: { 'blog-post': 'gone' },
    }),
  ).rejects.toThrow('articles.invalidPlaybookTargets');
  await targets.savePlaybooks('1', {
    revision: 2,
    playbookTargets: { 'blog-post': 'news', 'optimize-page': 'repo' },
  });
  expect((await f.view()).articlePlaybookTargets).toEqual({
    'blog-post': 'news',
    'optimize-page': 'repo',
  });
  const d = await f.command('startTask', { playbookId: 'blog-post' });
  expect(d.work.delivery).toMatchObject({ targetId: 'news', articleId: null });
  // A playbook mapped to the repository keeps the pull request, even with targets configured.
  const w = { article: undefined };
  await f.s.articleFlow.startDelivery(
    '1',
    '1',
    w,
    'optimize-page',
    true,
    undefined,
    null,
  );
  expect(w.delivery).toBeUndefined();
  // Removing a target drops the entries that name it.
  await targets.remove('1', { revision: 3, id: 'news' });
  expect(targets.list('1').playbookTargets).toEqual({
    'optimize-page': 'repo',
  });
});

test('several targets: verification waits for every export, and an overwrite on another target names it', async () => {
  const f = await fixture({ downstream: true, news: [newsRow()] });
  await startBoth(f);
  await draftAndApprove(f, multiDraft);
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'exporting',
    article: { state: 'exporting' },
    also: [{ state: 'published' }],
  });
  f.git.push(
    {
      'content/articles/hello/index.cn.md': f.cms.state.rows[0].content_cn,
      'content/articles/hello/index.md': f.cms.state.rows[0].content,
    },
    EXPORTER,
  );
  f.state.nrTasks[0].evidence.work.release.nextCheckAt = new Date(
    0,
  ).toISOString();
  await f.s.articleFlow.tick();
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    article: { state: 'exported', exported: { commit: expect.any(String) } },
  });
  f.news.edit(70, { content_cn: '新闻编辑又改回了' });
  f.s.articleFlow.checked.clear();
  await f.s.articleFlow.tick();
  d = await f.view();
  expect(d.work.release.article.drift).toBeUndefined();
  expect(d.work.release.also[0].drift).toMatchObject({
    fields: [{ field: 'zh.body', current: '新闻编辑又改回了' }],
  });
});

// 2026-10-24 user request: the primary language first, the others translated once it is approved, and one Publish
// for all of them.
test('languages: the primary is written and approved first, then translated, and one publish writes every language', async () => {
  const f = await fixture();
  let d = await f.command('startTask', {
    playbookId: 'blog-post',
    delivery: { targetId: 'cms', locales: ['en', 'zh', 'fr'] },
  });
  // A language the target does not have is left out.
  expect(d.work.delivery.locales).toEqual(['en', 'zh']);
  let { run } = await claim(f);
  expect(run.input.article.languages).toMatchObject({
    primary: 'en',
    others: ['zh'],
    phase: 'primary',
    write: ['en'],
  });
  // What the Agent writes beyond the primary is left for the translation.
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'New post',
    article: {
      slug: 'new-post',
      locales: {
        en: { title: 'A new post', body: 'Body of the new post' },
        zh: { title: '新文章', body: '正文' },
      },
      summary: 'New post',
    },
  });
  d = await f.view();
  expect(Object.keys(review(d).article.draft.locales)).toEqual(['en']);
  d = await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
  });
  // Approving the primary publishes nothing yet: the Agent translates it.
  expect(d.work.flow.stages[d.work.stageIndex].kind).toBe('agent');
  expect(d.work.release).toBeUndefined();
  expect(d.work.delivery.translateFrom).toMatchObject({
    text: { title: 'A new post', body: 'Body of the new post' },
    fields: ['title', 'body'],
  });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'translate',
    write: ['zh'],
    approved: { title: 'A new post', body: 'Body of the new post' },
  });
  // The translation adds the other language; the primary stays as approved.
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: {
      locales: {
        en: { title: 'Changed while translating' },
        zh: { title: '一篇新文章', body: '新文章的正文' },
      },
      summary: 'Translated into Chinese',
    },
  });
  d = await f.view();
  expect(review(d).article.draft).toMatchObject({
    slug: 'new-post',
    summary: 'Translated into Chinese',
    locales: {
      en: { title: 'A new post', body: 'Body of the new post' },
      zh: { title: '一篇新文章', body: '新文章的正文' },
    },
  });
  d = await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
  });
  await f.settle();
  expect(f.cms.state.rows.find((r) => r.slug === 'new-post')).toMatchObject({
    title: 'A new post',
    title_cn: '一篇新文章',
    content_cn: '新文章的正文',
  });
});

// 2026-11-04 (T-62): the step told a new CMS article to go in the blog folder with its frontmatter; the article's
// fields and address come from the article rules, so the instruction names only what to write.
test('a blog post written as an article gets the instruction for both places, without a repository', async () => {
  const f = await fixture();
  await f.command('startTask', { playbookId: 'blog-post' });
  const { run } = await claim(f);
  expect(run.mode).toBe('article');
  expect(run.input.repo).toBeNull();
  expect(run.input.article.action).toBe('create');
  expect(run.input.stage.instruction).toBe(
    systemMessageText('playbooks.writeBlogPostTaskBrief'),
  );
  expect(run.input.stage.instruction).not.toMatch(/目录|frontmatter/);
});

// 2026-10-27 (T-47): with the project, the brief and the outline in Chinese, the Agent wrote a Chinese-only new article
// for a target whose first language is English, and read the rejection (locale:en) as a setting to fix.
test('languages: without a choice, the first language of the target is named the primary; a draft in another language comes back in plain words', async () => {
  const f = await fixture();
  const d = await f.command('startTask', { playbookId: 'blog-post' });
  // Every language is still written at once, as before.
  expect(d.work.delivery.locales).toBeUndefined();
  const { run } = await claim(f);
  expect(run.input.article.languages).toEqual({
    primary: 'en',
    others: ['zh', 'ja'],
    phase: 'all',
    write: ['en', 'zh', 'ja'],
  });
  // The project language is the one for notes, not the article's.
  expect(run.input.language).toBe('zh-CN');
  const stored = f.state.nrSnapshots.find((row) =>
    row.key.endsWith(run.id),
  ).payload;
  const result = (locales) => ({
    ok: true,
    content: '写了一篇新文章。',
    article: { slug: 'agent-governance', locales, summary: '新文章' },
  });
  // What `task result` answers, so the Agent can rewrite and submit again.
  await expect(
    f.s.validateAgentResult(
      stored,
      result({ zh: { title: 'AI Agent 治理平台', body: '中文正文' } }),
    ),
  ).rejects.toMatchObject({
    status: 422,
    message: '新文章必须有英语（en）的标题和正文，这次只写了：中文（zh）。',
  });
  await expect(
    f.s.validateAgentResult(stored, result({ en: { title: 'Governance' } })),
  ).rejects.toMatchObject({
    message: '新文章的英语（en）要同时有标题和正文，这次缺少 body。',
  });
  await expect(
    f.s.validateAgentResult(
      stored,
      result({ fr: { title: 'Gouvernance', body: 'Texte' } }),
    ),
  ).rejects.toMatchObject({
    message:
      '发布目标“NocoBase CMS”没有法语（fr），只能写：英语（en）、中文（zh）、日语（ja）。',
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ...result({
      en: { title: 'AI agent governance', body: 'English body' },
      zh: { title: 'AI Agent 治理平台', body: '中文正文' },
    }),
  });
  expect(Object.keys(review(await f.view()).article.draft.locales)).toEqual([
    'en',
    'zh',
  ]);
});

test('languages: a new article in a primary chosen at start other than the first language of the target is accepted, then translated', async () => {
  const f = await fixture({ news: [newsRow()] });
  let d = await f.command('startTask', {
    playbookId: 'blog-post',
    delivery: { targetId: 'cms', locales: ['zh', 'en'], also: ['news'] },
  });
  expect(d.work.delivery.locales).toEqual(['zh', 'en']);
  let { run } = await claim(f);
  expect(run.input.article.languages).toMatchObject({
    primary: 'zh',
    phase: 'primary',
    write: ['zh'],
  });
  // English while this step writes Chinese only: said as such, instead of an empty draft.
  await expect(
    finish(f, {
      taskId: '1',
      runId: run.id,
      ok: true,
      content: 'Wrote it',
      article: {
        slug: 'zh-first',
        locales: { en: { title: 'Chinese first', body: 'English body' } },
        summary: 'New post',
      },
    }),
  ).rejects.toMatchObject({
    status: 422,
    message:
      '这一步只写主语言中文（zh），其他语言在审核通过后再翻译；这次只写了：英语（en）。',
  });
  // The other target is checked once the translation is in: English is still to come.
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '写了中文版。',
    article: {
      slug: 'zh-first',
      locales: { zh: { title: '中文在先', body: '中文正文' } },
      summary: '新文章',
    },
  });
  d = await f.view();
  expect(Object.keys(review(d).article.draft.locales)).toEqual(['zh']);
  // The person editor keeps the same rule: the primary needs both a title and a body.
  await expect(
    f.command('editArticleDraft', {
      stageKey: d.work.flow.stages[d.work.stageIndex].key,
      artifactId: review(d).id,
      article: { slug: 'zh-first', locales: { zh: { title: '中文在先' } } },
    }),
  ).rejects.toMatchObject({
    status: 400,
    message: '新文章的中文（zh）要同时有标题和正文，这次缺少 body。',
  });
  d = await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
  });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'translate',
    write: ['en'],
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: {
      locales: { en: { title: 'Chinese first', body: 'English body' } },
      summary: 'Translated into English',
    },
  });
  d = await approveCurrent(f);
  expect(d.work.release.state).not.toMatch(/^publish/);
  expect(f.cms.state.rows.find((r) => r.slug === 'zh-first')).toMatchObject({
    title: 'Chinese first',
    content: 'English body',
    title_cn: '中文在先',
    content_cn: '中文正文',
  });
  expect(f.news.state.rows.find((r) => r.slug === 'zh-first')).toMatchObject({
    title: 'Chinese first',
    content: 'English body',
    content_cn: '中文正文',
  });
});

// 2026-10-28 (T-53): updating an existing article re-translated the whole new English into the other languages, and a
// primary-only file the Agent submitted by mistake passed as the translation, with Chinese and Japanese unchanged.
test('languages: an update edits the languages the article has with the primary changes, translates the one it lacks, and refuses a result without them', async () => {
  const f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', {
    playbookId: 'optimize-page',
    delivery: { locales: ['en', 'zh', 'ja'] },
  });
  let { run } = await claim(f);
  expect(run.input.article.languages.phase).toBe('primary');
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Changed the English title and added a paragraph.',
    article: {
      locales: {
        en: {
          title: 'Hello, world',
          body: '# Hello\n\nEnglish body\n\nA new paragraph',
        },
      },
      summary: 'New title',
    },
  });
  let d = await approveCurrent(f);
  // Chinese is there already: it is updated in place, and the approval says so.
  expect(
    d.work.history.filter((e) => e.action === 'approveStage').at(-1),
  ).toMatchObject({
    action: 'approveStage',
    note: 'update',
  });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toEqual({
    primary: 'en',
    others: ['zh', 'ja'],
    phase: 'update',
    write: ['zh', 'ja'],
    // The whole approved text, for the language the article lacks.
    approved: {
      title: 'Hello, world',
      description: 'Old summary',
      body: '# Hello\n\nEnglish body\n\nA new paragraph',
      fields: ['title', 'description', 'body'],
    },
    update: ['zh'],
    translate: ['ja'],
    // What the primary changed, for Chinese to get the same edits.
    changes: [
      { field: 'title', before: 'Hello', after: 'Hello, world' },
      {
        field: 'body',
        edits: [{ near: 'English body', before: '', after: 'A new paragraph' }],
      },
    ],
  });
  // Chinese is edited from its own current text, in the source.
  expect(run.input.article.source.locales.zh).toMatchObject({ title: '你好' });
  const stored = f.state.nrSnapshots.find((row) =>
    row.key.endsWith(run.id),
  ).payload;
  // The primary-only file of the earlier run: refused in words, so the Agent submits what it wrote this time.
  await expect(
    f.s.validateAgentResult(stored, {
      ok: true,
      content: 'Changed the English title.',
      article: {
        locales: { en: { title: 'Hello, world' } },
        summary: 'New title',
      },
    }),
  ).rejects.toMatchObject({
    status: 422,
    message:
      '这一步要写中文（zh）、日语（ja），英语（en）已经审核通过，不用再写；这次只写了：英语（en）。',
  });
  // Chinese as it was, Japanese not written: accepted, and the review shows that nothing changed in them.
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Nothing to change.',
    article: { locales: { zh: { title: '你好' } }, summary: 'No changes' },
  });
  d = await f.view();
  expect(review(d).article.changes.filter((c) => !c.startsWith('en.'))).toEqual(
    [],
  );
  // Done again (the card's Update again): still an update in place.
  await f.command('requestStageChanges', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
    comment: 'Chinese and Japanese did not change.',
  });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'update',
    update: ['zh'],
    translate: ['ja'],
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Updated Chinese and translated Japanese.',
    article: {
      locales: {
        zh: {
          title: '你好，世界',
          body: '# 你好\n\n中文正文\n\n新的一段',
        },
        ja: {
          title: 'こんにちは、世界',
          description: '古い要約',
          body: '# こんにちは\n\n英語の本文\n\n新しい段落',
        },
      },
      summary: 'Updated Chinese',
    },
  });
  d = await f.view();
  expect([...review(d).article.changes].sort()).toEqual([
    'en.body',
    'en.title',
    'ja.body',
    'ja.description',
    'ja.title',
    'zh.body',
    'zh.title',
  ]);
  await approveCurrent(f);
  expect(f.cms.state.rows.find((r) => r.slug === 'hello')).toMatchObject({
    title: 'Hello, world',
    description: 'Old summary',
    title_cn: '你好，世界',
    description_cn: '旧摘要',
    content_cn: '# 你好\n\n中文正文\n\n新的一段',
    title_ja: 'こんにちは、世界',
  });
});

test('languages: a new article and an update of an article without the other languages translate the whole approved text', async () => {
  const f = await fixture();
  // The article has English and Chinese; only Japanese is written after English.
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', {
    playbookId: 'optimize-page',
    delivery: { locales: ['en', 'ja'] },
  });
  let { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'New title',
    article: { locales: { en: { title: 'Hello, world' } }, summary: 'Title' },
  });
  const d = await approveCurrent(f);
  expect(
    d.work.history.filter((e) => e.action === 'approveStage').at(-1),
  ).toMatchObject({
    action: 'approveStage',
    note: 'translate',
  });
  ({ run } = await claim(f));
  // Every field, not only the title the primary changed: Japanese is not there yet.
  expect(run.input.article.languages).toEqual({
    primary: 'en',
    others: ['ja'],
    phase: 'translate',
    write: ['ja'],
    approved: {
      title: 'Hello, world',
      description: 'Old summary',
      body: '# Hello\n\nEnglish body',
      fields: ['title', 'description', 'body'],
    },
  });
});

test('translation: the published article is translated into the languages it lacks, the source is kept, one publish writes them', async () => {
  const f = await fixture();
  let d = await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  // The languages the article has text in (Japanese is empty).
  expect(d.work.article.locales).toEqual(['en', 'zh']);
  d = await f.command('startTask', { playbookId: 'sync-translations' });
  expect(d.work.flow.stages.map((s) => s.kind)).toEqual([
    'agent',
    'review',
    'release',
    'observe',
  ]);
  // Without a choice: from the target's first language the article has into the one it lacks. The article as
  // published stands in for an approved primary, so the first run already translates.
  expect(d.work.delivery).toMatchObject({
    kind: 'article',
    targetId: 'cms',
    articleId: '7',
    locales: ['en', 'ja'],
    translateFrom: {
      artifactId: null,
      published: true,
      by: '1',
      text: {
        title: 'Hello',
        description: 'Old summary',
        body: '# Hello\n\nEnglish body',
      },
      fields: ['title', 'description', 'body'],
    },
  });
  const { run } = await claim(f);
  expect(run.mode).toBe('article');
  expect(run.input.article.languages).toMatchObject({
    primary: 'en',
    others: ['ja'],
    phase: 'translate',
    write: ['ja'],
    approved: { title: 'Hello', fields: ['title', 'description', 'body'] },
  });
  // What the Agent writes in the source language is left out: only the translation is proposed.
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated into Japanese',
    article: {
      locales: {
        en: { title: 'Changed while translating' },
        ja: {
          title: 'こんにちは',
          description: '要約',
          body: '# こんにちは\n\n本文',
        },
      },
      summary: 'Translated into Japanese',
    },
  });
  d = await f.view();
  expect(review(d).article.draft.locales).toEqual({
    ja: {
      title: 'こんにちは',
      description: '要約',
      body: '# こんにちは\n\n本文',
    },
  });
  expect([...review(d).article.changes].sort()).toEqual([
    'ja.body',
    'ja.description',
    'ja.title',
  ]);
  d = await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
  });
  // One approval publishes: there is no primary round to approve first.
  expect(d.work.release.state).toBe('publishing');
  await f.settle();
  expect(f.cms.state.rows.find((r) => r.slug === 'hello')).toMatchObject({
    title: 'Hello',
    content: '# Hello\n\nEnglish body',
    title_cn: '你好',
    title_ja: 'こんにちは',
    content_ja: '# こんにちは\n\n本文',
  });
});

test('translation: chosen languages bring a translation up to date; changes requested stay a translation', async () => {
  const f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  // The other targets and the repository choice do not apply: a translation goes to the article's own target.
  let d = await f.command('startTask', {
    playbookId: 'sync-translations',
    delivery: { locales: ['zh', 'en'], also: ['news'] },
  });
  expect(d.work.delivery.also).toBeUndefined();
  expect(d.work.delivery.locales).toEqual(['zh', 'en']);
  expect(d.work.delivery.translateFrom.text.title).toBe('你好');
  let { run } = await claim(f);
  expect(run.input.article.languages).toMatchObject({
    phase: 'translate',
    write: ['en'],
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Updated the English translation',
    article: {
      locales: { en: { body: '# Hello\n\nUpdated English body' } },
      summary: 'Updated English',
    },
  });
  d = await f.view();
  await f.command('requestStageChanges', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
    comment: 'Keep the heading as it was',
  });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'translate',
    write: ['en'],
  });
});

test('translation: a new article, a source without text or nothing to translate stops the start', async () => {
  const f = await fixture();
  await expect(
    f.command('startTask', {
      playbookId: 'sync-translations',
      delivery: { targetId: 'cms' },
    }),
  ).rejects.toMatchObject({ status: 409 });
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await expect(
    f.command('startTask', {
      playbookId: 'sync-translations',
      delivery: { locales: ['ja', 'en'] },
    }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    f.command('startTask', {
      playbookId: 'sync-translations',
      delivery: { locales: ['en'] },
    }),
  ).rejects.toMatchObject({ status: 400 });
  expect((await f.view()).work.flow).toBeFalsy();
  // Another playbook on the same article keeps the earlier behaviour: nothing is translated at start.
  const d = await f.command('startTask', { playbookId: 'optimize-page' });
  expect(d.work.delivery.translateFrom).toBeUndefined();
});

// Accept and start (2026-10-24): an accepted outline handed over to a blog post starts at once, as a new article on the
// default target; a new docs page with no page to find its article waits for a person to pick one.
async function acceptOutline(f, next, extra = {}) {
  await f.command('startTask', { playbookId: 'content-outline' });
  const { run } = await claim(f);
  expect(run.mode).toBe('plan');
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '# Outline',
  });
  const d = await f.view();
  return f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
    next,
    ...extra,
  });
}

test('Accept and start: a blog post handed over from an outline starts as a new article on the default target', async () => {
  const f = await fixture({ news: [] });
  const d = await acceptOutline(f, 'blog-post');
  expect(d.work.stage).toBe('done');
  const child = await f.s.get('1', d.work.nextTaskId);
  // The start card's languages: every language of the target, its first as the primary (2026-10-27).
  expect(child.work.delivery).toMatchObject({
    kind: 'article',
    targetId: 'cms',
    articleId: null,
    locales: ['en', 'zh', 'ja'],
  });
  expect(child.runs).toEqual([
    expect.objectContaining({ status: 'queued', mode: 'article' }),
  ]);
  const { run } = await claim(f);
  expect(run.input.article.languages).toMatchObject({
    primary: 'en',
    phase: 'primary',
    write: ['en'],
  });
  expect(d.related).toEqual([
    expect.objectContaining({ relation: 'next', state: 'doing' }),
  ]);
});

test('Accept and start: a new docs page with no article found from its page waits at Start after review', async () => {
  const f = await fixture();
  const d = await acceptOutline(f, 'new-doc');
  expect(d.work.stage).toBe('done');
  const child = await f.s.get('1', d.work.nextTaskId);
  expect(child.work.flow).toBeUndefined();
  expect(child.work.delivery).toBeUndefined();
  expect(child.runs).toEqual([]);
  expect(d.related).toEqual([
    expect.objectContaining({ relation: 'next', state: 'todo' }),
  ]);
});

// 2026-10-30 (T-58): a hand-off wrote English first in a Chinese project, and the primary could not be changed.
test('Accept and start: the primary is the project AI content language, or the one chosen with the hand-over', async () => {
  let f = await fixture({ news: [] });
  f.s.p.project = async () => ({
    name: 'Synthetic',
    writingStyle: 'Plain',
    language: 'zh-CN',
  });
  let d = await acceptOutline(f, 'blog-post');
  expect((await f.s.get('1', d.work.nextTaskId)).work.delivery.locales).toEqual(
    ['zh', 'en', 'ja'],
  );
  let { run } = await claim(f);
  expect(run.input.article.languages).toMatchObject({
    primary: 'zh',
    phase: 'primary',
  });
  f = await fixture({ news: [] });
  f.s.p.project = async () => ({
    name: 'Synthetic',
    writingStyle: 'Plain',
    language: 'zh-CN',
  });
  d = await acceptOutline(f, 'blog-post', {
    nextLocales: ['ja', 'en', 'zh', 'not a locale!'],
  });
  const child = await f.s.get('1', d.work.nextTaskId);
  expect(child.task.evidence.handoff.locales).toEqual(['ja', 'en', 'zh']);
  expect(child.work.delivery.locales).toEqual(['ja', 'en', 'zh']);
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({ primary: 'ja' });
});

test('languages: the primary can change before it is approved, writing a new version in it; not once the translation started', async () => {
  const f = await fixture();
  await f.command('startTask', {
    playbookId: 'blog-post',
    delivery: { targetId: 'cms', locales: ['en', 'zh', 'ja'] },
  });
  let { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'English first. 中文草稿：新的文章正文',
    article: {
      slug: 'new-post',
      locales: { en: { title: 'A new post', body: 'Body' } },
      summary: 'New post',
    },
  });
  let d = await f.view();
  const stageKey = d.work.flow.stages[d.work.stageIndex].key,
    artifactId = review(d).id;
  await expect(
    f.command('changePrimary', { stageKey, artifactId, locale: 'fr' }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    f.command('changePrimary', { stageKey, artifactId, locale: 'en' }),
  ).rejects.toMatchObject({ status: 409 });
  d = await f.command('changePrimary', {
    stageKey,
    artifactId,
    locale: 'zh',
    comment: 'Rewrite it in Chinese',
  });
  // The former primary stays, to be translated with the others once Chinese is approved.
  expect(d.work.delivery.locales).toEqual(['zh', 'en', 'ja']);
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'changePrimary',
    note: 'zh',
  });
  expect(d.work.history.at(-1).comment).toBeUndefined();
  expect(d.work.flow.stages[d.work.stageIndex].kind).toBe('agent');
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    primary: 'zh',
    others: ['en', 'ja'],
    phase: 'primary',
    write: ['zh'],
  });
  expect(run.input.feedback).toEqual(['Rewrite it in Chinese']);
  // The version it replaces, notes included, goes to the Agent with the request.
  expect(JSON.stringify(run.input)).toContain('中文草稿');
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Chinese now',
    article: {
      slug: 'new-post',
      locales: { zh: { title: '新文章', body: '新的文章正文' } },
      summary: 'Chinese',
    },
  });
  d = await f.view();
  // The English version it replaces is not carried into it: English is translated from Chinese once approved.
  expect(review(d).article.draft.locales).toEqual({
    zh: { title: '新文章', body: '新的文章正文' },
  });
  await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
  });
  ({ run } = await claim(f));
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: {
      slug: 'new-post',
      locales: {
        en: { title: 'A new post', body: 'Body' },
        ja: { title: '新しい記事', body: '本文' },
      },
      summary: 'Translated',
    },
  });
  d = await f.view();
  // The translation is under review: the primary was approved and cannot change any more.
  await expect(
    f.command('changePrimary', {
      stageKey: d.work.flow.stages[d.work.stageIndex].key,
      artifactId: review(d).id,
      locale: 'en',
    }),
  ).rejects.toMatchObject({ status: 409 });
});

// Tasks carry their pages (2026-10-29): the start card reads where each one is changed, a start that leaves some to
// other tasks names the ones it changes, and the tasks split off for the rest are its siblings.
const hello = 'https://www.example.com/en/blog/hello',
  pricing = 'https://www.example.com/pricing',
  missing = 'https://www.example.com/en/blog/missing';

test('task pages: each page is read as an article or a page of the site, with its title; a start names the pages it keeps', async () => {
  const f = await fixture();
  f.state.nrTasks[0].evidence = { pages: [pricing, hello, missing] };
  f.state.nrSnapshots.push({
    id: 900,
    key: 'site-content:1',
    payload: { pages: [{ url: pricing, title: 'Pricing' }] },
  });
  const places = await f.s.pagePlaces('1', '1');
  expect(places.article).toMatchObject({ targetId: 'cms', articleId: '7' });
  expect(places.unchecked).toBe(false);
  // A page no target's pattern reads costs no request; one it reads but has no article is the site's own.
  expect(places.pages).toEqual([
    { url: pricing, title: 'Pricing' },
    {
      url: hello,
      article: expect.objectContaining({ articleId: '7', slug: 'hello' }),
    },
    { url: missing },
  ]);
  await expect(
    f.command('startTask', {
      playbookId: 'optimize-page',
      pages: ['https://www.example.com/elsewhere'],
    }),
  ).rejects.toMatchObject({ status: 409 });
  await f.s.agents.saveRepo('1', {
    repo: 'org/site',
    baseBranch: 'main',
    revision: 1,
  });
  const d = await f.command('startTask', {
    playbookId: 'optimize-page',
    pages: [pricing, missing],
  });
  expect(d.work.pages).toEqual([pricing, missing]);
  const task = f.state.nrTasks[0];
  expect(f.s.numberPages(task, d.work)).toEqual([pricing, missing]);
  const { run } = await claim(f);
  expect(run.input.pagesToChange).toEqual([pricing, missing]);
});

test('task pages: the titles alone are read without asking the publishing targets, for a started task', async () => {
  const f = await fixture();
  f.state.nrTasks[0].evidence = { pages: [pricing, hello] };
  f.state.nrSnapshots.push({
    id: 902,
    key: 'site-content:1',
    payload: { pages: [{ url: pricing, title: 'Pricing' }] },
  });
  const match = vi.spyOn(f.s.p.articleTargets, 'match');
  expect(await f.s.pagePlaces('1', '1', false)).toEqual({
    article: null,
    unchecked: false,
    pages: [{ url: pricing, title: 'Pricing' }, { url: hello }],
  });
  expect(match).not.toHaveBeenCalled();
});

test('task pages: the start card reuses a recent complete lookup, and unreadable targets leave the pages unchecked', async () => {
  const f = await fixture();
  f.state.nrTasks[0].evidence = { pages: [hello] };
  const match = vi.spyOn(f.s.p.articleTargets, 'match');
  const first = await f.s.pagePlaces('1', '1');
  expect(await f.s.pagePlaces('1', '1')).toEqual(first);
  expect(match).toHaveBeenCalledTimes(1);
  const unreadable = Object.assign(new Error('unreadable'), { status: 503 });
  vi.spyOn(f.s.p.articleTargets, 'targets').mockImplementation(() => {
    throw unreadable;
  });
  match.mockRejectedValueOnce(unreadable);
  expect(await f.s.pagePlaces('1', '1')).toMatchObject({
    unchecked: true,
    pages: [{ url: hello, unchecked: true }],
  });
});

test('task pages: the tasks split off a task are listed as its siblings, with their pages', async () => {
  const f = await fixture();
  f.state.nrTasks[0].evidence = { proposalId: 'p1', pages: [pricing, hello] };
  f.state.nrTasks.push({
    id: 2,
    projectId: '1',
    title: 'Improve the hello post',
    brief: 'b',
    status: '待处理',
    evidence: { no: 2, proposalId: 'p2', page: hello, pages: [hello] },
  });
  f.state.nrSnapshots.push({
    id: 901,
    key: 'strategy:1',
    payload: {
      proposals: [
        { id: 'p2', taskId: 2, group: 'p1' },
        { id: 'p1', taskId: 1 },
      ],
    },
  });
  expect((await f.view()).related).toEqual([
    expect.objectContaining({ id: 2, relation: 'sibling', pages: [hello] }),
  ]);
  expect((await f.s.get('1', '2')).related).toEqual([
    expect.objectContaining({
      id: 1,
      relation: 'sibling',
      pages: [pricing, hello],
    }),
  ]);
});

// 2026-11-04 (T-33): the record of a published article (Results › What was done) copied the Agent's summary for the
// reviewer, "awaiting human review" included.
test('release note: the record says what the approved version changed, not where the review stood; a note the owner writes wins', async () => {
  const draft = {
    locales: { zh: { body: '# 你好\n\n改写后的中文正文，包含新的内链。' } },
    verifyText: '改写后的中文正文',
    summary: '按你的意见改写了中文正文。保留其他语言，等待人工审核。',
  };
  let f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  let { d } = await draftAndApprove(f, {
    ...draft,
    release: '改写了中文正文，新增一处内链。',
  });
  expect(d.work.release.note).toBe('改写了中文正文，新增一处内链。');
  // The summary stays the reviewer's.
  expect(
    d.work.results.find((x) => x?.id === d.work.release.article.artifactId)
      .article.draft.summary,
  ).toBe(draft.summary);
  // Without a release sentence (a Runner from before), the summary without the review.
  f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  ({ d } = await draftAndApprove(f, draft));
  expect(d.work.release.note).toBe('改写了中文正文。');
  // The owner's own note is kept as written.
  f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  const { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '改了中文正文。',
    article: draft,
  });
  d = await f.view();
  d = await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
    release: { note: '负责人写的发布说明' },
  });
  expect(d.work.release.note).toBe('负责人写的发布说明');
});

// 2026-11-04 (T-52): with several languages the record held the last step's summary, about translating, and nothing of
// what the approved primary version changed.
async function updateInLanguages(f, primary, others) {
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', {
    playbookId: 'optimize-page',
    delivery: { locales: ['en', 'zh', 'ja'] },
  });
  let { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Changed the English title.',
    article: { locales: { en: { title: 'Hello, world' } }, ...primary },
  });
  await approveCurrent(f);
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'update',
    update: ['zh'],
    translate: ['ja'],
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Updated Chinese and translated Japanese.',
    article: {
      locales: {
        zh: { title: '你好，世界' },
        ja: { title: 'こんにちは、世界', body: '# こんにちは\n\n本文' },
      },
      ...others,
    },
  });
  return approveCurrent(f);
}
test('release note: with several languages, the primary version approved and a line for the languages updated or translated, in the project language', async () => {
  const f = await fixture({ language: 'en-US' });
  const d = await updateInLanguages(
    f,
    {
      summary:
        'Per your feedback, a shorter English title. Chinese and Japanese follow once it is approved.',
      release: 'Shortened the English title.',
    },
    {
      summary: 'Updated the Chinese title and translated Japanese.',
      release: 'Translated the title.',
    },
  );
  expect(d.work.release.note).toBe(
    'Shortened the English title.\nMade the same changes in Chinese. Translated into Japanese.',
  );
});

test('release note: notes copied from a summary before are written again once by the same rule; a note the owner wrote stays', async () => {
  const f = await fixture();
  const primary = '按你的意见改写了英文标题。中文、日文在审核通过后再同步。';
  let d = await updateInLanguages(
    f,
    { summary: primary },
    { summary: '把英文标题的改动同步到了中文，并翻译成日语。' },
  );
  const shipped = d.work.results.find(
    (x) => x?.id === d.work.release.article.artifactId,
  );
  const expected =
    '改写了英文标题。\n已在中文版本中做了相同修改。已翻译成日语。';
  expect(d.work.release.note).toBe(expected);
  // As recorded before: the translation step's summary, in the release and the receipt.
  const work = () => f.state.nrTasks[0].evidence.work;
  const old = shipped.article.draft.summary;
  work().release.note = old;
  work().receipt = {
    note: old,
    url: '',
    recordedAt: '2026-11-01T00:00:00.000Z',
    recordedBy: 'system',
  };
  const history = work().history.length;
  expect(await f.s.articleFlow.repairNotes()).toBe(1);
  d = await f.view();
  expect(d.work.release.note).toBe(expected);
  expect(d.work.receipt.note).toBe(expected);
  expect(d.work.history).toHaveLength(history);
  // Once only.
  work().release.note = old;
  expect(await f.s.articleFlow.repairNotes()).toBe(0);
  expect((await f.view()).work.release.note).toBe(old);
  // A note the owner wrote is never rewritten, nor a receipt that is not a copy of the note.
  f.state.nrSnapshots = f.state.nrSnapshots.filter(
    (r) => r.key !== 'nr-migrations:release-notes-1',
  );
  work().release.note = 'Typed by the owner';
  work().receipt.note = old;
  expect(await f.s.articleFlow.repairNotes()).toBe(0);
  d = await f.view();
  expect(d.work.release.note).toBe('Typed by the owner');
  expect(d.work.receipt.note).toBe(old);
});

// Images on a started task (2026-11-03): a stand-in for the task media store (manual-tasks.ts), with the person's
// uploads linked to a task when a message or an edit uses them.
function fakeTaskImages() {
  const files = new Map<
    string,
    { name: string; bytes: Buffer; taskId: string | null; type?: string }
  >();
  const extOf = (name: string) => name.slice(name.lastIndexOf('.') + 1);
  return {
    files,
    add(name: string, type?: string) {
      const id = randomUUID();
      files.set(id, {
        name,
        bytes: Buffer.from(`bytes of ${name}`),
        taskId: null,
        ...(type ? { type } : {}),
      });
      return id;
    },
    // Documents sent with a message or change request (2026-11-15): linked as images are, only documents.
    linkDocuments: async (
      _conn,
      _actor,
      _project,
      taskId: string,
      ids: string[],
    ) =>
      ids.map((id) => {
        const file = files.get(id);
        if (!file?.type || (file.taskId && file.taskId !== taskId))
          throw Object.assign(new Error('unavailable'), {
            reason: 'TASK_FILE_UNAVAILABLE',
          });
        file.taskId = taskId;
        return {
          id,
          name: file.name,
          ref: `/uploads/task-media/${id}.${extOf(file.name)}`,
          type: file.type,
          size: file.bytes.length,
        };
      }),
    linkImages: async (
      _conn,
      _actor,
      _project,
      taskId: string,
      ids: string[],
    ) =>
      ids.map((id) => {
        const file = files.get(id);
        if (!file || file.type || (file.taskId && file.taskId !== taskId))
          throw Object.assign(new Error('unavailable'), {
            reason: 'TASK_IMAGE_UNAVAILABLE',
          });
        file.taskId = taskId;
        return { id, name: file.name, ref: `/uploads/task-media/${id}.png` };
      }),
    forAgent: async (_conn, _project, taskId: string, ids: string[]) =>
      ids.flatMap((id) => {
        const file = files.get(id);
        return file?.taskId === taskId
          ? [
              {
                id,
                name: file.name,
                type: file.type ?? 'image/png',
                size: file.bytes.length,
                ext: extOf(file.name),
                read: async () => file.bytes,
              },
            ]
          : [];
      }),
  };
}

test('message images reach the run numbered; publishing uploads only the images the article shows, at their CMS address', async () => {
  const f = await fixture();
  const images = fakeTaskImages();
  f.s.p.taskAttachments = images;
  const circled = images.add('circled.png'),
    workspace = images.add('nocobase-3-workspace.png');
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  const text =
    'Image 1 circles a line to delete. Put Image 2 in the NocoBase 3 section.';
  let d = await f.command('comment', {
    comment: text,
    imageIds: [circled, workspace],
  });
  const ref = (id: string) => `/uploads/task-media/${id}.png`;
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'comment',
    comment: text,
    images: [
      { id: circled, name: 'circled.png', ref: ref(circled) },
      { id: workspace, name: 'nocobase-3-workspace.png', ref: ref(workspace) },
    ],
  });
  expect(d.work.images).toEqual([circled, workspace]);
  // At most ten images a message, each once, and only the person's own uploads that are still there.
  for (const [imageIds, status] of [
    [Array.from({ length: 11 }, () => randomUUID()), 400],
    [[circled, circled], 400],
    [['not-an-id'], 400],
    [[randomUUID()], 409],
  ] as const)
    await expect(
      f.command('comment', { comment: 'x', imageIds }),
    ).rejects.toMatchObject({ status });

  await f.command('startTask', { playbookId: 'optimize-page' });
  const { run } = await claim(f);
  // The run reads the message with its images numbered as the text calls them.
  expect(run.input.notes).toEqual([
    {
      text,
      images: [
        { number: 1, name: 'circled.png', ref: ref(circled) },
        { number: 2, name: 'nocobase-3-workspace.png', ref: ref(workspace) },
      ],
    },
  ]);
  const body = `# 你好\n\nNocoBase 3 的工作台如下图所示。\n\n![NocoBase 3 工作台](${ref(workspace)})`;
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '放了图 2。',
    article: {
      locales: { zh: { body } },
      verifyText: 'NocoBase 3 的工作台如下图所示',
    },
  });
  d = await f.view();
  await f.command('approveStage', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
  });
  await f.settle();
  d = await f.view();
  expect(d.work.release.state).toBe('verifying');
  // Only the image the article shows is uploaded, into the body field's storage; the screenshot pointing at a problem is not.
  expect(
    f.cms.state.uploads.map((u) => [
      u.name,
      u.type,
      u.bytes.toString(),
      u.params.get('attachmentField'),
    ]),
  ).toEqual([
    [
      'nocobase-3-workspace.png',
      'image/png',
      'bytes of nocobase-3-workspace.png',
      'articles.content',
    ],
  ]);
  const address =
    'https://cms.example.com/storage/uploads/1-nocobase-3-workspace.png';
  const write = f.cms.state.requests.filter((r) => r.action === 'update');
  expect(write).toHaveLength(1);
  expect(write[0].body).toEqual({
    content_cn: `# 你好\n\nNocoBase 3 的工作台如下图所示。\n\n![NocoBase 3 工作台](${address})`,
  });
  expect(d.work.imageUrls).toEqual({ cms: { [workspace]: address } });
});

test('a change request’s documents go back to the Agent with it, apart from its images, and reach the redo’s materials', async () => {
  const f = await fixture();
  const files = fakeTaskImages();
  f.s.p.taskAttachments = files;
  const shot = files.add('circled.png'),
    terms = files.add('新建文本文档 (2).txt', 'text/plain'),
    outline = files.add('outline.md', 'text/markdown');
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  let { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'First version.',
    article: {
      locales: { zh: { title: '你好，世界' } },
      verifyText: '你好',
    },
  });
  let d = await f.view();
  const comment = '图 1 圈的段落删掉；术语按附件统一，结构按 outline.md。';
  const request = {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
    artifactId: review(d).id,
    comment,
  };
  // At most ten files a message, images and documents together, each once, and each of its own kind.
  for (const [values, status] of [
    [
      {
        imageIds: [shot],
        documentIds: Array.from({ length: 10 }, () => randomUUID()),
      },
      400,
    ],
    [{ imageIds: [shot], documentIds: [shot] }, 400],
    [{ documentIds: ['not-an-id'] }, 400],
    [{ documentIds: 'x' }, 400],
    [{ documentIds: [shot] }, 409],
    [{ imageIds: [terms] }, 409],
  ] as const)
    await expect(
      f.command('requestStageChanges', { ...request, ...values }),
    ).rejects.toMatchObject({ status });
  d = await f.command('requestStageChanges', {
    ...request,
    imageIds: [shot],
    documentIds: [terms, outline],
  });
  const ref = (id: string, ext: string) => `/uploads/task-media/${id}.${ext}`;
  const sent = [
    {
      id: terms,
      name: '新建文本文档 (2).txt',
      ref: ref(terms, 'txt'),
      type: 'text/plain',
      size: Buffer.byteLength('bytes of 新建文本文档 (2).txt'),
    },
    {
      id: outline,
      name: 'outline.md',
      ref: ref(outline, 'md'),
      type: 'text/markdown',
      size: Buffer.byteLength('bytes of outline.md'),
    },
  ];
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'requestStageChanges',
    comment,
    images: [{ id: shot, name: 'circled.png', ref: ref(shot, 'png') }],
    documents: sent,
  });
  // Readable as the task is; never among the images an article may show.
  expect(d.work.documents).toEqual([terms, outline]);
  expect(d.work.images).toEqual([shot]);
  ({ run } = await claim(f));
  expect(run.input.feedback).toEqual([
    {
      text: comment,
      images: [{ number: 1, name: 'circled.png', ref: ref(shot, 'png') }],
      documents: [
        {
          name: '新建文本文档 (2).txt',
          type: 'text/plain',
          ref: ref(terms, 'txt'),
        },
        { name: 'outline.md', type: 'text/markdown', ref: ref(outline, 'md') },
      ],
    },
  ]);
  // The run's materials hold each document's original for the Agent to decode and read.
  const materials = await (
    f.s.runtime as unknown as {
      materials(
        conn: unknown,
        runId: string,
        content: boolean,
      ): Promise<{
        context: { materials: Record<string, string> };
        bundle: { files: { path: string; content: string }[] };
      }>;
    }
  ).materials({}, run.pluginRunId, true);
  expect(materials.context.materials.documents).toBe(
    '.nocoreach-materials/documents.json',
  );
  const index = JSON.parse(
    materials.bundle.files.find((x) => x.path === 'documents.json')!.content,
  );
  expect(index.map((e: { name: string }) => e.name)).toEqual([
    '新建文本文档 (2).txt',
    'outline.md',
  ]);
  expect(
    Buffer.from(
      materials.bundle.files.find((x) => x.path === index[0].base64)!.content,
      'base64',
    ).toString(),
  ).toBe('bytes of 新建文本文档 (2).txt');
});

test('an image the CMS key may not upload stops publishing before the article; a retry uploads it once', async () => {
  const f = await fixture();
  const images = fakeTaskImages();
  f.s.p.taskAttachments = images;
  const shot = images.add('shot.png');
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('comment', { comment: 'Use Image 1.', imageIds: [shot] });
  await f.command('startTask', { playbookId: 'optimize-page' });
  f.cms.state.uploadDenied = true;
  await draftAndApprove(f, {
    locales: {
      zh: {
        body: `# 你好\n\n新的截图放在这一段的下面。\n\n![截图](/uploads/task-media/${shot}.png)`,
      },
    },
    verifyText: '新的截图放在这一段的下面',
    summary: 'Added the screenshot',
  });
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'publish_failed',
    article: { error: 'image_upload_denied', errorStep: 'images' },
  });
  expect(f.cms.state.requests.some((r) => r.action === 'update')).toBe(false);
  f.cms.state.uploadDenied = false;
  await f.command('retryPublish', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  await f.settle();
  d = await f.view();
  expect(d.work.release.state).toBe('verifying');
  expect(f.cms.state.uploads).toHaveLength(1);
  // A retry after the upload reuses the address kept on the task.
  expect(Object.values(d.work.imageUrls.cms)).toEqual([
    'https://cms.example.com/storage/uploads/1-shot.png',
  ]);
});

// 2026-11-17: every image published to the NocoBase CMS was kept as its storage's bare origin
// (https://static-docs.nocobase.com/): the file never reached the CMS, which kept an attachment without it.
const shotPost = (address: string) => ({
  locales: {
    zh: {
      body: `# 你好\n\n新的截图放在这一段的下面。\n\n![截图](${address})`,
    },
  },
  verifyText: '新的截图放在这一段的下面',
  summary: 'Added the screenshot',
});
async function withShot(f) {
  const images = fakeTaskImages();
  f.s.p.taskAttachments = images;
  const shot = images.add('shot.png');
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('comment', { comment: 'Use Image 1.', imageIds: [shot] });
  await f.command('startTask', { playbookId: 'optimize-page' });
  return shot;
}
const writes = (f) => f.cms.state.requests.filter((r) => r.action === 'update');

test('an image whose address in the CMS does not open stops publishing before the article is written; a retry uploads it again', async () => {
  const f = await fixture();
  const shot = await withShot(f);
  // A file storage that is not public: the file is there, readers cannot open it.
  f.cms.state.closed = true;
  await draftAndApprove(f, shotPost(`/uploads/task-media/${shot}.png`));
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'publish_failed',
    article: {
      error: 'image_address_unusable',
      errorStep: 'images',
      errorDetail: expect.stringContaining(
        'https://cms.example.com/storage/uploads/1-shot.png: did not open',
      ),
    },
  });
  expect(f.cms.state.opened).toEqual([
    'https://cms.example.com/storage/uploads/1-shot.png',
  ]);
  expect(writes(f)).toEqual([]);
  // An address that did not open is not kept.
  expect(d.work.imageUrls).toBeUndefined();
  f.cms.state.closed = false;
  await f.command('retryPublish', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  await f.settle();
  d = await f.view();
  expect(d.work.release.state).toBe('verifying');
  const address = 'https://cms.example.com/storage/uploads/2-shot.png';
  expect(f.cms.state.uploads).toHaveLength(2);
  expect(d.work.imageUrls).toEqual({ cms: { [shot]: address } });
  expect(writes(f)).toHaveLength(1);
  expect(writes(f)[0].body.content_cn).toContain(`![截图](${address})`);
});

test('the bare storage address of an image the CMS kept without its file is never written; one kept by an earlier version is uploaded again', async () => {
  const f = await fixture();
  const shot = await withShot(f);
  f.cms.state.storage = 'https://static.example.com';
  f.cms.state.dropFiles = true;
  await draftAndApprove(f, shotPost(`/uploads/task-media/${shot}.png`));
  let d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'publish_failed',
    article: {
      error: 'image_address_unusable',
      errorStep: 'images',
      errorDetail: 'https://static.example.com/: not the address of a file',
    },
  });
  // Not even opened, and nothing written.
  expect(f.cms.state.opened).toEqual([]);
  expect(writes(f)).toEqual([]);
  // As v1.0.0-beta.87 kept it on production tasks: the bare origin, as if uploaded.
  f.state.nrTasks[0].evidence.work.imageUrls = {
    cms: { [shot]: 'https://static.example.com/' },
  };
  f.cms.state.dropFiles = false;
  await f.command('retryPublish', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  await f.settle();
  d = await f.view();
  expect(d.work.release.state).toBe('verifying');
  const address = 'https://static.example.com/2-shot.png';
  expect(d.work.imageUrls).toEqual({ cms: { [shot]: address } });
  expect(writes(f)).toHaveLength(1);
  expect(writes(f)[0].body.content_cn).toContain(`![截图](${address})`);
  expect(writes(f)[0].body.content_cn).not.toContain(
    'https://static.example.com/)',
  );
});

test('a CMS draft written with broken image addresses is fixed by deleting it in the CMS and pushing it again', async () => {
  const f = await fixture();
  const images = fakeTaskImages();
  f.s.p.taskAttachments = images;
  const shot = images.add('shot.png');
  await f.command('comment', { comment: 'Use Image 1.', imageIds: [shot] });
  await f.command('startTask', { playbookId: 'blog-post' });
  f.cms.state.storage = 'https://static.example.com';
  await draftAndApprove(f, {
    ...freshPost,
    locales: {
      en: {
        ...freshPost.locales.en,
        body: `${freshPost.locales.en.body}\n\n![Shot](/uploads/task-media/${shot}.png)`,
      },
    },
  });
  let d = await f.view();
  expect(d.work.release.state).toBe('awaiting_cms');
  const stageKey = d.work.flow.stages[d.work.stageIndex].key;
  // The draft and the task as v1.0.0-beta.87 left them (task 396981985869825): the bare origin in both.
  const draft = f.cms.state.rows.find((r) => r.slug === 'fresh');
  draft.content = String(draft.content).replace(
    'https://static.example.com/1-shot.png',
    'https://static.example.com/',
  );
  f.state.nrTasks[0].evidence.work.imageUrls = {
    cms: { [shot]: 'https://static.example.com/' },
  };
  // Someone deletes the draft in the CMS; the next check finds it missing, and Push again creates it anew.
  f.cms.state.rows.splice(f.cms.state.rows.indexOf(draft), 1);
  cmsDue(f);
  await f.s.articleFlow.tick();
  expect((await f.view()).work.release.article.cms.status).toBe('missing');
  await f.command('repushDraft', { stageKey });
  await f.settle();
  d = await f.view();
  const again = f.cms.state.rows.find((r) => r.slug === 'fresh');
  const address = 'https://static.example.com/2-shot.png';
  expect(again.content).toContain(`![Shot](${address})`);
  expect(d.work.imageUrls).toEqual({ cms: { [shot]: address } });
  expect(d.work.release).toMatchObject({
    state: 'awaiting_cms',
    article: { state: 'drafted', articleId: String(again.id) },
  });
});

test('Edit directly: an image pasted into the body is linked when the edit is saved; one of another task is refused', async () => {
  const f = await fixture();
  const images = fakeTaskImages();
  f.s.p.taskAttachments = images;
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  const { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '改了中文正文。',
    article: { locales: { zh: { body: '# 你好\n\n第一版' } } },
  });
  let d = await f.view();
  const stageKey = d.work.flow.stages[d.work.stageIndex].key;
  const pasted = images.add('pasted.png'),
    elsewhere = images.add('elsewhere.png');
  images.files.get(elsewhere)!.taskId = '2';
  const edit = (id: string) =>
    f.command('editArticleDraft', {
      stageKey,
      artifactId: review(d).id,
      article: {
        locales: {
          zh: {
            body: `# 你好\n\n第二版正文由人工直接修改。\n\n![pasted](/uploads/task-media/${id}.png)`,
          },
        },
        verifyText: '第二版正文由人工直接修改',
      },
    });
  await expect(edit(elsewhere)).rejects.toMatchObject({ status: 409 });
  d = await edit(pasted);
  expect(images.files.get(pasted)!.taskId).toBe('1');
  expect(d.work.images).toEqual([pasted]);
  await f.command('approveStage', {
    stageKey,
    artifactId: review(d).id,
  });
  await f.settle();
  expect((await f.view()).work.release.state).toBe('verifying');
  expect(f.cms.state.uploads.map((u) => u.name)).toEqual(['pasted.png']);
});

// 2026-11-04 (T-62): Edit directly no longer has a page check phrase. A hand edit that drops the Agent's phrase from
// the text still releases with a check, on a sentence the edit wrote.
test('a hand edit that removes the Agent phrase is released with a sentence from the edit to look for', async () => {
  const f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  const { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '改了中文正文。',
    article: {
      locales: {
        zh: { body: '# 你好\n\nAgent 写的第一版正文，后来被改掉了。' },
      },
      verifyText: 'Agent 写的第一版正文',
    },
  });
  let d = await f.view();
  const stageKey = d.work.flow.stages[d.work.stageIndex].key;
  d = await f.command('editArticleDraft', {
    stageKey,
    artifactId: review(d).id,
    article: {
      locales: {
        zh: {
          body: '# 你好\n\n中文正文\n\n负责人自己写的这一段，换掉了 Agent 的版本。',
        },
      },
    },
  });
  // The Agent's phrase is carried on the version, which no longer shows it.
  expect(review(d).article.draft.verifyText).toBe('Agent 写的第一版正文');
  await f.command('approveStage', {
    stageKey,
    artifactId: review(d).id,
  });
  await f.settle();
  d = await f.view();
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    verifyText: '负责人自己写的这一段，换掉了 Agent 的版本。',
    pages: ['https://www.example.com/cn/blog/hello'],
  });
});

// The same task: asked only to add screenshots to a version the owner had edited by hand, the Agent rewrote the
// article from its source, since the run never had that version. The next run now gets it whole, saying who wrote it.
test('a change request gives the next run the version it is about, whole, and whether a person edited it', async () => {
  const f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  let { run } = await claim(f);
  expect(run.input.article.previous).toBeUndefined();
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '改了中文正文。',
    article: { locales: { zh: { body: '# 你好\n\nAgent 写的正文。' } } },
  });
  let d = await f.view();
  const stageKey = d.work.flow.stages[d.work.stageIndex].key;
  d = await f.command('editArticleDraft', {
    stageKey,
    artifactId: review(d).id,
    article: {
      locales: {
        zh: { title: '你好，世界', body: '# 你好\n\n负责人改过的正文。' },
      },
    },
  });
  await f.command('requestStageChanges', {
    stageKey,
    artifactId: review(d).id,
    comment: '加两张截图，其他不要改。',
  });
  ({ run } = await claim(f));
  expect(run.input.feedback).toEqual(['加两张截图，其他不要改。']);
  expect(run.input.article.previous).toEqual({
    version: 2,
    editedByHand: true,
    article: {
      slug: 'hello',
      status: 'published',
      locales: expect.objectContaining({
        en: expect.objectContaining({
          title: 'Hello',
          body: '# Hello\n\nEnglish body',
        }),
        zh: {
          title: '你好，世界',
          description: '旧摘要',
          body: '# 你好\n\n负责人改过的正文。',
        },
      }),
    },
  });
  // The source stays the article as the target has it.
  expect(run.input.article.source.locales.zh.body).toBe('# 你好\n\n中文正文');
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '加了截图。',
    article: {
      locales: {
        zh: { body: '# 你好\n\n负责人改过的正文。\n\n第三版加的一段。' },
      },
    },
  });
  d = await f.view();
  await f.command('requestStageChanges', {
    stageKey,
    artifactId: review(d).id,
    comment: '还原第二版吧',
  });
  ({ run } = await claim(f));
  expect(run.input.feedback).toEqual([
    '加两张截图，其他不要改。',
    '还原第二版吧',
  ]);
  expect(run.input.article.previous).toMatchObject({
    version: 3,
    editedByHand: false,
    article: {
      locales: {
        zh: { body: '# 你好\n\n负责人改过的正文。\n\n第三版加的一段。' },
      },
    },
  });
});

// 2026-11-04 (T-62): the owner wanted back a version they had edited by hand; the Agent asked to restore it first failed
// and then brought back the wrong one. Any earlier version of the current round is restored directly, as a new version.
async function versions(f) {
  const images = fakeTaskImages();
  f.s.p.taskAttachments = images;
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  let { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '改了中文正文。',
    article: {
      locales: { zh: { body: '# 你好\n\n第一版' } },
      summary: 'First version',
    },
  });
  let d = await f.view();
  const stageKey = d.work.flow.stages[d.work.stageIndex].key;
  const v1 = review(d);
  // Version 2, by hand: two languages, a new title and a screenshot pasted into the body.
  const shot = images.add('shot.png');
  d = await f.command('editArticleDraft', {
    stageKey,
    artifactId: v1.id,
    article: {
      locales: {
        zh: {
          title: '你好，世界',
          body: `# 你好\n\n人工改好的第二版。\n\n![截图](/uploads/task-media/${shot}.png)`,
        },
        en: { description: 'Edited by hand' },
      },
      verifyText: '人工改好的第二版',
    },
  });
  const v2 = review(d);
  // Version 3, by hand again, drops the screenshot; the Agent's version 4 rewrites it all.
  d = await f.command('editArticleDraft', {
    stageKey,
    artifactId: v2.id,
    article: { locales: { zh: { body: '# 你好\n\n第三版，截图删掉了。' } } },
  });
  const v3 = review(d);
  await f.command('requestStageChanges', {
    stageKey,
    artifactId: v3.id,
    comment: 'Add the screenshots back',
  });
  ({ run } = await claim(f));
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '全部重写了。',
    article: {
      locales: { zh: { body: '# 你好\n\n整篇重写的第四版。' } },
      summary: 'Rewrote everything',
    },
  });
  d = await f.view();
  return { images, shot, stageKey, v1, v2, v3, v4: review(d), d };
}

test('restoring a version brings back its whole article as a new version under review, without an Agent run', async () => {
  const f = await fixture();
  const { shot, stageKey, v1, v2, v4, d: before } = await versions(f);
  expect([v1, v2, v4].map((v) => v.version)).toEqual([1, 2, 4]);
  const runs = before.runs.length;
  let d = await f.command('restoreArticleVersion', {
    stageKey,
    artifactId: v2.id,
    currentId: v4.id,
  });
  const v5 = review(d);
  expect(v5).toMatchObject({
    version: 5,
    stepId: v2.stepId,
    createdBy: '1',
    content: v2.content,
    restoredFrom: { artifactId: v2.id, version: 2, byHand: true },
  });
  // Every language, field and image as version 2 had them, against the same article.
  expect(v5.article).toEqual(v2.article);
  expect(v5.article.draft.locales.zh.body).toContain(
    `/uploads/task-media/${shot}.png`,
  );
  expect(v5.article.changes).toEqual(['en.description', 'zh.body', 'zh.title']);
  // Still the same review step: nothing ran, nothing was deleted, and Activity has the restore.
  expect(d.work.flow.stages[d.work.stageIndex]).toMatchObject({
    key: stageKey,
    kind: 'review',
  });
  expect(boardState(d.work)).toBe('review');
  expect(d.runs).toHaveLength(runs);
  expect(d.artifacts.map((a) => a.version).sort()).toEqual([1, 2, 3, 4, 5]);
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'restoreArticleVersion',
    actor: '1',
    artifactId: v5.id,
    restoredFrom: v2.id,
  });
  // The version it replaced can be restored in turn; the Agent's own text is not called a hand edit.
  d = await f.command('restoreArticleVersion', {
    stageKey,
    artifactId: v4.id,
    currentId: v5.id,
  });
  expect(review(d)).toMatchObject({
    version: 6,
    restoredFrom: { version: 4, byHand: false },
  });
  expect(review(d).article).toEqual(v4.article);
  // A restored version restored again keeps saying who wrote the text.
  d = await f.command('restoreArticleVersion', {
    stageKey,
    artifactId: v5.id,
    currentId: review(d).id,
  });
  expect(review(d)).toMatchObject({
    version: 7,
    restoredFrom: { artifactId: v5.id, version: 5, byHand: true },
  });
  // Approving it publishes version 2's fields, the screenshot uploaded first.
  d = await approveCurrent(f);
  expect(d.work.release).toMatchObject({
    state: 'verifying',
    verifyText: '人工改好的第二版',
  });
  expect(f.cms.state.uploads.map((u) => u.name)).toEqual(['shot.png']);
  expect(updates(f.cms)[0].body).toMatchObject({
    description: 'Edited by hand',
    title_cn: '你好，世界',
  });
  expect(updates(f.cms)[0].body.content_cn).toContain('人工改好的第二版。');
});

test('restoring is refused to others than the owner, for a stale view, the current version, after approval and on a closed task', async () => {
  const f = await fixture();
  const { stageKey, v1, v3, v4 } = await versions(f);
  const restore = (body = {}, actor = '1', revision?: number) =>
    f.view().then((d) =>
      f.s.update(
        '1',
        {
          taskId: '1',
          revision: revision ?? d.work.revision,
          requestId: randomUUID(),
          command: 'restoreArticleVersion',
          stageKey,
          artifactId: v1.id,
          currentId: v4.id,
          ...body,
        },
        actor,
        'Someone',
      ),
    );
  // Whoever may not Edit directly may not restore either.
  f.state.users.push({ id: 2, username: 'reader', roles: [] });
  await expect(restore({}, '2')).rejects.toMatchObject({ status: 403 });
  // A view of the task from before the latest version, or before any change.
  await expect(restore({ currentId: v3.id })).rejects.toMatchObject({
    status: 409,
  });
  const stale = (await f.view()).work.revision;
  await f.command('comment', { comment: 'A note in between' });
  await expect(restore({}, '1', stale)).rejects.toMatchObject({ status: 409 });
  // Two restores from the same view: the second finds the task changed.
  const [first, second] = await Promise.allSettled([
    restore({}, '1', (await f.view()).work.revision),
    restore({ artifactId: v3.id }, '1', (await f.view()).work.revision),
  ]);
  expect(first.status).toBe('fulfilled');
  expect(second).toMatchObject({ status: 'rejected', reason: { status: 409 } });
  let d = await f.view();
  expect(review(d)).toMatchObject({ version: 5, restoredFrom: { version: 1 } });
  // The version under review itself, or one that is not a version of this task.
  await expect(
    restore({ artifactId: review(d).id, currentId: review(d).id }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    restore({ artifactId: randomUUID(), currentId: review(d).id }),
  ).rejects.toMatchObject({ status: 409 });
  // Once approved the article is past review; a closed task restores nothing.
  d = await approveCurrent(f);
  expect(d.work.flow.stages[d.work.stageIndex].kind).toBe('release');
  await expect(
    restore({ artifactId: v3.id, currentId: review(d)?.id }),
  ).rejects.toMatchObject({ status: 409 });
  const g = await fixture();
  const other = await versions(g);
  await g.command('cancelTask');
  await expect(
    g.command('restoreArticleVersion', {
      stageKey: other.stageKey,
      artifactId: other.v1.id,
      currentId: other.v4.id,
    }),
  ).rejects.toMatchObject({ status: 409 });
});

// 2026-11-30 (T-98): the primary approved by mistake could neither be edited nor brought back once the translation
// started, and the failed translation left nothing to fill in. Results stay editable; nothing is locked by the step.
async function translating(f) {
  await f.command('startTask', {
    playbookId: 'blog-post',
    delivery: { targetId: 'cms', locales: ['en', 'zh'] },
  });
  let { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'New post',
    article: {
      slug: 'new-post',
      locales: { en: { title: 'A new post', body: 'Body of the new post' } },
    },
  });
  let d = await f.view();
  const first = review(d),
    stageKey = d.work.flow.stages[d.work.stageIndex].key;
  d = await f.command('editArticleDraft', {
    stageKey,
    artifactId: first.id,
    article: {
      slug: 'new-post',
      locales: { en: { title: 'A new post', body: 'Approved body' } },
    },
  });
  const approved = review(d);
  d = await approveCurrent(f);
  ({ run } = await claim(f));
  return { d: await f.view(), run, first, approved };
}
const step = (d) => d.work.flow.stages[d.work.stageIndex];
const current = (d) => d.work.results[d.work.stageIndex];

test('the primary stays editable while the other languages are translated; the translation lands on the edited version', async () => {
  const f = await fixture();
  let { d, run, first } = await translating(f);
  expect(step(d).kind).toBe('agent');
  expect(d.runs.find((r) => r.id === run.id).writes).toEqual(['zh']);
  // A language the Agent is writing cannot be changed meanwhile.
  await expect(
    f.command('editArticleDraft', {
      stageKey: step(d).key,
      artifactId: current(d).id,
      article: {
        slug: 'new-post',
        locales: {
          en: { title: 'A new post', body: 'Approved body' },
          zh: { title: '自己写的' },
        },
      },
    }),
  ).rejects.toMatchObject({ status: 409 });
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    article: {
      slug: 'new-post',
      locales: {
        en: { title: 'A new post', body: 'Edited while translating' },
      },
    },
  });
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'editArticleDraft',
    locales: ['en'],
  });
  // The run continues on the edited version and its result keeps the edit.
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: {
      locales: {
        en: { title: 'Changed by the translation' },
        zh: { title: '一篇新文章', body: '批准的正文' },
      },
      summary: 'Translated into Chinese',
    },
  });
  d = await f.view();
  expect(step(d).kind).toBe('review');
  expect(review(d).article.draft.locales).toEqual({
    en: { title: 'A new post', body: 'Edited while translating' },
    zh: { title: '一篇新文章', body: '批准的正文' },
  });
  // The page says the primary changed since: the translation was written from the approved text.
  expect(d.work.delivery.translateFrom.text.body).toBe('Approved body');
  // Any earlier version of the primary is restored as one language, the translation kept.
  d = await f.command('restoreArticleVersion', {
    stageKey: step(d).key,
    artifactId: first.id,
    currentId: review(d).id,
    locale: 'en',
  });
  expect(review(d).article.draft.locales).toMatchObject({
    en: { title: 'A new post', body: 'Body of the new post' },
    zh: { title: '一篇新文章', body: '批准的正文' },
  });
  expect(review(d).restoredFrom).toMatchObject({
    artifactId: first.id,
    version: 1,
    locale: 'en',
  });
  // Publishing without updating the translation sends the current primary.
  d = await approveCurrent(f);
  expect(f.cms.state.rows.find((r) => r.slug === 'new-post')).toMatchObject({
    title: 'A new post',
    content: 'Body of the new post',
    title_cn: '一篇新文章',
    content_cn: '批准的正文',
  });
});

test('Update translations for the changes edits only what the primary changed since, when asked', async () => {
  const f = await fixture();
  let { d, run } = await translating(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: { locales: { zh: { title: '一篇新文章', body: '批准的正文' } } },
  });
  d = await f.view();
  // Nothing changed in the primary: nothing to update.
  await expect(
    f.command('updateTranslations', {
      stageKey: step(d).key,
      artifactId: review(d).id,
    }),
  ).rejects.toMatchObject({ status: 409 });
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: review(d).id,
    article: {
      slug: 'new-post',
      locales: {
        en: { title: 'A new post', body: 'Approved body, one more line' },
        zh: { title: '一篇新文章', body: '批准的正文' },
      },
    },
  });
  // Editing the primary updates nothing by itself.
  expect(step(d).kind).toBe('review');
  expect(d.runs.filter((r) => r.status === 'queued')).toHaveLength(0);
  d = await f.command('updateTranslations', {
    stageKey: step(d).key,
    artifactId: review(d).id,
  });
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'updateTranslations',
    note: 'update',
  });
  // Until its run lands the translations still follow the text before.
  expect(d.work.delivery.translateFrom).toMatchObject({
    pending: true,
    since: { body: 'Approved body' },
    text: { body: 'Approved body, one more line' },
  });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'update',
    write: ['zh'],
    update: ['zh'],
    translate: [],
    changes: [
      {
        field: 'body',
        edits: [
          expect.objectContaining({
            before: expect.stringContaining('Approved body'),
            after: expect.stringContaining('one more line'),
          }),
        ],
      },
    ],
  });
  // The Agent edits from the translated version, given whole.
  expect(run.input.article.previous.article.locales.zh).toMatchObject({
    title: '一篇新文章',
    body: '批准的正文',
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Updated',
    article: { locales: { zh: { body: '批准的正文，多一行' } } },
  });
  d = await f.view();
  expect(review(d).article.draft.locales).toEqual({
    en: { title: 'A new post', body: 'Approved body, one more line' },
    zh: { title: '一篇新文章', body: '批准的正文，多一行' },
  });
  expect(d.work.delivery.translateFrom.text.body).toBe(
    'Approved body, one more line',
  );
  expect(d.work.delivery.translateFrom.pending).toBeUndefined();
  // Chinese is still new to the article: the release note says it was translated, not updated in place.
  d = await approveCurrent(f);
  expect(d.work.release.note).toContain(
    systemMessageText('articles.releaseTranslated', { 0: '中文' }),
  );
  expect(d.work.release.note).not.toContain(
    systemMessageText('articles.releaseUpdated', { 0: '中文' }),
  );
});

test("a translation that failed is filled in by hand and goes to review and publishing like the Agent's", async () => {
  const f = await fixture();
  let { d, run } = await translating(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: false,
    error: 'agent_failed',
    message: 'stuck',
  });
  d = await f.view();
  expect(step(d).kind).toBe('agent');
  // The primary is corrected first, then the translation pasted from elsewhere.
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    article: {
      slug: 'new-post',
      locales: { en: { title: 'A new post', body: 'Corrected body' } },
    },
  });
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    submit: true,
    article: {
      slug: 'new-post',
      locales: {
        en: { title: 'A new post', body: 'Corrected body' },
        zh: { title: '手写的标题', body: '手写的正文' },
      },
    },
  });
  expect(step(d).kind).toBe('review');
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'editArticleDraft',
    submitted: true,
    locales: ['zh'],
  });
  // Filled in where there was nothing, they count as written from the primary as it is now.
  expect(d.work.delivery.translateFrom.text.body).toBe('Corrected body');
  await approveCurrent(f);
  expect(f.cms.state.rows.find((r) => r.slug === 'new-post')).toMatchObject({
    content: 'Corrected body',
    title_cn: '手写的标题',
    content_cn: '手写的正文',
  });
});

test('a version saved on a failed step goes to review as it is', async () => {
  const f = await fixture();
  let { d, run } = await translating(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: false,
    error: 'agent_failed',
    message: 'stuck',
  });
  d = await f.view();
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    article: {
      slug: 'new-post',
      locales: {
        en: { title: 'A new post', body: 'Approved body' },
        zh: { title: '手写的标题', body: '手写的正文' },
      },
    },
  });
  expect(step(d).kind).toBe('agent');
  const saved = current(d);
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: saved.id,
    submit: true,
  });
  expect(step(d).kind).toBe('review');
  expect(d.work.results[d.work.stageIndex - 1].id).toBe(saved.id);
  expect(d.work.history.at(-1)).toMatchObject({
    action: 'editArticleDraft',
    submitted: true,
    artifactId: saved.id,
  });
});

test('a change requested to the primary after the translation rewrites it alone; Try again translates the primary as it is', async () => {
  const f = await fixture();
  let { d, run } = await translating(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: { locales: { zh: { title: '一篇新文章', body: '批准的正文' } } },
  });
  d = await f.view();
  d = await f.command('requestStageChanges', {
    stageKey: step(d).key,
    artifactId: review(d).id,
    comment: 'Shorter title',
    locale: 'en',
  });
  expect(d.work.delivery.rewrite).toBe('primary');
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'primary',
    write: ['en'],
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Shorter',
    article: {
      slug: 'new-post',
      locales: { en: { title: 'Post', body: 'Approved body' } },
    },
  });
  d = await f.view();
  expect(d.work.delivery.rewrite).toBeUndefined();
  expect(review(d).article.draft.locales).toEqual({
    en: { title: 'Post', body: 'Approved body' },
    zh: { title: '一篇新文章', body: '批准的正文' },
  });

  // A translation stopped before it wrote anything starts again from the primary as it is now.
  const g = await fixture();
  ({ d, run } = await translating(g));
  d = await g.command('cancelRun', { runId: run.id });
  await finish(g, {
    taskId: '1',
    runId: run.id,
    ok: false,
    error: 'cancelled',
  });
  d = await g.view();
  d = await g.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    article: {
      slug: 'new-post',
      locales: { en: { title: 'A new post', body: 'Body after the stop' } },
    },
  });
  d = await g.command('retryStage', { stageKey: step(d).key });
  ({ run } = await claim(g));
  expect(run.input.article.languages).toMatchObject({
    phase: 'translate',
    approved: { body: 'Body after the stop' },
  });
});

test('restoring one language: any earlier version, while no Agent writes that language', async () => {
  const f = await fixture();
  let { d, run, first } = await translating(f);
  // The primary can be restored while the translation runs; not a language it writes.
  d = await f.command('restoreArticleVersion', {
    stageKey: step(d).key,
    artifactId: first.id,
    currentId: current(d).id,
    locale: 'en',
  });
  expect(current(d).article.draft.locales.en.body).toBe('Body of the new post');
  await expect(
    f.command('restoreArticleVersion', {
      stageKey: step(d).key,
      artifactId: first.id,
      currentId: current(d).id,
      locale: 'zh',
    }),
  ).rejects.toMatchObject({ status: 409 });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: { locales: { zh: { title: '一篇新文章', body: '正文' } } },
  });
  d = await f.view();
  const translated = review(d);
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: translated.id,
    article: {
      slug: 'new-post',
      locales: {
        en: { title: 'A new post', body: 'Body of the new post' },
        zh: { title: '新文章', body: '正文' },
      },
    },
  });
  const edited = review(d);
  d = await f.command('restoreArticleVersion', {
    stageKey: step(d).key,
    artifactId: translated.id,
    currentId: review(d).id,
    locale: 'zh',
  });
  expect(review(d).article.draft.locales.zh).toEqual({
    title: '一篇新文章',
    body: '正文',
  });
  // The version already current, or a language a version has no text in, is not restored.
  await expect(
    f.command('restoreArticleVersion', {
      stageKey: step(d).key,
      artifactId: first.id,
      currentId: review(d).id,
      locale: 'zh',
    }),
  ).rejects.toMatchObject({ status: 409 });
  // Restored whole (a client from before): not a version without a language the current one has, which would drop
  // the translation from what Approve publishes; one with them all is.
  await expect(
    f.command('restoreArticleVersion', {
      stageKey: step(d).key,
      artifactId: first.id,
      currentId: review(d).id,
    }),
  ).rejects.toMatchObject({ status: 409 });
  d = await f.command('restoreArticleVersion', {
    stageKey: step(d).key,
    artifactId: edited.id,
    currentId: review(d).id,
  });
  expect(review(d).article.draft.locales).toEqual({
    en: { title: 'A new post', body: 'Body of the new post' },
    zh: { title: '新文章', body: '正文' },
  });
});

test('the run after a restore revises the restored version, a hand edit only when a person wrote its text', async () => {
  const f = await fixture();
  const { stageKey, v1, v2, v4 } = await versions(f);
  // The Agent's version 1 restored by the owner is still the Agent's text.
  let d = await f.command('restoreArticleVersion', {
    stageKey,
    artifactId: v1.id,
    currentId: v4.id,
  });
  await f.command('requestStageChanges', {
    stageKey,
    artifactId: review(d).id,
    comment: 'Add a closing paragraph',
  });
  let { run } = await claim(f);
  expect(run.input.article.previous).toMatchObject({
    version: 5,
    editedByHand: false,
    article: { locales: { zh: { body: '# 你好\n\n第一版' } } },
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: '加了结尾。',
    article: { locales: { zh: { body: '# 你好\n\n第一版\n\n结尾。' } } },
  });
  // The owner's version 2 restored is theirs.
  d = await f.view();
  d = await f.command('restoreArticleVersion', {
    stageKey,
    artifactId: v2.id,
    currentId: review(d).id,
  });
  await f.command('requestStageChanges', {
    stageKey,
    artifactId: review(d).id,
    comment: 'Fix the title only',
  });
  ({ run } = await claim(f));
  expect(run.input.article.previous).toMatchObject({
    version: 7,
    editedByHand: true,
    article: { locales: { zh: { title: '你好，世界' } } },
  });
});

// Review fixes (2026-11-30).
test('several targets: once approved, the primary can be edited, restored and rewritten alone while the other target needs a translation', async () => {
  const f = await fixture({ news: [] });
  await f.command('startTask', {
    playbookId: 'blog-post',
    delivery: { targetId: 'cms', also: ['news'], locales: ['zh', 'en'] },
  });
  let { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'New post',
    article: {
      slug: 'new-post',
      locales: { zh: { title: '新文章', body: '新文章的正文' } },
    },
  });
  let d = await f.view();
  const first = review(d);
  d = await approveCurrent(f);
  ({ run } = await claim(f));
  // News is a new article there in English, its first language: the primary alone is not checked against it.
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    article: {
      slug: 'new-post',
      locales: { zh: { title: '新文章', body: '翻译时改的正文' } },
    },
  });
  d = await f.command('restoreArticleVersion', {
    stageKey: step(d).key,
    artifactId: first.id,
    currentId: current(d).id,
    locale: 'zh',
  });
  expect(current(d).article.draft.locales.zh.body).toBe('新文章的正文');
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: { locales: { en: { title: 'A new post', body: 'English body' } } },
  });
  d = await f.view();
  expect(step(d).kind).toBe('review');
  expect(review(d).article.also[0].draft.locales.en).toMatchObject({
    title: 'A new post',
    body: 'English body',
  });
  // A change requested to the primary rewrites it alone, and the translation stays for News.
  d = await f.command('requestStageChanges', {
    stageKey: step(d).key,
    artifactId: review(d).id,
    comment: 'Shorter title',
    locale: 'zh',
  });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'primary',
    write: ['zh'],
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Shorter',
    article: {
      slug: 'new-post',
      locales: { zh: { title: '短标题', body: '新文章的正文' } },
    },
  });
  d = await f.view();
  expect(d.runs.find((r) => r.id === run.id).status).toBe('succeeded');
  expect(step(d).kind).toBe('review');
  expect(review(d).article.draft.locales).toEqual({
    zh: { title: '短标题', body: '新文章的正文' },
    en: { title: 'A new post', body: 'English body' },
  });
  expect(review(d).article.also[0].draft.locales.en).toMatchObject({
    title: 'A new post',
  });
});

test('restoring one language after a rebase keeps what was changed in the CMS since in the fields that version left alone', async () => {
  const f = await fixture();
  await f.command('linkArticle', { targetId: 'cms', articleId: '7' });
  await f.command('startTask', { playbookId: 'optimize-page' });
  f.cms.edit(7, {
    content_cn: '编辑在 CMS 里同时修改了中文正文',
    description_cn: '编辑在 CMS 里改的摘要',
  });
  await draftAndApprove(f);
  let d = await f.view();
  expect(d.work.release.state).toBe('publish_conflict');
  const v1 = d.work.release.article.artifactId;
  d = await f.command('rebaseArticle', {
    stageKey: d.work.flow.stages[d.work.stageIndex].key,
  });
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: review(d).id,
    article: { locales: { zh: { body: '两边合在一起的正文' } } },
  });
  d = await f.command('restoreArticleVersion', {
    stageKey: step(d).key,
    artifactId: v1,
    currentId: review(d).id,
    locale: 'zh',
  });
  // Its body comes back; the summary it never changed stays as the CMS has it now.
  expect(review(d).article.draft.locales.zh).toEqual({
    body: '# 你好\n\n改写后的中文正文，包含新的内链。',
  });
  expect(review(d).article.changes).not.toContain('zh.description');
});

test('Update translations that fails leaves the page saying the primary changed; updating the translation by hand clears it', async () => {
  const f = await fixture();
  let { d, run } = await translating(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: { locales: { zh: { title: '一篇新文章', body: '批准的正文' } } },
  });
  d = await f.view();
  const both = (en: string, zh: string) => ({
    slug: 'new-post',
    locales: {
      en: { title: 'A new post', body: en },
      zh: { title: '一篇新文章', body: zh },
    },
  });
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: review(d).id,
    article: both('Approved body, one more line', '批准的正文'),
  });
  d = await f.command('updateTranslations', {
    stageKey: step(d).key,
    artifactId: review(d).id,
  });
  ({ run } = await claim(f));
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: false,
    error: 'agent_failed',
    message: 'stuck',
  });
  d = await f.view();
  expect(step(d).kind).toBe('agent');
  expect(d.work.delivery.translateFrom).toMatchObject({
    pending: true,
    since: { body: 'Approved body' },
  });
  // Asked again, it still covers what changed since the translation.
  // A person updates the translation instead: it follows the primary as it is now.
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    article: both('Approved body, one more line', '批准的正文，多一行'),
  });
  expect(d.work.delivery.translateFrom).toMatchObject({
    text: { body: 'Approved body, one more line' },
  });
  expect(d.work.delivery.translateFrom.pending).toBeUndefined();
  expect(d.work.delivery.translateFrom.handUpdated).toBeUndefined();
  // Nothing is left to translate: Try again says so, and the version goes to review as it is.
  await expect(
    f.command('retryStage', { stageKey: step(d).key }),
  ).rejects.toMatchObject({ status: 409 });
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    submit: true,
  });
  expect(step(d).kind).toBe('review');
  // A change to the primary after the hand update asks for the translation again.
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: review(d).id,
    article: both('Approved body, two more lines', '批准的正文，多一行'),
  });
  expect(d.work.delivery.translateFrom.text.body).toBe(
    'Approved body, one more line',
  );
  d = await f.command('updateTranslations', {
    stageKey: step(d).key,
    artifactId: review(d).id,
  });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'update',
    write: ['zh'],
  });
});

test('Try again after a person filled in some languages translates only the ones still empty; Send for review needs them all', async () => {
  const f = await fixture();
  await f.command('startTask', {
    playbookId: 'blog-post',
    delivery: { targetId: 'cms', locales: ['en', 'zh', 'ja'] },
  });
  let { run } = await claim(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'New post',
    article: {
      slug: 'new-post',
      locales: { en: { title: 'A new post', body: 'Body' } },
    },
  });
  let d = await approveCurrent(f);
  ({ run } = await claim(f));
  expect(run.input.article.languages.write).toEqual(['zh', 'ja']);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: false,
    error: 'agent_failed',
    message: 'stuck',
  });
  d = await f.view();
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    article: {
      slug: 'new-post',
      locales: {
        en: { title: 'A new post', body: 'Body' },
        zh: { title: '手写的标题', body: '手写的正文' },
      },
    },
  });
  await expect(
    f.command('editArticleDraft', {
      stageKey: step(d).key,
      artifactId: current(d).id,
      submit: true,
    }),
  ).rejects.toMatchObject({
    status: 409,
    message: expect.stringContaining('ja'),
  });
  d = await f.command('retryStage', { stageKey: step(d).key });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({
    phase: 'translate',
    write: ['ja'],
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: { locales: { ja: { title: '新しい記事', body: '本文' } } },
  });
  d = await f.view();
  expect(step(d).kind).toBe('review');
  expect(review(d).article.draft.locales).toMatchObject({
    zh: { title: '手写的标题', body: '手写的正文' },
    ja: { title: '新しい記事', body: '本文' },
  });
});

test('a primary rewritten after approval keeps the slug a person changed while it ran', async () => {
  const f = await fixture();
  let { d, run } = await translating(f);
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: { locales: { zh: { title: '一篇新文章', body: '批准的正文' } } },
  });
  d = await f.view();
  d = await f.command('requestStageChanges', {
    stageKey: step(d).key,
    artifactId: review(d).id,
    comment: 'Shorter title',
    locale: 'en',
  });
  ({ run } = await claim(f));
  d = await f.command('editArticleDraft', {
    stageKey: step(d).key,
    artifactId: current(d).id,
    article: {
      slug: 'renamed-post',
      locales: {
        en: { title: 'A new post', body: 'Approved body' },
        zh: { title: '改过的标题', body: '批准的正文' },
      },
    },
  });
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Shorter',
    article: {
      slug: 'new-post',
      locales: { en: { title: 'Post', body: 'Approved body' } },
    },
  });
  d = await f.view();
  expect(review(d).article.draft).toMatchObject({
    slug: 'renamed-post',
    locales: {
      en: { title: 'Post', body: 'Approved body' },
      zh: { title: '改过的标题', body: '批准的正文' },
    },
  });
});

test('a result that no longer fits the version fails the run with the reason, to be tried again', async () => {
  const f = await fixture();
  let { d, run } = await translating(f);
  const onto = f.s.articleFlow.onto;
  f.s.articleFlow.onto = async () => {
    throw Object.assign(new Error('Does not fit'), { status: 409 });
  };
  await finish(f, {
    taskId: '1',
    runId: run.id,
    ok: true,
    content: 'Translated',
    article: { locales: { zh: { title: '一篇新文章', body: '批准的正文' } } },
  });
  f.s.articleFlow.onto = onto;
  d = await f.view();
  expect(step(d).kind).toBe('agent');
  expect(d.runs.find((r) => r.id === run.id)).toMatchObject({
    status: 'failed',
    error: 'invalid_agent_result',
    errorDetail: 'Does not fit',
  });
  expect(current(d).article.draft.locales.zh).toBeUndefined();
  d = await f.command('retryStage', { stageKey: step(d).key });
  ({ run } = await claim(f));
  expect(run.input.article.languages).toMatchObject({ write: ['zh'] });
});
