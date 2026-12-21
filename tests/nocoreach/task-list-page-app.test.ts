// @vitest-environment node
// Tasks › List a page at a time (`nrTaskWork:list` with `paged`, shared/task-list.ts): the server filters and sorts
// every task of the project and sends only the page's rows, with each scope's count and the filters' choices.
import { randomBytes } from 'node:crypto';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { expect, vi } from 'vitest';
import { createStandaloneServer } from '../../server/standalone';
import { nocoReachToken } from '../../server/providers/nocoreach';
import { AgentStore } from '../../server/nocoreach/execution/agent';
import { taskListPage, UNASSIGNED } from '../../shared/task-list';

vi.setConfig({ hookTimeout: 120000, testTimeout: 60000 });
const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    secrets: { keys: [{ version: 1, key: randomBytes(32).toString('hex') }] },
  },
});

type Page = {
  rows: { id: string; title: string; evidence: { no: number } }[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<string, number>;
  all: number;
  owners: string[];
  playbooks: { playbook?: { name?: string } }[];
};

// 120 tasks: every fourth closed, every fifth of the rest done, two snoozed, half owned by someone else.
const work = (n: number) => ({
  revision: 1,
  stage: n % 5 === 1 ? 'done' : 'plan',
  ...(n % 4 === 0 ? { archivedAt: '2026-10-02T00:00:00.000Z' } : {}),
  ...(n === 3 || n === 7
    ? {
        snooze: {
          until: `2026-12-0${n}T01:00:00.000Z`,
          day: `2026-12-0${n}`,
          reason: `Wait for launch ${n}`,
          at: '2026-10-01T00:00:00.000Z',
          by: '1',
        },
      }
    : {}),
  ...(n % 2 ? { humanOwnerId: 'other', humanOwnerName: 'Lin' } : {}),
  ...(n % 3 === 0
    ? { playbook: { id: 'p-1', name: 'Write a post', version: 1, next: [] } }
    : {}),
  history: [
    {
      at: new Date(Date.UTC(2026, 9, 1, 0, n)).toISOString(),
      action: 'comment',
    },
  ],
});

test('the task list is read a page at a time, with counts and choices over every task', async ({
  testApp,
}) => {
  const runtime = testApp.application.container.resolve(nocoReachToken);
  const client = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const actor = String(
    (
      (await (await client.fetch('/auth/get-session')).json()) as {
        user: { id: string };
      }
    ).user.id,
  );
  await runtime.legacy.db.getRepository('nrSnapshots').create({
    values: {
      key: 'project:1',
      payload: { id: 1, name: 'Synthetic project', domain: 'example.test' },
    },
  });
  const repo = runtime.legacy.db.getRepository('nrTasks');
  for (let n = 1; n <= 120; n++)
    await repo.create({
      values: {
        projectId: '1',
        title: `Task ${String(n).padStart(3, '0')}${n === 42 ? ' pricing page' : ''}`,
        status: 'open',
        evidence: {
          no: n,
          createdBy: { id: 'creator', name: 'Ada' },
          // Three open tasks the admin owns wait for them.
          work: {
            ...work(n),
            ...([2, 10, 14].includes(n) ? { humanOwnerId: actor } : {}),
          },
        },
      },
    });
  const list = async (body: Record<string, unknown>) => {
    const response = await client.fetch('/nocoreach/nrTaskWork/list', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        origin: 'http://localhost',
      },
      body: JSON.stringify({ projectId: '1', view: 'page', ...body }),
    });
    expect(response.status).toBe(200);
    return ((await response.json()) as { data: unknown }).data;
  };

  // Without `paged` the list is every task, as other pages and API callers read it.
  const whole = (await list({})) as { id: string }[];
  expect(whole).toHaveLength(120);
  // Insights, Opportunities and Pages read every task's brief, and whole only the two waiting tasks Insights names.
  const briefs = (await list({ view: 'brief' })) as {
    evidence: { work: Record<string, unknown> };
  }[];
  expect(briefs).toHaveLength(120);
  expect(briefs.filter((b) => 'revision' in b.evidence.work)).toHaveLength(2);

  const first = (await list({ paged: true })) as Page;
  expect(first.rows).toHaveLength(50);
  expect(first).toMatchObject({ page: 1, pageSize: 50, all: 120 });
  // Closed: n % 4 == 0 (30). Snoozed: 3 and 7. Done: n % 5 == 1 and open (18 of 24). The rest is Current.
  expect(first.counts).toMatchObject({ closed: 30, snoozed: 2, done: 18 });
  expect(first.counts.current).toBe(120 - 30 - 2 - 18);
  expect(first.total).toBe(first.counts.current);
  expect(first.owners).toEqual(['Ada', 'Lin']);
  expect(first.playbooks.map((p) => p.playbook?.name)).toEqual([
    'Write a post',
  ]);

  // Every page in the number order, no task twice and none left out.
  const seen: number[] = [];
  for (let page = 1; page <= 2; page++) {
    const next = (await list({
      paged: true,
      sort: 'no',
      order: 'asc',
      page,
    })) as Page;
    seen.push(...next.rows.map((r) => r.evidence.no));
  }
  expect(seen).toHaveLength(first.total);
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
  expect(new Set(seen).size).toBe(seen.length);
  // A page past the end is the last one.
  expect(((await list({ paged: true, page: 9 })) as Page).page).toBe(2);

  // Filters: search, owner, playbook and Waiting for me (unowned and the admin's, open and not started).
  const found = (await list({ paged: true, q: 'pricing' })) as Page;
  expect(found.rows.map((r) => r.evidence.no)).toEqual([42]);
  const lin = (await list({
    paged: true,
    scope: 'closed',
    owner: 'Lin',
  })) as Page;
  expect(lin.total).toBe(0);
  const ada = (await list({
    paged: true,
    scope: 'closed',
    owner: 'Ada',
  })) as Page;
  expect(ada.total).toBe(30);
  const posts = (await list({ paged: true, playbook: 'Write a post' })) as Page;
  expect(posts.rows.every((r) => r.evidence.no % 3 === 0)).toBe(true);
  const waiting = (await list({ paged: true, scope: 'waiting' })) as Page;
  expect(waiting.total).toBe(waiting.counts.waiting);
  expect(waiting.rows.every((r) => r.evidence.no % 2 === 0)).toBe(true);
  const snoozed = (await list({ paged: true, scope: 'snoozed' })) as Page;
  expect(snoozed.rows.map((r) => r.evidence.no)).toEqual([3, 7]);

  // The Agent filter reads only the project's default Agent and the Agents' names, not each Agent's status. No Agent
  // is set up here, so every task is unassigned and an Agent's filter finds none.
  const status = vi.spyOn(AgentStore.prototype, 'status');
  const unassigned = (await list({ paged: true, agent: UNASSIGNED })) as Page;
  expect(unassigned.total).toBe(first.total);
  const other = (await list({ paged: true, agent: 'agent-x' })) as Page;
  expect(other.total).toBe(0);
  expect(status).not.toHaveBeenCalled();
  // When they cannot be read the request fails, and the page offers Reload, rather than every task passing a filter
  // the page shows as chosen.
  vi.spyOn(AgentStore.prototype, 'choices').mockRejectedValueOnce(
    new Error('agents unavailable'),
  );
  const failed = await client.fetch('/nocoreach/nrTaskWork/list', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: 'http://localhost' },
    body: JSON.stringify({
      projectId: '1',
      paged: true,
      agent: 'agent-x',
    }),
  });
  expect(failed.status).toBeGreaterThanOrEqual(400);
  // A list without the Agent filter or the Executor sort does not read them.
  const choices = vi.spyOn(AgentStore.prototype, 'choices');
  choices.mockClear();
  await list({ paged: true });
  expect(choices).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

