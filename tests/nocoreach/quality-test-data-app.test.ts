// @vitest-environment node
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { createAppTest } from '@nocobase/app-testing/server';
import { signIn } from '@nocobase/app-plugin-authentication/testing';
import { expect, it } from 'vitest';
import { createStandaloneServer } from '../../server/standalone.js';
import { boardState } from '../../server/nocoreach/execution/model.js';
import { nocoReachToken } from '../../server/providers/nocoreach.js';
import {
  seedQualityData,
  type QualityManifest,
} from '../../server/test-data/quality/seed.js';

const origin = 'http://127.0.0.1:13999';
const password = 'quality-test-password';
const test = createAppTest({
  scope: 'test',
  createServer: createStandaloneServer,
  config: {
    app: {
      publicOrigin: origin,
      testData: 'quality',
      testDataPassword: password,
    },
    auth: { trustedOrigins: [origin, 'http://localhost'] },
    secrets: { keys: [{ version: 1, key: randomBytes(32).toString('hex') }] },
  },
});

const json = { 'content-type': 'application/json', origin };

test('builds the quality dataset at startup, matching what the API enforces', async ({
  app,
  testApp,
}) => {
  const file = app.paths.storage('quality/manifest.json');
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  const manifest = JSON.parse(await readFile(file, 'utf8')) as QualityManifest;
  const identity = (key: string) => {
    const found = manifest.identities.find((i) => i.key === key);
    if (!found) throw new Error(`No ${key} identity.`);
    return found;
  };
  const keys = manifest.identities.map((i) => i.key);
  expect(keys).toEqual([
    'administrator',
    'reachAdmin',
    'member',
    'memberPeer',
    'viewer',
    'otherMember',
    'outsider',
  ]);
  expect(JSON.stringify(manifest)).not.toContain(password);
  expect(manifest.disposableIdentities).toHaveLength(8);

  // Grants are read from the permission sets: project actions carry the projects a member role reaches.
  expect(identity('member').grants).toEqual(
    expect.arrayContaining([
      'nrMembers.me',
      'nrTaskWork.get@alpha',
      'nrTaskWork.command.moveWork@alpha',
      'nrKnowledge.get@alpha',
    ]),
  );
  for (const grant of [
    'nrTaskWork.get@beta',
    'nrKnowledge.edit@alpha',
    'nrMembers.manage',
  ])
    expect(identity('member').grants).not.toContain(grant);
  expect(identity('viewer').grants).toContain('nrTaskWork.get@alpha');
  expect(identity('viewer').grants).not.toContain(
    'nrTaskWork.command.moveWork@alpha',
  );
  expect(identity('reachAdmin').grants).toEqual(
    expect.arrayContaining(['nrKnowledge.edit', 'nrTaskWork.get']),
  );
  expect(identity('outsider').grants).toEqual([]);

  // The lists follow from the roles, memberships and task ownership; the loop below proves them against the API.
  const lists = (entity: string, project: string, command?: string) =>
    manifest.protected
      .filter(
        (p) =>
          p.entity === entity &&
          (entity === 'nrProjects'
            ? p.id === project
            : manifest.entities[entity].some(
                (row) => row.id === p.id && row.projectId === project,
              )) &&
          (command === undefined ||
            (command === 'moveWork') === (p.boundary === 'container')),
      )
      .map(({ read, write }) => ({ read, write }));
  const [alpha, beta] = manifest.projects.map((p) => p.id);
  const alphaReaders = [
    'administrator',
    'reachAdmin',
    'member',
    'memberPeer',
    'viewer',
  ];
  expect(lists('nrProjects', alpha)[0].read).toEqual(alphaReaders);
  expect(lists('nrTasks', alpha, 'moveWork')).toEqual([
    { read: alphaReaders, write: ['administrator', 'reachAdmin', 'member'] },
  ]);
  expect(lists('nrTasks', alpha, 'comment')[0].write).toEqual([
    'administrator',
    'reachAdmin',
    'member',
    'memberPeer',
  ]);
  expect(lists('nrKnowledge', alpha)).toEqual([
    { read: alphaReaders, write: ['administrator', 'reachAdmin'] },
  ]);
  expect(lists('nrTasks', beta, 'moveWork')).toEqual([
    {
      read: ['administrator', 'reachAdmin', 'otherMember'],
      write: ['administrator', 'reachAdmin'],
    },
  ]);

  const sessions = new Map<string, Awaited<ReturnType<typeof signIn>>>();
  for (const key of keys)
    sessions.set(
      key,
      await signIn(testApp, { email: identity(key).signIn.email, password }),
    );
  const host = app.container.resolve(nocoReachToken).plugin as unknown as {
    taskExecution: {
      view(project: string, task: string): Promise<{ work: never }>;
    };
  };

  for (const record of manifest.protected) {
    const project = manifest.entities[record.entity].find(
      (row) => row.id === record.id,
    );
    const projectId =
      record.entity === 'nrProjects' ? record.id : project!.projectId;
    for (const key of keys) {
      const person = sessions.get(key)!;
      {
        // Only the project list has a GET read; tasks and knowledge are read with a POST body.
        const read = record.readBack
          ? await person.fetch(record.readBack.replace(/^\/api/, ''))
          : await person.fetch(
              record.entity === 'nrTasks'
                ? '/nocoreach/nrTaskWork/get'
                : '/nocoreach/nrKnowledge/get',
              {
                method: 'POST',
                headers: json,
                body: JSON.stringify(
                  record.entity === 'nrTasks'
                    ? { projectId, taskId: record.id }
                    : { projectId, itemId: record.id },
                ),
              },
            );
        const text = await read.text();
        // A project list answers every member; the boundary is which projects it holds.
        const sees = read.ok && text.includes(record.markers[0]);
        expect(sees, `${key} reading ${record.entity} ${record.id}`).toBe(
          record.read.includes(key),
        );
      }
      if (record.entity === 'nrTasks') {
        const { work } = await host.taskExecution.view(projectId, record.id);
        const { revision } = work as { revision: number };
        const command =
          record.boundary === 'container' ? 'moveWork' : 'comment';
        // Moving a task to the column it is in changes nothing once the move is allowed; a comment is added.
        const write = await person.fetch('/nocoreach/nrTaskWork/advance', {
          method: 'POST',
          headers: json,
          body: JSON.stringify({
            projectId,
            taskId: record.id,
            command,
            requestId: randomUUID(),
            revision,
            ...(command === 'moveWork'
              ? { state: boardState(work) }
              : { comment: record.markers[0] }),
          }),
        });
        expect(
          write.ok,
          `${key} ${command} on task ${record.id}: ${write.status}`,
        ).toBe(record.write.includes(key));
      }
      if (record.entity === 'nrKnowledge') {
        // Removing an item that does not exist reaches the not-found answer only past the permission check.
        const write = await person.fetch('/nocoreach/nrKnowledge/remove', {
          method: 'POST',
          headers: json,
          body: JSON.stringify({ projectId, itemId: 'not-an-item' }),
        });
        expect(
          write.status === 404,
          `${key} removing knowledge in ${projectId}: ${write.status}`,
        ).toBe(record.write.includes(key));
      }
    }
  }

  // A second start on the same database writes nothing new.
  const again = await seedQualityData(app, password);
  expect(again.reused).toBe(true);
  expect(again.manifest).toEqual(manifest);
  // Every identity signs in and probes every record, and the repeat start reads every grant again: slow on CI runners.
}, 120000);

