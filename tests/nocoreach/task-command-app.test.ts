// @vitest-environment node
import { randomBytes, randomUUID } from 'node:crypto';
import { createAppTest } from '@nocobase/app-testing/server';
import { expect, vi } from 'vitest';
import { createStandaloneServer } from '../../server/standalone.js';
import type { TaskService } from '../../server/nocoreach/execution/service.js';
import { post, setup } from './article-rewrite-app-fixture.js';

vi.setConfig({ testTimeout: 120000, hookTimeout: 120000 });
const test = createAppTest({
  createServer: createStandaloneServer,
  config: {
    app: { publicOrigin: 'http://localhost' },
    secrets: { keys: [{ version: 1, key: randomBytes(32).toString('hex') }] },
  },
});

test('only committed task commands append history and bind the request id', async ({
  testApp,
}) => {
  const { admin, project, task, runtime } = await setup(testApp);
  const taskId = String(task.get('id'));
  const service = (runtime.plugin as unknown as { taskExecution: TaskService })
    .taskExecution;
  const records = (kind: string) => service.list(kind, project, taskId);
  const advance = (values: object) =>
    post(admin, '/nocoreach/nrTaskWork/advance', {
      projectId: project,
      taskId,
      revision: 3,
      ...values,
    });
  const move = {
    command: 'moveWork',
    state: 'review',
    requestId: randomUUID(),
  };
  const unchanged = await advance(move);
  expect(unchanged.status).toBe(200);
  expect(await unchanged.json()).toMatchObject({
    data: { work: { revision: 3, history: [] } },
  });
  expect(await records('op')).toEqual([]);

  const approval = {
    command: 'approveStage',
    stageKey: 'review',
    artifactId: 'v1',
    requestId: move.requestId,
  };
  // Handoff validation runs after recording approval and advancing the stage.
  const conflict = async (values: object, key: string) => {
    const response = await advance(values);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { metadata: { key } },
    });
  };
  await conflict(
    { ...approval, next: 'missing' },
    'taskExecution.stepCannotHandedAnotherPlaybook',
  );
  expect(await records('review')).toEqual([]);
  expect(await records('op')).toEqual([]);

  const saved = await advance(approval);
  expect(saved.status).toBe(200);
  const result: unknown = await saved.json();
  expect(result).toMatchObject({
    data: {
      work: {
        revision: 4,
        stage: 'done',
        history: [
          { action: 'approveStage', artifactId: 'v1', stageKey: 'review' },
        ],
      },
    },
  });
  const ops = await records('op');
  expect(ops).toEqual([
    {
      actor: expect.any(String),
      hash: expect.any(String),
      at: expect.any(String),
    },
  ]);
  const reviews = await records('review');
  expect(reviews).toMatchObject([
    { decision: 'approve', artifactVersionId: 'v1' },
  ]);
  const replay = await advance(approval);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(result);
  await conflict(move, 'taskExecution.sameRequestIdCannotUsed');
  await conflict(
    { ...approval, requestId: randomUUID() },
    'taskExecution.taskUpdatedRefreshBeforeSaving',
  );
  expect(await records('op')).toEqual(ops);
  expect(await records('review')).toEqual(reviews);
});
