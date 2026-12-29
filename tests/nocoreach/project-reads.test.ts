import { expect, test, vi } from 'vitest';
import { ProjectReads } from '../../server/nocoreach/execution/project-reads';
import { acceptsGzip } from '../../server/routes/response-compression';

test('only overlapping reads of one project and one write epoch share a scan', async () => {
  const reads = new ProjectReads<string>();
  const epoch = {};
  const fetch = vi.fn(async () => 'original');
  const a = reads.read(epoch, 'a', fetch);
  expect(reads.read(epoch, 'a', fetch)).toBe(a);
  expect(await reads.read(epoch, 'b', async () => 'other')).toBe('other');
  expect(await a).toBe('original');
  await reads.read(epoch, 'a', fetch);
  expect(fetch).toHaveBeenCalledTimes(2);
  const pending = Promise.withResolvers<string>();
  const old = reads.read(epoch, 'a', () => pending.promise);
  const fresh = reads.read({}, 'a', async () => 'updated');
  pending.resolve('earlier');
  await expect(fresh).resolves.toBe('updated');
  await expect(old).resolves.toBe('earlier');
});

test('failed reads are retryable', async () => {
  const reads = new ProjectReads<number>();
  const epoch = {};
  await expect(
    reads.read(epoch, '1', () => Promise.reject(new Error('failed'))),
  ).rejects.toThrow('failed');
  await expect(reads.read(epoch, '1', async () => 2)).resolves.toBe(2);
});

test.each([
  ['', false],
  ['br, deflate', false],
  ['br, GZIP;q=0.7', true],
  ['*;q=1, gzip;q=0', false],
  ['gzip; q=0.000, *', false],
  ['gzip', true],
  ['*', true],
] as const)('gzip negotiation for %s', (header, accepted) => {
  expect(acceptsGzip(header)).toBe(accepted);
});
