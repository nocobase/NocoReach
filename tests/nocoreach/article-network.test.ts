// @vitest-environment node
import { promises as dns } from 'node:dns';
import { afterEach, expect, test, vi } from 'vitest';
import {
  ARTICLE_TARGET_PRESETS,
  articleTargetSchema,
} from '../../shared/article-publishing.js';
import { ArticleTargets } from '../../server/nocoreach/articles/targets.js';
import { articleNetwork } from '../../server/nocoreach/articles/network.js';
import type { LegacyVariables } from '../../server/nocoreach/legacy/variables.js';
import { OutboundNetwork } from '../../server/nocoreach/outbound-network.js';
import type { ProxyProfiles } from '../../server/nocoreach/proxy-profiles.js';

const request = vi.hoisted(() => vi.fn());
vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof import('undici')>()),
  request,
  fetch: () => {
    throw new Error('Unexpected unpinned fetch');
  },
}));

const url = 'https://cms.example.com/api';
const v4 = { address: '8.8.8.8', family: 4 };
const v6 = { address: '2606:4700:4700::1111', family: 6 };
const local = { address: '127.0.0.1', family: 4 };
function fixture() {
  const lookup = vi.spyOn(dns, 'lookup').mockResolvedValue([v4]);
  const network = new OutboundNetwork({
    resolve: () => undefined,
  } as unknown as ProxyProfiles);
  const { fetcherFor, validateSite } = articleNetwork(network);
  let stored = '';
  const targets = new ArticleTargets(
    {
      cannotRead: () => false,
      get: () => stored,
      set: (_key: string, value: string) => {
        stored = value;
      },
    } as unknown as LegacyVariables,
    fetcherFor,
    validateSite,
  );
  return {
    lookup,
    targets,
    fetch: fetcherFor('1', 'site'),
    legacy: () => {
      stored = stored.replace('cms.example.com', 'localhost');
    },
  };
}
afterEach(() => {
  vi.restoreAllMocks();
  request.mockReset();
});

test.each(['http', 'nocobase-api'] as const)(
  '%s validates saves and checks old targets before connecting',
  async (kind) => {
    const { lookup, targets, legacy } = fixture();
    const target = {
      ...ARTICLE_TARGET_PRESETS[kind],
      id: 'cms',
      name: 'CMS',
      baseUrl: url,
    };
    for (const host of [
      '8.8.8.8',
      '[::1]',
      'localhost',
      'app.localhost.',
      'cms.local',
      'cms.internal',
      'cms.example.com:8443',
    ]) {
      expect(
        articleTargetSchema.safeParse({ ...target, baseUrl: 'https://' + host })
          .success,
      ).toBe(false);
    }
    const save = () =>
      targets.save('1', { target, secret: 'fixture', revision: 0 });
    lookup.mockResolvedValueOnce([v4, { address: 'fd00::1', family: 6 }]);
    await expect(save()).rejects.toMatchObject({ status: 400 });
    await save();
    request.mockResolvedValueOnce({
      statusCode: 200,
      headers: {},
      body: [Buffer.from(JSON.stringify({ data: [] }))],
    });
    expect(await targets.test('1', 'cms')).toMatchObject({ ok: true });
    expect(request.mock.calls[0][0].hostname).toBe('8.8.8.8');
    request.mockClear();
    lookup.mockResolvedValueOnce([local]);
    expect(await targets.test('1', 'cms')).toMatchObject({ ok: false });
    legacy();
    expect(targets.list('1').targets).toHaveLength(1);
    expect(await targets.test('1', 'cms')).toMatchObject({ ok: false });
    expect(lookup).toHaveBeenCalledTimes(4);
    expect(request).not.toHaveBeenCalled();
  },
);

test('pins each same-origin write hop and preserves the original host and payload', async () => {
  const { lookup, fetch } = fixture();
  lookup.mockResolvedValueOnce([v4]).mockResolvedValueOnce([v6]);
  request
    .mockResolvedValueOnce({ statusCode: 307, headers: { location: '/next' } })
    .mockResolvedValueOnce({
      statusCode: 200,
      headers: {},
      body: [Buffer.from('ok')],
    });
  const response = await fetch(url, { method: 'PATCH', body: '{}' });
  expect(await response.text()).toBe('ok');
  expect(request.mock.calls.map(([target]) => target.href)).toEqual([
    'https://8.8.8.8/api',
    'https://[2606:4700:4700::1111]/next',
  ]);
  for (const [, options] of request.mock.calls)
    expect(options).toMatchObject({
      method: 'PATCH',
      body: '{}',
      headers: { host: 'cms.example.com' },
    });
});

test.each(['/next', 'https://other.example.com/'])(
  'stops before a disallowed redirect to %s',
  async (location) => {
    const { lookup, fetch } = fixture();
    lookup.mockResolvedValueOnce([v4]).mockResolvedValueOnce([local]);
    request.mockResolvedValueOnce({ statusCode: 307, headers: { location } });
    await expect(fetch(url, { method: 'POST', body: '{}' })).rejects.toThrow();
    expect(lookup).toHaveBeenCalledTimes(location === '/next' ? 2 : 1);
    expect(request).toHaveBeenCalledTimes(1);
  },
);

test('offline seed targets never resolve or connect and cannot be submitted as live targets', async () => {
  const { targets, lookup, fetch } = fixture();
  const target = {
    ...ARTICLE_TARGET_PRESETS.http,
    id: 'cms',
    name: 'CMS',
    baseUrl: 'https://cms.alpha.quality.example.test',
  };
  const values = { target, revision: 0, secret: 'fixture' };
  await expect(
    targets.saveFixture('1', {
      ...values,
      target: { ...target, baseUrl: url },
    }),
  ).rejects.toThrow();
  for (const baseUrl of [target.baseUrl, 'https://cms.acme.example.']) {
    await expect(
      targets.save('1', {
        ...values,
        fixture: true,
        target: { ...target, baseUrl },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      fetch(baseUrl, { method: 'POST', body: '{}' }),
    ).rejects.toThrow();
  }
  await targets.saveFixture('1', values);
  expect(await targets.test('1', 'cms')).toMatchObject({ ok: false });
  expect(lookup).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});