test('Current step sorts by the words the page gives, and the page size is bounded', () => {
  const words = ['Write plan', 'agent failed', 'Review', undefined];
  const steps = words.map((text, i) => ({
    id: i + 1,
    updatedAt: `2026-01-0${i + 1}T00:00:00Z`,
    evidence: { work: { stage: text ?? '' } },
  }));
  const stepText = (w?: { stage?: string }) => w?.stage || null;
  const sorted = (order: 'asc' | 'desc', withWords = true) =>
    taskListPage(
      steps,
      { sort: 'step', order },
      { mine: () => true, ...(withWords ? { stepText } : {}) },
    ).rows.map((r) => r.id);
  expect(sorted('asc')).toEqual([2, 3, 1, 4]);
  expect(sorted('desc')).toEqual([1, 3, 2, 4]);
  // The server has no page words: the step leaves the latest activity first.
  expect(sorted('asc', false)).toEqual([4, 3, 2, 1]);
  const tasks = Array.from({ length: 250 }, (_, i) => ({ id: i + 1 }));
  const page = taskListPage(tasks, { pageSize: 1000 }, { mine: () => false });
  expect(page.pageSize).toBe(100);
  expect(
    taskListPage(tasks, { pageSize: 'x' }, { mine: () => false }).rows,
  ).toHaveLength(50);
});
