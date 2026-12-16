// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import {
  deploy,
  describeError,
  describeResponse,
} from '../../scripts/ci/deploy-webhook.mjs';

const env = {
  NOCOREACH_DEPLOY_URL: 'https://deploy.example.test/_deploy/nocoreach',
  NOCOREACH_DEPLOY_SECRET: 's'.repeat(64),
  RELEASE_TAG: 'v1.0.0-beta.76',
  IMAGE_DIGEST: `sha256:${'a'.repeat(64)}`,
  GITHUB_RUN_ID: '12345678',
  GITHUB_RUN_ATTEMPT: '1',
};
const job = {
  id: 'release-12345678-1',
  version: '1.0.0-beta.76',
  digest: env.IMAGE_DIGEST,
  status: 'succeeded',
  stage: 'complete',
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('submits the verified release identity and waits for API completion', async () => {
  vi.useFakeTimers();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ ...job, status: 'queued', stage: 'queued' }),
    )
    .mockResolvedValueOnce(Response.json(job));
  vi.stubGlobal('fetch', fetch);
  const result = deploy(env);
  await vi.runAllTimersAsync();
  await expect(result).resolves.toEqual(job);
  expect(fetch).toHaveBeenCalledTimes(2);
  const [url, options] = fetch.mock.calls[0];
  expect(String(url)).toBe(env.NOCOREACH_DEPLOY_URL);
  expect(options.method).toBe('POST');
  expect(JSON.parse(options.body)).toEqual({
    request_id: job.id,
    version: job.version,
    digest: job.digest,
  });
  expect(options.headers['X-Deploy-Signature']).toMatch(/^[0-9a-f]{64}$/u);
  expect(options.redirect).toBe('error');
  expect(String(fetch.mock.calls[1][0])).toBe(
    `${env.NOCOREACH_DEPLOY_URL}/${job.id}`,
  );
  expect(fetch.mock.calls[1][1].method).toBe('GET');
});

it.each([
  { digest: `sha256:${'b'.repeat(64)}` },
  { id: 'another-deployment' },
  { version: '1.0.0-beta.75' },
  { status: 'failed' },
  { status: 'manual_recovery' },
  { status: 'unknown' },
])('rejects an unsuccessful or mismatched API result: %j', async (override) => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ ...job, ...override })),
  );
  await expect(deploy(env)).rejects.toThrow();
});

it('rejects non-HTTPS endpoints before sending credentials', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(
    deploy({
      ...env,
      NOCOREACH_DEPLOY_URL: 'http://deploy.example.test/_deploy/nocoreach',
    }),
  ).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('says why the server refused the deployment, after trying three times', async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const fetch = vi.fn(async () =>
    Response.json(
      { error: 'task release-1-1 awaits manual recovery' },
      { status: 409 },
    ),
  );
  vi.stubGlobal('fetch', fetch);
  const result = deploy(env).catch((error) => error);
  await vi.runAllTimersAsync();
  const error = await result;
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(error.message).toBe(
    'Deployment request failed (HTTP 409: task release-1-1 awaits manual recovery); inspect task release-12345678-1 before retrying',
  );
  expect(log.mock.calls.map(([line]) => line)).toEqual([
    'Deployment POST attempt 1 of 3 failed: HTTP 409: task release-1-1 awaits manual recovery',
    'Deployment POST attempt 2 of 3 failed: HTTP 409: task release-1-1 awaits manual recovery',
    'Deployment POST attempt 3 of 3 failed: HTTP 409: task release-1-1 awaits manual recovery',
  ]);
  log.mockRestore();
});

it('names a network failure and its cause', async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('read ECONNRESET'), {
          code: 'ECONNRESET',
        }),
      });
    }),
  );
  const result = deploy(env).catch((error) => error);
  await vi.runAllTimersAsync();
  expect((await result).message).toContain('(fetch failed: ECONNRESET)');
  log.mockRestore();
});

it('keeps what the server says to one short line of text', () => {
  const line = describeResponse(
    502,
    `<html><body><h1>502 Bad Gateway</h1>\n::error::injected\n${'x'.repeat(500)}</body></html>`,
  );
  expect(line).toMatch(/^HTTP 502: 502 Bad Gateway ::error::injected x+$/u);
  expect(line).not.toMatch(/[\r\n]/u);
  expect(line.length).toBeLessThanOrEqual('HTTP 502: '.length + 300);
  expect(describeResponse(401, '')).toBe('HTTP 401');
  expect(
    describeResponse(400, '{"error":{"message":"bad\\u0007 digest"}}'),
  ).toBe('HTTP 400: bad digest');
  expect(describeError(new DOMException('aborted', 'TimeoutError'))).toBe(
    'no answer within 15 seconds',
  );
});

it('gives the reason a deployment stopped when the server reports one', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json({
        ...job,
        status: 'manual_recovery',
        stage: 'verifying',
        error: 'health check did not pass within 360 seconds',
      }),
    ),
  );
  await expect(deploy(env)).rejects.toThrow(
    'Deployment release-12345678-1 manual_recovery at verifying: health check did not pass within 360 seconds',
  );
});
