// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { createAppTest } from '@nocobase/app-testing/server';
import {
  DEFAULT_ADMIN_CREDENTIALS,
  signIn,
} from '@nocobase/app-plugin-authentication/testing';
import { expect } from 'vitest';
import { createStandaloneServer } from '../../server/standalone.js';
import { boardState } from '../../server/nocoreach/execution/model.js';
import { nocoReachToken } from '../../server/providers/nocoreach.js';
import {
  PERF_SCALE,
  seedPerformanceData,
  taskBatches,
} from '../../server/test-data/perf/seed.js';

const origin = 'http://127.0.0.1:13998';
// The generator at a small size (the startup provider builds PERF_SCALE); the shapes and ratios are the same.
const scale = {
  projects: 2,
  tasksPerProject: 100,
  knowledgePerProject: 3,
  keywordsPerProject: 5,
};
const test = createAppTest({
  scope: 'test',
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: origin },
    auth: { trustedOrigins: [origin, 'http://localhost'] },
    secrets: { keys: [{ version: 1, key: randomBytes(32).toString('hex') }] },
  },
});
const json = { 'content-type': 'application/json', origin };

test('builds the performance baseline with fixed ids, counts and route parameters', async ({
  app,
  testApp,
}) => {
  const first = await seedPerformanceData(app, scale);
  const { manifest, params } = first;
  expect(first.reused).toBe(false);
  expect(manifest.counts).toEqual({
    projects: 2,
    tasks: 200,
    tasksTodo: 60,
    tasksDoing: 50,
    tasksReview: 30,
    tasksDone: 60,
    articleDrafts: 10,
    // A task in progress has its plan and its approval, one in review also its deliverable, a done one its approval.
    taskRecords: 50 * 2 + 30 * 3 + 60 * 4,
    knowledge: 6,
    savedKeywords: 10,
    proxyProfiles: 2,
    keys: 2,
    onlineAgents: 1,
  });
  // The rows in the database are the manifest's, task ids the fixed range.
  const query = app.container
    .resolve(nocoReachToken)
    .plugin.db.access!.database.connection().query;
  const ids = (
    (await query.selectFrom('nrTasks').select('id').execute()) as {
      id: unknown;
    }[]
  )
    .map((row) => String(row.id))
    .sort();
  expect(ids).toEqual(
    manifest.entities.nrTasks.map((t) => String(t.id)).sort(),
  );
  expect(ids[0]).toBe('136700000000');
  const records = (await query
    .selectFrom('nrSnapshots')
    .select('id')
    .where('key', 'like', 'nr-task-%')
    .execute()) as { id: unknown }[];
  expect(records.map((row) => String(row.id)).sort()).toEqual(
    manifest.entities.nrTaskRecords.map((r) => String(r.id)).sort(),
  );

  // Every task reads back in the column its stage names.
  const host = app.container.resolve(nocoReachToken).plugin as unknown as {
    taskExecution: {
      view(project: string, task: string): Promise<{ work: never }>;
    };
  };
  for (const stage of ['todo', 'doing', 'review', 'done'])
    for (const task of manifest.entities.nrTasks
      .filter((t) => t.stage === stage)
      .slice(0, 3)) {
      const { work } = await host.taskExecution.view(
        String(task.projectId),
        String(task.id),
      );
      expect(boardState(work), `task ${task.id}`).toBe(stage);
    }

  // Each parameter opens what its page reads.
  expect(Object.keys(params.params).sort()).toEqual([
    'itemId',
    'keyId',
    'memberId',
    'onlineAgentId',
    'ownerId',
    'profileId',
    'roleKey',
    'scheduleId',
    'taskId',
  ]);
  expect(Object.keys(params.missing)).toEqual(['invitationId']);
  const admin = await signIn(testApp, DEFAULT_ADMIN_CREDENTIALS);
  const read = async (path: string, body?: Record<string, unknown>) => {
    const response = await admin.fetch(
      path,
      body
        ? { method: 'POST', headers: json, body: JSON.stringify(body) }
        : undefined,
    );
    expect(response.status, `reading ${path}`).toBe(200);
    return response.text();
  };
  const project = String(manifest.projects[0].id);
  const task = await read('/nocoreach/nrTaskWork/get', {
    projectId: project,
    taskId: params.params.taskId,
  });
  // The article reader shows the latest deliverable that carries an article.
  expect(task).toContain('"article":{"slug":"perf-1-');
  expect(
    await read('/nocoreach/nrTaskWork/results', { projectId: project }),
  ).toContain(params.params.taskId);
  expect(
    await read('/nocoreach/nrKnowledge/get', {
      projectId: project,
      itemId: params.params.itemId,
    }),
  ).toContain('Perf knowledge 1');
  expect(
    await read('/nocoreach/nrKeywords/saved', { projectId: project }),
  ).toContain('perf ');
  expect(await read('/nocoreach/nrProxyProfiles/list', {})).toContain(
    params.params.profileId,
  );
  expect(
    await read(
      `/nocoreachKeys/history?keyId=${params.params.keyId}&ownerId=${params.params.ownerId}`,
    ),
  ).toContain('"action":"key.create"');
  expect(await read('/onlineAgents/definitions')).toContain(
    params.params.onlineAgentId,
  );
  expect(await read('/scheduler/schedules')).toContain(
    params.params.scheduleId,
  );
  expect(
    await read(`/nocoreachAccess/roles/${params.params.roleKey}`),
  ).toContain(params.params.roleKey);
  expect(
    await read(`/nocoreachAccess/members/${params.params.memberId}`),
  ).toContain(params.params.memberId);

  // A second start on the same database writes nothing and rebuilds the same output.
  const again = await seedPerformanceData(app, scale);
  expect(again.reused).toBe(true);
  expect(again.manifest).toEqual(manifest);
  expect(again.digest).toBe(first.digest);
}, 120000);

test('generates the same tasks for the same seed, and the documented baseline counts', () => {
  const people = [
    { id: 'a', name: 'a' },
    { id: 'b', name: 'b' },
  ];
  const once = [...taskBatches(PERF_SCALE, 0, '1', people)];
  expect([...taskBatches(PERF_SCALE, 0, '1', people)]).toEqual(once);
  const tasks = once.flatMap((batch) => batch.tasks);
  const records = once.flatMap((batch) => batch.records);
  expect(tasks).toHaveLength(5_000);
  expect(records).toHaveLength(10_750);
  expect(new Set(records.map((r) => r.id)).size).toBe(records.length);
});

test('refuses a database holding business data it did not write', async ({
  app,
}) => {
  await app.container.resolve(nocoReachToken).plugin.projects.create({
    name: 'A real project',
    domain: 'real.example.test',
  });
  await expect(seedPerformanceData(app, scale)).rejects.toThrow(
    /isolated database without other business data \(nrProjects\)/,
  );
});
