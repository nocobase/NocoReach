// @vitest-environment node
import { promises as dns } from 'node:dns';
import type { RequestOptions } from 'node:https';
import { afterEach, expect, it, vi } from 'vitest';
import { download } from '../../server/nocoreach/public-sources.js';

// Binding to an address this machine does not have makes connect() fail at once, as it does while the network changes.
// Nothing leaves the machine.
vi.mock('node:https', async (original) => {
  const https = await original<typeof import('node:https')>();
  return {
    ...https,
    get: (url: URL, options: RequestOptions, done: never) =>
      https.get(url, { ...options, localAddress: '192.0.2.1' }, done),
  };
});

afterEach(() => vi.restoreAllMocks());

// Vitest fails the run on an uncaught exception, which is what stopped the server.
it('a connection that fails at once rejects the read instead of stopping the server', async () => {
  vi.spyOn(dns, 'lookup').mockResolvedValue([
    { address: '8.8.8.8', family: 4 },
  ] as never);
  await expect(download('https://example.com/')).rejects.toMatchObject({
    code: 'EADDRNOTAVAIL',
  });
});