test('refuses a database holding business data it did not write', async ({
  app,
}) => {
  await app.container.resolve(nocoReachToken).plugin.projects.create({
    name: 'A real project',
    domain: 'real.example.test',
  });
  await expect(seedQualityData(app, password)).rejects.toThrow(
    /isolated database without other business data \(nrProjects\)/,
  );
});

it('refuses to start the dataset outside an isolated instance', async () => {
  const { default: TestDataProvider } =
    await import('../../server/test-data/provider.js');
  const start = (settings: Record<string, unknown>) => {
    const values: Record<string, unknown> = {
      'app.testData': 'quality',
      'app.publicOrigin': origin,
      'drive.disks.local.driver': 'fs',
      'app.testDataPassword': password,
      ...settings,
    };
    const app = {
      config: { get: (key: string) => values[key] },
      container: { has: () => false },
    };
    return new TestDataProvider(app as never).ready();
  };
  await expect(start({ 'app.testData': undefined })).resolves.toBeUndefined();
  await expect(
    start({ 'app.publicOrigin': 'https://reach.example.com' }),
  ).rejects.toThrow(/127\.0\.0\.1/);
  await expect(
    start({ 'app.publicOrigin': 'http://127.0.0.1' }),
  ).rejects.toThrow(/explicit port/);
  await expect(start({ 'app.sampleData': true })).rejects.toThrow(
    /sampleData=false/,
  );
  await expect(start({ 'drive.disks.local.driver': 's3' })).rejects.toThrow(
    /driver=fs/,
  );
  await expect(start({ 'app.testDataPassword': 'short' })).rejects.toThrow(
    /QUALITY_SEED_PASSWORD/,
  );
  await expect(start({ 'app.testData': 'perf' })).rejects.toThrow(
    /no performance test data/,
  );
});
